// The rules of stop.c, with small programs of its own: `cc -pthread native/stop_test.c -o build/stop_test && build/stop_test`.
#include "stop.c"
#include <pthread.h>
#include <stdio.h>
#include <sys/mman.h>

enum { SOON_MS = 300, AT_LAST_MS = SOON_MS + 2 * AFTER_TERM_MS + 4000 };
// What the programs tell this one.
static struct { _Atomic pid_t pid[4096], earlier; _Atomic int n; _Atomic bool go; } *told;

static void check(bool right, const char *rule) {
    if (right) return;
    fprintf(stderr, "stop.c: %s\n", rule);
    for (int i = 0; i < told->n; i++) kill(told->pid[i], SIGKILL);
    exit(1);
}
static bool runs(pid_t pid) {
    struct member x;
    return look(pid, &x) && !x.ended;
}
static int left(void) {
    int n = 0;
    for (int i = 0; i < told->n; i++) n += runs(told->pid[i]);
    return n;
}
static bool until(bool (*done)(void), int ms) {
    int64_t end = clock_ms() + ms;
    while (!done() && clock_ms() < end) nap(5);
    return done();
}
static bool told_one(void) { return told->n >= 1; }
static bool told_two(void) { return told->n >= 2; }
static bool none_left(void) { return left() == 0; }
static void fresh(void) { told->n = 0; told->go = false; }

static void wait_for_ever(void) { for (;;) pause(); }
static void tell_mine(void) { told->pid[told->n++] = getpid(); }
// A program in a process group of its own, as BloodBar starts them.
static pid_t start(void (*body)(void)) {
    pid_t p = fork();
    if (p == 0) { setpgid(0, 0); body(); _exit(0); }
    setpgid(p, p);
    return p;
}
static void hangs(void) { tell_mine(); wait_for_ever(); }
static void ignores(void) { signal(SIGTERM, SIG_IGN); hangs(); }
static void stop(pid_t copy) {
    uint32_t one = (uint32_t)copy;
    bb_end_family(&one, 1, SOON_MS);
    // A copy that was not halted would go on here.
    nap(60);
    kill(copy, SIGKILL);
    waitpid(copy, NULL, 0);
}

static void numbers_are_reused(void) {
    fresh();
    pid_t p = start(hangs);
    check(until(told_one, 5000), "the stand-in did not start");
    struct member x;
    check(look(p, &x), "a program that runs is not found");
    struct member older = x;
    older.started--;
    check(tell(&older, 1, SIGKILL) == 0 && (nap(50), runs(p)), "a program got the signal that was for an earlier one with its number");
    struct family *f = new_family(SOON_MS);
    check(look(getpid(), &f->mine[0]), "this program is not found");
    f->mine[0].started--;
    f->n = 1;
    grow(f);
    check(f->n == 1, "the children of a later program with the same number count");
    free(f);
    check(tell(&x, 1, SIGKILL) == 1, "the right program got no signal");
    waitpid(p, NULL, 0);
}

static void leaves_a_helper(void) {
    tell_mine();
    if (fork() == 0) hangs();
    _exit(0);
}
static void copy_with_helper(void) { start(leaves_a_helper); wait_for_ever(); }
static void a_helper_whose_parent_has_ended(void) {
    fresh();
    pid_t copy = start(copy_with_helper);
    check(until(told_two, 5000) && (nap(50), left() == 1), "the stand-ins did not start");
    stop(copy);
    check(until(none_left, AT_LAST_MS), "a helper stayed because the program that started it had ended");
}

// Starts another program in a group of its own while it is being seen off, and is gone soon after.
static void starts_one_late(void) {
    tell_mine();
    while (!told->go) nap(5);
    start(hangs);
    nap(4 * STEP_MS);
    _exit(0);
}
static void copy_of_a_late_one(void) { start(starts_one_late); wait_for_ever(); }
static void a_program_that_starts_later(void) {
    fresh();
    pid_t copy = start(copy_of_a_late_one);
    check(until(told_one, 5000), "the stand-in did not start");
    uint32_t one = (uint32_t)copy;
    bb_end_family(&one, 1, 3000);
    kill(copy, SIGKILL);
    waitpid(copy, NULL, 0);
    // The clean-up has looked once by then.
    nap(8 * STEP_MS);
    told->go = true;
    check(until(told_two, 5000), "the second stand-in did not start");
    check(until(none_left, AT_LAST_MS), "a program that was started during the clean-up stayed");
}

static void copy_that_goes_on(void) {
    for (int i = 0; i < 1000; i++) { start(hangs); nap(3); }
    wait_for_ever();
}
static void a_copy_starts_nothing_any_more(void) {
    fresh();
    pid_t copy = start(copy_that_goes_on);
    check(until(told_two, 5000), "the stand-ins did not start");
    stop(copy);
    nap(100);
    check(until(none_left, AT_LAST_MS), "a copy started a program after its programs were counted");
}

static void copy_that_is_ignored(void) { start(ignores); wait_for_ever(); }
static void by_force_at_last(void) {
    fresh();
    pid_t copy = start(copy_that_is_ignored);
    check(until(told_one, 5000), "the stand-in did not start");
    stop(copy);
    check(until(none_left, AT_LAST_MS), "a program that ignores the request stayed");
}

enum { SAVES_MS = 900, FINISH_MS = 1000 };
static void saves(void) {
    tell_mine();
    nap(SAVES_MS);
    told->go = true;
    _exit(0);
}
static void time_to_finish(void) {
    fresh();
    pid_t p = start(saves);
    check(until(told_one, 5000), "the stand-in did not start");
    int64_t began = clock_ms();
    // It still has a moment to save, and the caller must not wait for that, even on a busy computer.
    check(bb_see_off((uint32_t)p, FINISH_MS, NULL, 0) == 1 && clock_ms() - began < FINISH_MS / 2, "somebody waited for a late program");
    check(until(none_left, AT_LAST_MS) && told->go, "a late program could not finish");
    check(bb_see_off((uint32_t)p, FINISH_MS, NULL, 0) == 0, "a program that has ended is still seen off");
    waitpid(p, NULL, 0);
}

static int32_t output[2];
// More than a pipe holds, so it needs a reader until the end.
static void says_much_and_saves(void) {
    static char text[300000];
    tell_mine();
    while (!told->go) nap(5);
    for (size_t at = 0; at < sizeof text;) {
        ssize_t n = write(output[1], text, sizeof text - at);
        if (n <= 0) _exit(1);
        at += (size_t)n;
    }
    told->earlier = getpid();
    _exit(0);
}
// As in `while read -r -u 3 job; do bloodbar usage; done 3< <(list)`: the script reads the same pipe, so its content and flags are shared.
static void files_of_the_user(void) {
    fresh();
    told->earlier = 0;
    int script[2], again[2];
    char got[16] = {0};
    check(bb_pipe(output), "no pipe");
    pid_t p = start(says_much_and_saves);
    bb_hang_up(output[1]);
    check(until(told_one, 5000), "the stand-in did not start");
    // Only now, so that the stand-in does not hold them too.
    check(pipe(script) == 0 && pipe(again) == 0 && write(script[1], "job two\n", 8) == 8, "no files for the script");
    int how = fcntl(script[0], F_GETFL);
    check(bb_see_off((uint32_t)p, 3000, output, 1) == 1, "the stand-in had ended already");
    bb_hang_up(output[0]);
    close(again[0]);
    // The clean-up has read what it reads by then.
    nap(3 * STEP_MS);
    check(write(again[1], "x", 1) < 0 && errno == EPIPE, "the clean-up holds a file of the user open");
    told->go = true;
    check(until(none_left, AT_LAST_MS) && told->earlier == p, "a late program lost the reader of its output");
    check(fcntl(script[0], F_GETFL) == how, "the clean-up changed a file of the user's script");
    check(fcntl(script[0], F_SETFL, how | O_NONBLOCK) == 0 && read(script[0], got, sizeof got) == 8 && !memcmp(got, "job two\n", 8), "the clean-up read what the user's script wanted to read");
    waitpid(p, NULL, 0);
    close(script[0]); close(script[1]); close(again[1]);
}

static void *churn(void *seed) {
    unsigned x = (unsigned)(uintptr_t)seed;
    for (;;) free(malloc(rand_r(&x) % 9000 + 1));
    return NULL;
}
// It would wait for ever, as fork() can on Linux when a signal arrives in the wrong moment.
static void never(void) { wait_for_ever(); }
static void ran_before(void) { told->earlier = getpid(); hangs(); }
static void busy_program(void) {
    start(ran_before);
    bb_end_on_signal(SOON_MS);
    start(hangs);
#ifndef __APPLE__
    pthread_atfork(never, NULL, NULL);
#else
    (void)never;
#endif
    pthread_t t;
    for (int i = 0; i < 3; i++) pthread_create(&t, NULL, churn, (void *)(uintptr_t)(i + 1));
    churn((void *)(uintptr_t)9);
}
static void a_signal_in_the_middle_of_anything(void) {
    for (int turn = 0; turn < 30; turn++) {
        fresh();
        pid_t p = start(busy_program);
        check(until(told_two, 5000), "the stand-ins did not start");
        // In the same group as the program, like the reader in `bloodbar usage | less`.
        pid_t reader = fork();
        if (reader == 0) wait_for_ever();
        setpgid(reader, p);
        nap(turn % 7);
        kill(p, turn % 2 ? SIGTERM : SIGINT);
        int status = 0;
        int64_t end = clock_ms() + 5000;
        while (waitpid(p, &status, WNOHANG) == 0 && clock_ms() < end) nap(2);
        bool ended = WIFSIGNALED(status);
        if (!ended) kill(p, SIGKILL);
        int64_t late = clock_ms() + AT_LAST_MS;
        while (left() > 1 && clock_ms() < late) nap(5);
        bool user = runs(reader), earlier = runs(told->earlier), only = left() == 1;
        for (int i = 0; i < told->n; i++) kill(told->pid[i], SIGKILL);
        kill(reader, SIGKILL);
        waitpid(reader, NULL, 0);
        check(ended, "a signal did not end the program");
        check(user, "Ctrl-C ended a program of the user in the same group");
        check(earlier, "Ctrl-C ended a program that ran before this one began");
        check(only, "Ctrl-C left a program that this one had started");
    }
}

int main(void) {
    told = mmap(NULL, sizeof *told, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANON, -1, 0);
    if (told == MAP_FAILED) return 1;
    signal(SIGPIPE, SIG_IGN);
    numbers_are_reused();
    a_helper_whose_parent_has_ended();
    a_program_that_starts_later();
    a_copy_starts_nothing_any_more();
    by_force_at_last();
    time_to_finish();
    files_of_the_user();
    a_signal_in_the_middle_of_anything();
    puts("Programs that BloodBar started end with it, and nobody else's.");
}
