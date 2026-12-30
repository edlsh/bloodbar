// Windows of other apps through macOS's Accessibility interface, and keeping the Mac awake. Does nothing on Linux.
#include <stdbool.h>
#include <stdint.h>
#include <string.h>
#ifdef __APPLE__
#include <dlfcn.h>
#include <time.h>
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

static uint64_t in_ms(uint32_t ms) { return clock_gettime_nsec_np(CLOCK_UPTIME_RAW) + ms * 1000000ull; }
// The next question to this element may take the time that is left, and none is asked after that. The menu waits for the
// answers, and an app that hangs gives none.
static bool in_time(AXUIElementRef element, uint64_t end) {
    uint64_t now = clock_gettime_nsec_np(CLOCK_UPTIME_RAW);
    if (now >= end) return false;
    // 0 would mean macOS's own limit of several seconds.
    float left = (float)(end - now) / 1e9f;
    AXUIElementSetMessagingTimeout(element, left < 0.01f ? 0.01f : left);
    return true;
}

static CFArrayRef windows_of(int32_t pid, uint64_t end) {
    AXUIElementRef app = AXUIElementCreateApplication(pid);
    if (!app) return NULL;
    CFTypeRef all = NULL;
    AXError error = in_time(app, end) ? AXUIElementCopyAttributeValue(app, kAXWindowsAttribute, &all) : kAXErrorCannotComplete;
    CFRelease(app);
    if (error != kAXErrorSuccess || !all) return NULL;
    if (CFGetTypeID(all) != CFArrayGetTypeID()) { CFRelease(all); return NULL; }
    return all;
}

static bool title_of(AXUIElementRef window, uint64_t end, char *out, size_t cap) {
    CFTypeRef title = NULL;
    if (!in_time(window, end) || AXUIElementCopyAttributeValue(window, kAXTitleAttribute, &title) != kAXErrorSuccess || !title) return false;
    bool good = CFGetTypeID(title) == CFStringGetTypeID() && CFStringGetCString(title, out, (CFIndex)cap, kCFStringEncodingUTF8);
    CFRelease(title);
    if (good) for (char *s = out; *s; s++) if ((unsigned char)*s < 32) *s = ' ';
    return good && *out;
}

// The titles of an app's windows, the front one first, each with a line break. -1 when the time was not enough for all.
int64_t bb_window_titles(int32_t pid, char *out, uint64_t cap, uint32_t ms) {
    uint64_t end = in_ms(ms);
    CFArrayRef all = windows_of(pid, end);
    if (!all) return -1;
    size_t used = 0;
    CFIndex count = CFArrayGetCount(all);
    for (CFIndex i = 0; i < count && i < 100; i++) {
        char title[1024];
        if (!title_of((AXUIElementRef)CFArrayGetValueAtIndex(all, i), end, title, sizeof title)) continue;
        size_t n = strlen(title);
        if (used + n + 1 > cap) break;
        memcpy(out + used, title, n);
        used += n;
        out[used++] = '\n';
    }
    CFRelease(all);
    return clock_gettime_nsec_np(CLOCK_UPTIME_RAW) < end ? (int64_t)used : -1;
}

bool bb_raise_window(int32_t pid, const char *wanted, uint32_t ms) {
    uint64_t end = in_ms(ms);
    CFArrayRef all = windows_of(pid, end);
    if (!all) return false;
    bool done = false;
    CFIndex count = CFArrayGetCount(all);
    for (CFIndex i = 0; i < count && i < 100 && !done; i++) {
        AXUIElementRef window = (AXUIElementRef)CFArrayGetValueAtIndex(all, i);
        char title[1024];
        if (!title_of(window, end, title, sizeof title) || strcmp(title, wanted)) continue;
        // Raising does not bring a window back from the Dock.
        if (in_time(window, end)) AXUIElementSetAttributeValue(window, kAXMinimizedAttribute, kCFBooleanFalse);
        done = in_time(window, end) && AXUIElementPerformAction(window, kAXRaiseAction) == kAXErrorSuccess;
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
int64_t bb_window_titles(int32_t pid, char *out, uint64_t cap, uint32_t ms) { (void)pid; (void)out; (void)cap; (void)ms; return -1; }
bool bb_raise_window(int32_t pid, const char *wanted, uint32_t ms) { (void)pid; (void)wanted; (void)ms; return false; }
bool bb_keep_awake(bool on) { (void)on; return false; }
#endif
