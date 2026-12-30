// Shortcuts that work in every app, through macOS's hot keys. They need no permission, because macOS tells BloodBar only of the
// combinations that it asked for. Does nothing on Linux.
#include <stdbool.h>
#include <stdint.h>
typedef void (*Hit)(uint64_t to, uint32_t id);
typedef void (*Pass)(uint64_t to);
#ifdef __APPLE__
#include <Carbon/Carbon.h>

enum { MARK = 'BlBr', MOST = 8 };
static EventHotKeyRef held[MOST];
static bool pressed[MOST];
// A key that was already down when its shortcut was registered again. It stays quiet until it comes up, so a held key that closed
// the menu does not open it again.
static bool quiet[MOST];
static uint32_t code_of[MOST];
static Hit tell;
static uint64_t told;

// The bits of shortcuts.blood: Control 1, Option 2, Shift 4, Command 8.
static UInt32 carbon(uint32_t mods) {
    return (mods & 1 ? controlKey : 0) | (mods & 2 ? optionKey : 0) | (mods & 4 ? shiftKey : 0) | (mods & 8 ? cmdKey : 0);
}
static OSStatus heard(EventHandlerCallRef next, EventRef event, void *none) {
    (void)next; (void)none;
    EventHotKeyID key;
    if (GetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, NULL, sizeof key, NULL, &key) != noErr || key.signature != MARK || key.id >= MOST) return eventNotHandledErr;
    // It counts when the keys are let go, as in CodexBar, but only after a press that came here too. The one that closes the menu does not:
    // while a menu is open, macOS gives the keys to the menu.
    bool down = GetEventKind(event) == kEventHotKeyPressed, was = pressed[key.id];
    if (quiet[key.id]) {
        pressed[key.id] = false;
        // The key is up only when macOS says so, not just because one event said it was let go.
        if (!down && !CGEventSourceKeyState(kCGEventSourceStateCombinedSessionState, (CGKeyCode)code_of[key.id])) quiet[key.id] = false;
        return noErr;
    }
    pressed[key.id] = down;
    if (was && !down) tell(told, key.id);
    return noErr;
}
// Gives a shortcut another combination, or none. Returns macOS's error, 0 when there is none. Other apps with the same combination
// still get it.
int32_t bb_set_hot_key(uint32_t id, bool on, uint32_t code, uint32_t mods, Hit hit, uint64_t to) {
    if (id >= MOST) return paramErr;
    pressed[id] = false;
    quiet[id] = false;
    if (held[id]) { UnregisterEventHotKey(held[id]); held[id] = NULL; }
    if (!on) return noErr;
    if (!tell) {
        EventTypeSpec kinds[] = {{kEventClassKeyboard, kEventHotKeyPressed}, {kEventClassKeyboard, kEventHotKeyReleased}};
        OSStatus error = InstallEventHandler(GetEventDispatcherTarget(), heard, 2, kinds, NULL, NULL);
        if (error != noErr) return error;
    }
    tell = hit;
    told = to;
    code_of[id] = code;
    quiet[id] = CGEventSourceKeyState(kCGEventSourceStateCombinedSessionState, (CGKeyCode)code);
    return RegisterEventHotKey(code, carbon(mods), (EventHotKeyID){MARK, id}, GetEventDispatcherTarget(), kEventHotKeyNoOptions, &held[id]);
}

static bool of_macos(uint32_t code, UInt32 mods) {
    CFArrayRef all = NULL;
    if (CopySymbolicHotKeys(&all) != noErr || !all) return false;
    bool found = false;
    for (CFIndex i = 0; i < CFArrayGetCount(all) && !found; i++) {
        CFDictionaryRef one = CFArrayGetValueAtIndex(all, i);
        CFBooleanRef on = CFDictionaryGetValue(one, kHISymbolicHotKeyEnabled);
        CFNumberRef key = CFDictionaryGetValue(one, kHISymbolicHotKeyCode), with = CFDictionaryGetValue(one, kHISymbolicHotKeyModifiers);
        int64_t k = -1, m = -1;
        if (!on || !CFBooleanGetValue(on) || !key || !with || !CFNumberGetValue(key, kCFNumberSInt64Type, &k) || !CFNumberGetValue(with, kCFNumberSInt64Type, &m)) continue;
        found = k == code && (m & (controlKey | optionKey | shiftKey | cmdKey)) == mods;
    }
    CFRelease(all);
    return found;
}
// Who has a combination already. 0: nobody, 1: macOS, 2: an app, 3: macOS does not allow it. With `apps` it holds the combination alone for a
// moment, which fails when anybody else has it. Without, it only looks at macOS's own ones.
int32_t bb_key_use(uint32_t code, uint32_t mods, bool apps) {
    if (of_macos(code, carbon(mods))) return 1;
    if (!apps) return 0;
    EventHotKeyRef mine = NULL;
    OSStatus error = RegisterEventHotKey(code, carbon(mods), (EventHotKeyID){MARK, MOST}, GetEventDispatcherTarget(), kEventHotKeyExclusive, &mine);
    if (mine) UnregisterEventHotKey(mine);
    return error == noErr ? 0 : error == eventHotKeyExistsErr ? 2 : 3;
}

static Boolean is_key(EventRef event, void *none) {
    (void)none;
    UInt32 kind = GetEventKind(event);
    return GetEventClass(event) == kEventClassKeyboard && (kind == kEventRawKeyDown || kind == kEventRawKeyRepeat || kind == kEventRawKeyUp);
}
// Whether a key waits in BloodBar's own queue. This neither takes it nor runs anything.
bool bb_key_waits(void) { return FindSpecificEventInQueue(GetMainEventQueue(), is_key, NULL) != NULL; }
// Changes whenever a key goes down or up. How often, not which one.
uint64_t bb_key_count(void) {
    return (uint64_t)CGEventSourceCounterForEventType(kCGEventSourceStateCombinedSessionState, kCGEventKeyDown) << 32
        | CGEventSourceCounterForEventType(kCGEventSourceStateCombinedSessionState, kCGEventKeyUp);
}

static Pass pass;
static void before(CFRunLoopObserverRef observer, CFRunLoopActivity activity, void *to) { (void)observer; (void)activity; pass((uint64_t)to); }
// Calls back each time before an open menu looks for events, and never while none is open.
void bb_watch_menu(Pass each, uint64_t to) {
    if (pass) return;
    pass = each;
    CFRunLoopObserverContext with = {.info = (void *)to};
    CFRunLoopObserverRef observer = CFRunLoopObserverCreate(NULL, kCFRunLoopBeforeSources, true, 0, before, &with);
    if (observer) { CFRunLoopAddObserver(CFRunLoopGetMain(), observer, CFSTR("NSEventTrackingRunLoopMode")); CFRelease(observer); }
}
#else
int32_t bb_set_hot_key(uint32_t id, bool on, uint32_t code, uint32_t mods, Hit hit, uint64_t to) { (void)id; (void)on; (void)code; (void)mods; (void)hit; (void)to; return -1; }
uint64_t bb_key_count(void) { return 0; }
void bb_watch_menu(Pass each, uint64_t to) { (void)each; (void)to; }
int32_t bb_key_use(uint32_t code, uint32_t mods, bool apps) { (void)code; (void)mods; (void)apps; return 3; }
bool bb_key_waits(void) { return false; }
#endif
