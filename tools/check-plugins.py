"""Check the bundled host through the public CLI. No live accounts or external HTTP."""
import http.server
import json
import os
from pathlib import Path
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


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as home, http.server.HTTPServer(("127.0.0.1", 0), Data) as server:
        server.received = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            verify(sys.argv[1], home, server)
        finally:
            server.shutdown()
    print("Plugin isolation, approval, HTTP and timeout checks passed.")
