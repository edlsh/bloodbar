"""Runs `bloodbar diagnose` as a user would, with invented secrets everywhere, and looks for them in what it prints and saves.

Usage: python3 -I tools/check-details.py PATH_TO_BINARY

A sandbox keeps the network and all installed programs out of reach, so nothing is asked and no real sign-in is used. The home folder and
the programs in it are made up here.
"""
import concurrent.futures
import fcntl
import json
import pathlib
import re
import stat
import subprocess
import sys
import tempfile
import time

SECRETS = ["sk-ant-ada", "ada-cookie", "ada@x.test", "Ada Example", "evil.example", "Ada Private"]
LOGIN = json.dumps({
    "claudeAiOauth": {"accessToken": "sk-ant-ada", "expiresAt": 9999999999999, "scopes": ["user:profile"]},
    "tokens": {"access_token": "sk-ant-ada", "account_id": "Ada Example"}, "email": "ada@x.test",
})


def main():
    program = str(pathlib.Path(sys.argv[1]).resolve(strict=True))
    with tempfile.TemporaryDirectory(prefix="bloodbar details ") as made:
        temp = pathlib.Path(made).resolve(strict=True)
        home = temp / "ada-home"
        tools = home / "secret-project" / "bin"
        data = home / "data"
        for folder in (tools, data, home / ".codex", home / ".claude"):
            folder.mkdir(parents=True)
        for name in ("codex", "claude", "agy", "grok"):
            tool = tools / name
            tool.write_text("#!/bin/sh\necho 'sk-ant-ada of Ada Example, ada@x.test, https://evil.example/?key=sk-ant-ada'\necho ada-cookie >&2\nexit 3\n")
            tool.chmod(stat.S_IRWXU)
        (home / ".codex" / "auth.json").write_text(LOGIN)
        (home / ".claude" / ".credentials.json").write_text(LOGIN)
        ids = ["codex", "claude", "antigravity", "grok", "openrouter", "cursor", "claude@Ada Private"]
        (data / "config.json").write_text(json.dumps({"providers": ids, "accounts": ["claude@Ada Private"]}))
        real_home = pathlib.Path.home().resolve()
        rules = temp / "rules"
        rules.write_text(f"""(version 1)
(allow default)
(deny network*)
(deny process-exec (subpath "/Applications") (subpath "/opt") (subpath "/usr/local") (subpath "{real_home}"))
(deny file-read* (subpath "{real_home}/Library") (subpath "{real_home}/.codex") (subpath "{real_home}/.claude"))
(allow process-exec (subpath "{temp}") (literal "{program}"))
""")
        env = {"HOME": str(home), "BLOODBAR_HOME": str(data), "SHELL": "/nothing", "PATH": f"{tools}:/usr/bin:/bin", "OPENROUTER_API_KEY": "sk-ant-ada", "LANG": "en_US.UTF-8"}

        def run(*args):
            return subprocess.run(["/usr/bin/sandbox-exec", "-f", str(rules), program, *args], env=env, cwd=temp, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=240)

        bad = []

        def clean(name, text):
            for word in [*SECRETS, str(temp), "ada-home", "secret-project"]:
                if word in text:
                    bad.append(f"{name} has {word!r}")

        said = run("diagnose")
        clean("the output", said.stdout + said.stderr)
        if said.returncode != 3:
            bad.append(f"exit code {said.returncode} instead of 3: {said.stderr[:300]}")
        for words in ("Sources tried", "Claude, an added account", "a folder from your PATH", "Folders searched for programs"):
            if words not in said.stdout:
                bad.append(f"the output lacks {words!r}")
        listed = run("diagnose", "--json")
        clean("the JSON", listed.stdout + listed.stderr)
        got = [x["provider"] for x in json.loads(listed.stdout)]
        if got != [x.split("@")[0] for x in ids]:
            bad.append(f"the JSON is about {got}")
        file = temp / "report.txt"
        saved = run("diagnose", "--provider", "codex", "--output", str(file))
        if saved.stdout or not file.is_file():
            bad.append("--output did not write only the file")
        else:
            clean("the file", file.read_text())
            if stat.S_IMODE(file.stat().st_mode) != 0o600:
                bad.append("others may read the file")
        if run("diagnose", "--provider", "nothing").returncode != 1:
            bad.append("an unknown provider is accepted")
        # `usage --json` is for programs, which should not have to know the details.
        if '"details":{' in run("usage", "--json", "--no-cost", "--provider", "codex").stdout:
            bad.append("usage --json has the record of the check")
        # The log is off, so nothing above has written one.
        log = data / "bloodbar.log"
        if log.exists():
            bad.append("there is a log although it is off")
        loud = run("usage", "--json", "--no-cost", "--verbose", "--provider", "codex,claude")
        clean("--verbose", loud.stderr)
        json.loads(loud.stdout)
        for words in ("codex: asking codex…", "codex: program codex: ", "claude: request api.anthropic.com: ", "claude: source claude: "):
            if words not in loud.stderr:
                bad.append(f"--verbose lacks {words!r}: {loud.stderr[:400]}")
        # A program that hangs: what BloodBar waits for is said before the answer.
        usual = (tools / "codex").read_text()
        (tools / "codex").write_text("#!/bin/sh\nexec /bin/sleep 4\n")
        started = time.monotonic()
        waiting = subprocess.Popen(["/usr/bin/sandbox-exec", "-f", str(rules), program, "usage", "--no-cost", "-v", "--provider", "codex"], env=env, cwd=temp, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        first = waiting.stderr.readline()
        told = time.monotonic() - started
        waiting.communicate(timeout=120)
        whole = time.monotonic() - started
        if first != "codex: asking codex…\n" or told > whole - 2:
            bad.append(f"--verbose said {first!r} after {told:.1f} of {whole:.1f} seconds")
        (tools / "codex").write_text(usual)
        if run("cost", "--verbose").returncode != 1:
            bad.append("cost takes --verbose")
        # A copy that the menu starts never touches the log: the menu would wait for its end.
        settings = json.loads((data / "config.json").read_text())
        (data / "config.json").write_text(json.dumps({**settings, "logLevel": "steps"}))
        run("usage", "--lines", "--no-cost", "--provider", "claude,codex")
        if log.exists():
            bad.append("a copy that is started with --lines writes the log")
        # Many programs at once. Nobody waits for the log, so entries may be missing, but every line is whole.
        asked = ["claude", "codex", "grok"]
        with concurrent.futures.ThreadPoolExecutor(12) as pool:
            for done in [pool.submit(run, "usage", "--no-cost", "--provider", ",".join(asked)) for _ in range(24)]:
                done.result()
        text = log.read_text()
        clean("the log", text)
        lines = text.splitlines()
        for line in lines:
            if not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z (claude|codex|grok)(: [a-z -]+|  (source|request|browser|program|folder) .+)", line):
                bad.append(f"the log has a damaged line: {line[:200]!r}")
        entries = lambda: re.findall(r"Z (claude|codex|grok): ", log.read_text() if log.exists() else "")
        if not text.endswith("\n") or not entries() or len(entries()) > 72 or entries() != asked * (len(entries()) // 3):
            bad.append(f"the entries in the log do not belong together: {entries()}")
        if stat.S_IMODE(log.stat().st_mode) != 0o600:
            bad.append("others may read the log")
        # Another program has the log all the time. No result may come later for it, and the entry is dropped at the end.
        for name, call in (("one provider", ["usage", "--no-cost", "--provider", "grok"]), ("three providers", ["usage", "--no-cost", "--provider", ",".join(asked)]),
                           ("a time limit", ["usage", "--no-cost", "--timeout", "20", "--provider", ",".join(asked)]), ("guard", ["guard", "--provider", "grok"]),
                           ("diagnose", ["diagnose", "--provider", "grok"]), ("cards", ["cards", "--no-cost", "--provider", "grok"]), ("dashboard", ["dashboard", "--no-cost", "--provider", "grok"])):
            log.unlink(missing_ok=True)
            # The best of three, because a busy Mac is slow at times.
            spent = {}
            for held in (False, True):
                with open(data / ".bloodbar.log.lock", "w") as turn:
                    if held:
                        fcntl.flock(turn, fcntl.LOCK_EX)
                        log.unlink(missing_ok=True)
                    times = []
                    for _ in range(3):
                        started = time.monotonic()
                        run(*call)
                        times.append(time.monotonic() - started)
                    spent[held] = min(times)
                    if not held and len(entries()) != 3 * len(call[-1].split(",")):
                        bad.append(f"{name}: the log has {entries()} after three calls")
                    if held and log.exists():
                        bad.append(f"{name}: written without the lock")
            if spent[True] > spent[False] + 0.4:
                bad.append(f"{name}: {spent[True]:.1f} s while the log is in use, and {spent[False]:.1f} s otherwise")
        # With a time limit each provider has a copy of its own. A program that hangs must not make its provider disappear.
        usual = (tools / "codex").read_text()
        (tools / "codex").write_text("#!/bin/sh\nexec /bin/sleep 30\n")
        late = run("diagnose", "--timeout", "3", "--verbose", "--provider", "codex,claude")
        clean("the output with a time limit", late.stdout + late.stderr)
        for words in ("codex: asking codex…", "claude: asking api.anthropic.com…"):
            if words not in late.stderr:
                bad.append(f"with --timeout, --verbose lacks {words!r}: {late.stderr[:300]}")
        # The record of the check that ran out of time is kept, so it says which program took so long.
        for words in ("Codex: ", "  codex: gave no answer", "Claude: no connection"):
            if words not in late.stdout:
                bad.append(f"with --timeout the output lacks {words!r}: {late.stdout[:300]}")
        if late.returncode != 3:
            bad.append(f"exit code {late.returncode} instead of 3 with --timeout: {late.stderr[:300]}")
        (tools / "codex").write_text(usual)
        if '"details":{' in run("usage", "--json", "--no-cost", "--timeout", "20", "--provider", "codex").stdout:
            bad.append("usage --json --timeout has the record of the check")
        one = run("diagnose", "--provider", "claude", "--account", "Ada Private")
        clean("the output for one account", one.stdout + one.stderr)
        if "Claude, an added account" not in one.stdout or "Codex" in one.stdout:
            bad.append(f"--account does not choose the account: {(one.stdout + one.stderr)[:300]}")
        # Every option that the program knows, taken from its source, so a new one is tried too. diagnose refuses it or stays clean.
        source = (pathlib.Path(__file__).resolve().parent.parent / "src" / "app" / "main.blood").read_text()
        plain, valued = re.findall(r'^ +((?:"[a-z0-9-]+" \| )+"[a-z0-9-]+") => (?:o\.flags\.insert|\{)', source[source.index("priv fn options("):source.index("priv fn say(")], re.M)
        named = {"provider", "account", "account-index", "all-accounts", "source", "timeout", "output", "json", "pretty", "fresh", "verbose"}
        values = {"provider": "claude", "account": "Ada Private", "account-index": "1", "source": "auto", "timeout": "20", "output": str(temp / "every.txt")}
        options = [(x, []) for x in re.findall(r'"([^"]+)"', plain)] + [(x, [values.get(x, "1")]) for x in re.findall(r'"([^"]+)"', valued)]
        if len(options) < 25 or not named <= {x for x, _ in options}:
            bad.append(f"the options in main.blood were not found: {options}")
        # The raw reports of the same accounts have secrets, so a way to them would be noticed here.
        raw = run("usage", "--lines", "--no-cost").stdout
        if "Ada Private" not in raw:
            bad.append("the raw reports have nothing to find, so this check proves nothing")
        for name, value in options:
            one = ["--provider", "claude"] if name in ("account", "account-index") else []
            for more in ([], ["--output", str(temp / "both.txt")], ["--timeout", "20"], ["--json"]):
                got = run("diagnose", *one, f"--{name}", *value, *more)
                said = got.stdout + got.stderr
                clean(f"diagnose --{name}", said)
                if name in named and got.returncode != 3:
                    bad.append(f"diagnose --{name} ends with {got.returncode}: {said[:200]!r}")
                if name not in named and (got.returncode != 1 or f"does not take --{name}" not in said):
                    bad.append(f"diagnose does not refuse --{name}, it ends with {got.returncode}: {said[:200]!r}")
        for file in ("every.txt", "both.txt"):
            clean(file, (temp / file).read_text())
        # All of that is in the log with every step, also the added account, which has only a number there.
        for file in (log, data / "bloodbar.old.log"):
            if file.exists():
                clean(file.name, file.read_text())
        if "Z claude 2: " not in log.read_text():
            bad.append("the log has no check of the added account")
        # The number of an account that is gone must not lead to the details of another one.
        for name in ("details-claude.txt", "details-claude-2.txt"):
            (data / name).write_text(name)
        gone = run("account", "remove", "--provider", "claude", "--name", "Ada Private")
        if gone.returncode or (data / "details-claude-2.txt").exists() or not (data / "details-claude.txt").exists():
            bad.append(f"the details of a removed account stay: {gone.stderr[:200]}")
        if "--output FILE" not in run("diagnose", "--help").stdout:
            bad.append("diagnose --help does not explain its flags")
        if "--show" in sys.argv:
            print(loud.stderr)
            print(said.stdout)
        if bad:
            sys.exit("\n".join(bad))
        print("bloodbar diagnose says what was tried, without the invented secrets, in the output, the JSON and the file. So do --verbose and the log.")


main()
