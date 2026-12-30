"""Runs `bloodbar diagnose` as a user would, with invented secrets everywhere, and looks for them in what it prints and saves.

Usage: python3 -I tools/check-details.py PATH_TO_BINARY

A sandbox keeps the network and all installed programs out of reach, so nothing is asked and no real sign-in is used. The home folder and
the programs in it are made up here.
"""
import concurrent.futures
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
        # Many copies at once, as the menu starts them. Every line must be whole.
        settings = json.loads((data / "config.json").read_text())
        (data / "config.json").write_text(json.dumps({**settings, "logLevel": "steps"}))
        with concurrent.futures.ThreadPoolExecutor(12) as pool:
            for done in [pool.submit(run, "usage", "--lines", "--no-cost", "--provider", "claude,codex,grok") for _ in range(24)]:
                done.result()
        text = log.read_text()
        clean("the log", text)
        lines = text.splitlines()
        for line in lines:
            if not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z (claude|codex|grok)(: [a-z -]+|  (source|request|browser|program|folder) .+)", line):
                bad.append(f"the log has a damaged line: {line[:200]!r}")
        checks = sum(1 for line in lines if re.search(r"Z (claude|codex|grok): ", line))
        if not text.endswith("\n") or checks != 72:
            bad.append(f"the log has {checks} checks instead of 72")
        if stat.S_IMODE(log.stat().st_mode) != 0o600:
            bad.append("others may read the log")
        if "--show" in sys.argv:
            print(loud.stderr)
            print(said.stdout)
        if bad:
            sys.exit("\n".join(bad))
        print("bloodbar diagnose says what was tried, without the invented secrets, in the output, the JSON and the file. So do --verbose and the log.")


main()
