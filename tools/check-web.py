"""The menu app's web dashboard server, as the built program runs it: with an invented home folder, no provider and only on 127.0.0.1."""
from hashlib import sha256
from http.client import HTTPConnection, HTTPException
import json
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time

KEY, OTHER = "0123456789abcdef" * 4, "fedcba9876543210" * 4


def digest(key):
    """As feed_digest of feed.blood."""
    return sha256(f"Bearer {key}".encode()).hexdigest()


def check(cli, home):
    env = {"HOME": str(home), "BLOODBAR_HOME": str(home), "PATH": "/usr/bin:/bin"}
    with socket.socket() as spare:
        spare.bind(("127.0.0.1", 0))
        port = spare.getsockname()[1]
    running = []

    def save(**web):
        key = digest(web.pop("secret", KEY))
        text = json.dumps(dict(providers=[], web=dict(on=True, key=key, port=port) | web))
        fresh = home / "fresh"
        fresh.write_text(text)
        fresh.rename(home / "config.json")

    def start():
        child = subprocess.Popen([cli, "web", "serve"], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        running.append(child)
        return child

    def ask(path="/dashboard/v1/snapshot", key=KEY):
        """The status and the text, or 0 when the server gives no answer."""
        c = HTTPConnection("127.0.0.1", port, timeout=5)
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
        for child in running:
            if child.poll() is None:
                child.kill()
                child.wait()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="bloodbar test ") as folder:
        check(str(Path(sys.argv[1]).resolve()), Path(folder))
    print("The web dashboard's switch, key, address and end passed.")
