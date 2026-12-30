// Ends the programs that a copy of BloodBar had started, when the copy itself is stopped. They are in process groups of their own, so
// a signal to the copy does not reach them. What counts is descent and start time, never a name: the user may run the same program.
#define _GNU_SOURCE
#include <errno.h>
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#ifdef __APPLE__
#include <crt_externs.h>
#include <libproc.h>
#include <sys/proc.h>
#else
#include <dirent.h>
#include <fcntl.h>
#include <stdio.h>
#endif

enum { MOST_LISTED = 16384, MOST_MINE = 512, STEP_MS = 100, AFTER_TERM_MS = 2000 };
struct member {
    pid_t pid, parent, group;
    bool halted;
    int64_t started;
};
// Too large for the stack of a thread, and made before the fork, because nothing may be allocated after it.
struct family {
    int n;
    struct member mine[MOST_MINE], all[MOST_LISTED];
    pid_t pids[MOST_LISTED];
};

#ifdef __APPLE__
static bool look(pid_t pid, struct member *out) {
    struct proc_bsdinfo p;
    if (proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &p, sizeof p) != sizeof p || p.pbi_uid != geteuid() || p.pbi_status == SZOMB) return false;
    *out = (struct member){pid, (pid_t)p.pbi_ppid, (pid_t)p.pbi_pgid, p.pbi_status == SSTOP, (int64_t)p.pbi_start_tvsec * 1000000 + (int64_t)p.pbi_start_tvusec};
    return true;
}

static int everyone(struct family *f) {
    int bytes = proc_listpids(PROC_UID_ONLY, geteuid(), f->pids, sizeof f->pids), n = 0;
    for (int i = 0; i < bytes / (int)sizeof *f->pids; i++)
        if (f->pids[i] > 1 && look(f->pids[i], &f->all[n])) n++;
    return n;
}
#else
static bool look(pid_t pid, struct member *out) {
    char path[32], buf[2048];
    struct stat st;
    snprintf(path, sizeof path, "/proc/%d/stat", pid);
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return false;
    ssize_t n = fstat(fd, &st) == 0 && st.st_uid == geteuid() ? read(fd, buf, sizeof buf - 1) : -1;
    close(fd);
    if (n <= 0) return false;
    buf[n] = 0;
    // The name before it can hold anything, also brackets.
    char *s = strrchr(buf, ')');
    if (!s || s[1] != ' ' || !s[2] || s[2] == 'Z' || s[2] == 'X') return false;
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
    *out = (struct member){pid, (pid_t)field[0], (pid_t)field[1], state == 'T', field[18]};
    return true;
}

static int everyone(struct family *f) {
    DIR *proc = opendir("/proc");
    if (!proc) return 0;
    int n = 0;
    struct dirent *d;
    while (n < MOST_LISTED && (d = readdir(proc))) {
        char *end;
        long pid = strtol(d->d_name, &end, 10);
        if (!*end && pid > 1 && look((pid_t)pid, &f->all[n])) n++;
    }
    closedir(proc);
    return n;
}
#endif

static bool same(const struct member *a, const struct member *b) { return a->pid == b->pid && a->started == b->started; }

static bool among(const struct member *list, int n, const struct member *x) {
    for (int i = 0; i < n; i++)
        if (same(&list[i], x)) return true;
    return false;
}

// Whether one of mine leads this group, and one of mine that still runs is in it. Until then its number cannot belong to another group.
static bool my_group(const struct member *mine, int n, const struct member *all, int count, pid_t group) {
    bool led = false, kept = false;
    for (int i = 0; i < n; i++) {
        led = led || mine[i].pid == group;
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
            if (all[i].pid == getpid() || among(f->mine, f->n, &all[i])) continue;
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
        if (!look(mine[i].pid, &now) || !same(&now, &mine[i])) continue;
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

static void see_off(struct family *f, uint32_t patience_ms) {
    const int signals[] = {0, SIGTERM, SIGKILL};
    for (int step = 0; step < 3; step++) {
        grow(f);
        if (!tell(f->mine, f->n, signals[step])) return;
        int64_t left = step == 0 ? patience_ms : AFTER_TERM_MS;
        for (; left > 0; left -= STEP_MS) {
            nap(left < STEP_MS ? (int)left : STEP_MS);
            grow(f);
            if (!tell(f->mine, f->n, step == 2 ? SIGKILL : 0)) return;
        }
    }
}

// Halts these copies, which must be children of this process, and sees to it that everything they started ends: by itself within the
// given time, or else when asked, or else by force. Returns at once with the number of programs. The caller then stops the copies.
int32_t bb_end_family(const uint32_t *copies, uint64_t count, uint32_t patience_ms) {
    struct family *f = calloc(1, sizeof *f);
    if (!f) return 0;
    struct member *mine = f->mine;
    for (uint64_t i = 0; i < count && f->n < MOST_MINE / 2; i++) {
        struct member x;
        if (copies[i] > 1 && look((pid_t)copies[i], &x) && x.parent == getpid() && kill(x.pid, SIGSTOP) == 0) mine[f->n++] = x;
    }
    int halted = f->n;
    // A copy that is just starting a program halts only after that.
    for (int i = 0; i < halted; i++)
        for (int turn = 0; turn < 40; turn++) {
            struct member x;
            if (!look(mine[i].pid, &x) || x.halted) break;
            nap(5);
        }
    grow(f);
    int programs = f->n - halted;
    if (!programs) { free(f); return 0; }

    // The waiting is done by a process of its own, so that nobody waits for it. After a fork of a program with threads it may only make
    // simple system calls, so it never returns from here.
    long most = sysconf(_SC_OPEN_MAX);
    if (most <= 0 || most > 65536) most = 65536;
    pid_t first = fork();
    if (first == 0) {
        pid_t second = fork();
        if (second < 0) tell(mine + halted, programs, SIGTERM);
        if (second != 0) _exit(0);
        setsid();
        change_command();
        // Whoever reads the caller's output waits until nobody holds it any more, and a server's port must be free again.
        for (int fd = 0; fd < most; fd++) close(fd);
        if (chdir("/") != 0) _exit(0);
        see_off(f, patience_ms);
        _exit(0);
    }
    if (first < 0) tell(mine + halted, programs, SIGTERM);
    else while (waitpid(first, NULL, 0) < 0 && errno == EINTR) {}
    free(f);
    return programs;
}
