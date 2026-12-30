"""The flags of usage, guard, cards and dashboard through the built program.

Invented accounts, and a stand-in for one provider's program. A sandbox keeps installed programs and other computers out of reach."""
import base64
import fcntl
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time

HANGS = 40


def alive(pid):
    state = subprocess.run(["/bin/ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
    return bool(state) and not state.startswith("Z")


def check(cli, home):
    folder, tools = home / "desk", home / "bin"
    folder.mkdir()
    tools.mkdir()
    (home / "home").mkdir()
    rules = home / "rules"
    rules.write_text(f"""(version 1)
(allow default)
(deny process-exec (subpath "/Applications") (subpath "/opt") (subpath "/usr/local") (subpath "{Path.home().resolve()}"))
(allow process-exec (subpath "{home}") (literal "{cli}"))
(deny file-read* (subpath "/Applications") (subpath "/opt") (subpath "/usr/local"))
(deny network-outbound)
""")
    env = {"HOME": str(home / "home"), "BLOODBAR_HOME": str(folder), "SHELL": "/nothing", "PATH": f"{tools}:/usr/bin:/bin", "COLUMNS": "80"}
    started = home / "started"
    program = tools / "amp"

    def run(*args, expected=0, data=None):
        result = subprocess.run(["/usr/bin/sandbox-exec", "-f", str(rules), cli, *args], env=env, input=data,
                                timeout=30, capture_output=True, text=True)
        assert result.returncode == expected, (args, result.returncode, result.stdout[:300], result.stderr[:300])
        return result.stdout + result.stderr if expected else result.stdout

    def stand_in(text):
        program.write_text(f"#!/bin/sh\necho $$ >> '{started}'\n{text}\n")
        program.chmod(0o700)
        started.unlink(missing_ok=True)

    def pids():
        return [int(x) for x in started.read_text().split()] if started.exists() else []

    # One account, all accounts and another source, for one call. Status lines are files, so nothing is asked.
    run("account", "add", "--provider", "claude", "--name", "My Work")
    run("disable", "--provider", "claude@My Work")
    for name, used in (("claude", 20), ("claude@My Work", 93)):
        run("claude-statusline", "--provider", name, data=json.dumps({"rate_limits": {"five_hour": {"used_percentage": used}}}))
    before = (folder / "config.json").read_bytes()

    def left(*args, expected=0):
        return json.loads(run("guard", "--provider", "claude", "--source", "statusline", "--json", *args, expected=expected))

    assert left()["remainingPercent"] == 80
    for args in (["--account", "my work"], ["--account-index", "2"], ["--account", "My Work", "--timeout", "20"]):
        got = left(*args, expected=1)
        assert got["provider"] == "claude@My Work" and got["remainingPercent"] == 7, got
    for extra in ([], ["--timeout", "20"]):
        rows = json.loads(run("usage", "--provider", "claude", "--source", "statusline", "--all-accounts", "--no-cost", "--json", *extra))
        assert [r["provider"] for r in rows] == ["claude", "claude@My Work"]
        assert [r["usage"]["primary"]["usedPercent"] for r in rows] == [20, 93]
    cards = run("cards", "--provider", "claude", "--source", "statusline", "--account", "My Work", "--no-cost")
    assert "7%" in cards and "80%" not in cards, cards
    assert "Its added accounts: My Work." in run("guard", "--provider", "claude", "--account", "Ghost", expected=64)
    assert "only for usage" in run("disable", "--provider", "claude", "--account", "My Work", expected=64)
    # Another name to show. Both names work, and the ID stays.
    run("account", "rename", "--provider", "claude@My Work", "--name", "Office")
    for name in ("office", "My Work"):
        cards = run("cards", "--provider", "claude", "--source", "statusline", "--account", name, "--no-cost")
        assert "Claude (Office)" in cards and "My Work" not in cards, cards
    named = {x["provider"]: x["name"] for x in json.loads(run("providers", "--json"))}
    assert named["claude@My Work"] == "Claude (Office)"
    assert "Give the new name with --name" in run("account", "rename", "--provider", "claude@My Work", expected=1)
    assert {x["provider"]: x["name"] for x in json.loads(run("providers", "--json"))}["claude@My Work"] == "Claude (Office)"
    assert "already an account" in run("account", "rename", "--provider", "claude@My Work", "--name", "main", expected=1)
    assert "main account" in run("account", "rename", "--provider", "claude@My Work", "--name", "Main account", expected=1)
    run("account", "rename", "--provider", "claude@My Work", "--name", "")
    for args in (["disable", "--provider", "claude"], ["allow", "--provider", "claude", "--name", "x"], ["cost"]):
        assert "--all-accounts is only for" in run(*args, "--all-accounts", expected=64)
    # Other names, also in lists: where one command takes several providers, and where it takes one.
    assert [r["provider"] for r in json.loads(run("cost", "--provider", "both", "--json"))] == ["codex", "claude"]
    assert "one provider at a time" in run("enable", "--provider", "both", expected=1)
    assert (folder / "config.json").read_bytes() == before, "a flag for one call changed the settings"

    # Both cost reports ask for the price list through the proxy. The sandbox lets nothing out but to this one, which refuses.
    asked = []
    with socket.create_server(("127.0.0.1", 0)) as proxy:
        def refuse():
            while True:
                try:
                    client, _ = proxy.accept()
                except OSError:
                    return
                with client:
                    asked.append(client.recv(4096).decode("latin1").split("\r\n")[0])
                    client.sendall(b"HTTP/1.1 407 No\r\nContent-Length: 0\r\n\r\n")
        threading.Thread(target=refuse, daemon=True).start()
        port = proxy.getsockname()[1]
        closed = rules.read_text()
        rules.write_text(f'{closed}(allow network-outbound (remote ip "localhost:{port}"))\n')
        env["https_proxy"] = f"http://127.0.0.1:{port}"
        for report in ([], ["--days", "7"], ["--period", "month-to-date", "--json"]):
            # The list is asked for at most every 15 minutes.
            (folder / "prices.tried").unlink(missing_ok=True)
            asked.clear()
            run("cost", *report)
            assert asked == ["CONNECT models.dev:443 HTTP/1.1"], (report, asked)
        del env["https_proxy"]
        rules.write_text(closed)
    (folder / "hooks.json").write_text(json.dumps({"events": [
        {"id": x, "enabled": True, "event": "usage_updated", "provider": x, "executable": "/usr/bin/true"} for x in ("factory", "zai")]}))
    (folder / "hooks.json").chmod(0o600)
    run("hooks", "enable")
    for typed, known in (("droid", "factory"), ("Z.AI", "zai")):
        assert [r["id"] for r in json.loads(run("hooks", "test", "usage_updated", "--provider", typed, "--json"))] == [known]
    run("hooks", "disable")

    # A provider's program that hangs costs the time limit and does not stay behind, also what it started itself.
    asking = ["--provider", "amp", "--source", "cli"]
    run("source", "--provider", "amp", "--set", "cli")
    calls = [(["usage", *asking, "--no-cost", "--json"], 3, lambda x: x[0]["error"] == "No answer in time."),
             (["guard", *asking, "--json"], 69, lambda x: x["unavailableReason"] == "timeout"),
             (["guard", *asking, "--json", "--fail-open"], 0, lambda x: x["decision"] == "unknown"),
             (["dashboard", "--provider", "amp", "--no-cost"], 0, lambda x: x["providers"][0]["error"]["message"] == "No answer in time.")]
    for args, code, right in calls:
        stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{started}'\nwait")
        since = time.monotonic()
        said = json.loads(run(*args, "--timeout", "3", expected=code))
        spent = time.monotonic() - since
        assert right(said), said
        assert spent < 8, (args, spent)
        time.sleep(.3)
        stayed = [p for p in pids() if alive(p)]
        for p in stayed:
            os.kill(p, 9)
        assert len(pids()) == 2 and not stayed, (args, "programs stayed behind", len(pids()), len(stayed))

    # One that answers in time is heard, with and without a limit.
    stand_in("echo 'Amp Free: $4/$10 remaining (replenishes +$0.42/hour)'")
    plain, limited = (json.loads(run("usage", *asking, "--no-cost", "--json", *more))[0]["usage"] for more in ([], ["--timeout", "20"]))
    assert plain["primary"]["usedPercent"] == limited["primary"]["usedPercent"] == 60, (plain, limited)
    for bad in ("-1", "soon", "86401"):
        assert "--timeout takes" in run("usage", *asking, "--timeout", bad, expected=1)

    # A login shell that a limit cuts short must not hide Codex from the next call. This Codex is only where the shell knows.
    hidden, shell, codex = home / "nvm", home / "shell", home / "home" / ".codex"
    hidden.mkdir()
    codex.mkdir()
    ended = ".".join(base64.urlsafe_b64encode(json.dumps(x).encode()).decode().rstrip("=") for x in ({"alg": "none"}, {"exp": 1})) + ".x"
    (codex / "auth.json").write_text(json.dumps({"tokens": {"access_token": ended, "id_token": ended, "refresh_token": "invented", "account_id": "invented"}}))
    (hidden / "codex").write_text(f"""#!/bin/sh
echo $$ >> '{started}'
while read -r line; do case "$line" in
*'"id":1'*) echo '{{"id":1,"result":{{}}}}';;
*'"id":3'*) echo '{{"id":3,"result":{{"rateLimits":{{"primary":{{"usedPercent":12,"windowDurationMins":300,"resetsAt":{int(time.time()) + 9000}}}}}}}}}';;
esac; done
""")
    shell.write_text(f"#!/bin/sh\n/bin/sleep 1\necho\necho bloodbar-path\necho '{hidden}:/usr/bin:/bin'\necho bloodbar-path\n")
    for file in (hidden / "codex", shell):
        file.chmod(0o700)
    env["SHELL"] = str(shell)
    started.unlink(missing_ok=True)
    codex_call = ["usage", "--provider", "codex", "--source", "oauth", "--no-cost", "--json"]
    run(*codex_call, "--timeout", "0.6", expected=3)
    assert not pids(), "Codex was found too early for this check"
    # Nor does the copy that asks wait longer when another BloodBar is asking the shell just now. The command would hide that by ending it.
    with open(folder / ".shell.path.lock", "a") as other:
        fcntl.flock(other, fcntl.LOCK_EX)
        since = time.monotonic()
        assert "No answer in time." in run("usage", "--lines", "--provider", "codex", "--source", "oauth", "--no-cost", "--timeout", "0.6")
        assert time.monotonic() - since < 3 and not pids()
    assert json.loads(run(*codex_call))[0]["usage"]["primary"]["usedPercent"] == 12 and len(pids()) == 1

    # Commands before the first start of the menu bar app leave files, but nobody has chosen anything yet, so the first start still searches.
    fresh, quiet = home / "fresh", home / "rules-fresh"
    quiet.write_text(rules.read_text() + '(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc"))\n')
    names = ("codex", "claude")
    for name in names:
        (tools / name).write_text(f"#!/bin/sh\necho {name} >> '{started}'\nexit 1\n")
        (tools / name).chmod(0o700)
    env.update(BLOODBAR_HOME=str(fresh), SHELL="/nothing")
    rules = quiet
    for args, code in ((["usage"], 3), (["cards"], 3), (["guard", "--provider", "codex"], 69), (["dashboard"], 0), (["diagnose", "--provider", "codex"], 3), (["cost"], 0)):
        shutil.rmtree(fresh, ignore_errors=True)
        started.unlink(missing_ok=True)
        run(*args, expected=code)
        left_over = sorted(x.name for x in fresh.iterdir())
        assert left_over and "config.json" not in left_over, (args, left_over)
        assert ("no-browser" in left_over) == started.exists() == (args != ["cost"]), (args, left_over)
        started.unlink(missing_ok=True)
        run("first-start")
        assert (fresh / "config.json").exists(), (args, "the first start took these files for use", left_over)
        assert json.loads((fresh / "config.json").read_text())["providers"] == list(names) and not started.exists(), args
    env["BLOODBAR_HOME"] = str(folder)

    # Help needs no settings, so it also works when they are damaged.
    (folder / "config.json").write_text("{")
    text = run("usage", "--help")
    assert text.startswith("bloodbar usage ") and "--account-index" in text and "bloodbar hooks" not in text


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="bloodbar cli ") as folder:
        check(str(Path(sys.argv[1]).resolve()), Path(folder).resolve())
    print("Accounts, sources and time limits for one call passed, and no program stayed behind.")
