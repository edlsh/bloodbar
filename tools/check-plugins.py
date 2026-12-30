"""Check the bundled host through the public CLI. No live accounts or external HTTP."""
import http.server
import json
import os
from pathlib import Path
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading


class Data(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.server.received.append(self.path)
        if self.path == "/redirect":
            self.send_response(302)
            self.send_header("Location", "/unexpected")
        else:
            self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"used":17.5}')

    def log_message(self, *args):
        pass


def verify(binary, home, server):
    env = {"HOME": home, "BLOODBAR_HOME": home, "PATH": "/bin:/usr/bin",
           "UNRELATED": "do not inherit", "NODE_OPTIONS": "--invalid-option"}
    folder = Path(home, "providers")
    folder.mkdir()
    plugin = folder / "unit.js"
    origin = f"http://127.0.0.1:{server.server_port}"

    def cli(*args, ok=True):
        result = subprocess.run([binary, "plugins", *args], text=True, capture_output=True,
                                env=env, timeout=6, stdin=subprocess.DEVNULL)
        if (result.returncode == 0) != ok:
            raise AssertionError((args[0], result.returncode, result.stderr[:200]))
        return result.stdout

    def approve():
        info = json.loads(cli("inspect", "unit"))
        assert info["endpoints"] == [origin]
        cli("approve", "unit", info["digest"])

    def make(body):
        plugin.write_text('defineProvider({ id: "unit", name: "Meter", endpoints: [' +
                          json.dumps(origin) + '], settings: [{key:"TENANT",type:"plain"}], ' +
                          'async fetchUsage(ctx) { ' + body + ' }});')

    make("""if ([typeof require, typeof process, typeof fetch].some(k => k !== 'undefined'))
              throw Error('Unexpected global');
            const r = await ctx.http.getJSON('%s/' + ctx.settings.TENANT);
            return {primary:{usedPercent:r.json.used, windowMinutes:60}};""" % origin)
    (folder / "unit.json").write_text('{"TENANT":"usage"}')
    assert not json.loads(cli("list", "--json"))[0]["approved"]
    cli("fetch", "unit", ok=False)
    assert not server.received
    approve()
    assert json.loads(cli("fetch", "unit"))["usage"]["primary"]["usedPercent"] == 17.5
    make(f'await ctx.http.get("{origin}/redirect"); return {{primary:{{usedPercent:4}}}}')
    cli("fetch", "unit", ok=False)
    assert server.received == ["/usage"]
    approve()
    cli("fetch", "unit", ok=False)
    assert server.received == ["/usage", "/redirect"]
    make(f'await ctx.http.get("{origin}/denied", {{headers:{{Authorization:"invalid"}}}});')
    approve()
    cli("fetch", "unit", ok=False)
    make(f'await ctx.http.get("http://127.0.0.1:1/refused");')
    approve()
    cli("fetch", "unit", ok=False)
    assert server.received == ["/usage", "/redirect"]
    cli("disable", "unit")
    assert not json.loads(cli("inspect", "unit"))["approved"]
    plugin.write_text("while(true) {}")
    cli("inspect", "unit", ok=False)


def serve(handle):
    """Calls handle for every connection to a free port of this computer."""
    listener = socket.create_server(("127.0.0.1", 0))

    def loop():
        while True:
            try:
                client = listener.accept()[0]
            except OSError:
                return
            threading.Thread(target=guarded, args=(handle, client), daemon=True).start()
    threading.Thread(target=loop, daemon=True).start()
    return listener


def guarded(handle, client):
    try:
        handle(client)
    except OSError:
        pass
    finally:
        client.close()


def read_to(client, end):
    data = b""
    while not data.endswith(end):
        more = client.recv(1)
        if not more:
            break
        data += more
    return data


def pipe(a, b):
    try:
        while data := a.recv(65536):
            b.sendall(data)
    except OSError:
        pass
    finally:
        for end in (a, b):
            try:
                end.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass


def verify_proxy(binary, home):
    """service.test exists only behind the proxy, so an answer proves the way it took."""
    folder = Path(binary).resolve().parent
    host = next(p for p in (folder / "../Resources/plugins/host.mjs", folder / "plugins/host.mjs") if p.exists())
    node = next(p for p in ("/usr/bin/node", "/opt/homebrew/bin/node", "/usr/local/bin/node") if Path(p).exists())
    key, cert = Path(home, "key.pem"), Path(home, "cert.pem")
    subprocess.run([shutil.which("openssl"), "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=service.test",
                    "-extensions", "own", "-keyout", key, "-out", cert, "-config", "/dev/stdin"], check=True, capture_output=True, text=True,
                   input="[req]\ndistinguished_name=name\n[name]\n[own]\nsubjectAltName=DNS:service.test,DNS:localhost\nbasicConstraints=critical,CA:TRUE\n")
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(cert, key)
    asked = []

    def service(client):
        with tls.wrap_socket(client, server_side=True) as safe:
            asked.append(read_to(safe, b"\r\n\r\n").split(b"\r\n")[0].decode())
            safe.sendall(b'HTTP/1.1 200 OK\r\nContent-Length: 13\r\nConnection: close\r\n\r\n{"used":17.5}')
    back = serve(service)

    def join(client):
        with socket.create_connection(back.getsockname()) as other:
            threading.Thread(target=pipe, args=(other, client), daemon=True).start()
            pipe(client, other)

    def connect(client):
        line = read_to(client, b"\r\n\r\n").split(b"\r\n")[0].decode()
        asked.append(line)
        client.sendall(b"HTTP/1.1 200 Connection established\r\nX-Proxy: yes\r\n\r\n")
        join(client)

    # These two refuse and pass everything on all the same, so that only a look at their answer stops the request.
    def refuse(client):
        asked.append("refused " + read_to(client, b"\r\n\r\n").split(b"\r\n")[0].decode())
        client.sendall(b"HTTP/1.1 407 No\r\nContent-Length: 0\r\n\r\n")
        join(client)

    def secure(client):
        with tls.wrap_socket(client, server_side=True) as safe:
            connect(safe)

    def socks(client, code=0):
        assert client.recv(3) == b"\5\1\0"
        client.sendall(b"\5\0")
        head = client.recv(5)
        name = client.recv(head[4]).decode()
        port = int.from_bytes(client.recv(2), "big")
        asked.append(f"SOCKS {name}:{port}")
        client.sendall(bytes([5, code, 0, 1, 0, 0, 0, 0, 0, 0]))
        join(client)

    plugin = Path(home, "tunnel.js")
    plugin.write_text('defineProvider({ id: "tunnel", name: "Meter", endpoints: ["https://service.test"], settings: [], async fetchUsage(ctx) {'
                      ' const r = await ctx.http.getJSON("https://service.test/usage"); return {primary:{usedPercent:r.json.used}}; }});')
    env = {"PATH": "/usr/bin:/bin", "LANG": "C", "NODE_EXTRA_CA_CERTS": str(cert)}

    def run(mode, digest="", proxies=None, env=env):
        done = subprocess.run([node, "--no-warnings", host, plugin, mode, digest], text=True, capture_output=True, env=env, timeout=30,
                              input=json.dumps({"settings": {}, "secret": "", "proxies": proxies or {}}))
        return json.loads(done.stdout) if done.returncode == 0 else None
    digest = run("inspect")["digest"]
    for scheme, name, handle, first in [("http", "127.0.0.1", connect, "CONNECT service.test:443 HTTP/1.1"), ("https", "localhost", secure, "CONNECT service.test:443 HTTP/1.1"),
                                        ("socks5", "127.0.0.1", socks, "SOCKS service.test:443")]:
        asked.clear()
        port = serve(handle).getsockname()[1]
        got = run("fetch", digest, {"https://service.test": {"scheme": scheme, "host": name, "port": port}})
        assert got and got["primary"]["usedPercent"] == 17.5, (scheme, asked)
        assert asked == [first, "GET /usage HTTP/1.1"], (scheme, asked)
    asked.clear()
    port = serve(refuse).getsockname()[1]
    for proxy in ({"scheme": "http", "host": "127.0.0.1", "port": port}, {"scheme": "http", "host": "127.0.0.1", "port": 1}):
        assert run("fetch", digest, {"https://service.test": proxy}) is None
    assert asked == ["refused CONNECT service.test:443 HTTP/1.1"], asked
    asked.clear()
    unwilling = serve(lambda client: socks(client, 2)).getsockname()[1]
    assert run("fetch", digest, {"https://service.test": {"scheme": "socks5", "host": "127.0.0.1", "port": unwilling}}) is None
    assert asked == ["SOCKS service.test:443"], asked
    # Whoever runs the proxy could stand in for the service, so its certificate has to be one that this computer trusts.
    asked.clear()
    good = {"https://service.test": {"scheme": "http", "host": "127.0.0.1", "port": serve(connect).getsockname()[1]}}
    assert run("fetch", digest, good, {k: v for k, v in env.items() if k != "NODE_EXTRA_CA_CERTS"}) is None
    assert asked == ["CONNECT service.test:443 HTTP/1.1"], asked

    # The same through BloodBar itself, which has to hand the proxy on. A certificate of the test's own does not count there.
    space = Path(home, "space")
    (space / "providers").mkdir(parents=True)
    shutil.copy(plugin, space / "providers/tunnel.js")
    asked.clear()

    def cli(*args, **more):
        return subprocess.run([binary, "plugins", *args], text=True, capture_output=True, stdin=subprocess.DEVNULL, timeout=40,
                              env={"HOME": home, "BLOODBAR_HOME": str(space), "PATH": "/usr/bin:/bin", **more})
    cli("approve", "tunnel", json.loads(cli("inspect", "tunnel").stdout)["digest"])
    assert cli("fetch", "tunnel", https_proxy=f"http://127.0.0.1:{port}").returncode == 1
    assert asked == ["refused CONNECT service.test:443 HTTP/1.1"], asked
    bad = cli("fetch", "tunnel", https_proxy="http://me:hidden@127.0.0.1:1")
    assert bad.returncode == 1 and "No request was sent" in bad.stderr and "hidden" not in bad.stderr
    assert len(asked) == 1


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as home, http.server.HTTPServer(("127.0.0.1", 0), Data) as server:
        server.received = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            verify(sys.argv[1], home, server)
            verify_proxy(sys.argv[1], home)
        finally:
            server.shutdown()
    print("Plugin isolation, approval, HTTP, proxy and timeout checks passed.")
