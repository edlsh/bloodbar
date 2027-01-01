"""The flags of usage, guard, cards and dashboard through the built program.

Invented accounts, and a stand-in for one provider's program. On a Mac, a sandbox keeps installed programs and
other computers out of reach. Linux has none here, so run it there only where no such program is installed, as on GitHub."""
import base64
import concurrent.futures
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


def clone_cli(cli_src, home):
    """Give each parallel scenario its own binary inode so helpers() tracks only its own processes."""
    src = Path(cli_src).resolve()
    if sys.platform == "darwin":
        for parent in src.parents:
            if parent.name.endswith(".app"):
                rel = src.relative_to(parent)
                dst_app = home / parent.name
                if subprocess.run(["/bin/cp", "-cR", str(parent), str(dst_app)], capture_output=True).returncode != 0:
                    shutil.copytree(parent, dst_app, symlinks=True)
                return str((dst_app / rel).resolve())
    dst = home / src.name
    shutil.copy2(src, dst)
    return str(dst.resolve())


class Harness:
    def __init__(self, cli_src, home):
        self.home = home
        self.cli = clone_cli(cli_src, home)
        self.folder = home / "desk"
        self.tools = home / "bin"
        self.folder.mkdir()
        self.tools.mkdir()
        (home / "home").mkdir()
        self.rules = home / "rules"
        self.rules.write_text(f"""(version 1)
(allow default)
(deny process-exec (subpath "/Applications") (subpath "/opt") (subpath "/usr/local") (subpath "{Path.home().resolve()}"))
(allow process-exec (subpath "{home}") (literal "{self.cli}"))
(deny file-read* (subpath "/Applications") (subpath "/opt") (subpath "/usr/local"))
(deny network-outbound)
(allow network-outbound (remote ip "localhost:*"))
""")
        self.box = ["/usr/bin/sandbox-exec", "-f", str(self.rules), self.cli] if sys.platform == "darwin" else [self.cli]
        self.env = {"HOME": str(home / "home"), "BLOODBAR_HOME": str(self.folder), "SHELL": "/nothing",
                    "PATH": f"{self.tools}:/usr/bin:/bin", "COLUMNS": "80", "BLOODBAR_DASHBOARD_TOKEN": TOKEN}
        self.started = home / "started"
        self.program = self.tools / "amp"

    def run(self, *args, expected=0, data=None):
        current = ["/usr/bin/sandbox-exec", "-f", str(self.rules)] if sys.platform == "darwin" else []
        result = subprocess.run([*current, self.cli, *args], env=self.env, input=data,
                                timeout=30, capture_output=True, text=True)
        assert result.returncode == expected, (args, result.returncode, result.stdout[:300], result.stderr[:300])
        return result.stdout + result.stderr if expected else result.stdout

    def stand_in(self, text):
        self.program.write_text(f"#!/bin/sh\necho $$ >> '{self.started}'\n{text}\n")
        self.program.chmod(0o700)
        self.started.unlink(missing_ok=True)

    def pids(self):
        return [int(x) for x in self.started.read_text().split()] if self.started.exists() else []

    def helpers(self, seconds):
        """The processes of this very program that still run after this time, such as the one that cleans up."""
        cli = self.cli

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

    def stay(self, seconds):
        """The stand-ins that still run after this time. They are stopped then."""
        until = time.monotonic() + seconds
        while any(map(alive, self.pids())) and time.monotonic() < until:
            time.sleep(.05)
        left = [p for p in self.pids() if alive(p)]
        for p in left:
            os.kill(p, 9)
        return len(left)


def check_accounts_and_formats(h):
    # One account, all accounts and another source, for one call. Status lines are files, so nothing is asked.
    h.run("account", "add", "--provider", "claude", "--name", "My Work")
    h.run("disable", "--provider", "claude@My Work")
    for name, used in (("claude", 20), ("claude@My Work", 93)):
        h.run("claude-statusline", "--provider", name, data=json.dumps({"rate_limits": {"five_hour": {"used_percentage": used}}}))
    before = (h.folder / "config.json").read_bytes()

    def left(*args, expected=0):
        return json.loads(h.run("guard", "--provider", "claude", "--source", "statusline", "--json", *args, expected=expected))

    assert left()["remainingPercent"] == 80
    for args in (["--account", "my work"], ["--account-index", "2"], ["--account", "My Work", "--timeout", "20"]):
        got = left(*args, expected=1)
        assert got["provider"] == "claude@My Work" and got["remainingPercent"] == 7, got
    for extra in ([], ["--timeout", "20"]):
        rows = json.loads(h.run("usage", "--provider", "claude", "--source", "statusline", "--all-accounts", "--no-cost", "--json", *extra))
        assert [r["provider"] for r in rows] == ["claude", "claude@My Work"]
        assert [r["usage"]["primary"]["usedPercent"] for r in rows] == [20, 93]
    cards = h.run("cards", "--provider", "claude", "--source", "statusline", "--account", "My Work", "--no-cost")
    assert "7%" in cards and "80%" not in cards, cards
    assert "Its added accounts: My Work." in h.run("guard", "--provider", "claude", "--account", "Ghost", expected=64)
    assert "only for usage" in h.run("disable", "--provider", "claude", "--account", "My Work", expected=64)
    # Another name to show. Both names work, and the ID stays.
    h.run("account", "rename", "--provider", "claude@My Work", "--name", "Office")
    for name in ("office", "My Work"):
        cards = h.run("cards", "--provider", "claude", "--source", "statusline", "--account", name, "--no-cost")
        assert "Claude (Office)" in cards and "My Work" not in cards, cards
    named = {x["provider"]: x["name"] for x in json.loads(h.run("providers", "--json"))}
    assert named["claude@My Work"] == "Claude (Office)"
    assert "Give the new name with --name" in h.run("account", "rename", "--provider", "claude@My Work", expected=1)
    assert {x["provider"]: x["name"] for x in json.loads(h.run("providers", "--json"))}["claude@My Work"] == "Claude (Office)"
    assert "already an account" in h.run("account", "rename", "--provider", "claude@My Work", "--name", "main", expected=1)
    assert "main account" in h.run("account", "rename", "--provider", "claude@My Work", "--name", "Main account", expected=1)
    h.run("account", "rename", "--provider", "claude@My Work", "--name", "")
    for args in (["disable", "--provider", "claude"], ["allow", "--provider", "claude", "--name", "x"], ["cost"]):
        assert "--all-accounts is only for" in h.run(*args, "--all-accounts", expected=64)
    # Other names, also in lists: where one command takes several providers, and where it takes one.
    assert [r["provider"] for r in json.loads(h.run("cost", "--provider", "both", "--json"))] == ["codex", "claude"]
    assert "one provider at a time" in h.run("enable", "--provider", "both", expected=1)
    assert (h.folder / "config.json").read_bytes() == before, "a flag for one call changed the settings"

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
        closed = h.rules.read_text()
        h.rules.write_text(f'{closed}(allow network-outbound (remote ip "localhost:{port}"))\n')
        h.env["https_proxy"] = f"http://127.0.0.1:{port}"
        for report in ([], ["--days", "7"], ["--period", "month-to-date", "--json"]):
            # The list is asked for at most every 15 minutes.
            # On Linux there is no sandbox, and the cost call above may have reached models.dev.
            for kept in ("prices.txt", "prices.tried"):
                (h.folder / kept).unlink(missing_ok=True)
            asked.clear()
            h.run("cost", *report)
            assert asked == ["CONNECT models.dev:443 HTTP/1.1"], (report, asked)
        del h.env["https_proxy"]
        h.rules.write_text(closed)
    (h.folder / "hooks.json").write_text(json.dumps({"events": [
        {"id": x, "enabled": True, "event": "usage_updated", "provider": x, "executable": "/usr/bin/true"} for x in ("factory", "zai")]}))
    (h.folder / "hooks.json").chmod(0o600)
    h.run("hooks", "enable")
    for typed, known in (("droid", "factory"), ("Z.AI", "zai")):
        assert [r["id"] for r in json.loads(h.run("hooks", "test", "usage_updated", "--provider", typed, "--json"))] == [known]
    h.run("hooks", "disable")

    # The formats, and what the text shows. No service is asked: the sandbox has no network.
    shown = ["usage", "--provider", "claude", "--source", "statusline", "--no-cost"]
    text = h.run(*shown)
    assert "80% left" in text and "[=========---]" in text and "Status" not in text, text
    assert h.run(*shown, "--json", "--format", "text") == text
    rows = json.loads(h.run(*shown, "--format", "json"))
    toon = h.run(*shown, "--format", "toon")
    assert toon.startswith("[1]:\n  - provider: claude\n") and "usedPercent: 20\n" in toon, toon
    assert all(f"{name}:" in toon for name in rows[0])
    assert json.loads(h.run(*shown, "--json-only"))[0]["usage"] == rows[0]["usage"]
    assert h.run("usage", "--provider", "nothing", "--format", "toon", expected=1).startswith("error: ")
    for bad in (["guard", "--provider", "claude", "--format", "toon"], ["guard", "--provider", "claude", "--format", "json"],
                ["cards", "--format", "json"], ["cards", "--format", "text"], ["cards", "--json-only"],
                ["guard", "--provider", "claude", "--status"], ["guard", "--provider", "claude", "--no-credits"],
                ["cost", "--provider", "codex", "--status"], ["cost", "--provider", "codex", "--no-credits"],
                ["cost", "--provider", "codex", "--format", "json"], ["dashboard", "--format", "json"]):
        assert "is only for" in h.run(*bad, expected=64), bad
    # --status asks even when incidents are off, in usage and in non-brief cards.
    kept = (h.folder / "config.json").read_text()
    settings = json.loads(kept)
    settings["incidents"] = False
    (h.folder / "config.json").write_text(json.dumps(settings))
    try:
        assert "Status" not in h.run(*shown)
        assert "Status: " in h.run(*shown, "--status")
        cards = h.run("cards", "--provider", "claude", "--source", "statusline", "--no-cost", "--no-credits")
        assert "80% left" in cards and "Status" not in cards, cards
        assert "Status: " in h.run("cards", "--provider", "claude", "--source", "statusline", "--no-cost", "--status")
    finally:
        (h.folder / "config.json").write_text(kept)


def check_hang_call(h, args, code, right):
    # A provider's program that hangs costs the time limit and does not stay behind, also what it started itself.
    h.run("source", "--provider", "amp", "--set", "cli")
    h.stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{h.started}'\nwait")
    since = time.monotonic()
    said = h.run(*args, "--timeout", "3", expected=code)
    said = said if args[0] == "cards" else json.loads(said)
    spent = time.monotonic() - since
    assert right(said), said
    assert spent < 8, (args, spent)
    # The command has ended, so what sees to the programs now is the process that it left behind for this.
    assert all(map(alive, h.pids())), (args, "a program was cut off without time to finish")
    # tools/update.sh and tools/install.sh look for a running menu by its command line, which a fork would share.
    shown = [subprocess.run(["/bin/ps", "-o", "command=", "-p", str(p)], capture_output=True, text=True).stdout for p in h.helpers(0)]
    assert shown, (args, "nobody cleans up")
    assert sys.platform != "darwin" or not any(h.cli in x or args[0] in x for x in shown), shown
    assert len(h.pids()) == 2 and not h.stay(15), (args, "programs stayed behind")
    assert not h.helpers(3), (args, "the clean-up itself stays")


def check_late_copy(h):
    asking = ["--provider", "amp", "--source", "cli"]
    h.run("source", "--provider", "amp", "--set", "cli")
    # On a busy computer the copy that asks can start late, and its own limit with it. Its program is still found.
    h.stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{h.started}'\nwait")
    command = subprocess.Popen([*h.box, "guard", *asking, "--timeout", "3"], env=h.env, stdout=subprocess.DEVNULL)
    # guard first starts short helpers such as scutil --proxy on macOS. Stop the copy that asks for the provider, not those.
    copy, until = 0, time.monotonic() + 10
    while not copy and time.monotonic() < until:
        rows = subprocess.run(["/bin/ps", "-axo", "pid=,ppid=,command="], capture_output=True, text=True).stdout.splitlines()
        for row in rows:
            parts = row.strip().split(None, 2)
            if len(parts) != 3 or not parts[1].isdigit() or int(parts[1]) != command.pid:
                continue
            words = parts[2].split()
            if "guard" not in words or "--lines" not in words:
                continue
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
    assert command.wait(timeout=20) == 69 and not h.stay(15) and not h.helpers(3), "programs of a late copy stayed behind"


def check_saving_and_term(h):
    asking = ["--provider", "amp", "--source", "cli"]
    h.run("source", "--provider", "amp", "--set", "cli")
    # A program that is saving a file when the time is over may finish it, although the command has long ended.
    saved = h.home / "saved"
    h.stand_in(f"while kill -0 $PPID 2>/dev/null; do /bin/sleep .05; done\n/bin/sleep 1\necho whole > '{saved}'")
    h.run("guard", *asking, "--timeout", "2", expected=69)
    assert not saved.exists() and not h.stay(15) and saved.read_text() == "whole\n" and not h.helpers(3)

    # One that ignores the request to end is stopped, and a program of the user with the same name is left alone.
    h.stand_in("trap '' TERM\nwhile :; do /bin/sleep 1; done")
    other = subprocess.Popen([str(h.program)], env=h.env, stdout=subprocess.DEVNULL, start_new_session=True)
    while not h.pids():
        time.sleep(.02)
    h.started.unlink()
    try:
        h.run("guard", *asking, "--timeout", "2", expected=69)
        assert len(h.pids()) == 1 and not h.stay(15) and not h.helpers(3)
        assert other.poll() is None, "stopped a program that BloodBar had not started"
    finally:
        os.killpg(other.pid, 9)
        other.wait()


def check_ctrl_c(h):
    asking = ["--provider", "amp", "--source", "cli"]
    h.run("source", "--provider", "amp", "--set", "cli")
    # Ctrl-C reaches only the command itself, also without a time limit.
    for args in (["usage", *asking, "--no-cost"], ["guard", *asking], ["diagnose", *asking]):
        h.stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{h.started}'\nwait")
        command = subprocess.Popen([*h.box, *args], env=h.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        until = time.monotonic() + 15
        while len(h.pids()) < 2 and time.monotonic() < until:
            time.sleep(.02)
        os.killpg(command.pid, signal.SIGINT)
        code = command.wait(timeout=10)
        assert len(h.pids()) == 2 and not h.stay(15), (args, "programs outlived Ctrl-C")
        assert code == -signal.SIGINT, (args, code)
        assert not h.helpers(3), (args, "the clean-up itself stays")


def check_pipe_reader(h):
    asking = ["--provider", "amp", "--source", "cli"]
    h.run("source", "--provider", "amp", "--set", "cli")
    # In `bloodbar usage | less` both are in one process group, and the reader belongs to the user.
    reader, heard = h.home / "reader", h.home / "reader-heard"
    reader.write_text(f"#!/bin/bash\ntrap '' INT\ntrap 'echo told >> \"{heard}\"; exit' TERM\necho $$ > '{h.home}/reader-pid'\nfor i in {{1..200}}; do /bin/sleep .1; done\n")
    reader.chmod(0o700)
    for whole in (True, False):
        h.stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{h.started}'\nwait")
        (h.home / "reader-pid").unlink(missing_ok=True)
        line = " ".join(f"'{x}'" for x in [*h.box, "usage", *asking, "--no-cost"])
        user_shell = subprocess.Popen(["/bin/bash", "-c", f"set -m\n{line} | '{reader}' &\nwait"], env=h.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        until = time.monotonic() + 15
        while (len(h.pids()) < 2 or not (h.home / "reader-pid").exists()) and time.monotonic() < until:
            time.sleep(.02)
        pid = int((h.home / "reader-pid").read_text())
        group = os.getpgid(pid)
        assert group != pid, "this shell gave the reader a group of its own"
        os.killpg(group, signal.SIGINT) if whole else os.kill(group, signal.SIGTERM)
        stayed, goes_on = h.stay(15), alive(pid)
        os.kill(pid, 9)
        user_shell.wait()
        assert not stayed and goes_on and not heard.exists() and not h.helpers(3), ("the reader was stopped too", whole)


def check_fast_and_forkbomb(h):
    asking = ["--provider", "amp", "--source", "cli"]
    h.run("source", "--provider", "amp", "--set", "cli")
    # Without anything to clean up, nobody stays: after an answer in time, and when the program has ended before Ctrl-C.
    h.stand_in("echo 'Amp Free: $4/$10 remaining (replenishes +$0.42/hour)'")
    for more in ([], ["--timeout", "20"]):
        h.run("guard", *asking, *more)
        assert not h.helpers(0), (more, "a clean-up without work")
    # The answer counts as soon as the program itself has ended. What it left running holds its output, and is left alone.
    for more in ([], ["--timeout", "20"]):
        h.stand_in(f"echo 'Amp Free: $4/$10 remaining (replenishes +$0.42/hour)'\n/bin/sleep {HANGS} &\necho $! >> '{h.started}'")
        since = time.monotonic()
        assert json.loads(h.run("guard", *asking, "--json", *more))["remainingPercent"] == 40
        assert time.monotonic() - since < 8 and not h.helpers(0) and h.stay(0) == 1, (more, "a helper that holds the output")
    # One that starts itself again and again is stopped too, and the clean-up still ends.
    h.stand_in(f"trap '' TERM\n[ $(/usr/bin/wc -l < '{h.started}') -gt 60 ] && exit\n/bin/sleep .3\n\"$0\" &\nwait")
    h.run("guard", *asking, "--timeout", "2", expected=69)
    assert not h.helpers(20) and not h.stay(1), "a program that starts itself again outlived the clean-up"


def check_hooks_and_desktop_signals(h):
    h.run("source", "--provider", "amp", "--set", "cli")
    # So do the checks of `hooks watch` and of the Linux window, which run in copies.
    h.run("disable", "--provider", "codex")
    h.run("enable", "--provider", "amp")
    for args, signals in ((["hooks", "watch", "--provider", "amp"], (signal.SIGINT, signal.SIGHUP)), (["desktop-data", "--set", "refresh"], (signal.SIGTERM,))):
        if args[0] == "desktop-data" and sys.platform == "darwin":
            continue
        if args[0] == "hooks":
            (h.folder / "hooks.json").write_text(json.dumps({"events": [{"id": "x", "enabled": True, "event": "usage_updated", "provider": "amp", "executable": "/usr/bin/true"}]}))
            h.run("hooks", "enable")
        for sig in signals:
            h.stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{h.started}'\nwait")
            command = subprocess.Popen([*h.box, *args], env=h.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            until = time.monotonic() + 15
            while len(h.pids()) < 2 and time.monotonic() < until:
                time.sleep(.02)
            command.send_signal(sig)
            assert command.wait(timeout=10) == -sig and len(h.pids()) == 2 and not h.stay(15) and not h.helpers(6), (args, sig, "programs stayed")
    h.run("hooks", "disable")


def check_serve_and_bad_timeout(h):
    asking = ["--provider", "amp", "--source", "cli"]
    h.run("source", "--provider", "amp", "--set", "cli")
    # A server answers late questions from what goes on in the background. When it ends, so do its programs.
    h.run("enable", "--provider", "amp")
    h.run("disable", "--provider", "codex")
    h.stand_in(f"/bin/sleep {HANGS} &\necho $! >> '{h.started}'\nwait")
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = subprocess.Popen([*h.box, "serve", "--port", str(port), "--request-timeout", "1", "--no-cost"],
                              env=h.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
        assert len(h.pids()) == 2 and all(map(alive, h.pids())), "the late check should go on"
        since = time.monotonic()
        server.send_signal(signal.SIGTERM)
        assert server.wait(timeout=10) == 0
        assert time.monotonic() - since < 2, "the server waited for its programs"
        with socket.socket() as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            s.bind(("127.0.0.1", port))
        assert not h.stay(15), "programs outlived the server"
        assert not h.helpers(3), "the clean-up outlived its work"
    finally:
        if server.poll() is None:
            server.kill()
            server.wait()
        h.stay(0)
    h.run("disable", "--provider", "amp")

    # One that answers in time is heard, with and without a limit.
    h.stand_in("echo 'Amp Free: $4/$10 remaining (replenishes +$0.42/hour)'")
    plain, limited = (json.loads(h.run("usage", *asking, "--no-cost", "--json", *more))[0]["usage"] for more in ([], ["--timeout", "20"]))
    assert plain["primary"]["usedPercent"] == limited["primary"]["usedPercent"] == 60, (plain, limited)
    for bad in ("-1", "soon", "86401"):
        for command in ("usage", "cards"):
            assert "--timeout takes" in h.run(command, *asking, "--timeout", bad, expected=1)


def check_login_shell_and_tcr(h):
    h.run("claude-statusline", "--provider", "claude", data=json.dumps({"rate_limits": {"five_hour": {"used_percentage": 20}}}))
    # A login shell that a limit cuts short must not hide Codex from the next call. This Codex is only where the shell knows.
    hidden, shell, codex = h.home / "nvm", h.home / "shell", h.home / "home" / ".codex"
    hidden.mkdir()
    codex.mkdir()
    ended = ".".join(base64.urlsafe_b64encode(json.dumps(x).encode()).decode().rstrip("=") for x in ({"alg": "none"}, {"exp": 1})) + ".x"
    (codex / "auth.json").write_text(json.dumps({"tokens": {"access_token": ended, "id_token": ended, "refresh_token": "invented", "account_id": "invented"}}))
    (hidden / "codex").write_text(f"""#!/bin/sh
echo $$ >> '{h.started}'
while read -r line; do case "$line" in
*'"id":1'*) echo '{{"id":1,"result":{{}}}}';;
*'"id":3'*) echo '{{"id":3,"result":{{"rateLimits":{{"primary":{{"usedPercent":12,"windowDurationMins":300,"resetsAt":{int(time.time()) + 9000}}}}}}}}}';;
esac; done
""")
    shell.write_text(f"#!/bin/sh\n/bin/sleep 1\necho\necho bloodbar-path\necho '{hidden}:/usr/bin:/bin'\necho bloodbar-path\n")
    for file in (hidden / "codex", shell):
        file.chmod(0o700)
    h.env["SHELL"] = str(shell)
    # The shell is asked only for providers that are on.
    h.run("enable", "--provider", "codex")
    h.started.unlink(missing_ok=True)
    codex_call = ["usage", "--provider", "codex", "--source", "oauth", "--no-cost", "--json"]
    h.run(*codex_call, "--timeout", "0.6", expected=3)
    assert not h.pids(), "Codex was found too early for this check"
    # Nor does the copy that asks wait longer when another BloodBar is asking the shell just now. The command would hide that by ending it.
    with open(h.folder / ".shell.path.lock", "a") as other:
        fcntl.flock(other, fcntl.LOCK_EX)
        since = time.monotonic()
        assert "No answer in time." in h.run("usage", "--lines", "--provider", "codex", "--source", "oauth", "--no-cost", "--timeout", "0.6")
        assert time.monotonic() - since < 3 and not h.pids()
    assert json.loads(h.run(*codex_call))[0]["usage"]["primary"]["usedPercent"] == 12 and len(h.pids()) == 1

    # A call with a limit asks the shell only for a program that it needs: the quota comes from a file here, and tcr is only where the
    # shell knows. Without time to look for it, it is not called missing.
    asked, tcr = h.home / "asked", h.home / "home" / ".config" / "tcr.json"
    (hidden / "tcr").write_text("#!/bin/sh\n")
    (hidden / "tcr").chmod(0o700)
    shell.write_text(f"#!/bin/sh\necho x >> '{asked}'\n/bin/sleep 1.5\necho\necho bloodbar-path\necho '{hidden}:/usr/bin:/bin'\necho bloodbar-path\n")
    h.run("enable", "--provider", "claude")
    (h.folder / "state.json").unlink()
    claude_call = ["usage", "--lines", "--provider", "claude", "--source", "statusline", "--no-cost", "--timeout", "1"]
    assert json.loads(h.run(*claude_call).splitlines()[-1])["usage"]["primary"]["usedPercent"] == 20 and not asked.exists()
    tcr.parent.mkdir()
    tcr.write_text("{}")
    h.run("set", "--provider", "claude", "--name", "CLAUDE_TCR", "--value", "on")
    told = json.loads(h.run(*claude_call).splitlines()[-1])
    assert told["usage"] and told["switchers"][0]["note"] == "tcr did not answer." and asked.exists(), told


def check_first_start_and_help(h):
    # Commands before the first start of the menu bar app leave files, but nobody has chosen anything yet, so the first start still searches.
    # Only macOS has the menu bar app and its first start.
    if sys.platform == "darwin":
        fresh, quiet = h.home / "fresh", h.home / "rules-fresh"
        quiet.write_text(h.rules.read_text() + '(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc"))\n')
        names = ("codex", "claude")
        for name in names:
            (h.tools / name).write_text(f"#!/bin/sh\necho {name} >> '{h.started}'\nexit 1\n")
            (h.tools / name).chmod(0o700)
        h.env.update(BLOODBAR_HOME=str(fresh), SHELL="/nothing")
        h.rules = quiet
        for args, code in ((["usage"], 3), (["cards"], 3), (["guard", "--provider", "codex"], 69), (["dashboard"], 0), (["diagnose", "--provider", "codex"], 3), (["cost"], 0)):
            shutil.rmtree(fresh, ignore_errors=True)
            h.started.unlink(missing_ok=True)
            h.run(*args, expected=code)
            left_over = sorted(x.name for x in fresh.iterdir())
            assert left_over and "config.json" not in left_over, (args, left_over)
            assert ("no-browser" in left_over) == h.started.exists() == (args != ["cost"]), (args, left_over)
            h.started.unlink(missing_ok=True)
            h.run("first-start")
            assert (fresh / "config.json").exists(), (args, "the first start took these files for use", left_over)
            assert json.loads((fresh / "config.json").read_text())["providers"] == list(names) and not h.started.exists(), args
        h.env["BLOODBAR_HOME"] = str(h.folder)

    # Help needs no settings, so it also works when they are damaged.
    (h.folder / "config.json").write_text("{")
    text = h.run("usage", "--help")
    assert text.startswith("bloodbar usage ") and "--account-index" in text and "bloodbar hooks" not in text


def _is_usage_timeout(x):
    return x[0]["error"] == "No answer in time."


def _is_guard_timeout(x):
    return x["unavailableReason"] == "timeout"


def _is_guard_fail_open(x):
    return x["decision"] == "unknown"


def _is_dashboard_timeout(x):
    return x["providers"][0]["error"]["message"] == "No answer in time."


def _is_cards_timeout(x):
    return "No answer in time." in x


def run_scenario(cli_src, fn, *args):
    with tempfile.TemporaryDirectory(prefix="bloodbar cli ") as folder:
        h = Harness(cli_src, Path(folder).resolve())
        fn(h, *args)


def check(cli, _home=None):
    asking = ["--provider", "amp", "--source", "cli"]
    hang_calls = [
        (["usage", *asking, "--no-cost", "--json"], 3, _is_usage_timeout),
        (["guard", *asking, "--json"], 69, _is_guard_timeout),
        (["guard", *asking, "--json", "--fail-open"], 0, _is_guard_fail_open),
        (["dashboard", "--provider", "amp", "--no-cost"], 0, _is_dashboard_timeout),
        (["cards", *asking, "--no-cost"], 3, _is_cards_timeout),
    ]
    tasks = [
        (check_accounts_and_formats, ()),
        *((check_hang_call, call) for call in hang_calls),
        (check_late_copy, ()),
        (check_saving_and_term, ()),
        (check_ctrl_c, ()),
        (check_pipe_reader, ()),
        (check_fast_and_forkbomb, ()),
        (check_hooks_and_desktop_signals, ()),
        (check_serve_and_bad_timeout, ()),
        (check_login_shell_and_tcr, ()),
        (check_first_start_and_help, ()),
    ]
    workers = min(len(tasks), max(4, os.cpu_count() or 4))
    # Separate processes keep fd tables isolated so Linux never hits ETXTBSY when copying/writing executables.
    with concurrent.futures.ProcessPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(run_scenario, cli, fn, *args) for fn, args in tasks]
        for fut in futures:
            fut.result()


if __name__ == "__main__":
    check(str(Path(sys.argv[1]).resolve()))
    print("Accounts, sources and time limits for one call passed, and no program stayed behind.")
