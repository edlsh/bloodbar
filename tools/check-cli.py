"""The flags of usage, guard, cards and dashboard through the built program.

Invented accounts, and a stand-in for one provider's program. A sandbox keeps installed programs and other computers out of reach."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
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

    # Help needs no settings, so it also works when they are damaged.
    (folder / "config.json").write_text("{")
    text = run("usage", "--help")
    assert text.startswith("bloodbar usage ") and "--account-index" in text and "bloodbar hooks" not in text


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="bloodbar cli ") as folder:
        check(str(Path(sys.argv[1]).resolve()), Path(folder).resolve())
    print("Accounts, sources and time limits for one call passed, and no program stayed behind.")
