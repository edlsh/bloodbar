"""Compares BloodBar with CodexBar on invented data: python3 -I tools/bench/run.py BLOODBAR.app CODEXBAR.app [ROUNDS]

Both get an empty environment, an empty home folder, no Keychain, the same six providers and the same local server.
CodexBar runs from a copy with another bundle ID, so its real settings stay untouched. Both show a menu bar icon meanwhile. Five rounds take about 35 minutes.
"""
import ctypes, json, os, plistlib, shutil, statistics, subprocess, sys, tempfile, time, urllib.request

here = os.path.dirname(os.path.abspath(__file__))
work = tempfile.mkdtemp(prefix="bloodbar-bench-", dir="/private/tmp")
rounds = int(sys.argv[3]) if len(sys.argv) > 3 else 5
MINUTES = 5.25  # Long enough for one refresh.
SIX = ["litellm", "sub2api", "llmproxy", "aixy", "bifrost", "llmman"]
DELAY = 200

def bytes_in(app): return sum(os.lstat(os.path.join(d, f)).st_size for d, _, files in os.walk(app) for f in files)
def copy(app, name, bundle=None):
    to = f"{work}/{name}.app"
    subprocess.run(["cp", "-Rc", app, to], check=True)
    if bundle:
        path = f"{to}/Contents/Info.plist"
        with open(path, "rb") as f: info = plistlib.load(f)
        info["CFBundleIdentifier"] = bundle
        with open(path, "wb") as f: plistlib.dump(info, f)
        subprocess.run(["codesign", "-f", "-s", "-", "--deep", to], check=True, capture_output=True)
    return to
def thin(app):
    """The size without code for Intel Macs, which BloodBar doesn't support."""
    to = copy(app, "thin")
    for d, _, files in os.walk(to):
        for f in files:
            p = os.path.join(d, f)
            if os.path.islink(p): continue
            archs = subprocess.run(["lipo", "-archs", p], capture_output=True, text=True).stdout.split()
            if len(archs) > 1 and "arm64" in archs: subprocess.run(["lipo", "-thin", "arm64", p, "-output", p], check=True)
    size = bytes_in(to)
    shutil.rmtree(to)
    return size

def clean(home, port):
    os.makedirs(home, exist_ok=True)
    b = f"http://127.0.0.1:{port}"
    env = {"HOME": home, "CFFIXED_USER_HOME": home, "PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "TMPDIR": work, "LANG": "en_US.UTF-8", "TZ": "America/New_York",
           "BLOODBAR_HOME": f"{home}/bloodbar", "CODEXBAR_CONFIG": f"{home}/codexbar.json", "CODEXBAR_DISABLE_KEYCHAIN_ACCESS": "1",
           "LITELLM_BASE_URL": f"{b}/litellm", "SUB2API_BASE_URL": f"{b}/sub2api", "LLM_PROXY_BASE_URL": f"{b}/llmproxy",
           "AIXY_BASE_URL": f"{b}/aixy", "BIFROST_BASE_URL": f"{b}/bifrost", "LLMMAN_HOST": f"{b}/llmman"}
    for k in ["LITELLM", "SUB2API", "LLM_PROXY", "AIXY", "BIFROST", "LLMMAN"]: env[f"{k}_API_KEY"] = "k-test"
    os.makedirs(env["BLOODBAR_HOME"], exist_ok=True)
    with open(f"{home}/bloodbar/config.json", "w") as f: json.dump({"providers": SIX, "adaptive": False, "refreshSeconds": 300}, f)
    os.chmod(f"{home}/bloodbar/config.json", 0o600)
    on = [{"id": i, "enabled": True} for i in SIX] + [{"id": i, "enabled": False} for i in ["codex", "claude"]]
    with open(f"{home}/codexbar.json", "w") as f: json.dump({"version": 1, "providers": on}, f)
    os.chmod(f"{home}/codexbar.json", 0o600)
    return env
def serve(port, delay):
    p = subprocess.Popen([shutil.which("bun") or os.path.expanduser("~/.bun/bin/bun"), f"{here}/serve.mjs", str(port), str(delay)], stdout=subprocess.PIPE, text=True)
    assert p.stdout.readline().strip() == "ready"
    return p
def times(port): return json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/times"))

def once(args, env):
    out = open(f"{work}/out", "w+b")
    start = time.perf_counter()
    p = subprocess.Popen(args, env=env, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.DEVNULL, cwd=work)
    _, status, used = os.wait4(p.pid, 0)
    took = time.perf_counter() - start
    p.returncode = status
    out.seek(0)
    return took, used.ru_maxrss / 1048576, out.read()
def middle(rows): return {"ms": round(statistics.median(r[0] for r in rows) * 1000, 1), "MB": round(statistics.median(r[1] for r in rows), 1)}

class Usage(ctypes.Structure):
    names = "user system idle_wakeups interrupts pageins wired resident footprint start exit child_user child_system child_idle child_interrupts child_pageins child_elapsed read written".split()
    _fields_ = [("uuid", ctypes.c_uint8 * 16)] + [(n, ctypes.c_uint64) for n in names]
libc = ctypes.CDLL(None)
class Base(ctypes.Structure): _fields_ = [("numer", ctypes.c_uint32), ("denom", ctypes.c_uint32)]
base = Base(); libc.mach_timebase_info(ctypes.byref(base))
def usage(pid):
    u = Usage()
    return u if libc.proc_pid_rusage(pid, 2, ctypes.byref(u)) == 0 else None
def family(pid):
    kids = {}
    for line in subprocess.run(["ps", "-axo", "pid=,ppid="], capture_output=True, text=True).stdout.splitlines():
        a, b = map(int, line.split()); kids.setdefault(b, []).append(a)
    all, todo = [], [pid]
    while todo: p = todo.pop(); all.append(p); todo += kids.get(p, [])
    return all
def spent(pid):
    u = usage(pid)
    return (u.user + u.system + u.child_user + u.child_system) * base.numer / base.denom / 1e9

bb, cb = sys.argv[1].rstrip("/"), sys.argv[2].rstrip("/")
def says(*args): return subprocess.run(args, capture_output=True, text=True, check=True).stdout.strip()
def version(app):
    with open(f"{app}/Contents/Info.plist", "rb") as f: return plistlib.load(f)["CFBundleShortVersionString"]
result = {"date": time.strftime("%Y-%m-%d"), "machine": f"{says('sysctl', '-n', 'machdep.cpu.brand_string')}, {int(says('sysctl', '-n', 'hw.memsize')) >> 30} GB, macOS {says('sw_vers', '-productVersion')}",
          "versions": {"BloodBar": version(bb), "CodexBar": version(cb)}}
result["installed bytes"] = {"BloodBar": bytes_in(bb), "CodexBar": bytes_in(cb), "CodexBar without Intel code": thin(cb)}
blood = f"{copy(bb, 'BloodBar')}/Contents/MacOS/BloodBar"
other = copy(cb, "CodexBar", "sh.edl.bench.codexbar")
# macOS keeps preferences per bundle ID, not per home folder.
def forget(): subprocess.run(["defaults", "delete", "sh.edl.bench.codexbar"], capture_output=True)
forget()
cli = f"{other}/Contents/Helpers/CodexBarCLI"
ask = {"BloodBar": [blood, "usage", "--provider", "litellm", "--json"], "CodexBar": [cli, "usage", "--provider", "litellm", "--json-only"]}

servers = [serve(18555, 0)]
try:
    env = clean(f"{work}/one", 18555)
    result["one provider, command line"] = {}
    for name, args in ask.items():
        rows = [once(args, env) for _ in range(21)][1:]
        assert all(b"24.69" in r[2] for r in rows), name
        result["one provider, command line"][name] = middle(rows)

    env = clean(f"{work}/logs", 18555)
    subprocess.run([sys.executable, "-I", f"{here}/logs.py", env["HOME"]], check=True)
    result["log bytes"] = bytes_in(env["HOME"])
    for p in ["codex", "claude"]:
        cost = {"BloodBar": [blood, "cost", "--provider", p, "--json"], "CodexBar": [cli, "cost", "--provider", p, "--json-only", "--days", "30", "--provider-native-only"]}
        first, again, totals = {}, {}, {}
        for name, args in cost.items():
            once(args, env)  # Prices are downloaded once and kept.
            cold, warm = [], []
            for _ in range(5):
                for d in ["Library/Application Support/CodexBar/cost-usage", "Library/Caches/CodexBar/cost-usage"]: shutil.rmtree(f"{env['HOME']}/{d}", ignore_errors=True)
                for f in ["costs-codex.bin", "costs-claude.bin", "costs2-codex.bin", "costs2-claude.bin"]:
                    if os.path.exists(f"{env['BLOODBAR_HOME']}/{f}"): os.remove(f"{env['BLOODBAR_HOME']}/{f}")
                cold.append(once(args, env)); warm.append(once(args, env))
            first[name], again[name] = middle(cold), middle(warm)
            said = json.loads(cold[-1][2])
            said = said[0] if isinstance(said, list) else said
            totals[name] = round(sum(e["cost"] for e in said["costs"]["entries"]) if name == "BloodBar" else sum(d["totalCost"] for d in said["daily"]), 4)
        assert totals["BloodBar"] == totals["CodexBar"], totals
        result[f"{p} logs, first time"], result[f"{p} logs, again"], result[f"{p} total USD"] = first, again, totals["BloodBar"]

    if rounds > 0:
        apps = {"BloodBar": ([blood, "menu"], 18556), "CodexBar": ([f"{other}/Contents/MacOS/CodexBar", "-refreshFrequency", "fiveMinutes", "-SUEnableAutomaticChecks", "NO", "-SUAutomaticallyUpdate", "NO"], 18557)}
        homes, seen = {}, {}
        for name, (args, port) in apps.items():
            servers.append(serve(port, DELAY))
            homes[name], seen[name] = clean(f"{work}/app-{name}", port), []
        def start(): return {name: subprocess.Popen(args, env=homes[name], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, cwd=work) for name, (args, _) in apps.items()}
        def stop(live):
            for p in live.values(): p.terminate()
            for p in live.values():
                try: p.wait(10)
                except subprocess.TimeoutExpired: p.kill(); p.wait()
        # The very first launch sets things up and asks twice, which no later one does.
        live = start(); time.sleep(40); stop(live)
        for _ in range(rounds):
            for _, port in apps.values(): times(port)
            live = start()
            try:
                time.sleep(45)
                said = {name: times(port) for name, (_, port) in apps.items()}
                before = {name: spent(p.pid) for name, p in live.items()}
                memory = {name: [] for name in apps}
                end = time.time() + MINUTES * 60
                while time.time() < end:
                    for name, p in live.items():
                        assert p.poll() is None, f"{name} ended"
                        memory[name].append(sum(u.footprint for u in map(usage, family(p.pid)) if u) / 1048576)
                    time.sleep(0.5)
                for name, (_, port) in apps.items():
                    t = said[name]
                    seen[name].append({"memory at rest MB": round(statistics.median(memory[name]), 1), "highest memory MB": round(max(memory[name]), 1),
                        "CPU seconds": round(spent(live[name].pid) - before[name], 2), "first refresh ms": max(x[1] for x in t) - min(x[0] for x in t),
                        "requests": len(t), "providers": len({x[2] for x in t}), "later requests": len(times(port))})
            finally: stop(live)
        result["minutes per round"] = MINUTES
        result["app"] = {name: {"median": {k: round(statistics.median(r[k] for r in rows), 2) for k in rows[0]}, "rounds": rows} for name, rows in seen.items()}
finally:
    for s in servers: s.terminate()
    forget()
    shutil.rmtree(work, ignore_errors=True)
print(json.dumps(result, indent=2))
