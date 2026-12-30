"""Offline tests through the installed CLI: no personal config, secrets or live requests."""
import fcntl
from hashlib import sha256
import json
import os
import pty
import pwd
import signal
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import termios
import time


def check(cli, home):
    marker = "must-not-be-inherited"
    env = {"HOME": str(home), "BLOODBAR_HOME": str(home), "UNRELATED": marker, "ANTHROPIC_API_KEY": marker,
           "PATH": "/usr/bin:/bin", "LANG": "de_DE.UTF-8", "BLOODBAR_DASHBOARD_TOKEN": marker}
    # The list also has the agents of whoever runs this. Their logs stay closed.
    guard = []
    if sys.platform == "darwin":
        real = Path(pwd.getpwuid(os.getuid()).pw_dir).resolve()
        folders = " ".join(f'(subpath "{real / name}")' for name in [".codex", ".claude", ".config/claude", ".pi", ".omp"])
        guard = ["/usr/bin/sandbox-exec", "-p", f"(version 1)(allow default)(deny file-read-data {folders})(deny process-exec* (literal \"/usr/bin/ssh\"))"]
    def run(*args, expected=0, data=None):
        result = subprocess.run([*guard, cli, *args], env=env, input=data, timeout=6, capture_output=True, text=True)
        if result.returncode != expected:
            raise AssertionError((args[0], result.returncode, result.stderr[:200]))
        return result.stdout

    # A process with an agent executable name but no transcript must still appear.
    # Never print the raw session list: the caller may have real running agents.
    agent = home / "omp"
    subprocess.run(["cc", "-x", "c", "-", "-o", str(agent)], check=True,
                   input=b"#include <unistd.h>\nint main(void){sleep(10);}")
    child = subprocess.Popen([str(agent), "10"], cwd=home, env=env)
    try:
        rows = json.loads(run("sessions", "--json-v2"))
        row, = [r for r in rows if r["pid"] == child.pid]
        assert row["provider"] == "pi" and row["dialect"] == "omp"
        assert Path(row["cwd"]).resolve() == home.resolve()
        assert child.pid not in {r["pid"] for r in json.loads(run("sessions", "--json"))}
    finally:
        child.kill()
        child.wait()
    run("sessions", "focus", row["id"], expected=1)
    helper = home / "codex"
    agent.rename(helper)
    def rows_of(program, *args, **more):
        child = subprocess.Popen([str(program), *args], cwd=home, env=env, **more)
        try:
            return [r for r in json.loads(run("sessions", "--json")) if r["pid"] == child.pid]
        finally:
            child.kill()
            child.wait()
    server = ["-s", "read-only", "-a", "never", "app-server"]
    assert not rows_of(helper, *server), "counted refresh helper"

    # One Codex process runs the sessions of an app or an editor. Each log that it has open is one.
    logs = []
    for name, who in [("one", "Codex Desktop"), ("two", "codex_vscode")]:
        log = home / f"rollout-{name}.jsonl"
        log.write_text(json.dumps(dict(type="session_meta", payload=dict(
            id=name, session_id=name, cwd=f"/work/{name}", originator=who, source="vscode"))) + "\n")
        logs.append(os.open(log, os.O_RDONLY))
    try:
        found = {(r["projectName"], r["source"], r["state"]) for r in rows_of(helper, *server, pass_fds=logs)}
        assert found == {("one", "desktopApp", "active"), ("two", "ide", "active")}, found
        # A terminal's own log says when it last did something.
        os.utime(home / "rollout-one.jsonl", (time.time() - 600,) * 2)
        row, = rows_of(helper, pass_fds=logs[:1])
        assert row["state"] == "idle" and row["source"] == "cli" and row["lastActivityAt"]
    finally:
        for log in logs:
            os.close(log)
    # Claude's desktop app and an editor's extension bring their own Claude Code.
    for folder, source in [("Library/Application Support/Claude/claude-code/9.9.9", "desktopApp"),
                           (".vscode/extensions/anthropic.claude-code-9.9.9/resources", "ide"), ("bin", "cli")]:
        own = home / folder / "claude"
        own.parent.mkdir(parents=True)
        shutil.copy(helper, own)
        row, = rows_of(own)
        assert row["source"] == source, (row["source"], source)

    # Other computers, through a stand-in for ssh that is found before the real one.
    tools = home / "tools"
    tools.mkdir()
    asked = home / "asked"
    ssh = tools / "ssh"
    ssh.write_text(f"""#!/bin/sh
printf '%s\\n' "$@" >> '{asked}'
/usr/bin/env > '{asked}.env'
""" + """printf '%s\\n' '[{"id":"claude:7:1","provider":"claude","state":"idle","cwd":"/private/site","projectName":"site"}]'
""")
    ssh.chmod(0o700)
    config = home / "config.json"
    before = config.read_bytes() if config.exists() else None
    usual = env["PATH"]
    env.update(PATH=f"{tools}:{usual}")
    try:
        assert json.loads(run("sessions", "--remote", "--json")) == [] and not asked.exists(), "asked without a name"
        config.write_text(json.dumps(dict(agentHosts=["mini"])))
        text = run("sessions", "--remote", "--json")
        one, = json.loads(text)
        assert one["host"] == "mini" and one["agents"][0]["info"]["projectName"] == "site" and "/private/site" not in text
        words = asked.read_text().split("\n")
        assert "BatchMode=yes" in words and "StrictHostKeyChecking=yes" in words and words[words.index("--") + 1] == "mini"
        given = Path(f"{asked}.env").read_text()
        assert f"HOME={home}\n" in given and marker not in given, "ssh got more than it needs"
        # Stopped alone, bloodbar ends ssh and what ssh started. Neither has a terminal to ask on, although bloodbar has one here.
        # GitHub's computers have none, so this makes its own. A terminal ends with its first program, so each gets a new one.
        ends = []
        def in_terminal(*args):
            outer, inner = pty.openpty()
            ends.extend([outer, inner])
            return subprocess.Popen([*guard, *args], env=env, stdin=inner, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                    start_new_session=True, preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0))
        assert in_terminal("/bin/sh", "-c", ": > /dev/tty").wait(timeout=10) == 0, "this check has no terminal"
        pids = home / "pids"
        ssh.write_text(f"""#!/bin/sh
trap '' HUP
if (: > /dev/tty) 2>/dev/null; then echo terminal > '{pids}'; exit 1; fi
/bin/sleep 60 &
echo $$ $! > '{pids}.new'
mv '{pids}.new' '{pids}'
wait
""")
        def runs(pid):
            state = subprocess.run(["ps", "-o", "stat=", "-p", pid], capture_output=True, text=True).stdout.strip()
            return bool(state) and not state.startswith("Z")
        for sig in [signal.SIGTERM, signal.SIGINT]:
            asking = in_terminal(cli, "sessions", "--remote")
            started = []
            try:
                until = time.monotonic() + 20
                while not pids.exists() and time.monotonic() < until:
                    time.sleep(.02)
                started = pids.read_text().split()
                assert started != ["terminal"], "ssh can ask on the user's terminal"
                assert len(started) == 2 and all(map(runs, started)), started
                asking.send_signal(sig)
                assert asking.wait(timeout=10) == 130
                until = time.monotonic() + 10
                while any(map(runs, started)) and time.monotonic() < until:
                    time.sleep(.02)
                assert not any(map(runs, started)), f"{sig.name} left ssh or its helper running"
            finally:
                if asking.poll() is None:
                    asking.kill()
                    asking.wait()
                for pid in started:
                    if pid.isdigit() and runs(pid):
                        os.kill(int(pid), signal.SIGKILL)
                pids.unlink(missing_ok=True)
        for end in ends:
            os.close(end)
    finally:
        env.update(PATH=usual)
        config.unlink(missing_ok=True)
        if before is not None:
            config.write_bytes(before)

    script = home / "record"
    dest = home / "event"
    script.write_text("""#!/bin/sh
set -eu
test -z "${UNRELATED-}${BLOODBAR_DASHBOARD_TOKEN-}${ANTHROPIC_API_KEY-}${BLOODBAR_HOME-}"
test "$PATH" = /usr/bin:/bin && test "$LANG" = de_DE.UTF-8 && test "$HOME" -ef "$(dirname "$0")"
test "$2" = "two words"
test "$3" = ""
test "$BLOODBAR_PROVIDER" = claude
test "$CODEXBAR_EVENT" = "$BLOODBAR_EVENT"
cat > "$1"
""")
    script.chmod(0o700)
    rule = dict(id="check", executable=str(script), arguments=[str(dest), "two words", ""],
                event="usage_updated", provider="claude", enabled=True)
    config = home / "hooks.json"
    config.write_text(json.dumps(dict(events=[rule])))
    args = ["hooks", "test", "usage_updated", "--provider", "claude", "--json"]
    run(*args, expected=1)
    assert not dest.exists()
    run("hooks", "enable")
    assert json.loads(run(*args))[0]["success"]
    assert json.loads(dest.read_text())["usagePercent"] == .95
    dest.unlink()

    # The last look before a program starts. An event that was meant for rules approved earlier must not start anything.
    def deliver(digest, expected):
        event = dict(name="usage_updated", provider="claude", at=1798468215000)
        run("hooks", "deliver", data=json.dumps(dict(id="check", digest=digest, event=event)), expected=expected)
    before = sha256(config.read_bytes()).hexdigest()
    deliver(before, 0)
    assert dest.exists()
    dest.unlink()
    config.write_text(json.dumps(dict(events=[rule]), indent=1))
    run("hooks", "enable")
    deliver(before, 1)
    assert not dest.exists(), "an event for the rules before started a program"
    deliver(sha256(config.read_bytes()).hexdigest(), 0)
    dest.unlink()
    run("hooks", "watch", "--interval", "1", expected=64)
    run("source", "--provider", "claude", "--set", "statusline")
    run("claude-statusline", data='{"rate_limits":{"five_hour":{"used_percentage":20}}}')
    watcher = subprocess.Popen([cli, "hooks", "watch", "--provider", "claude", "--json"],
                               env=env, stdout=subprocess.PIPE, start_new_session=True)
    try:
        import select
        ready, _, _ = select.select([watcher.stdout], [], [], 10)
        assert ready and json.loads(watcher.stdout.readline())["success"]
        assert json.loads(dest.read_text())["usagePercent"] == .2
    finally:
        watcher.terminate()
        watcher.wait(timeout=3)
    dest.unlink()
    config.write_text(json.dumps(dict(events=[rule]), indent=2))
    run(*args, expected=1)
    assert not dest.exists(), "modifying a rule must revoke approval"
    config.chmod(0o666)
    run("hooks", "enable", expected=1)
    config.chmod(0o600)
    rule.update(executable="/bin/sleep", arguments=["10"], timeoutSeconds=.2)
    config.write_text(json.dumps(dict(events=[rule])))
    run("hooks", "enable")
    start = time.monotonic()
    late = json.loads(run(*args, expected=1))[0]
    assert not late["success"] and "within 0.2 seconds" in late["reason"]
    assert time.monotonic() - start < 4
    rule.update(executable=str(home / "gone"))
    config.write_text(json.dumps(dict(events=[rule])))
    run("hooks", "enable")
    assert "no file at this path" in run(*[a for a in args if a != "--json"], expected=1)
    # Simulate AppKit pausing the process that submitted a hook. Even with
    # its caller suspended, the supervisor must enforce the rule's timeout.
    waiting = home / "started"
    overran = home / "overran"
    script.write_text('#!/bin/sh\ntouch "$1"\nsleep 1\ntouch "$2"\n')
    rule.update(executable=str(script), arguments=[str(waiting), str(overran)], timeoutSeconds=.4)
    config.write_text(json.dumps(dict(events=[rule])))
    run("hooks", "enable")
    driver = subprocess.Popen([cli, *args], env=env, stdout=subprocess.PIPE)
    try:
        until = time.monotonic() + 4
        while not waiting.exists() and time.monotonic() < until:
            time.sleep(.01)
        assert waiting.exists()
        driver.send_signal(signal.SIGSTOP)
        time.sleep(1.25)
    finally:
        driver.send_signal(signal.SIGCONT)
        driver.wait(timeout=4)
    assert driver.returncode == 1 and not overran.exists(), "deadline depended on the caller's event loop"
    # Switching off wins, even while somebody else holds the settings. Nobody can switch on meanwhile.
    with open(home / ".config.json.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        run("hooks", "enable", expected=1)
        assert (home / "hooks.enabled").exists()
        run("hooks", "disable")
        assert not (home / "hooks.enabled").exists()
    assert not json.loads(run("hooks", "list", "--json"))["enabled"]


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="bloodbar test ") as folder:
        check(str(Path(sys.argv[1]).resolve()), Path(folder))
    print("Local session discovery, hook approval, delivery, isolation and timeout passed.")
