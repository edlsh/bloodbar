"""Runs `bloodbar diagnose` as a user would, with invented secrets everywhere, and looks for them in what it prints and saves.

Usage: python3 -I tools/check-details.py PATH_TO_BINARY

A sandbox keeps the network and all installed programs out of reach, so nothing is asked and no real sign-in is used. The home folder and
the programs in it are made up here.
"""
import json
import pathlib
import re
import stat
import subprocess
import sys
import tempfile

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
        # With a time limit each provider has a copy of its own. A program that hangs must not make its provider disappear.
        usual = (tools / "codex").read_text()
        (tools / "codex").write_text("#!/bin/sh\nexec /bin/sleep 30\n")
        late = run("diagnose", "--timeout", "3", "--provider", "codex,claude")
        clean("the output with a time limit", late.stdout + late.stderr)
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
        named = {"provider", "account", "account-index", "all-accounts", "source", "timeout", "output", "json", "pretty", "fresh"}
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
        # The number of an account that is gone must not lead to the details of another one.
        for name in ("details-claude.txt", "details-claude-2.txt"):
            (data / name).write_text(name)
        gone = run("account", "remove", "--provider", "claude", "--name", "Ada Private")
        if gone.returncode or (data / "details-claude-2.txt").exists() or not (data / "details-claude.txt").exists():
            bad.append(f"the details of a removed account stay: {gone.stderr[:200]}")
        if "--output FILE" not in run("diagnose", "--help").stdout:
            bad.append("diagnose --help does not explain its flags")
        if "--show" in sys.argv:
            print(said.stdout)
        if bad:
            sys.exit("\n".join(bad))
        print("bloodbar diagnose says what was tried, without the invented secrets, in the output, the JSON and the file.")


main()
