// Cross-platform, same-user process metadata. No shell, transcripts or environments.
// Output records are pid, parent-app candidate PIDs, start second, agent name, cwd, where it runs ("cli",
// "desktopApp" or "ide"), 1 for the program behind a node shim, and the Codex logs that it has open.
// The name "codex-server" is a Codex that runs the sessions of an app, an editor or a terminal.
// Do not return command lines (prompts and credentials can be command arguments).
#include <limits.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#ifdef __APPLE__
#include <libproc.h>
#include <sys/sysctl.h>
#else
#include <dirent.h>
#endif

bool bb_owner_file(const char *path) {
    struct stat st;
    return !lstat(path, &st) && S_ISREG(st.st_mode) && st.st_uid == geteuid()
        && !(st.st_mode & (S_IWGRP | S_IWOTH)) && st.st_nlink == 1;
}

struct info {
    pid_t pid, parent;
    long long started;
    char name[64], dir[PATH_MAX];
};

#ifdef __APPLE__
static bool inspect(pid_t pid, struct info *out) {
    struct proc_bsdinfo p;
    if (proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &p, sizeof p) != sizeof p ||
        p.pbi_uid != geteuid() || p.pbi_status == SZOMB) return false;
    out->pid = pid;
    out->parent = p.pbi_ppid;
    out->started = p.pbi_start_tvsec;
    strlcpy(out->name, *p.pbi_name ? p.pbi_name : p.pbi_comm, sizeof out->name);
    return true;
}

static void directory(struct info *p) {
    struct proc_vnodepathinfo v;
    if (proc_pidinfo(p->pid, PROC_PIDVNODEPATHINFO, 0, &v, sizeof v) == sizeof v)
        strlcpy(p->dir, v.pvi_cdir.vip_path, sizeof p->dir);
}

static void program(pid_t pid, char *out, size_t size) {
    if (proc_pidpath(pid, out, (uint32_t)size) <= 0) *out = 0;
}

static size_t add_log(const char *path, char *out, size_t used, size_t cap);
static void open_logs(pid_t pid, char *out, size_t cap) {
    int size = proc_pidinfo(pid, PROC_PIDLISTFDS, 0, NULL, 0);
    if (size <= 0 || size > 1024*1024) return;
    struct proc_fdinfo *all = malloc((size_t)size);
    if (!all) return;
    size = proc_pidinfo(pid, PROC_PIDLISTFDS, 0, all, size);
    size_t used = 0;
    for (int i = 0; i < size / (int)sizeof *all; i++) {
        struct vnode_fdinfowithpath v;
        if (all[i].proc_fdtype == PROX_FDTYPE_VNODE &&
            proc_pidfdinfo(pid, all[i].proc_fd, PROC_PIDFDVNODEPATHINFO, &v, sizeof v) == sizeof v)
            used = add_log(v.pvip.vip_path, out, used, cap);
    }
    free(all);
}

// Skip the executable and return only arguments, never the environment. Constrain argc
// explicitly: unlike /proc/cmdline the kernel buffer can include an environment.
static char *first_args(pid_t pid, char *buffer, size_t size, char **end) {
    int mib[] = {CTL_KERN, KERN_PROCARGS2, pid}, n;
    if (sysctl(mib, 3, buffer, &size, NULL, 0) != 0 || size <= sizeof n) return NULL;
    memcpy(&n, buffer, sizeof n);
    if (n < 1) return NULL;
    char *s = memchr(buffer + sizeof n, 0, size - sizeof n);
    if (!s) return NULL;
    *end = buffer + size;
    while (s < *end && !*s) s++;
    char *start = s;
    for (int i = 0; i < n; i++) {
        char *zero = memchr(s, 0, *end - s);
        if (!zero) return NULL;
        s = zero + 1;
    }
    *end = s;
    return start;
}
#else
static bool inspect(pid_t pid, struct info *out) {
    char path[64], buf[4096], state;
    struct stat st;
    snprintf(path, sizeof path, "/proc/%d/stat", pid);
    if (stat(path, &st) != 0 || st.st_uid != geteuid()) return false;
    FILE *f = fopen(path, "r");
    if (!f) return false;
    char *s = fgets(buf, sizeof buf, f);
    fclose(f);
    if (!s || strlen(s) >= 2048) return false;
    char *name = strchr(s, '('), *close = strrchr(s, ')');
    if (!name || !close || close <= name || sscanf(close + 1, " %c %d", &state, &out->parent) != 2 || state == 'Z') return false;
    size_t length = (size_t)(close - name - 1);
    if (length >= sizeof out->name) return false;
    memcpy(out->name, name + 1, length);
    out->name[length] = 0;
    out->pid = pid;
    // Field 22 is in clock ticks since boot. /proc/stat btime is stable across scans.
    s = close + 2;
    for (int field = 3; field < 22; field++) {
        s = strchr(s, ' ');
        if (!s) return false;
        s++;
    }
    static long long boot;
    if (!boot) {
        f = fopen("/proc/stat", "r");
        if (!f) return false;
        while (fgets(buf + 2048, 2048, f))
            if (sscanf(buf + 2048, "btime %lld", &boot) == 1) break;
        fclose(f);
    }
    out->started = boot + strtoll(s, NULL, 10) / sysconf(_SC_CLK_TCK);
    return boot > 0;
}

static void directory(struct info *p) {
    char path[64];
    snprintf(path, sizeof path, "/proc/%d/cwd", p->pid);
    ssize_t n = readlink(path, p->dir, sizeof p->dir - 1);
    if (n > 0) p->dir[n] = 0;
}

static void program(pid_t pid, char *out, size_t size) {
    char path[64];
    snprintf(path, sizeof path, "/proc/%d/exe", pid);
    ssize_t n = readlink(path, out, size - 1);
    out[n > 0 ? n : 0] = 0;
}

static size_t add_log(const char *path, char *out, size_t used, size_t cap);
static void open_logs(pid_t pid, char *out, size_t cap) {
    char path[320], file[PATH_MAX];
    snprintf(path, sizeof path, "/proc/%d/fd", pid);
    DIR *all = opendir(path);
    if (!all) return;
    size_t used = 0;
    struct dirent *d;
    while ((d = readdir(all))) {
        snprintf(path, sizeof path, "/proc/%d/fd/%s", pid, d->d_name);
        ssize_t n = readlink(path, file, sizeof file - 1);
        if (n <= 0) continue;
        file[n] = 0;
        used = add_log(file, out, used, cap);
    }
    closedir(all);
}

static char *first_args(pid_t pid, char *buffer, size_t size, char **end) {
    char path[64];
    snprintf(path, sizeof path, "/proc/%d/cmdline", pid);
    FILE *f = fopen(path, "r");
    if (!f) return NULL;
    size_t n = fread(buffer, 1, size - 1, f);
    fclose(f);
    if (!n || buffer[n - 1]) return NULL;
    *end = buffer + n;
    return buffer;
}
#endif

// Codex keeps the log of each session it runs open. Each one goes behind a tab.
static size_t add_log(const char *path, char *out, size_t used, size_t cap) {
    const char *base = strrchr(path, '/');
    size_t n = strlen(path);
    if (*path != '/' || strncmp(base + 1, "rollout-", 8) || strcmp(path + n - 6, ".jsonl") || used + n + 2 > cap) return used;
    for (const char *s = path; *s; s++) if ((unsigned char)*s < 32 || *s == 127) return used;
    out[used] = '\t';
    memcpy(out + used + 1, path, n + 1);
    return used + n + 1;
}

// Claude's desktop app and the editors' extensions bring a Claude Code of their own.
static const char *place(const char *path) {
    if (strstr(path, "/Application Support/Claude/")) return "desktopApp";
    if (strstr(path, "/extensions/anthropic.claude-code-")) return "ide";
    return "cli";
}

static const char *agent(const char *path) {
    const char *base = strrchr(path, '/');
    base = base ? base + 1 : path;
    if (!strcmp(base, "codex") || !strcmp(base, "codex.js") || (!strncmp(base, "codex-", 6) &&
        (strstr(base, "apple-darwin") || strstr(base, "linux-")))) return "codex";
    if (!strcmp(base, "claude") || !strcmp(base, "claude.js") || strstr(path, "/@anthropic-ai/claude-code/cli.js")) return "claude";
    if (!strcmp(base, "pi") || strstr(path, "/pi-coding-agent/dist/cli.js")) return "pi";
    if (!strcmp(base, "omp") || strstr(path, "/oh-my-pi/") || strstr(path, "/@oh-my-pi/coding-agent/")) return "omp";
    return NULL;
}

static const char *provider(struct info *p) {
    const char *name = agent(p->name);
    if (!name && strcmp(p->name,"node") && strcmp(p->name,"bun") && strcmp(p->name,"bunx")) return NULL;
    char buf[65536], *end;
    char *s = first_args(p->pid, buf, sizeof buf, &end);
    if (!s) return name;
    char *second = s + strlen(s) + 1;
    if (!name) name = agent(s);
    if (!name && second < end && *second != '-') {
        name = agent(second);
        second += strlen(second) + 1;
    }
    // Ignore helper subcommands, including after Codex options and a Node entry point.
    if (name && !strcmp(name, "codex")) {
        for (char *arg = second; arg < end; arg += strlen(arg) + 1) {
            if (!strcmp(arg, "app-server")) return "codex-server";
            if (!strcmp(arg, "mcp-server")) return NULL;
            if (*arg != '-' || !strcmp(arg, "--")) break;
            if (!strcmp(arg, "-s") || !strcmp(arg, "--sandbox") || !strcmp(arg, "-a") ||
                !strcmp(arg, "--ask-for-approval") || !strcmp(arg, "-c") || !strcmp(arg, "--config") ||
                !strcmp(arg, "-C") || !strcmp(arg, "--cd") || !strcmp(arg, "--profile") ||
                !strcmp(arg, "-p") || !strcmp(arg, "-m") || !strcmp(arg, "--model")) {
                arg += strlen(arg) + 1;
                if (arg >= end) break;
            }
        }
    }
    return name;
}

static size_t emit(pid_t pid, char *out, size_t cap) {
    struct info p = {0};
    if (!inspect(pid, &p)) return 0;
    const char *name = provider(&p);
    if (!name) return 0;
    directory(&p);
    for (char *s = p.dir; *s; s++) if ((unsigned char)*s < 32 || *s == 127) *s = '?';
    char parents[256] = "", path[PATH_MAX], logs[32768] = "";
    bool shimmed = false;
    size_t at = 0;
    pid_t parent = p.parent;
    for (int i = 0; i < 16 && parent > 1; i++) {
        struct info ancestor = {0};
        if (!inspect(parent, &ancestor)) break;
        // A node shim launched this native binary of the same provider. They are one agent.
        if (i == 0 && (!strcmp(ancestor.name, "node") || !strcmp(ancestor.name, "bun"))) {
            const char *outer = provider(&ancestor);
            shimmed = outer && !strcmp(outer, name);
        }
        at += snprintf(parents + at, sizeof parents - at, "%d,", parent);
        parent = ancestor.parent;
    }
    program(pid, path, sizeof path);
    if (!strncmp(name, "codex", 5)) open_logs(pid, logs, sizeof logs);
    int n = snprintf(out, cap, "%d\t%s\t%lld\t%s\t%s\t%s\t%d%s\n", pid, parents, p.started, name, p.dir, place(path), shimmed, logs);
    return n > 0 && (size_t)n < cap ? (size_t)n : 0;
}

int64_t bb_live_sessions(char *out, uint64_t cap) {
    size_t used = 0;
#ifdef __APPLE__
    int count = proc_listpids(PROC_UID_ONLY, geteuid(), NULL, 0);
    if (count <= 0 || count > 16*1024*1024) return -1;
    pid_t *pids = calloc(1, (size_t)count + 4096);
    if (!pids) return -1;
    int n = proc_listpids(PROC_UID_ONLY, geteuid(), pids, count + 4096);
    // It answers 0 when it fails. This process itself is always in the list.
    if (n <= 0) { free(pids); return -1; }
    for (int i = 0; i < n / (int)sizeof(pid_t); i++)
        if (pids[i] > 1) used += emit(pids[i], out + used, cap - used);
    free(pids);
#else
    DIR *proc = opendir("/proc");
    if (!proc) return -1;
    struct dirent *d;
    while ((d = readdir(proc))) {
        char *end;
        long pid = strtol(d->d_name, &end, 10);
        if (!*end && pid > 1 && pid <= INT_MAX) used += emit((pid_t)pid, out + used, cap - used);
    }
    closedir(proc);
#endif
    return (int64_t)used;
}
