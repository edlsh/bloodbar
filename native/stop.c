// Ends the programs that BloodBar or a copy of it had started, when it is stopped itself or they are late. They are in process groups of
// their own, so a signal to BloodBar does not reach them. What counts is descent and start time, never a name: the user may run the same
// program. One that made a session of its own is not found once the program that started it has ended.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#ifdef __APPLE__
#include <crt_externs.h>
#include <libproc.h>
#include <pthread.h>
#include <sys/proc.h>
#else
#include <sys/syscall.h>
#endif

enum { MOST_LISTED = 16384, MOST_MINE = 512, MOST_HEARD = 2, STEP_MS = 100, AFTER_TERM_MS = 2000 };
struct member {
    pid_t pid, parent, group;
    // `ended`: nobody has collected it yet, so its number and its group are still its own.
    bool halted, ended;
    // This process itself. Its group can have programs of the user, as in `bloodbar usage | less`.
    bool shares_group;
    int64_t started;
};
// Too large for the stack of a thread, and made before the fork, because nothing may be allocated after it.
struct family {
    int n, others;
    // Another thread can be in the signal handler while this changes.
    _Atomic uint32_t patience_ms;
    long files;
    // The pipes from bb_pipe in which a program that is seen off writes. Without a reader, its next word would end it in the middle of
    // anything.
    int heard[MOST_HEARD], ears;
    // `theirs` are children that this process already had when it began, as after `server & exec bloodbar usage`.
    struct member mine[MOST_MINE], theirs[MOST_MINE], all[MOST_LISTED];
    pid_t pids[MOST_LISTED];
};

#ifdef __APPLE__
static bool look(pid_t pid, struct member *out) {
    struct proc_bsdinfo p;
    // With 1, those that have ended count too.
    if (proc_pidinfo(pid, PROC_PIDTBSDINFO, 1, &p, sizeof p) != sizeof p || p.pbi_uid != geteuid()) return false;
    *out = (struct member){.pid = pid, .parent = (pid_t)p.pbi_ppid, .group = (pid_t)p.pbi_pgid, .halted = p.pbi_status == SSTOP, .ended = p.pbi_status == SZOMB,
                           .started = (int64_t)p.pbi_start_tvsec * 1000000 + (int64_t)p.pbi_start_tvusec};
    return true;
}

static int everyone(struct family *f) {
    int bytes = proc_listpids(PROC_UID_ONLY, geteuid(), f->pids, sizeof f->pids), n = 0;
    for (int i = 0; i < bytes / (int)sizeof *f->pids; i++)
        if (f->pids[i] > 1 && look(f->pids[i], &f->all[n])) n++;
    return n;
}
#else
// The owner of the file says nothing: for a program that hides from debuggers, as Codex does, it is root.
static bool look(pid_t pid, struct member *out) {
    char path[32] = "/proc/", digits[12], buf[2048];
    int k = 0, at = 6;
    for (pid_t rest = pid; rest > 0; rest /= 10) digits[k++] = (char)('0' + rest % 10);
    while (k > 0) path[at++] = digits[--k];
    memcpy(path + at, "/stat", 6);
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return false;
    ssize_t n = read(fd, buf, sizeof buf - 1);
    close(fd);
    if (n <= 0) return false;
    buf[n] = 0;
    // The name before it can hold anything, also brackets.
    char *s = strrchr(buf, ')');
    if (!s || s[1] != ' ' || !s[2] || s[2] == 'X') return false;
    char state = s[2];
    int64_t field[20] = {0};
    s += 3;
    // Fields 4 to 22: the parent, the group, and at the end the start in ticks since boot.
    for (int i = 0; i < 19; i++) {
        char *end;
        field[i] = strtoll(s, &end, 10);
        if (end == s) return false;
        s = end;
    }
    *out = (struct member){.pid = pid, .parent = (pid_t)field[0], .group = (pid_t)field[1], .halted = state == 'T', .ended = state == 'Z', .started = field[18]};
    return true;
}

struct entry {
    uint64_t inode, next;
    unsigned short size;
    unsigned char kind;
    char name[];
};
static int everyone(struct family *f) {
    int proc = open("/proc", O_RDONLY | O_DIRECTORY | O_CLOEXEC), n = 0;
    if (proc < 0) return 0;
    _Alignas(struct entry) char buf[8192];
    for (long got; n < MOST_LISTED && (got = syscall(SYS_getdents64, proc, buf, sizeof buf)) > 0;)
        for (long at = 0; at < got && n < MOST_LISTED;) {
            const struct entry *e = (const struct entry *)(buf + at);
            char *end;
            long pid = strtol(e->name, &end, 10);
            if (!*end && pid > 1 && look((pid_t)pid, &f->all[n])) n++;
            at += e->size;
        }
    close(proc);
    return n;
}
#endif

static bool same(const struct member *a, const struct member *b) { return a->pid == b->pid && a->started == b->started; }

static bool among(const struct member *list, int n, const struct member *x) {
    for (int i = 0; i < n; i++)
        if (same(&list[i], x)) return true;
    return false;
}

// Whether one of mine leads this group, and one of mine is still in it. Until then its number cannot belong to another group.
static bool my_group(const struct member *mine, int n, const struct member *all, int count, pid_t group) {
    bool led = false, kept = false;
    for (int i = 0; i < n; i++) {
        led = led || (mine[i].pid == group && !mine[i].shares_group);
        kept = kept || (mine[i].group == group && among(all, count, &mine[i]));
    }
    return led && kept;
}

static bool my_child(const struct member *mine, int n, const struct member *all, int count, const struct member *x) {
    for (int i = 0; i < n; i++)
        if (mine[i].pid == x->parent && mine[i].started <= x->started && among(all, count, &mine[i])) return true;
    return false;
}

// Adds what mine have started since, and drops nobody: one that has ended is recognized by its start time.
static void grow(struct family *f) {
    const struct member *all = f->all;
    int count = everyone(f);
    for (bool more = true; more;) {
        more = false;
        for (int i = 0; i < count && f->n < MOST_MINE; i++) {
            if (all[i].pid == getpid() || among(f->mine, f->n, &all[i]) || among(f->theirs, f->others, &all[i])) continue;
            if (!my_child(f->mine, f->n, all, count, &all[i]) && !my_group(f->mine, f->n, all, count, all[i].group)) continue;
            f->mine[f->n++] = all[i];
            more = true;
        }
    }
}

// Sends the signal to those that still run, or none for 0, and says how many do.
static int tell(const struct member *mine, int n, int sig) {
    int left = 0;
    for (int i = 0; i < n; i++) {
        struct member now;
        if (!look(mine[i].pid, &now) || now.ended || !same(&now, &mine[i])) continue;
        left++;
        if (sig) kill(now.pid, sig);
    }
    return left;
}

// tools/update.sh and tools/install.sh find a running menu by its command line, which a fork shares. No byte becomes 0, because
// whoever lists the arguments counts those.
static void change_command(void) {
#ifdef __APPLE__
    static const char name[] = "clean-up";
    char **argv = *_NSGetArgv();
    for (int i = 0; i < *_NSGetArgc(); i++)
        for (size_t k = 0; argv[i][k]; k++) argv[i][k] = i == 0 && k < sizeof name - 1 ? name[k] : ' ';
#endif
}

static void nap(int ms) {
    struct timespec t = {ms / 1000, (long)(ms % 1000) * 1000000};
    nanosleep(&t, NULL);
}

static int64_t clock_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

static void drop_output(const struct family *f) {
    char text[4096];
    for (int i = 0; i < f->ears; i++)
        while (read(f->heard[i], text, sizeof text) > 0) {}
}

// Whoever reads the caller's output waits until nobody holds it any more, and a server's port must be free again. Others can be files of
// the user's script, which nobody here may read or change.
static void close_files(const struct family *f) {
    for (int fd = 0; fd < f->files; fd++) {
        bool ear = false;
        for (int i = 0; i < f->ears; i++) ear = ear || f->heard[i] == fd;
        if (!ear) close(fd);
    }
}

static void see_off(struct family *f) {
    const int signals[] = {0, SIGTERM, SIGKILL};
    for (int step = 0; step < 3; step++) {
        grow(f);
        if (!tell(f->mine, f->n, signals[step])) return;
        int64_t end = clock_ms() + (step == 0 ? f->patience_ms : AFTER_TERM_MS);
        while (clock_ms() < end) {
            nap(STEP_MS);
            drop_output(f);
            grow(f);
            if (!tell(f->mine, f->n, step == 2 ? SIGKILL : 0)) return;
        }
    }
}

// On Linux, fork() can wait for ever in a signal handler, because it first takes locks that another thread or the interrupted code may
// hold. This way takes none. Afterwards only simple system calls are allowed, on the Mac too.
static pid_t split(void) {
#ifdef __APPLE__
    return fork();
#else
    return (pid_t)syscall(SYS_clone, SIGCHLD, 0, 0, 0, 0);
#endif
}

static struct family *new_family(uint32_t patience_ms) {
    struct family *f = calloc(1, sizeof *f);
    if (!f) return NULL;
    f->patience_ms = patience_ms;
    f->files = sysconf(_SC_OPEN_MAX);
    if (f->files <= 0 || f->files > 65536) f->files = 65536;
    return f;
}

// Leaves the programs from this place in the list on to a process of its own, so that nobody waits for them. That process may only make
// simple system calls, because it is a fork of a program with threads, or was started in the middle of anything by a signal. False when
// there was no process for it; they were only asked to end then.
static bool leave_behind(struct family *f, int from) {
    pid_t first = split();
    if (first == 0) {
        pid_t second = split();
        if (second < 0) tell(f->mine + from, f->n - from, SIGTERM);
        if (second != 0) _exit(0);
        setsid();
        // Whatever happens, it ends.
        sigset_t none;
        sigemptyset(&none);
        const int plain[] = {SIGALRM, SIGINT, SIGTERM, SIGHUP};
        for (int i = 0; i < 4; i++) signal(plain[i], SIG_DFL);
        sigprocmask(SIG_SETMASK, &none, NULL);
        alarm((f->patience_ms + 2 * AFTER_TERM_MS) / 1000 + 6);
        change_command();
        close_files(f);
        if (chdir("/") != 0) _exit(0);
        see_off(f);
        _exit(0);
    }
    if (first < 0) tell(f->mine + from, f->n - from, SIGTERM);
    else while (waitpid(first, NULL, 0) < 0 && errno == EINTR) {}
    return first > 0;
}

// Halts these copies, which must be children of this process, and sees to it that everything they started ends: by itself within the
// given time, or else when asked, or else by force. Returns at once with the number of programs, and leaves no process behind when
// there are none. The caller then stops the copies.
int32_t bb_end_family(const uint32_t *copies, uint64_t count, uint32_t patience_ms) {
    struct family *f = new_family(patience_ms);
    if (!f) return 0;
    for (uint64_t i = 0; i < count && f->n < MOST_MINE / 2; i++) {
        struct member x;
        if (copies[i] > 1 && look((pid_t)copies[i], &x) && x.parent == getpid() && kill(x.pid, SIGSTOP) == 0) f->mine[f->n++] = x;
    }
    int halted = f->n;
    // A copy that is just starting a program halts only after that.
    for (int i = 0; i < halted; i++)
        for (int turn = 0; turn < 40; turn++) {
            struct member x;
            if (!look(f->mine[i].pid, &x) || x.halted || x.ended) break;
            nap(5);
        }
    grow(f);
    int programs = tell(f->mine + halted, f->n - halted, 0);
    if (programs) leave_behind(f, halted);
    free(f);
    return programs;
}

// A pipe for the output of a program. The library that starts programs does not tell which files are its pipes.
bool bb_pipe(int32_t *ends) {
#ifdef __APPLE__
    if (pipe(ends) != 0) return false;
    for (int i = 0; i < 2; i++) fcntl(ends[i], F_SETFD, FD_CLOEXEC);
#else
    if (pipe2(ends, O_CLOEXEC) != 0) return false;
#endif
    fcntl(ends[0], F_SETFL, O_NONBLOCK);
    return true;
}
// Reads what is there, or waits for it that long. 0 at the end, and -1 when nothing came.
int64_t bb_hear(int32_t ear, uint8_t *to, uint64_t size, int32_t wait_ms) {
    struct pollfd p = {.fd = ear, .events = POLLIN};
    if (poll(&p, 1, wait_ms) <= 0) return -1;
    ssize_t n = read(ear, to, size);
    return n < 0 ? (errno == EAGAIN || errno == EINTR ? -1 : 0) : n;
}
void bb_hang_up(int32_t end) { close(end); }
// Collects one direct child without waiting. -1 while it still runs, or its exit status once it ends.
int32_t bb_reap(uint32_t pid) {
    if (pid <= 1) return 1;
    int status = 0;
    pid_t done = waitpid((pid_t)pid, &status, WNOHANG);
    if (done == 0) return -1;
    if (done < 0) return 1;
    return WIFEXITED(status) ? WEXITSTATUS(status) : 1;
}

// The same for one program that this process started itself, in a group of its own, and does not want to wait for any longer. It is not
// halted. `ears` are the ends from bb_pipe in which it writes. 0 when nothing runs any more, or when nobody could see to it later.
int32_t bb_see_off(uint32_t program, uint32_t patience_ms, const int32_t *ears, uint64_t count) {
    struct family *f = new_family(patience_ms);
    if (!f) return 0;
    for (uint64_t i = 0; i < count && f->ears < MOST_HEARD; i++) f->heard[f->ears++] = ears[i];
    if (program > 1 && look((pid_t)program, &f->mine[0]) && f->mine[0].parent == getpid()) f->n = 1;
    grow(f);
    int left = tell(f->mine, f->n, 0);
    if (left && !leave_behind(f, 0)) left = 0;
    free(f);
    return left;
}

static struct family *own;
static pid_t own_pid;
static void end_now(void) {
    if (own && own->patience_ms && look(getpid(), &own->mine[0])) {
        own->mine[0].shares_group = true;
        own->n = 1;
        grow(own);
        if (tell(own->mine + 1, own->n - 1, 0)) leave_behind(own, 1);
    }
}
#ifdef __APPLE__
// fork() waits for locks that another thread may hold, and the thread that the signal interrupted may hold one itself. So the handler
// only wakes this thread, which starts the clean-up outside the signal.
static int wake[2] = {-1, -1};
static void *watch_signals(void *unused) {
    (void)unused;
    sigset_t handled;
    sigemptyset(&handled);
    const int all[] = {SIGINT, SIGTERM, SIGHUP};
    for (int i = 0; i < 3; i++) sigaddset(&handled, all[i]);
    pthread_sigmask(SIG_BLOCK, &handled, NULL);
    for (;;) {
        unsigned char b = 0;
        ssize_t n = read(wake[0], &b, 1);
        if (n < 0 && errno == EINTR) continue;
        if (n != 1) return NULL;
        end_now();
        // The caller still sees which signal ended this program.
        signal((int)b, SIG_DFL);
        sigset_t one;
        sigemptyset(&one);
        sigaddset(&one, (int)b);
        pthread_sigmask(SIG_UNBLOCK, &one, NULL);
        raise((int)b);
        _exit(128 + (int)b);
    }
}
#endif
static void ended(int sig) {
#ifdef __APPLE__
    // A program that was forked and not executed has the handler too, and its own copy of the files. It ends at once.
    if (getpid() != own_pid) {
        signal(sig, SIG_DFL);
        raise(sig);
        return;
    }
    unsigned char b = (unsigned char)sig;
    if (wake[1] >= 0 && write(wake[1], &b, 1) == 1) return;
#endif
    // A second signal in another thread. The first one ends this process.
    static atomic_flag busy = ATOMIC_FLAG_INIT;
    while (atomic_flag_test_and_set(&busy)) pause();
    end_now();
    // The caller still sees that the signal ended this program.
    signal(sig, SIG_DFL);
    raise(sig);
}

// Does the same for everything that this process starts from now on, when Ctrl-C or another signal ends it. With 0 it no longer does.
// Not for the menu: the updater that ends it is among its children, and so is claude-swap, which nobody may stop.
void bb_end_on_signal(uint32_t patience_ms) {
    struct family *f = own ? own : new_family(0);
    if (!f) return;
    f->patience_ms = 0;
    if (patience_ms) {
        int count = everyone(f);
        f->others = 0;
        for (int i = 0; i < count && f->others < MOST_MINE; i++)
            if (f->all[i].parent == getpid()) f->theirs[f->others++] = f->all[i];
    }
    f->patience_ms = patience_ms;
    if (own) return;
    own = f;
    own_pid = getpid();
#ifdef __APPLE__
    if (wake[0] < 0 && pipe(wake) == 0) {
        for (int i = 0; i < 2; i++) fcntl(wake[i], F_SETFD, FD_CLOEXEC);
        fcntl(wake[1], F_SETFL, O_NONBLOCK);
        pthread_attr_t attr;
        pthread_t thread;
        bool started = pthread_attr_init(&attr) == 0;
        if (started) {
            if (pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED) != 0 || pthread_create(&thread, &attr, watch_signals, NULL) != 0) started = false;
            pthread_attr_destroy(&attr);
        }
        if (!started) { close(wake[0]); close(wake[1]); wake[0] = wake[1] = -1; }
    }
#endif
    struct sigaction act = {0}, old;
    act.sa_handler = ended;
    const int all[] = {SIGINT, SIGTERM, SIGHUP};
    for (int i = 0; i < 3; i++) sigaddset(&act.sa_mask, all[i]);
    // One that is ignored stays ignored, as with nohup.
    for (int i = 0; i < 3; i++)
        if (sigaction(all[i], NULL, &old) == 0 && old.sa_handler == SIG_DFL) sigaction(all[i], &act, NULL);
}
