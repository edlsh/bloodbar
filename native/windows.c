// Windows of other apps through macOS's Accessibility interface, and keeping the Mac awake. Does nothing on Linux.
#include <stdbool.h>
#include <stdint.h>
#include <string.h>
#ifdef __APPLE__
#include <dlfcn.h>
#include <ApplicationServices/ApplicationServices.h>
#include <IOKit/pwr_mgt/IOPMLib.h>

static bool trusted(CFStringRef key, CFTypeRef value) {
    const void *keys[] = {key}, *values[] = {value};
    CFDictionaryRef options = CFDictionaryCreate(NULL, keys, values, 1, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    bool may = AXIsProcessTrustedWithOptions(options);
    CFRelease(options);
    return may;
}

// 0: no app, 1: only apps that the user chose, 2: every app.
static int32_t reach(bool ask) {
    if (!trusted(kAXTrustedCheckOptionPrompt, ask ? kCFBooleanTrue : kCFBooleanFalse)) return 0;
    // Since macOS 27.3 that answer is yes as soon as one app is allowed. Older systems and SDKs lack these two names.
    CFStringRef *target = dlsym(RTLD_DEFAULT, "kAXTrustedCheckOptionTargetBundleIdentifier");
    CFStringRef *every = dlsym(RTLD_DEFAULT, "kAXTrustedCheckTargetAllApplications");
    return !target || !every || trusted(*target, *every) ? 2 : 1;
}
int32_t bb_may_raise(void) { return reach(false); }
int32_t bb_ask_to_raise(void) { return reach(true); }

static CFArrayRef windows_of(int32_t pid) {
    AXUIElementRef app = AXUIElementCreateApplication(pid);
    if (!app) return NULL;
    // The menu waits for the answer, and an app that hangs gives none.
    AXUIElementSetMessagingTimeout(app, 0.5f);
    CFTypeRef all = NULL;
    AXError error = AXUIElementCopyAttributeValue(app, kAXWindowsAttribute, &all);
    CFRelease(app);
    if (error != kAXErrorSuccess || !all) return NULL;
    if (CFGetTypeID(all) != CFArrayGetTypeID()) { CFRelease(all); return NULL; }
    return all;
}

static bool title_of(AXUIElementRef window, char *out, size_t cap) {
    CFTypeRef title = NULL;
    AXUIElementSetMessagingTimeout(window, 0.5f);
    if (AXUIElementCopyAttributeValue(window, kAXTitleAttribute, &title) != kAXErrorSuccess || !title) return false;
    bool good = CFGetTypeID(title) == CFStringGetTypeID() && CFStringGetCString(title, out, (CFIndex)cap, kCFStringEncodingUTF8);
    CFRelease(title);
    if (good) for (char *s = out; *s; s++) if ((unsigned char)*s < 32) *s = ' ';
    return good && *out;
}

// The titles of an app's windows, the front one first, each with a line break.
int64_t bb_window_titles(int32_t pid, char *out, uint64_t cap) {
    CFArrayRef all = windows_of(pid);
    if (!all) return -1;
    size_t used = 0;
    CFIndex count = CFArrayGetCount(all);
    for (CFIndex i = 0; i < count && i < 100; i++) {
        char title[1024];
        if (!title_of((AXUIElementRef)CFArrayGetValueAtIndex(all, i), title, sizeof title)) continue;
        size_t n = strlen(title);
        if (used + n + 1 > cap) break;
        memcpy(out + used, title, n);
        used += n;
        out[used++] = '\n';
    }
    CFRelease(all);
    return (int64_t)used;
}

bool bb_raise_window(int32_t pid, const char *wanted) {
    CFArrayRef all = windows_of(pid);
    if (!all) return false;
    bool done = false;
    CFIndex count = CFArrayGetCount(all);
    for (CFIndex i = 0; i < count && i < 100 && !done; i++) {
        AXUIElementRef window = (AXUIElementRef)CFArrayGetValueAtIndex(all, i);
        char title[1024];
        if (!title_of(window, title, sizeof title) || strcmp(title, wanted)) continue;
        // Raising does not bring a window back from the Dock.
        AXUIElementSetAttributeValue(window, kAXMinimizedAttribute, kCFBooleanFalse);
        done = AXUIElementPerformAction(window, kAXRaiseAction) == kAXErrorSuccess;
    }
    CFRelease(all);
    return done;
}

// macOS drops the assertion by itself when this process ends.
static IOPMAssertionID awake;
bool bb_keep_awake(bool on) {
    if (on && awake == kIOPMNullAssertionID) {
        if (IOPMAssertionCreateWithName(kIOPMAssertPreventUserIdleSystemSleep, kIOPMAssertionLevelOn,
                                        CFSTR("BloodBar: a coding agent is running"), &awake) != kIOReturnSuccess) awake = kIOPMNullAssertionID;
    } else if (!on && awake != kIOPMNullAssertionID) {
        IOPMAssertionRelease(awake);
        awake = kIOPMNullAssertionID;
    }
    return awake != kIOPMNullAssertionID;
}
#else
int32_t bb_may_raise(void) { return 0; }
int32_t bb_ask_to_raise(void) { return 0; }
int64_t bb_window_titles(int32_t pid, char *out, uint64_t cap) { (void)pid; (void)out; (void)cap; return -1; }
bool bb_raise_window(int32_t pid, const char *wanted) { (void)pid; (void)wanted; return false; }
bool bb_keep_awake(bool on) { (void)on; return false; }
#endif
