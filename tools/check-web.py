"""The menu app's web dashboard server, as the built program runs it: with an invented home folder and provider, only on 127.0.0.1."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import pwd
import socket
import subprocess
import sys
import tempfile
import threading
import time

KEY, OTHER = "0123456789abcdef" * 4, "fedcba9876543210" * 4


def digest(key):
    """As feed_digest of feed.blood."""
    return sha256(f"Bearer {key}".encode()).hexdigest()


class Slow(BaseHTTPRequestHandler):
    """Stands in for a provider's service. It answers only when the check lets it."""
    asked, go = threading.Event(), threading.Event()

    def do_GET(self):
        Slow.asked.set()
        Slow.go.wait(20)
        text = b'{"info":{"user_id":"u1","spend":1}}' if "key/info" in self.path else b'{"user_info":{"spend":4.5,"max_budget":9},"teams":[]}'
        self.send_response(200)
        self.send_header("Content-Length", str(len(text)))
        self.end_headers()
        self.wfile.write(text)

    def log_message(self, *_):
        pass


def check(cli, home):
    service = ThreadingHTTPServer(("127.0.0.1", 0), Slow)
    threading.Thread(target=service.serve_forever, daemon=True).start()
    env = {"HOME": str(home), "BLOODBAR_HOME": str(home), "PATH": "/usr/bin:/bin", "LITELLM_API_KEY": "invented",
           "LITELLM_BASE_URL": f"http://127.0.0.1:{service.server_port}"}
    # Out of reach: the Keychain and everything else of whoever runs this.
    real = Path(pwd.getpwuid(os.getuid()).pw_dir).resolve()
    guard = ["/usr/bin/sandbox-exec", "-p", f'(version 1)(allow default)(deny file-read-data (subpath "{real / "Library"}"))']
    with socket.socket() as spare:
        spare.bind(("127.0.0.1", 0))
        port = spare.getsockname()[1]
    running = []

    def save(**web):
        key = digest(web.pop("secret", KEY))
        text = json.dumps(dict(logLevel="checks", providers=web.pop("providers", []), accounts=web.pop("accounts", []), web=dict(on=True, key=key, port=port) | web))
        fresh = home / "fresh"
        fresh.write_text(text)
        fresh.rename(home / "config.json")

    def start():
        child = subprocess.Popen([*guard, cli, "web", "serve"], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        running.append(child)
        return child

    def ask(path="/dashboard/v1/snapshot", key=KEY):
        """The status and the text, or 0 when the server gives no answer."""
        c = HTTPConnection("127.0.0.1", port, timeout=15)
        try:
            c.request("GET", path, headers={"Authorization": f"Bearer {key}"})
            r = c.getresponse()
            return r.status, r.read().decode()
        except (OSError, HTTPException):
            return 0, ""
        finally:
            c.close()

    def ready():
        until = time.monotonic() + 10
        while ask("/health")[0] != 200:
            assert time.monotonic() < until, "the server does not answer"
            time.sleep(.05)

    def ends(child, code):
        # Closes standard input, as the end of the menu app does.
        said = child.communicate(timeout=10)[0].decode()
        assert child.returncode == code, (child.returncode, code)
        for secret in (KEY, OTHER):
            assert secret not in said and digest(secret) not in said, "the key was printed"
        return said

    try:
        # Off, without a key, or open to other devices without the user's word: it never listens.
        for web in (dict(on=False), dict(key=""), dict(host="0.0.0.0"), dict(host="example.com"), dict(port=80)):
            save(**web)
            child = start()
            assert child.wait(timeout=10) == 1, web
            assert ask("/health")[0] == 0, web
            ends(child, 1)

        save()
        child = start()
        ready()
        line = subprocess.run(["/bin/ps", "-Eww", "-o", "command=", "-p", str(child.pid)], capture_output=True, text=True).stdout
        assert "web serve" in line and KEY not in line and digest(KEY) not in line
        status, text = ask()
        assert status == 200 and "providers" in json.loads(text), (status, text[:400])
        assert ask(key=OTHER)[0] == 401 and ask("/usage", key="")[0] == 401
        # The settings count from the next request on, without a new start.
        save(secret=OTHER)
        assert ask()[0] == 401 and ask(key=OTHER)[0] == 200
        save(on=False)
        assert ask()[0] == 0 and ask("/")[0] == 0
        save()
        assert ask()[0] == 200

        # An account gives way to another one, which gets its number. Only the time says so, and it stays until the next change.
        seen = []
        for name in ("Lovelace", "Lovelace", "Byron"):
            save(providers=[f"litellm@{name}"], accounts=[f"litellm@{name}"], identity="none")
            status, text = ask("/dashboard/v1/snapshot?detail=shell")
            assert status == 200 and name not in text, (status, text[:300])
            shell = json.loads(text)
            seen.append((shell["settingsSince"], [row["id"] for row in shell["providers"]]))
            time.sleep(.01)
        assert seen[0] == seen[1] and seen[1][0] < seen[2][0] and seen[2][1] == ["litellm@2"] == seen[0][1], seen
        save()

        # Whoever still waits for a provider with an old key gets nothing.
        with ThreadPoolExecutor() as pool:
            # In this order, because readings within five seconds are shared until the settings change.
            for later, wanted in ((OTHER, 0), (KEY, 200)):
                Slow.asked.clear()
                Slow.go.clear()
                save(providers=["litellm"])
                waiting = pool.submit(ask, "/usage?refresh=1")
                try:
                    assert Slow.asked.wait(10), "the provider was not asked"
                    save(providers=["litellm"], secret=later)
                finally:
                    Slow.go.set()
                status, text = waiting.result(timeout=20)
                assert status == wanted and ("litellm" in text) == (wanted == 200), (later == KEY, status, text[:300])
        # The server writes the log. It also has the check whose answer nobody got.
        log, until = home / "bloodbar.log", time.monotonic() + 10
        while not log.exists() or log.read_text().count("Z litellm: worked\n") < 2:
            assert time.monotonic() < until, ("the server does not write the log", log.exists() and log.read_text())
            time.sleep(.05)
        # Every line, because a check that was under way when the settings changed is asked again.
        assert all(x.endswith("Z litellm: worked") for x in log.read_text().splitlines()), log.read_text()
        save()

        # A second one for the same settings folder gives way and spoils nothing.
        assert start().wait(timeout=10) == 1
        assert ask()[0] == 200 and not (home / "web.json").exists()
        ends(child, 0)
        assert ask("/health")[0] == 0

        # Another program has the port.
        with socket.socket() as taken:
            # Closed connections of the server before still count for a while.
            taken.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            taken.bind(("127.0.0.1", port))
            taken.listen()
            child = start()
            assert child.wait(timeout=10) == 1
            told = json.loads((home / "web.json").read_text())
            assert told["place"] == f"127.0.0.1:{port}" and "Another program" in told["problem"]
        child = start()
        ready()
        assert not (home / "web.json").exists()
        ends(child, 0)
    finally:
        service.shutdown()
        for child in running:
            if child.poll() is None:
                child.kill()
                child.wait()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="bloodbar test ") as folder:
        check(str(Path(sys.argv[1]).resolve()), Path(folder))
    print("The web dashboard's switch, key, address and end passed.")
