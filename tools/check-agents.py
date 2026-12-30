"""Offline tests through the installed CLI: no personal config, secrets or live requests."""
import json
import os
import signal
from pathlib import Path
import subprocess
import sys
import tempfile
import time


def check(cli, home):
    marker = "must-not-be-inherited"
    env = {"HOME": str(home), "BLOODBAR_HOME": str(home), "UNRELATED": marker, "ANTHROPIC_API_KEY": marker,
           "PATH": "/usr/bin:/bin", "LANG": "de_DE.UTF-8", "BLOODBAR_DASHBOARD_TOKEN": marker}
    def run(*args, expected=0, data=None):
        result = subprocess.run([cli, *args], env=env, input=data, timeout=6, capture_output=True, text=True)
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
    child = subprocess.Popen([str(helper), "-s", "read-only", "-a", "never", "app-server"], cwd=home, env=env)
    try:
        assert not any(r["pid"] == child.pid for r in json.loads(run("sessions", "--json"))), "counted refresh helper"
    finally:
        child.kill()
        child.wait()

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
    assert not json.loads(run(*args, expected=1))[0]["success"]
    assert time.monotonic() - start < 4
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
    run("hooks", "disable")
    assert not json.loads(run("hooks", "list", "--json"))["enabled"]


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="bloodbar test ") as folder:
        check(str(Path(sys.argv[1]).resolve()), Path(folder))
    print("Local session discovery, hook approval, delivery, isolation and timeout passed.")
