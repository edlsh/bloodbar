"""Check the bundled host through the public CLI. No live accounts or external HTTP."""
import base64
import concurrent.futures
import hashlib
import http.server
import json
import os
from pathlib import Path
import resource
import shutil
import signal
import socket
import ssl
import stat
import subprocess
import sys
import tempfile
import threading
import time


class Data(http.server.BaseHTTPRequestHandler):
    def answer(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
        headers = {name.lower(): value for name, value in self.headers.items()}
        self.server.received.append(self.path)
        self.server.requests.append({"method": self.command, "headers": headers, "body": body})
        status, text = 200, '{"used":17.5}'
        extra = {}
        if self.path == "/redirect":
            status, extra = 302, {"Location": "/unexpected"}
        elif self.path == "/busy":
            status = 503 if self.server.received.count("/busy") % 2 else 200
            extra = {"Retry-After": "0"}
        elif self.path == "/limited":
            status, extra = 429, {"Retry-After": "0"}
        elif self.path == "/slow":
            time.sleep(1.5)
        elif self.path == "/reflect":
            text = headers.get("authorization", "")
        elif self.path == "/echo":
            extra = {"X-Echo": "you sent " + headers.get("authorization", "")}
        elif self.path == "/escaped":
            text = json.dumps({"got": headers.get("authorization", "")}).replace("/", "\\/")
        elif self.path == "/page":
            text = '<meta name="plan" content="Team"><b>12 of 40</b>'
        self.send_response(status)
        for name, value in extra.items():
            self.send_header(name, value)
        self.send_header("Set-Cookie", "session=invented")
        self.end_headers()
        self.wfile.write(text.encode())

    do_GET = do_POST = answer

    def log_message(self, *args):
        pass


class Plugins:
    """One invented plugin, `unit`, and the commands a user would type for it."""

    def __init__(self, binary, home, server):
        self.binary, self.server = binary, server
        self.env = {"HOME": home, "BLOODBAR_HOME": home, "PATH": "/bin:/usr/bin",
                    "UNRELATED": "do not inherit", "NODE_OPTIONS": "--invalid-option"}
        self.folder = Path(home, "providers")
        self.folder.mkdir()
        self.source = self.folder / "unit.js"
        self.values = Path(home, "plugin-storage", "unit.json")
        self.origin = f"http://127.0.0.1:{server.server_port}"
        # A key in the environment, even an empty one, keeps every check away from the Keychain.
        for name in ["SERVICE_KEY", "SECOND_KEY", "SPARE_KEY"]:
            self.key(name, "")

    def run(self, *args, ok=True, log=True):
        # The log belongs to the run that failed. A second run could pass.
        if ok and log and args[0] == "fetch" and "--log" not in args:
            args += ("--log",)
        result = subprocess.run([self.binary, "plugins", *args], text=True, capture_output=True,
                                env=self.env, timeout=90, stdin=subprocess.DEVNULL)
        if (result.returncode == 0) != ok:
            raise AssertionError(f"{' '.join(args)} ended with {result.returncode}\n{result.stderr[-4000:]}{result.stdout[-1000:]}")
        return result

    def cli(self, *args, ok=True):
        return self.run(*args, ok=ok).stdout

    def refused(self, *args):
        return self.run(*args, ok=False).stderr

    def inspect(self):
        return json.loads(self.cli("inspect", "unit"))

    def approve(self, *repeated):
        return self.cli("approve", "unit", self.inspect()["digest"], *repeated)

    def settings(self, **values):
        (self.folder / "unit.json").write_text(json.dumps(values))

    def key(self, name, value):
        self.env[f"BLOODBAR_PLUGIN_4_UNIT_{name}"] = value

    def make(self, body, **fields):
        manifest = {"id": "unit", "name": "Meter", "endpoints": [self.origin],
                    "settings": [{"key": "TENANT", "type": "plain"}], **fields}
        self.source.write_text("defineProvider({..." + json.dumps(manifest) + ", async fetchUsage(ctx) { " + body + " }});")

    def forget(self):
        """Removes the plugin's keys too, so it must never reach a real Keychain. Without one it says that keys may be left."""
        guard = []
        if sys.platform == "darwin":
            names = " ".join(f'(global-name "{x}")' for x in ["com.apple.SecurityServer", "com.apple.securityd", "com.apple.securityd.xpc", "com.apple.secd"])
            guard = ["/usr/bin/sandbox-exec", "-p", f"(version 1)(allow default)(deny mach-lookup {names})"]
        env = {k: v for k, v in self.env.items() if k not in ("DBUS_SESSION_BUS_ADDRESS", "XDG_RUNTIME_DIR")}
        done = subprocess.run([*guard, self.binary, "plugins", "forget", "unit"], text=True, capture_output=True, env=env, timeout=90, stdin=subprocess.DEVNULL)
        assert done.returncode == 1 and "stored values of unit are gone" in done.stdout and "still there" in done.stderr, done
        return done.stderr

    def usage(self):
        return json.loads(self.cli("fetch", "unit"))["usage"]

    def rows(self):
        return {row["label"]: json.loads(row["value"]) for part in self.usage()["details"] for row in part["rows"]}


def verify_isolation(p):
    received = p.server.received
    p.make("""if ([typeof require, typeof process, typeof fetch].some(k => k !== 'undefined'))
                throw Error('Unexpected global');
              const r = await ctx.http.getJSON('%s/' + ctx.settings.TENANT);
              return {primary:{usedPercent:r.json.used, windowMinutes:60}};""" % p.origin)
    p.settings(TENANT="usage")
    assert not json.loads(p.cli("list", "--json"))[0]["approved"]
    p.cli("fetch", "unit", ok=False)
    assert not received
    info = p.inspect()
    assert info["endpoints"] == [p.origin]
    # An approval from BloodBar 0.11 and earlier stays valid, as long as a plugin asks for nothing new.
    before = [p.source.read_text(), {"id": "unit", "name": "Meter", "endpoints": [p.origin], "auth": None,
                                     "plain": ["TENANT"], "capabilities": []}]
    assert info["digest"] == hashlib.sha256(json.dumps(before, separators=(",", ":")).encode()).hexdigest()
    p.approve()
    assert p.usage()["primary"]["usedPercent"] == 17.5
    # As people type it, without the log.
    plain = p.run("fetch", "unit", log=False)
    assert json.loads(plain.stdout)["usage"]["primary"]["usedPercent"] == 17.5 and not plain.stderr
    del received[1:]
    p.make(f'await ctx.http.get("{p.origin}/redirect"); return {{primary:{{usedPercent:4}}}}')
    p.cli("fetch", "unit", ok=False)
    assert received == ["/usage"]
    p.approve()
    p.cli("fetch", "unit", ok=False)
    assert received == ["/usage", "/redirect"]
    for header in ["Authorization", "Host", "Cookie", "Accept-Encoding"]:
        p.make(f'await ctx.http.get("{p.origin}/denied", {{headers:{{"{header}":"invalid"}}}});')
        p.approve()
        assert "header" in p.refused("fetch", "unit")
    p.make('await ctx.http.get("http://127.0.0.1:1/refused");')
    p.approve()
    assert "does not declare" in p.refused("fetch", "unit")
    assert received == ["/usage", "/redirect"]
    p.cli("disable", "unit")
    assert not p.inspect()["approved"]
    # A script that never ends, and one that is wrong, are different troubles.
    p.source.write_text("while(true) {}")
    assert "took too long" in p.refused("inspect", "unit")
    p.source.write_text("damaged(")
    assert "Invalid" in p.refused("inspect", "unit")


HELPERS = """
const rows = [], row = (label, value) => rows.push({label, value: JSON.stringify(value ?? null)});
const caught = f => { try { f(); return "nothing"; } catch (e) { return e.message; } };
const at = ORIGIN;
row("plain", [ctx.settings.get("TENANT"), ctx.setting("TENANT"), ctx.settings.TENANT, ctx.settings.get("EMPTY")]);
row("undeclared", caught(() => ctx.settings.get("OTHER")));
row("numbers", [ctx.pct(1, 4), ctx.pct(9, 4), ctx.pct(1, 0), ctx.amountFromPercent(25, 80), ctx.finiteNumber(" 1.5 "), ctx.finiteNumber(true)]);
row("labels", [ctx.isDetailLabel("Plan"), ctx.isDetailLabel(" "), ctx.isDetailLabel("x".repeat(121)), ctx.isDetailLabel(4)]);
row("money", [ctx.format.currency(49.585, "USD"), ctx.format.currency(-0, "USD"), ctx.format.currency(1234.5, "CNY"), ctx.format.usd(-1234.5)]);
row("figures", [ctx.format.number(1234567.891), ctx.format.number(2, {minimumFractionDigits: 2}), ctx.format.monthDay("2026-08-10T12:00:00Z")]);
row("months", ctx.date.addMonths(ctx.date.iso("2026-01-31T12:00:00Z"), 1, "UTC"));
const reset = ctx.date.nextDailyReset("UTC", 9);
row("reset", [reset.getUTCHours(), reset > ctx.date.now(), reset - ctx.date.now() <= 86400000]);
row("bad zone", caught(() => ctx.date.nextDailyReset("Not/A_Zone", 9)) !== "nothing");
row("zone", typeof ctx.env.timeZone);
row("token", ctx.jwt.decode(TOKEN));
ctx.cache.set("k", {n: 1}, 60); ctx.cache.set("gone", 1, 0);
row("cache", [ctx.cache.get("k"), ctx.cache.get("gone") ?? "none"]);
const page = (await ctx.http.get(at + "/page")).bodyText;
row("page", [ctx.html.metaContent(page, "plan"), ctx.html.matchFirst(page, "(\\\\d+) of"), ctx.html.matchFirst(page, "absent")]);
const form = await ctx.http.post(at + "/form", {form: {a: "1 & 2", "b": "ü"}});
const sent = await ctx.http.postJSON(at + "/json", {body: {q: 1}, headers: {"User-Agent": "unit", "X-Version": "2"}});
row("posts", [form.status, form.url === at + "/form", sent.json.used, "set-cookie" in form.headers]);
row("status", [caught(() => ctx.http.checkStatus(204)), caught(() => ctx.http.checkStatus(204, {only200: true})), caught(() => ctx.http.checkStatus(429, {rateLimitMessage: "Later"}))]);
row("again", (await ctx.http.get(at + "/busy", {retryPolicy: "transientIdempotent"})).status);
const both = await ctx.http.getWithOptional(at + "/usage", at + "/page", {optionalBudgetSeconds: 5});
const one = await ctx.http.getWithOptional(at + "/usage", {url: at + "/slow", method: "POST", body: {}});
row("optional", [both.optional.bodyText === page, one.status, one.optional]);
const [x, y] = await Promise.all([ctx.http.getJSON(at + "/usage"), ctx.http.getJSON(at + "/usage")]);
row("together", x.json.used + y.json.used);
const failed = await ctx.http.get(at + "/limited").catch(e => [e instanceof Error, e.status, e.transportClass, e.retryable]);
row("failure", failed);
ctx.log("noted", {n: 2});
return {details: [{title: "All", rows}]};
"""


def verify_helpers(p):
    payload = base64.urlsafe_b64encode(json.dumps({"plan": "Plüs"}, ensure_ascii=False).encode()).decode().rstrip("=")
    p.make(HELPERS.replace("ORIGIN", json.dumps(p.origin)).replace("TOKEN", json.dumps(f"e30.{payload}.sig")),
           settings=[{"key": "TENANT", "type": "plain"}, {"key": "EMPTY", "type": "plain"}])
    p.approve()
    del p.server.requests[:]
    rows = p.rows()
    assert rows["plain"] == ["usage", "usage", "usage", None]
    assert "not declared" in rows["undeclared"]
    assert rows["numbers"] == [25, 100, 100, 20, 1.5, None]
    assert rows["labels"] == [True, False, False, False]
    assert rows["money"] == ["$49.58", "-$0.00", "CN¥1,234.50", "-$1,234.50"]
    assert rows["figures"] == ["1,234,567.891", "2.00", "Aug 10"]
    assert rows["months"] == "2026-02-28T12:00:00.000Z"
    assert rows["reset"] == [9, True, True]
    assert rows["bad zone"] is True and rows["zone"] == "string"
    assert rows["token"] == {"plan": "Plüs"}
    assert rows["cache"] == [{"n": 1}, "none"]
    assert rows["page"] == ["Team", "12", None]
    assert rows["posts"] == [200, True, 17.5, False]
    assert rows["status"] == ["nothing", "HTTP 204", "Later"]
    assert rows["again"] == 200
    assert rows["optional"] == [True, 200, None]
    assert rows["together"] == 35
    assert rows["failure"] == [True, 429, "http", True]
    form, sent = [r for r in p.server.requests if r["method"] == "POST"][:2]
    assert form["headers"]["content-type"] == "application/x-www-form-urlencoded"
    assert form["body"] == "a=1%20%26%202&b=%C3%BC"
    assert json.loads(sent["body"]) == {"q": 1}
    assert (sent["headers"]["user-agent"], sent["headers"]["x-version"]) == ("unit", "2")
    assert 'unit: noted {"n":2}' in p.run("fetch", "unit", "--log").stderr
    # A failure that the plugin names is shown. Any other error can contain an answer of the service.
    p.make('throw ctx.fail.rateLimited("Too many checks");')
    p.approve()
    assert p.refused("fetch", "unit").strip() == "The plugin says: Too many checks"
    p.make('throw new Error("private detail");')
    p.approve()
    assert "private detail" not in p.refused("fetch", "unit")
    assert "private detail" in p.refused("fetch", "unit", "--log")
    # One repetition of the whole run, when the plugin asks for it.
    p.make('if ((await ctx.http.get("%s/busy")).status) return {primary: {usedPercent: 3}};' % p.origin)
    p.approve()
    assert p.usage()["primary"]["usedPercent"] == 3


FIGURES = {
    "primary": {"usedPercent": 140, "title": "Requests", "resetDescription": "every Monday", "quotaLimit": 500, "quotaUnit": "requests"},
    "extraWindows": [{"id": "daily", "title": "Daily", "window": {"usedPercent": 12}},
                     {"id": "team", "title": "Team", "usedPercent": 0, "usageKnown": False}],
    "cost": {"used": 8.5, "limit": 20, "currency": "EUR", "period": "This month", "balance": 11.5},
    "costUsage": {"currency": "USD", "historyDays": 7, "windowEnd": "2026-12-28", "entries": [
        {"date": "2026-12-28", "model": "a", "inputTokens": 10, "outputTokens": 5, "cacheReadTokens": 4, "requests": 1, "cost": 0.5},
        {"date": "2026-12-28", "model": "a", "inputTokens": 20, "outputTokens": 5, "requests": 2, "cost": 1, "estimatedCost": 1},
        {"date": "2026-12-22", "inputTokens": 1, "outputTokens": 1, "requests": 1, "cost": 0.25}]},
    "identity": {"email": "someone@example.com", "loginMethod": "Team"},
    "subscriptionRenewsAt": "2027-01-15T00:00:00Z",
    "dataConfidence": "estimated",
    "details": [{"title": "Pools", "rows": [{"label": "Pool", "value": "8 of 10", "secondaryValue": "2 left", "progress": 0.8,
                                              "pace": 0.5, "severity": "critical", "usageValue": 8}],
                 "chart": {"kind": "line", "title": "Spend", "unit": "USD", "points": [{"label": "Mon", "value": 1.5}]}}],
}


def verify_figures(p):
    def answer(data, **fields):
        p.make("return " + json.dumps(data), **fields)
        p.approve()

    answer(FIGURES)
    got = p.usage()
    assert (got["primary"]["usedPercent"], got["primary"]["resetDescription"], got["primary"]["quotaLimit"]) == (100, "every Monday", 500)
    assert [(e["id"], e["window"]["usedPercent"], e["usageKnown"]) for e in got["extraWindows"]] == [("daily", 12, True), ("team", 0, False)]
    assert (got["cost"]["currency"], got["cost"]["period"], got["cost"]["balance"]) == ("EUR", "This month", 11.5)
    spent = got["costUsage"]
    assert [(e["date"], e.get("model"), e["inputTokens"], e["requests"], e["cost"]) for e in spent["entries"]] == [
        ("2026-12-22", None, 1, 1, 0.25), ("2026-12-28", "a", 30, 3, 1.5)]
    assert spent["historyLabel"] == "Last 7 days"
    assert got["identity"]["email"] == "someone@example.com"
    # Nobody knows this price, which is something else than free.
    p.make('return {costUsage: {currency: "USD", historyDays: 1, windowEnd: "2026-12-28", entries: [{date: "2026-12-28", inputTokens: 5, outputTokens: 1, requests: 3, cost: null}]}};')
    p.approve()
    entry = p.usage()["costUsage"]["entries"][0]
    assert (entry["cost"], entry["unpricedRequestCount"], entry["requests"]) == (0, 3, 3)
    assert got["subscriptionRenewsAt"] == 1799971200000
    assert got["dataConfidence"] == "estimated"
    row, chart = got["details"][0]["rows"][0], got["details"][0]["chart"]
    assert (row["secondaryValue"], row["progress"], row["pace"], row["severity"], row["usageValue"]) == ("2 left", 0.8, 0.5, "critical", 8)
    assert (chart["kind"], chart["points"][0]["value"]) == ("line", 1.5)
    answer(FIGURES, snapshotPolicy={"percent": "preserve-overage"})
    assert p.usage()["primary"]["usedPercent"] == 140
    answer({"usage": {"identity": {"organization": "Acme"}}})
    assert p.usage()["identity"]["organization"] == "Acme"
    answer({"empty": True})
    assert p.usage()["empty"] is True
    wrong = [({}, "must contain"), ({"primary": {"usedPercent": "4"}}, "primary.usedPercent"),
             ({"primary": {"usedPercent": 4, "resetsAt": "soon"}}, "primary.resetsAt"),
             ({"details": [{"rows": [{"label": "a", "value": "b", "severity": "bad"}]}]}, "severity"),
             ({"costUsage": {**FIGURES["costUsage"], "historyDays": 3}}, "declared days"),
             ({"cost": {"used": 1, "currency": "euro"}}, "currency")]
    for data, reason in wrong:
        answer(data)
        assert reason in p.refused("fetch", "unit"), data


def verify_address_and_keys(p):
    entered = {"setting": "BASE_URL", "policy": "https-or-private-network-http"}
    service = dict(endpoints=[entered], auth={"type": "bearer", "secret": "SERVICE_KEY"},
                   settings=[{"key": "BASE_URL", "type": "plain"}, {"key": "SERVICE_KEY"}, {"key": "SECOND_KEY"}, {"key": "SPARE_KEY"}])
    body = """const second = ctx.settings.getSecret("SECOND_KEY"), own = ctx.settings.getSecret("SERVICE_KEY");
              await ctx.http.get(ctx.settings.get("BASE_URL") + "/usage", {headers: {"X-Second": second}});
              ctx.log(second, own);
              return {identity: {loginMethod: own, organization: String(ctx.settings.getSecret("SPARE_KEY"))}};"""
    p.make(body, **service)
    p.settings()
    assert p.inspect()["missingSettings"] == ["BASE_URL"]
    assert "BASE_URL" in p.refused("approve", "unit", p.inspect()["digest"])
    for address in ["http://example.com", "http://0.0.0.0", "ftp://10.0.0.1", "http://user:word@10.0.0.1", "nothing"]:
        p.settings(BASE_URL=address)
        assert p.inspect()["missingSettings"] == ["BASE_URL"], address
    for address, local in [("https://example.com/path", []), ("http://10.1.2.3:8080", ["http://10.1.2.3:8080"]), ("http://box.local", ["http://box.local"])]:
        p.settings(BASE_URL=address)
        assert p.inspect().get("localEndpoints", []) == local, address
    p.settings(BASE_URL=p.origin + "/")
    info = p.inspect()
    assert (info["endpoints"], info["localEndpoints"], info["readableKeys"]) == ([p.origin], [p.origin], ["SECOND_KEY", "SPARE_KEY"])
    assert "Repeat" in p.refused("approve", "unit", info["digest"])
    assert "Repeat" in p.refused("approve", "unit", info["digest"], "http://127.0.0.1:1")
    p.settings(BASE_URL=p.origin)
    p.approve(p.origin)
    p.key("SECOND_KEY", "invented-second-key")
    assert "SERVICE_KEY" in p.refused("fetch", "unit")
    p.key("SERVICE_KEY", "invented-service-key")
    del p.server.requests[:]
    fetched = p.run("fetch", "unit", "--log")
    headers = p.server.requests[0]["headers"]
    assert (headers["authorization"], headers["x-second"]) == ("Bearer invented-service-key", "invented-second-key")
    who = json.loads(fetched.stdout)["usage"]["identity"]
    assert who["organization"] == "null" and "invented" not in who["loginMethod"]
    assert "invented" not in fetched.stderr and "[key]" in fetched.stderr
    for header in ["Cookie", "Host", "Proxy-Authorization", "Content-Type", "X Y"]:
        p.make(body, **{**service, "auth": {"type": "header", "header": header, "secret": "SERVICE_KEY"}})
        p.cli("inspect", "unit", ok=False)
    p.make(body, **{**service, "auth": {"type": "header", "header": "unit-api-key", "secret": "SERVICE_KEY"}})
    p.approve(p.origin)
    p.run("fetch", "unit")
    assert p.server.requests[-1]["headers"]["unit-api-key"] == "invented-service-key"
    p.make(body, **service)
    p.approve(p.origin)
    # Another address is another approval, also when the source stays the same.
    count = len(p.server.received)
    p.settings(BASE_URL="http://127.0.0.1:1")
    assert not p.inspect()["approved"]
    assert "approve" in p.refused("fetch", "unit")
    assert len(p.server.received) == count
    p.settings(BASE_URL=p.origin)
    assert p.inspect()["approved"]
    # Neither key can leave through the answer, and the one of the host not through the service either.
    p.make('return {identity: {loginMethod: ctx.settings.getSecret("SECOND_KEY")}};', **service)
    p.approve(p.origin)
    assert "contains a key" in p.refused("fetch", "unit")
    p.make('const r = await ctx.http.get(ctx.settings.BASE_URL + "/reflect"); return {identity: {loginMethod: r.bodyText}};', **service)
    p.approve(p.origin)
    assert "sent the key back" in p.refused("fetch", "unit")
    p.make('const r = await ctx.http.get(ctx.settings.BASE_URL + "/echo"); return {identity: {loginMethod: r.headers["x-echo"].slice(9, 30)}};', **service)
    said = p.approve(p.origin)
    assert "sent the key back" in p.refused("fetch", "unit")
    assert f"SERVICE_KEY with every request, to each of these addresses: {p.origin}" in said and "can read SECOND_KEY, SPARE_KEY itself" in said
    p.key("SERVICE_KEY", 'invented/service+key"1')
    p.make('const r = await ctx.http.getJSON(ctx.settings.BASE_URL + "/escaped"); return {identity: {loginMethod: r.json.got.slice(7, 20)}};', **service)
    p.approve(p.origin)
    assert "sent the key back" in p.refused("fetch", "unit")
    p.key("SERVICE_KEY", "invented-service-key")
    # A key of the host needs HTTPS where the plugin's own source names the address.
    p.make(body, **{**service, "endpoints": [p.origin]})
    p.cli("inspect", "unit", ok=False)
    p.make("return {primary: {usedPercent: 1}}", **{**service, "endpoints": [{**entered, "policy": "https-or-loopback-http"}]})
    assert p.inspect()["missingSettings"] == ["BASE_URL"]


def verify_storage(p):
    keyed = [{"key": "SECOND_KEY"}]
    p.key("SECOND_KEY", "invented-second-key")
    body = """const n = Number(ctx.storage.get("runs") ?? 0) + 1;
              ctx.storage.set("runs", String(n)); ctx.storage.set("old", "x"); ctx.storage.remove("old");
              return {primary: {usedPercent: n}};"""
    p.make(body, settings=keyed)
    p.approve()
    p.cli("fetch", "unit", ok=False)
    assert not p.values.exists()
    p.make(body, settings=keyed, capabilities=["persistent-storage"])
    assert not p.inspect()["approved"]
    p.approve()
    assert [p.usage()["primary"]["usedPercent"] for _ in range(3)] == [1, 2, 3]
    assert json.loads(p.values.read_text()) == {"version": 1, "values": {"runs": "3"}}
    assert stat.S_IMODE(p.values.stat().st_mode) == 0o600
    assert stat.S_IMODE(p.values.parent.stat().st_mode) == 0o700
    assert [stat.S_IMODE(f.stat().st_mode) for f in p.values.parent.iterdir()] == [0o600, 0o600]
    saved = p.values.read_text()
    # Replacing the functions inside of the sandbox does not help: the host checks again.
    around = "const has = String.prototype.includes; String.prototype.includes = () => false;"
    for change in ['ctx.storage.set("k", ctx.settings.getSecret("SECOND_KEY"));', 'ctx.storage.set("k", "x".repeat(16385));',
                   'ctx.storage.set("", "x");', 'ctx.storage.set("k", 4);']:
        p.make(change + "return {primary: {usedPercent: 1}}", settings=keyed, capabilities=["persistent-storage"])
        p.approve()
        p.cli("fetch", "unit", ok=False)
        assert p.values.read_text() == saved, change
    # What fits before a refused value stays, because each value is stored at once.
    p.make('for (let i = 0; i < 65; i++) ctx.storage.set("k" + i, "");', settings=keyed, capabilities=["persistent-storage"])
    p.approve()
    p.cli("fetch", "unit", ok=False)
    kept = json.loads(p.values.read_text())["values"]
    assert len(kept) == 64 and kept["runs"] == "3" and "k63" not in kept
    p.values.write_text(saved)
    p.make(around + 'ctx.storage.set("k", ctx.settings.getSecret("SECOND_KEY")); return {primary: {usedPercent: 1}}',
           settings=keyed, capabilities=["persistent-storage"])
    p.approve()
    p.run("fetch", "unit")
    assert p.values.read_text() == saved
    # Values also survive a run that fails later, and a damaged file is never replaced.
    p.make('ctx.storage.set("seen", "yes"); throw ctx.fail.apiFailure("Down");', settings=keyed, capabilities=["persistent-storage"])
    p.approve()
    assert p.refused("fetch", "unit").strip() == "The plugin says: Down"
    assert json.loads(p.values.read_text())["values"] == {"runs": "3", "seen": "yes"}
    p.values.write_text("damaged")
    assert "stored values" in p.refused("fetch", "unit")
    assert p.values.read_text() == "damaged"


def verify_menu(p):
    """What the menu does with a plugin, without a menu: turn it on, ask it, change it."""
    home = p.folder.parent
    listed, config = home / "plugins.json", home / "config.json"

    def ask():
        result = subprocess.run([p.binary, "usage", "--lines", "--provider", "plugin:unit"], text=True, capture_output=True,
                                env=p.env, timeout=30, stdin=subprocess.DEVNULL)
        return json.loads(result.stdout)

    look = {"icon": {"monogram": "U1", "tint": "#336699"}}
    p.make("return {primary: {usedPercent: 12, title: 'Requests'}}", **look)
    p.cli("show", "unit", ok=False)
    assert not listed.exists()
    count = len(p.server.received)
    assert ask()["kind"] == "permission-denied"
    p.approve()
    assert ask()["kind"] == "permission-denied"
    p.cli("show", "unit")
    entry = json.loads(listed.read_text())["plugins"][0]
    assert (entry["id"], entry["name"], entry["letters"], entry["color"], entry["background"]) == ("unit", "Meter", "U1", 0x336699, False)
    report = ask()
    assert (report["provider"], report["usage"]["primary"]["usedPercent"], report["error"]) == ("plugin:unit", 12, "")
    assert "mask" not in entry
    if sys.platform == "darwin":
        # The left half is solid. The shape is stored from the bottom up, 0 where it is solid.
        half = '<svg viewBox="0 0 16 16"><path d="M0 0h8v16H0z"/></svg>'
        p.make("return {primary: {usedPercent: 12, title: 'Requests'}}", icon={"monogram": "U1", "svg": half})
        p.approve()
        p.cli("show", "unit")
        shape = base64.b64decode(json.loads(listed.read_text())["plugins"][0]["mask"])
        assert len(shape) == 1024 and (shape[0], shape[15], shape[16], shape[1023]) == (0, 0, 255, 255)
        p.make("return {primary: {usedPercent: 12, title: 'Requests'}}", icon={"svg": half.replace("<path", "<image/><path")})
        p.approve()
        p.cli("show", "unit")
        assert "mask" not in json.loads(listed.read_text())["plugins"][0]
        p.make("return {primary: {usedPercent: 12, title: 'Requests'}}", **look)
        p.approve()
    p.cli("show", "unit", "--background")
    assert json.loads(listed.read_text())["plugins"][0]["background"] is True
    # No other command knows it as a provider, so none can save a key for it or change its settings.
    for command in (["enable"], ["key", "set"], ["key", "delete"], ["set", "--name", "X", "--value", "y"], ["login"], ["account", "add", "--name", "Work"],
                    ["source", "--set", "api"], ["browser", "--set", "on"], ["guard"], ["cost"], ["usage"], ["allow", "--name", "saved"]):
        done = subprocess.run([p.binary, *command, "--provider", "plugin:unit"], text=True, capture_output=True, env=p.env, timeout=30, input="invented-key")
        assert done.returncode != 0, command
    assert not config.exists() or "plugin" not in config.read_text()
    # Changed since the approval: neither asked nor listed, until it is approved and turned on again.
    p.make("return {primary: {usedPercent: 13}}", **look)
    assert ask()["kind"] == "permission-denied"
    assert len(p.server.received) == count
    p.approve()
    p.cli("show", "unit")
    assert ask()["usage"]["primary"]["usedPercent"] == 13
    p.cli("hide", "unit")
    assert ask()["kind"] == "permission-denied" and p.inspect()["approved"]
    # Two at the same time: neither change gets lost.
    names = [f"twin{i}" for i in range(6)]
    for name in names:
        (p.folder / f"{name}.js").write_text(p.source.read_text().replace('"id": "unit"', f'"id": "{name}"'))
        p.cli("approve", name, json.loads(p.cli("inspect", name))["digest"])
    running = [subprocess.Popen([p.binary, "plugins", "show", name], env=p.env, stdin=subprocess.DEVNULL) for name in names]
    assert [r.wait(30) for r in running] == [0] * 6
    assert sorted(x["id"] for x in json.loads(listed.read_text())["plugins"]) == names
    for name in names:
        p.cli("disable", name)
        (p.folder / f"{name}.js").unlink()
    p.cli("show", "unit")
    p.cli("disable", "unit")
    assert json.loads(listed.read_text())["plugins"] == []
    # Stored values stay when a plugin is turned off, and go when it is forgotten, also without its file.
    p.make('ctx.storage.set("a", "1"); return {primary: {usedPercent: 1}};', capabilities=["persistent-storage"])
    p.values.unlink(missing_ok=True)
    p.approve()
    p.cli("show", "unit")
    ask()
    p.cli("hide", "unit")
    assert p.values.exists()
    p.cli("show", "unit")
    # Without the Keychain the keys stay, and it says how to remove them. Their names come from the file. Without it,
    # that command must still work. A name that no key can have shows it without a look into the Keychain.
    p.make("return {primary: {usedPercent: 1}};", settings=[{"key": "SERVICE_KEY", "type": "secure"}])
    assert "unset unit SERVICE_KEY" in p.forget()
    assert "did not declare" in p.refused("secret", "unset", "unit", "OTHER_KEY")
    for lose in [lambda: p.source.write_text("damaged("), p.source.unlink]:
        lose()
        p.values.parent.mkdir(exist_ok=True)
        p.values.write_text('{"version": 1, "values": {"a": "1"}}')
        assert "unset unit KEY" in p.forget()
        assert "cannot be the name of a key" in p.refused("secret", "unset", "unit", "not-a-name")
        assert not p.values.exists()
    assert not p.values.exists() and not (home / "plugin-unit.enabled").exists() and json.loads(listed.read_text())["plugins"] == []
    p.forget()


def verify_limits(p):
    received = p.server.received

    def sends(body, count, ok=False):
        p.make(body.replace("ORIGIN", json.dumps(p.origin)))
        p.approve()
        del received[:]
        said = p.cli("fetch", "unit") if ok else p.refused("fetch", "unit")
        assert len(received) == count, (body, len(received))
        return said

    done = "return {primary: {usedPercent: 1}};"
    sends(f'for (let i = 0; i < 64; i++) await ctx.http.get(ORIGIN + "/usage"); {done}', 64, ok=True)
    assert "more than 64 requests" in sends('for (;;) await ctx.http.get(ORIGIN + "/usage");', 64)
    # A script that swallows the error must not come out with a total that is too low.
    short = 'let n = 0; for (let i = 0; i < 70; i++) { try { await ctx.http.get(ORIGIN + "/usage"); n++; } catch {} } return {primary: {usedPercent: n}};'
    assert "more than 64 requests" in sends(short, 64)
    # Also over a second attempt, repeated requests and optional ones.
    again = 'for (let i = 0; i < 40; i++) await ctx.http.get(ORIGIN + "/usage"); throw ctx.fail.rateLimited("x", {retryAfterSeconds: 0});'
    assert "more than 64 requests" in sends(again, 64)
    sends('for (;;) await ctx.http.get(ORIGIN + "/limited", {retryPolicy: "transientIdempotent"}).catch(() => 0);', 64)
    sends('for (;;) await ctx.http.getWithOptional(ORIGIN + "/usage", ORIGIN + "/page", {optionalBudgetSeconds: 5});', 64)
    sends('await ctx.http.post(ORIGIN + "/limited", {body: {}});', 2)
    # As much as in CodexBar is enough for 40 MiB of text.
    p.make('const all = []; for (let i = 0; i < 40; i++) all.push("x".repeat(1 << 20) + i); return {primary: {usedPercent: all.length}};')
    p.approve()
    assert p.usage()["primary"]["usedPercent"] == 40
    # One that never ends is told so, also when it catches errors.
    for body in ["for (;;);", 'await ctx.http.get(ORIGIN + "/usage"); try { for (;;); } catch {} ' + done]:
        p.make(body.replace("ORIGIN", json.dumps(p.origin)))
        p.approve()
        assert "calculated for more than 10 seconds" in p.refused("fetch", "unit")
    # A script can fill only its own small memory, also before anybody approved it.
    fill = "const a = []; try { for (;;) a.push(new Uint8Array(65536)); } catch {} a.length = 0;"
    p.make(f"{fill} {done}")
    p.source.write_text(fill + p.source.read_text())
    p.approve()
    p.run("fetch", "unit")
    p.make(f"""const zones = new Set(); let refused = 0;
               for (let i = 0; i < 1000; i++) {{
                 const zone = [..."america/new_york"].map((c, n) => i >> n & 1 ? c.toUpperCase() : c).join("");
                 try {{ ctx.date.addMonths(ctx.date.now(), 1, zone); zones.add(zone); }} catch {{ refused++; }}
               }}
               for (let i = 0; i < 1000; i++) ctx.format.currency(i, "USD");
               return {{primary: {{usedPercent: zones.size}}, details: [{{rows: [{{label: "refused", value: String(refused)}}]}}]}};""")
    p.approve()
    got = p.usage()
    assert (got["primary"]["usedPercent"], got["details"][0]["rows"][0]["value"]) == (32, "936"), got
    peak = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss / (1048576 if sys.platform == "darwin" else 1024)
    assert peak < 400, f"{peak:.0f} MB"


def verify_end(p):
    """A script that is stuck in a built-in function must not outlive BloodBar."""
    p.make(f'await ctx.http.get("{p.origin}/usage"); [].indexOf.call({{length: 2 ** 53 - 1}}, 1);')
    p.approve()
    # Ctrl-C reaches every program of the terminal's group. The app ends its helpers by group, too.
    for how in [signal.SIGINT, signal.SIGKILL]:
        del p.server.received[:]
        run = subprocess.Popen([p.binary, "plugins", "fetch", "unit"], env=p.env, start_new_session=True,
                               stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        until = time.time() + 60
        while not p.server.received and time.time() < until:
            time.sleep(0.05)
        every = subprocess.run(["ps", "-axo", "pid=,ppid="], text=True, capture_output=True, check=True).stdout
        host = [int(pid) for pid, parent in map(str.split, every.splitlines()) if int(parent) == run.pid]
        assert len(host) == 1, host
        time.sleep(0.5)
        os.killpg(run.pid, how)
        run.wait(20)
        until = time.time() + 10
        try:
            while time.time() < until:
                os.kill(host[0], 0)
                time.sleep(0.05)
            os.kill(host[0], signal.SIGKILL)
            raise AssertionError(f"The plugin went on after {how.name}")
        except ProcessLookupError:
            pass


# Runs inside the host's process before it. Names get invented addresses, and a connection to another computer ends the process.
FAKE_DNS = """
import dns from "node:dns/promises"; import net from "node:net"; import {syncBuiltinESMExports} from "node:module"; import {writeSync} from "node:fs";
const all = JSON.parse(process.env.FAKE).map(address => ({address, family: net.isIP(address)}));
dns.lookup = async (name, options) => options?.all ? all : all.find(x => x.family === 4) ?? all[0];
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...given) {
  const to = Array.isArray(given[0]) ? given[0][0] : given[0];
  const check = address => { if (address !== "127.0.0.1") { writeSync(2, "CONNECTS " + address); process.exit(7); } };
  if (net.isIP(to.host)) check(to.host); else to.lookup(to.host, {}, (_error, address) => check(address));
  return connect.apply(this, given);
};
syncBuiltinESMExports();
// As in an early Node.js 18.
delete AbortSignal.any;
"""


def verify_names(p):
    """What a name resolves to counts, not what it looks like. This starts the host directly, because the CLI gives it no environment."""
    beside = Path(p.binary).parent
    host = next(path for path in [beside / "../Resources/plugins/host.mjs", beside / "plugins/host.mjs"] if path.exists())
    node = next(path for path in ["/usr/bin/node", "/opt/homebrew/bin/node", "/usr/local/bin/node"] if os.path.exists(path))
    fake = p.folder.parent / "fake.mjs"
    fake.write_text(FAKE_DNS)
    entered = [{"setting": "BASE_URL", "policy": "https-or-private-network-http"}]

    def ask(endpoints, base, addresses):
        p.make(f'await ctx.http.get("{base}/usage"); return {{primary: {{usedPercent: 1}}}};', endpoints=endpoints,
               settings=[{"key": "BASE_URL", "type": "plain"}])

        def run(mode, digest):
            given = {"settings": {"BASE_URL": base}, "secrets": {}, "values": {}}
            return subprocess.run([node, "--no-warnings", "--import", fake.as_uri(), str(host.resolve()), str(p.source), mode, digest], text=True, capture_output=True,
                                  env={"PATH": "/usr/bin:/bin", "FAKE": json.dumps(addresses)}, timeout=30, input=json.dumps(given))
        done = run("fetch", json.loads(run("inspect", "").stdout)["digest"])
        return done.stderr if done.returncode == 7 else json.loads(done.stdout).get("error", "answered")

    public, fixed = "https://api.example.com", ["https://api.example.com"]
    for address in ["10.0.0.5", "127.0.0.1", "169.254.169.254", "172.16.0.1", "192.168.1.5", "100.64.0.1", "0.0.0.0", "224.0.0.1"]:
        assert "private network" in ask(fixed, public, [address]), address
    assert ask(fixed, public, ["93.184.216.34"]) == "CONNECTS 93.184.216.34"
    for address in ["93.184.216.34", "2606:2800:220:1::1", "0.0.0.0"]:
        assert "Without HTTPS" in ask(entered, "http://nas.local", [address]), address
    assert ask(entered, "http://nas.local", ["192.168.1.5"]) == "CONNECTS 192.168.1.5"
    assert ask(entered, public, ["192.168.1.5"]) == "CONNECTS 192.168.1.5"
    assert ask(entered, f"http://nas.local:{p.server.server_port}", ["127.0.0.1"]) == "answered"


def serve(handle):
    """Calls handle for every connection to a free port of this computer, and gives the port."""
    listener = socket.create_server(("127.0.0.1", 0))

    def guarded(client):
        try:
            handle(client)
        except OSError:
            pass
        finally:
            client.close()

    def loop():
        while True:
            threading.Thread(target=guarded, args=(listener.accept()[0],), daemon=True).start()
    threading.Thread(target=loop, daemon=True).start()
    return listener.getsockname()[1]


def read_to(client, end):
    data = b""
    while not data.endswith(end) and (more := client.recv(1)):
        data += more
    return data.decode("latin1")


def pipe(a, b):
    try:
        while data := a.recv(65536):
            b.sendall(data)
    except OSError:
        pass
    for end in (a, b):
        try:
            end.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass


def verify_proxy(p):
    """service.test exists only behind the invented proxies, so an answer proves the way it took."""
    beside, home = Path(p.binary).parent, p.folder.parent
    host = next(path for path in [beside / "../Resources/plugins/host.mjs", beside / "plugins/host.mjs"] if path.exists())
    node = next(path for path in ["/usr/bin/node", "/opt/homebrew/bin/node", "/usr/local/bin/node"] if os.path.exists(path))
    key, cert = home / "key.pem", home / "cert.pem"
    names = "DNS:service.test,DNS:localhost,DNS:nas.lan,IP:192.0.2.7,IP:2001:db8::7"
    subprocess.run([shutil.which("openssl"), "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=service.test",
                    "-extensions", "own", "-keyout", key, "-out", cert, "-config", "/dev/stdin"], check=True, capture_output=True, text=True,
                   input=f"[req]\ndistinguished_name=name\n[name]\n[own]\nsubjectAltName={names}\nbasicConstraints=critical,CA:TRUE\n")
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(cert, key)
    asked = []

    def service(client):
        with tls.wrap_socket(client, server_side=True) as safe:
            head = read_to(safe, "\r\n\r\n".encode()).split("\r\n")
            asked.append(head[0])
            asked.append(next(line for line in head if line.lower().startswith("host:")))
            safe.sendall(b'HTTP/1.1 200 OK\r\nContent-Length: 13\r\nConnection: close\r\n\r\n{"used":17.5}')
    behind = serve(service)

    def join(client):
        with socket.create_connection(("127.0.0.1", behind)) as other:
            threading.Thread(target=pipe, args=(other, client), daemon=True).start()
            pipe(client, other)

    def connect(client, answer="200 Connection established"):
        # Someone entered https:// for this proxy. It does not speak TLS and hangs up.
        first = client.recv(1).decode("latin1")
        if first == "\x16":
            return
        asked.append((first + read_to(client, b"\r\n\r\n")).split("\r\n")[0])
        client.sendall(f"HTTP/1.1 {answer}\r\nX-Proxy: yes\r\n\r\n".encode())
        join(client)

    def secure(client):
        with tls.wrap_socket(client, server_side=True) as safe:
            connect(safe)

    def socks(client, code=0):
        assert client.recv(3) == b"\5\1\0"
        client.sendall(b"\5\0")
        kind = client.recv(4)[3]
        size = {1: 4, 4: 16}.get(kind) or client.recv(1)[0]
        to = client.recv(size)
        to = to.decode() if kind == 3 else socket.inet_ntop(socket.AF_INET if kind == 1 else socket.AF_INET6, to)
        asked.append(f"SOCKS {({1: 'IPv4', 3: 'name', 4: 'IPv6'})[kind]} {to} {int.from_bytes(client.recv(2), 'big')}")
        client.sendall(bytes([5, code, 0, 1, 0, 0, 0, 0, 0, 0]))
        join(client)

    # These refuse and pass everything on all the same, so that only a look at their answer stops the request.
    ports = {"http": serve(connect), "https": serve(secure), "socks5": serve(socks),
             "refuses": serve(lambda c: connect(c, "407 No")), "unwilling": serve(lambda c: socks(c, 2))}
    entered = [{"setting": "BASE_URL", "policy": "https-or-private-network-http"}]

    def fetch(base, scheme, port, trusted=True):
        p.make(f'const r = await ctx.http.getJSON("{base}/usage"); return {{primary: {{usedPercent: r.json.used}}}};', endpoints=entered,
               settings=[{"key": "BASE_URL", "type": "plain"}])
        asked.clear()

        def run(mode, digest):
            given = {"settings": {"BASE_URL": base}, "secrets": {}, "values": {}, "proxies": {base: {"scheme": scheme, "host": "localhost", "port": port}}}
            env = {"PATH": "/usr/bin:/bin", **({"NODE_EXTRA_CA_CERTS": str(cert)} if trusted else {})}
            return json.loads(subprocess.run([node, "--no-warnings", str(host.resolve()), str(p.source), mode, digest], text=True, capture_output=True,
                                             env=env, timeout=30, input=json.dumps(given)).stdout)
        answer = run("fetch", run("inspect", "")["digest"])
        return answer["error"] if "error" in answer else answer["usage"]["primary"]["usedPercent"]

    # A name, a name in the user's own network, and addresses. None is looked up here.
    for place, plain in [("service.test", "name service.test"), ("nas.lan", "name nas.lan"), ("192.0.2.7", "IPv4 192.0.2.7"), ("[2001:db8::7]", "IPv6 2001:db8::7")]:
        for scheme, first in [("http", f"CONNECT {place}:443 HTTP/1.1"), ("https", f"CONNECT {place}:443 HTTP/1.1"), ("socks5", f"SOCKS {plain} 443")]:
            assert fetch(f"https://{place}", scheme, ports[scheme]) == 17.5, (place, scheme, asked)
            assert asked == [first, "GET /usage HTTP/1.1", f"host: {place}"] or asked == [first, "GET /usage HTTP/1.1", f"Host: {place}"], (place, scheme, asked)
    assert fetch("https://service.test:8443", "http", ports["http"]) == 17.5
    assert asked[0] == "CONNECT service.test:8443 HTTP/1.1" and asked[2].split(": ")[1] == "service.test:8443", asked
    # Never around a proxy that fails, and always with the same words, so that a plugin learns nothing about the proxy's network. Whoever
    # runs the proxy could stand in for the service, so its certificate has to be one that this computer trusts.
    failed = "The plugin says: The service could not be reached through the proxy."
    for scheme, port, trusted, count in [("http", ports["refuses"], True, 1), ("socks5", ports["unwilling"], True, 1), ("http", 1, True, 0),
                                         ("http", ports["http"], False, 1), ("https", ports["https"], False, 0), ("https", ports["http"], True, 0)]:
        assert fetch("https://service.test", scheme, port, trusted) == failed, (scheme, port, trusted)
        assert len(asked) == count, (scheme, port, trusted, asked)
    # Without HTTPS a request never goes through a proxy, whatever the host is told.
    assert "Without HTTPS" in fetch("http://nas.local", "http", ports["http"]) and not asked, asked

    # The same through BloodBar itself, which has to hand the proxy on. A certificate of the test's own does not count there.
    p.make('await ctx.http.get("https://service.test/usage"); return {primary: {usedPercent: 1}};', endpoints=["https://service.test"])
    p.approve()
    asked.clear()
    p.env["https_proxy"] = f"http://127.0.0.1:{ports['refuses']}"
    assert failed in p.refused("fetch", "unit")
    assert asked == ["CONNECT service.test:443 HTTP/1.1"], asked
    p.env["https_proxy"] = "http://me:hidden@127.0.0.1:1"
    said = p.refused("fetch", "unit")
    assert "No request was sent" in said and "hidden" not in said and len(asked) == 1, said
    del p.env["https_proxy"]


def run_one(binary, check):
    with tempfile.TemporaryDirectory() as home, http.server.ThreadingHTTPServer(("127.0.0.1", 0), Data) as server:
        server.received, server.requests = [], []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            plugins = Plugins(binary, home, server)
            plugins.settings(TENANT="usage")
            check(plugins)
        finally:
            server.shutdown()


if __name__ == "__main__":
    binary = os.path.abspath(sys.argv[1])
    checks = [verify_isolation, verify_helpers, verify_figures, verify_address_and_keys, verify_storage, verify_limits, verify_end, verify_names, verify_proxy, verify_menu]
    workers = min(len(checks), max(2, os.cpu_count() or 4))
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(run_one, binary, check) for check in checks]
        for fut in futures:
            fut.result()
    print("Plugin isolation, approval, functions, figures, addresses, keys, stored values, limits, proxies and menu passed.")
