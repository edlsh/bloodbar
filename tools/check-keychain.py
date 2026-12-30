"""With Keychain access off, every command BloodBar starts runs without touching the Keychain.

A sandbox kills any process at its first Keychain call, so a killed command or a missing child report fails the check.
Invented settings, stand-in tools and no network. The control runs a few commands with access on and expects the kill."""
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

OFF = "Keychain access is off, so BloodBar cannot look for a sign-in or key there. Turn it on under Settings, Advanced."
KILLED = (-signal.SIGKILL, 128 + signal.SIGKILL)


def norm(text):
    return " ".join(text.split())


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def check(cli, node):
    cli = str(Path(cli).resolve())
    appdir = str(Path(cli).parent.parent.resolve())
    real = Path.home().resolve()
    node_paths, node_prefixes = [], []
    if node:
        for path in (node, str(Path(node).resolve())):
            if path not in node_paths:
                node_paths.append(path)
            for prefix in (str(Path(path).parent), str(Path(path).parent.parent)):
                if prefix not in ("", "/") and prefix not in node_prefixes:
                    node_prefixes.append(prefix)
    node_rule = "".join(f' (literal "{path}")' for path in node_paths)
    prefix_rule = "".join(f' (subpath "{prefix}")' for prefix in node_prefixes)
    with tempfile.TemporaryDirectory(prefix="bloodbar keychain ") as top:
        root = Path(top).resolve()
        rules = root / "rules"
        rules.write_text(f"""(version 1)
(allow default)
(deny process-exec (subpath "/Applications") (subpath "/opt") (subpath "/usr/local") (subpath "{real}") (literal "/usr/bin/open") (literal "/usr/bin/osascript"))
(allow process-exec (subpath "{root}") (subpath "{appdir}"){prefix_rule} (literal "{cli}"){node_rule})
(deny file-read* file-write* (subpath "{real}"))
(allow file-read* (subpath "{appdir}"){prefix_rule} (literal "{cli}"))
(deny lsopen appleevent-send job-creation)
(deny network-outbound)
(deny mach-lookup (global-name-prefix "com.apple.SecurityServer") (global-name-prefix "com.apple.securityd") (global-name-prefix "com.apple.secd") (with send-signal SIGKILL))
""")
        count = 0

        def run(name, args, off=True, extra=None, stdin="", plugin=False, approval=None, hold=None, no_config=False, expect_killed=False, wait=40):
            nonlocal count
            count += 1
            case = root / f"{count:02d}-{name}"
            home, folder, bins = case / "home", case / "folder", case / "bin"
            for path in (home, folder, bins):
                path.mkdir(parents=True)
            for tool in ("codex", "claude", "agy", "gemini", "muse"):
                path = bins / tool
                path.write_text(f'#!/bin/sh\necho "{tool} $*" >> "{case}/started"\necho "{tool} 1.2.3"\n')
                path.chmod(0o700)
            config = {"providers": ["claude", "zai", "cursor", "muse"], "accounts": ["zai@Work"]}
            if off:
                config["keychainOff"] = True
            if extra:
                config.update(extra)
            if not no_config:
                (folder / "config.json").write_text(json.dumps(config))
                (folder / "config.json").chmod(0o600)
            if plugin:
                providers = folder / "providers"
                providers.mkdir()
                (providers / "unit.js").write_text('defineProvider({"id":"unit","name":"Meter","endpoints":["https://example.invalid"],'
                    '"settings":[{"key":"SERVICE_KEY"}],'
                    'async fetchUsage(ctx) { return {primary: {usedPercent: 1}}; }});')
            if approval:
                (folder / "plugin-unit.enabled").write_text(approval)
            lock = None
            if hold:
                lock = open(folder / hold, "a+")
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            env = {"HOME": str(home), "BLOODBAR_HOME": str(folder), "SHELL": "/nothing",
                   "PATH": f"{bins}:/usr/bin:/bin", "COLUMNS": "80"}
            try:
                r = subprocess.run(["/usr/bin/sandbox-exec", "-f", str(rules), cli, *args], env=env,
                                   input=stdin, capture_output=True, text=True, timeout=wait)
            except subprocess.TimeoutExpired:
                raise AssertionError(f"{name}: {args} did not finish") from None
            finally:
                if lock:
                    fcntl.flock(lock, fcntl.LOCK_UN)
                    lock.close()
            if expect_killed:
                assert r.returncode in KILLED, (name, args, "was not stopped at the Keychain", r.returncode)
            else:
                assert r.returncode not in KILLED, (name, args, "touched the Keychain", r.returncode, r.stderr[-300:])
            return r, folder, case

        # Commands that a person or the menu app starts. With access off, none may be stopped at the Keychain.
        r, _, _ = run("usage-lines", ["usage", "--lines", "--no-cost"])
        rows = [json.loads(x) for x in r.stdout.splitlines() if x.strip()]
        assert sorted(x["provider"] for x in rows) == ["claude", "cursor", "muse", "zai"], rows
        assert all(x["kind"] == "keychain-off" and x["error"] == OFF and x["usage"] is None for x in rows), rows

        r, _, _ = run("usage", ["usage", "--no-cost", "--timeout", "20"])
        assert r.returncode == 3 and norm(r.stdout).count("Keychain access is off") >= 4, r.returncode

        r, _, _ = run("cards", ["cards", "--no-cost", "--timeout", "20"])
        assert r.returncode == 3 and "Failed:" in r.stdout and norm(r.stdout).count("Keychain access is off") >= 4

        r, _, _ = run("dashboard", ["dashboard", "--no-cost", "--timeout", "20"])
        page = json.loads(r.stdout)
        assert sorted(p["id"] for p in page["providers"]) == ["claude", "cursor", "muse", "zai"]
        assert all(p["error"]["message"] == OFF for p in page["providers"]), page["providers"]

        r, _, _ = run("guard", ["guard", "--provider", "claude", "--json", "--timeout", "20"])
        assert r.returncode == 69 and json.loads(r.stdout)["remainingPercent"] is None

        r, _, _ = run("diagnose", ["diagnose", "--provider", "claude", "--timeout", "20"])
        said = norm(r.stdout + r.stderr)
        assert r.returncode == 3 and "Keychain access is off" in said and "not opened, because Keychain access is off" in said

        r, _, _ = run("allow", ["allow", "--provider", "claude", "--name", "claude-code", "--lines", "--timeout", "20"])
        assert '"keychain-off"' in r.stdout

        r, _, _ = run("cost", ["cost"])
        assert r.returncode == 0 and "Claude" in r.stdout
        r, _, _ = run("providers", ["providers"])
        assert r.returncode == 0 and "claude" in r.stdout
        r, _, _ = run("profiles", ["profiles"])
        assert r.returncode == 0
        r, _, _ = run("hooks", ["hooks", "list"])
        assert r.returncode == 0 and "No hooks" in r.stdout
        r, _, _ = run("plugins-list", ["plugins", "list"])
        assert r.returncode == 0

        # Saving or deleting a key and removing an account are refused or wait, without reaching an item.
        r, _, _ = run("key-set", ["key", "set", "--provider", "zai"], stdin="invented-value\n")
        assert r.returncode == 1 and OFF in norm(r.stdout + r.stderr)
        r, folder, _ = run("key-delete", ["key", "delete", "--provider", "zai"])
        assert r.returncode == 0 and "Keychain access is off" in norm(r.stdout + r.stderr)
        assert json.loads((folder / "config.json").read_text())["keysToDelete"] == ["zai/Z_AI_API_KEY"]
        r, folder, _ = run("account-remove", ["account", "remove", "--provider", "zai", "--name", "Work"])
        saved = json.loads((folder / "config.json").read_text())
        assert r.returncode == 0 and "Keychain access is off" in norm(r.stdout + r.stderr) and saved["accounts"] == []
        assert saved["keysToDelete"] == ["zai@Work/Z_AI_API_KEY"]
        inspected, _, _ = run("plugin-inspect", ["plugins", "inspect", "unit"], plugin=True)
        assert inspected.returncode == 0, (inspected.returncode, inspected.stdout, inspected.stderr[-500:])
        digest = json.loads(inspected.stdout)["digest"]
        r, _, _ = run("plugin-secret", ["plugins", "secret", "set", "unit", "SERVICE_KEY"], stdin="invented-value\n", plugin=True, approval=digest)
        assert r.returncode == 1 and OFF in norm(r.stdout + r.stderr), (r.returncode, r.stdout, r.stderr)

        # The helper copies that BloodBar starts for the menu, the window and the setup.
        r, folder, case = run("first-start", ["first-start"], no_config=True)
        assert r.returncode == 0 and json.loads((folder / "config.json").read_text())["providers"] == ["codex", "claude", "antigravity"]
        assert not (case / "started").exists()
        r, _, case = run("tool-version", ["tool-version", "--provider", "codex"], extra={"providers": ["codex"]})
        assert r.returncode == 0 and "1.2.3" in r.stdout and "codex --version" in (case / "started").read_text()
        r, folder, _ = run("web-serve", ["web", "serve"], extra={"web": {"on": True, "host": "127.0.0.1", "port": free_port(), "key": "0123456789abcdef" * 4}}, wait=20)
        assert r.returncode == 0
        r, _, _ = run("feed-serve", ["feed", "serve"], wait=20)
        assert r.returncode in (0, 1)
        r, _, _ = run("widget-sync", ["widget-sync"])
        r, _, _ = run("update", ["update", "stage"])
        r, _, _ = run("claude-statusline", ["claude-statusline"], stdin=json.dumps({"rate_limits": {"five_hour": {"used_percentage": 20}}}))
        assert r.returncode == 0
        r, _, _ = run("antigravity-statusline", ["antigravity-statusline"], stdin=json.dumps({"rate_limits": {"five_hour": {"used_percentage": 20}}}))
        assert r.returncode == 0
        # The Settings window, the menu app and the notice helper show something on the screen, so they are not started here.
        # Their Keychain use is the same gate and the same `settings_app`/menu code, covered by the tests.

        # Control: with access on, a command that needs the Keychain is stopped at its first call. Cheap ones still run.
        for name, args in (("usage-on", ["usage", "--lines", "--provider", "claude", "--no-cost"]), ("guard-on", ["guard", "--provider", "claude"]),
                           ("key-delete-on", ["key", "delete", "--provider", "zai"]), ("account-on", ["account", "remove", "--provider", "zai", "--name", "Work"])):
            run(name, args, off=False, expect_killed=True)
        run("tool-version-on", ["tool-version", "--provider", "codex"], off=False)
        run("cost-on", ["cost"], off=False)


if __name__ == "__main__":
    node = next((p for p in ("/usr/bin/node", "/opt/homebrew/bin/node", "/usr/local/bin/node") if Path(p).exists()), None) or shutil.which("node")
    check(sys.argv[1], node)
    print("With Keychain access off, no command or helper reached the Keychain; with access on, the Keychain calls were stopped.")
