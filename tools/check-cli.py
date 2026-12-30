"""The flags of usage, guard, cards and dashboard through the built program.

Invented accounts, and a stand-in for one provider's program. On a Mac, a sandbox keeps installed programs and
other computers out of reach. Linux has none here, so run it there only where no such program is installed, as on GitHub."""
import base64
import fcntl
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

HANGS = 40
TOKEN = "invented-token-0123456789abcdef0123456789"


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
(allow network-outbound (remote ip "localhost:*"))
""")
    box = ["/usr/bin/sandbox-exec", "-f", str(rules), cli] if sys.platform == "darwin" else [cli]
    env = {"HOME": str(home / "home"), "BLOODBAR_HOME": str(folder), "SHELL": "/nothing", "PATH": f"{tools}:/usr/bin:/bin", "COLUMNS": "80",
           "BLOODBAR_DASHBOARD_TOKEN": TOKEN}
    started = home / "started"
    program = tools / "amp"

    def run(*args, expected=0, data=None):
        current = ["/usr/bin/sandbox-exec", "-f", str(rules)] if sys.platform == "darwin" else []
        result = subprocess.run([*current, cli, *args], env=env, input=data,
                                timeout=30, capture_output=True, text=True)
        assert result.returncode == expected, (args, result.returncode, result.stdout[:300], result.stderr[:300])
        return result.stdout + result.stderr if expected else result.stdout

    def stand_in(text):
        program.write_text(f"#!/bin/sh\necho $$ >> '{started}'\n{text}\n")
        program.chmod(0o700)
        started.unlink(missing_ok=True)

    def pids():
        return [int(x) for x in started.read_text().split()] if started.exists() else []

    def helpers(seconds):
        """The processes of this very program that still run after this time, such as the one that cleans up."""
        def running():
            if sys.platform == "darwin":
                rows = subprocess.run(["/usr/sbin/lsof", "-t", "-a", "-d", "txt", cli], capture_output=True, text=True).stdout.split()
                return [int(p) for p in rows]
            found = []
            for p in Path("/proc").iterdir():
                try:
                    if p.name.isdigit() and os.readlink(p / "exe") == cli:
                        found.append(int(p.name))
                except OSError:
                    pass
            return found
        until = time.monotonic() + seconds
        while running() and time.monotonic() < until:
            time.sleep(.05)
        return running()

    def stay(seconds):
        """The stand-ins that still run after this time. They are stopped then."""
        until = time.monotonic() + seconds
        while any(map(alive, pids())) and time.monotonic() < until:
            time.sleep(.05)
        left = [p for p in pids() if alive(p)]
        for p in left:
            os.kill(p, 9)
        return len(left)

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
            # On Linux there is no sandbox, and the cost call above may have reached models.dev.
            for kept in ("prices.txt", "prices.tried"): (folder / kept).unlink(missing_ok=True)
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

    # The formats, and what the text shows. No service is asked: the sandbox has no network.
    shown = ["usage", "--provider", "claude", "--source", "statusline", "--no-cost"]
    text = run(*shown)
    assert "80% left" in text and "[=========---]" in text and "Status" not in text, text
    assert run(*shown, "--json", "--format", "text") == text
    rows = json.loads(run(*shown, "--format", "json"))
    toon = run(*shown, "--format", "toon")
    assert toon.startswith("[1]:\n  - provider: claude\n") and "usedPercent: 20\n" in toon, toon
    assert all(f"{name}:" in toon for name in rows[0])
    assert json.loads(run(*shown, "--json-only"))[0]["usage"] == rows[0]["usage"]
    assert run("usage", "--provider", "nothing", "--format", "toon", expected=1).startswith("error: ")
    for bad in (["guard", "--provider", "claude", "--format", "toon"], ["guard", "--provider", "claude", "--format", "json"],
                ["cards", "--format", "json"], ["cards", "--format", "text"], ["cards", "--json-only"],
                ["guard", "--provider", "claude", "--status"], ["guard", "--provider", "claude", "--no-credits"],
                ["cost", "--provider", "codex", "--status"], ["cost", "--provider", "codex", "--no-credits"],
                ["cost", "--provider", "codex", "--format", "json"], ["dashboard", "--format", "json"]):
        assert "is only for" in run(*bad, expected=64), bad
    # --status asks even when incidents are off, in usage and in non-brief cards.
    kept = (folder / "config.json").read_text()
    settings = json.loads(kept)
    settings["incidents"] = False
    (folder / "config.json").write_text(json.dumps(settings))
    try:
        assert "Status" not in run(*shown)
        assert "Status: unknown" in run(*shown, "--status")
        cards = run("cards", "--provider", "claude", "--source", "statusline", "--no-cost", "--no-credits")
        assert "80% left" in cards and "Status" not in cards, cards
        assert "Status: unknown" in run("cards", "--provider", "claude", "--source", "statusline", "--no-cost", "--status")
    finally:
        (folder / "config.json").write_text(kept)

    # A provider's program that hangs costs the time limit and does not stay behind, also what it started itself.
    asking = ["--provider", "amp", "--source", "cli"]
    run("source", "--provider", "amp", "--set", "cli")
    calls = [(["usage", *asking, "--no-cost", "--json"], 3, lambda x: x[0]["error"] == "No answer in time."),
             (["guard", *asking, "--json"], 69, lambda x: x["unavailableReason"] == "timeout"),
             (["guard", *asking, "--json", "--fail-open"], 0, lambda x: x["decision"] == "unknown"),
             (["dashboard", "--provider", "amp", "--no-cost"], 0, lambda x: x["providers"][0]["error"]["message"] == "No answer in time."),
             (["cards", *asking, "--no-cost"], 3, lambda x: "No answer in time." in x)]
    for args, code, right in calls:
        stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{started}'\nwait")
        since = time.monotonic()
        said = run(*args, "--timeout", "3", expected=code)
        said = said if args[0] == "cards" else json.loads(said)
        spent = time.monotonic() - since
        assert right(said), said
        assert spent < 8, (args, spent)
        # The command has ended, so what sees to the programs now is the process that it left behind for this.
        assert all(map(alive, pids())), (args, "a program was cut off without time to finish")
        # tools/update.sh and tools/install.sh look for a running menu by its command line, which a fork would share.
        shown = [subprocess.run(["/bin/ps", "-o", "command=", "-p", str(p)], capture_output=True, text=True).stdout for p in helpers(0)]
        assert shown, (args, "nobody cleans up")
        assert sys.platform != "darwin" or not any(cli in x or args[0] in x for x in shown), shown
        assert len(pids()) == 2 and not stay(15), (args, "programs stayed behind")
        assert not helpers(3), (args, "the clean-up itself stays")

    # On a busy computer the copy that asks can start late, and its own limit with it. Its program is still found.
    stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{started}'\nwait")
    command = subprocess.Popen([*box, "guard", *asking, "--timeout", "3"], env=env, stdout=subprocess.DEVNULL)
    # guard first starts short helpers such as scutil --proxy on macOS. Stop the copy that asks for the provider, not those.
    copy, until = 0, time.monotonic() + 10
    while not copy and time.monotonic() < until:
        rows = subprocess.run(["/bin/ps", "-axo", "pid=,ppid=,command="], capture_output=True, text=True).stdout.splitlines()
        for row in rows:
            parts = row.strip().split(None, 2)
            if len(parts) != 3 or not parts[1].isdigit() or int(parts[1]) != command.pid: continue
            words = parts[2].split()
            if "guard" not in words or "--lines" not in words: continue
            try:
                os.kill(int(parts[0]), signal.SIGSTOP)
                copy = int(parts[0])
                break
            except ProcessLookupError:
                pass
        if not copy:
            time.sleep(.02)
    assert copy, "guard's copy of the provider did not start"
    time.sleep(.8)
    os.kill(copy, signal.SIGCONT)
    assert command.wait(timeout=20) == 69 and not stay(15) and not helpers(3), "programs of a late copy stayed behind"

    # A program that is saving a file when the time is over may finish it, although the command has long ended.
    saved = home / "saved"
    stand_in(f"while kill -0 $PPID 2>/dev/null; do /bin/sleep .05; done\n/bin/sleep 1\necho whole > '{saved}'")
    run("guard", *asking, "--timeout", "2", expected=69)
    assert not saved.exists() and not stay(15) and saved.read_text() == "whole\n" and not helpers(3)

    # One that ignores the request to end is stopped, and a program of the user with the same name is left alone.
    stand_in(f"trap '' TERM\nwhile :; do /bin/sleep 1; done")
    other = subprocess.Popen([str(program)], env=env, stdout=subprocess.DEVNULL, start_new_session=True)
    while not pids():
        time.sleep(.02)
    started.unlink()
    try:
        run("guard", *asking, "--timeout", "2", expected=69)
        assert len(pids()) == 1 and not stay(15) and not helpers(3)
        assert other.poll() is None, "stopped a program that BloodBar had not started"
    finally:
        os.killpg(other.pid, 9)
        other.wait()

    # Ctrl-C reaches only the command itself, also without a time limit.
    for args in (["usage", *asking, "--no-cost"], ["guard", *asking], ["diagnose", *asking]):
        stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{started}'\nwait")
        command = subprocess.Popen([*box, *args], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        until = time.monotonic() + 15
        while len(pids()) < 2 and time.monotonic() < until:
            time.sleep(.02)
        os.killpg(command.pid, signal.SIGINT)
        code = command.wait(timeout=10)
        assert len(pids()) == 2 and not stay(15), (args, "programs outlived Ctrl-C")
        assert code == -signal.SIGINT, (args, code)
        assert not helpers(3), (args, "the clean-up itself stays")

    # In `bloodbar usage | less` both are in one process group, and the reader belongs to the user.
    reader, heard = home / "reader", home / "reader-heard"
    reader.write_text(f"#!/bin/bash\ntrap '' INT\ntrap 'echo told >> \"{heard}\"; exit' TERM\necho $$ > '{home}/reader-pid'\nfor i in {{1..200}}; do /bin/sleep .1; done\n")
    reader.chmod(0o700)
    for whole in (True, False):
        stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{started}'\nwait")
        (home / "reader-pid").unlink(missing_ok=True)
        line = " ".join(f"'{x}'" for x in [*box, "usage", *asking, "--no-cost"])
        user_shell = subprocess.Popen(["/bin/bash", "-c", f"set -m\n{line} | '{reader}' &\nwait"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        until = time.monotonic() + 15
        while (len(pids()) < 2 or not (home / "reader-pid").exists()) and time.monotonic() < until:
            time.sleep(.02)
        pid = int((home / "reader-pid").read_text())
        group = os.getpgid(pid)
        assert group != pid, "this shell gave the reader a group of its own"
        os.killpg(group, signal.SIGINT) if whole else os.kill(group, signal.SIGTERM)
        stayed, goes_on = stay(15), alive(pid)
        os.kill(pid, 9)
        user_shell.wait()
        assert not stayed and goes_on and not heard.exists() and not helpers(3), ("the reader was stopped too", whole)

    # Without anything to clean up, nobody stays: after an answer in time, and when the program has ended before Ctrl-C.
    stand_in("echo 'Amp Free: $4/$10 remaining (replenishes +$0.42/hour)'")
    for more in ([], ["--timeout", "20"]):
        run("guard", *asking, *more)
        assert not helpers(0), (more, "a clean-up without work")
    # The answer counts as soon as the program itself has ended. What it left running holds its output, and is left alone.
    for more in ([], ["--timeout", "20"]):
        stand_in(f"echo 'Amp Free: $4/$10 remaining (replenishes +$0.42/hour)'\n/bin/sleep {HANGS} &\necho $! >> '{started}'")
        since = time.monotonic()
        assert json.loads(run("guard", *asking, "--json", *more))["remainingPercent"] == 40
        assert time.monotonic() - since < 8 and not helpers(0) and stay(0) == 1, (more, "a helper that holds the output")
    # One that starts itself again and again is stopped too, and the clean-up still ends.
    stand_in(f"trap '' TERM\n[ $(/usr/bin/wc -l < '{started}') -gt 60 ] && exit\n/bin/sleep .3\n\"$0\" &\nwait")
    run("guard", *asking, "--timeout", "2", expected=69)
    assert not helpers(20) and not stay(1), "a program that starts itself again outlived the clean-up"

    # So do the checks of `hooks watch` and of the Linux window, which run in copies.
    run("disable", "--provider", "codex")
    run("enable", "--provider", "amp")
    for args, signals in ((["hooks", "watch", "--provider", "amp"], (signal.SIGINT, signal.SIGHUP)), (["desktop-data", "--set", "refresh"], (signal.SIGTERM,))):
        if args[0] == "desktop-data" and sys.platform == "darwin":
            continue
        if args[0] == "hooks":
            (folder / "hooks.json").write_text(json.dumps({"events": [{"id": "x", "enabled": True, "event": "usage_updated", "provider": "amp", "executable": "/usr/bin/true"}]}))
            run("hooks", "enable")
        for sig in signals:
            stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{started}'\nwait")
            command = subprocess.Popen([*box, *args], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            until = time.monotonic() + 15
            while len(pids()) < 2 and time.monotonic() < until:
                time.sleep(.02)
            command.send_signal(sig)
            assert command.wait(timeout=10) == -sig and len(pids()) == 2 and not stay(15) and not helpers(6), (args, sig, "programs stayed")
    run("hooks", "disable")

    # A server answers late questions from what goes on in the background. When it ends, so do its programs.
    run("enable", "--provider", "amp")
    run("disable", "--provider", "codex")
    stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{started}'\nwait")
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = subprocess.Popen([*box, "serve", "--port", str(port), "--request-timeout", "1", "--no-cost"],
                              env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        ask = urllib.request.Request(f"http://127.0.0.1:{port}/usage", headers={"Authorization": f"Bearer {TOKEN}"})
        for _ in range(200):
            try:
                urllib.request.urlopen(ask, timeout=20).read()
                raise AssertionError("a hanging provider was answered for")
            except urllib.error.HTTPError as e:
                assert e.code == 504
                break
            except urllib.error.URLError:
                time.sleep(.05)
        assert len(pids()) == 2 and all(map(alive, pids())), "the late check should go on"
        since = time.monotonic()
        server.send_signal(signal.SIGTERM)
        assert server.wait(timeout=10) == 0
        assert time.monotonic() - since < 2, "the server waited for its programs"
        with socket.socket() as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            s.bind(("127.0.0.1", port))
        assert not stay(15), "programs outlived the server"
        assert not helpers(3), "the clean-up outlived its work"
    finally:
        if server.poll() is None:
            server.kill()
            server.wait()
        stay(0)
    run("disable", "--provider", "amp")

    # One that answers in time is heard, with and without a limit.
    stand_in("echo 'Amp Free: $4/$10 remaining (replenishes +$0.42/hour)'")
    plain, limited = (json.loads(run("usage", *asking, "--no-cost", "--json", *more))[0]["usage"] for more in ([], ["--timeout", "20"]))
    assert plain["primary"]["usedPercent"] == limited["primary"]["usedPercent"] == 60, (plain, limited)
    for bad in ("-1", "soon", "86401"):
        for command in ("usage", "cards"):
            assert "--timeout takes" in run(command, *asking, "--timeout", bad, expected=1)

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
    # The shell is asked only for providers that are on.
    run("enable", "--provider", "codex")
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

    # A call with a limit asks the shell only for a program that it needs: the quota comes from a file here, and tcr is only where the
    # shell knows. Without time to look for it, it is not called missing.
    asked, tcr = home / "asked", home / "home" / ".config" / "tcr.json"
    (hidden / "tcr").write_text("#!/bin/sh\n")
    (hidden / "tcr").chmod(0o700)
    shell.write_text(f"#!/bin/sh\necho x >> '{asked}'\n/bin/sleep 1.5\necho\necho bloodbar-path\necho '{hidden}:/usr/bin:/bin'\necho bloodbar-path\n")
    run("enable", "--provider", "claude")
    (folder / "state.json").unlink()
    claude_call = ["usage", "--lines", "--provider", "claude", "--source", "statusline", "--no-cost", "--timeout", "1"]
    assert json.loads(run(*claude_call).splitlines()[-1])["usage"]["primary"]["usedPercent"] == 20 and not asked.exists()
    tcr.parent.mkdir()
    tcr.write_text("{}")
    run("set", "--provider", "claude", "--name", "CLAUDE_TCR", "--value", "on")
    told = json.loads(run(*claude_call).splitlines()[-1])
    assert told["usage"] and told["switchers"][0]["note"] == "tcr did not answer." and asked.exists(), told


    # Commands before the first start of the menu bar app leave files, but nobody has chosen anything yet, so the first start still searches.
    # Only macOS has the menu bar app and its first start.
    if sys.platform == "darwin":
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
