"""The flags of usage, guard, cards and dashboard through the built program.

Invented accounts, and a stand-in for one provider's program. On a Mac, a sandbox keeps installed programs and
other computers out of reach. Linux has none here, so run it there only where no such program is installed, as on GitHub."""
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import tempfile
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
(deny network-outbound)
(allow network-outbound (remote ip "localhost:*"))
""")
    box = ["/usr/bin/sandbox-exec", "-f", str(rules), cli] if sys.platform == "darwin" else [cli]
    env = {"HOME": str(home / "home"), "BLOODBAR_HOME": str(folder), "SHELL": "/nothing", "PATH": f"{tools}:/usr/bin:/bin", "COLUMNS": "80",
           "BLOODBAR_DASHBOARD_TOKEN": TOKEN}
    started = home / "started"
    program = tools / "amp"

    def run(*args, expected=0, data=None):
        result = subprocess.run([*box, *args], env=env, input=data,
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
    assert (folder / "config.json").read_bytes() == before, "a flag for one call changed the settings"

    # The formats, and what the text shows. No service is asked: the sandbox has no network.
    shown = ["usage", "--provider", "claude", "--source", "statusline", "--no-cost"]
    text = run(*shown)
    assert "80% left" in text and "[=========---]" in text and "Status" not in text, text
    assert run(*shown, "--json", "--format", "text") == text
    rows = json.loads(run(*shown, "--format", "json"))
    toon = run(*shown, "--format", "toon")
    assert toon.startswith("[1]:\n  - provider: claude\n") and "usedPercent: 20\n" in toon, toon
    assert all(f"{name}:" in toon for name in rows[0])
    assert "Status: " in run(*shown, "--status")
    assert run("usage", "--provider", "nothing", "--format", "toon", expected=1).startswith("error: ")
    run("guard", "--provider", "claude", "--format", "toon", expected=64)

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
        # The command has ended, so what sees to the programs now is the process that it left behind for this.
        assert all(map(alive, pids())), (args, "a program was cut off without time to finish")
        assert helpers(0), (args, "nobody cleans up")
        assert len(pids()) == 2 and not stay(15), (args, "programs stayed behind")
        assert not helpers(3), (args, "the clean-up itself stays")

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
    for args in (["usage", *asking, "--no-cost"], ["guard", *asking]):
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

    # Without anything to clean up, nobody stays: after an answer in time, and when the program has ended before Ctrl-C.
    stand_in("echo 'Amp Free: $4/$10 remaining (replenishes +$0.42/hour)'")
    for more in ([], ["--timeout", "20"]):
        run("guard", *asking, *more)
        assert not helpers(0), (more, "a clean-up without work")
    # One that starts itself again and again is stopped too, and the clean-up still ends.
    stand_in(f"trap '' TERM\n[ $(/usr/bin/wc -l < '{started}') -gt 60 ] && exit\n/bin/sleep .3\n\"$0\" &\nwait")
    run("guard", *asking, "--timeout", "2", expected=69)
    assert not helpers(20) and not stay(1), "a program that starts itself again outlived the clean-up"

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
        assert "--timeout takes" in run("usage", *asking, "--timeout", bad, expected=1)

    # Help needs no settings, so it also works when they are damaged.
    (folder / "config.json").write_text("{")
    text = run("usage", "--help")
    assert text.startswith("bloodbar usage ") and "--account-index" in text and "bloodbar hooks" not in text


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="bloodbar cli ") as folder:
        check(str(Path(sys.argv[1]).resolve()), Path(folder).resolve())
    print("Accounts, sources and time limits for one call passed, and no program stayed behind.")
