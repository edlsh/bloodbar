#!/usr/bin/env bun
// Runs CodexBar's original provider script and the Blood port on the same recorded answers, and on
// hundreds of damaged copies of them, and reports every difference in requests, results and errors.
//
//   CODEXBAR_SOURCE=<CodexBar checkout> bun tools/compare/compare.mjs [provider...] [--show N]
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";

const here = dirname(Bun.main);
const source = process.env.CODEXBAR_SOURCE;
if (!source) throw new Error("Set CODEXBAR_SOURCE to a CodexBar 0.88.2 checkout.");
const plugins = join(source, "Sources/CodexBarCore/Resources/Plugins");
const args = process.argv.slice(2);
const showAt = args.indexOf("--show");
const show = showAt >= 0 ? Number(args.splice(showAt, 2)[1]) : 3;

const NOW = Date.UTC(2026, 11, 28, 14, 30, 15, 250);
const RealDate = Date;
class FixedDate extends RealDate {
  constructor(...a) {
    // JavaScript reads "12.5" as 5 December 2001, and null and true as 1970. The port does not.
    if (a.length === 1 && (a[0] === null || typeof a[0] === "boolean")) super(NaN);
    else if (a.length === 1 && typeof a[0] === "string" && /^\s*-?[\d.]+\s*$/.test(a[0]) && !/^\d{4}$/.test(a[0])) super(NaN);
    else if (a.length) super(...a);
    else super(NOW);
  }
  static now() {
    return NOW;
  }
  static parse(s) {
    return new FixedDate(s).getTime();
  }
}
globalThis.Date = FixedDate;
const prelude = (0, eval)(readFileSync(join(plugins, "provider-plugin-prelude.js"), "utf8"));

function load(file) {
  let definition;
  new Function("defineProvider", "Date", readFileSync(join(plugins, `${file}.js`), "utf8"))((d) => (definition = d), FixedDate);
  return definition;
}

const spaced = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
function currency(value, code) {
  const text = new Intl.NumberFormat("en-US", { style: "currency", currency: code, roundingMode: "halfEven" }).format(value);
  return /[1-9]/.test(text) ? text : text.replace("-", "");
}
const formEncode = (v) => encodeURIComponent(v).replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/;
const cookie = (header, name) => header.split(/;\s*/).find((p) => p.startsWith(`${name}=`))?.slice(name.length + 1);
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);

async function original(definition, test, adapt = (v) => v) {
  const seen = [];
  const settings = Object.fromEntries(test.settings.map((s) => [s.name, s.value]));
  const sessions = test.sessions ?? [];
  const auth = definition.auth;
  function once(url, options, method) {
    const headers = { accept: "application/json" };
    for (const [k, v] of Object.entries(options.headers ?? {})) headers[k.toLowerCase()] = v;
    if (method === "POST" && !headers["content-type"]) headers["content-type"] = options.form ? "application/x-www-form-urlencoded" : "application/json";
    if (auth) {
      let secret = settings[auth.secret]?.trim();
      if (options.openRouterManagementAuth) secret = settings.OPENROUTER_MANAGEMENT_API_KEY?.trim();
      if (!secret) throw new Error("required auth secret is unavailable");
      const type = auth.type === "x-api-key" ? "x-api-key" : auth.type === "header" ? auth.header.toLowerCase() : "authorization";
      headers[type] = auth.type === "bearer" ? `Bearer ${secret}` : auth.type === "authorization-scheme" ? `${auth.scheme} ${secret}` : secret;
    }
    if (options.cookieSession) headers.cookie = sessions.find((s) => s.id === options.cookieSession)?.header ?? "";
    const echo = definition.cookiePolicy?.headerEcho;
    if (echo && headers.cookie && url.startsWith(echo.origin)) headers[echo.header.toLowerCase()] = cookie(headers.cookie, echo.cookie) ?? "";
    const body = method !== "POST" ? "" : options.form
      ? Object.entries(options.form).map(([k, v]) => `${formEncode(k)}=${formEncode(v)}`).sort().join("&")
      : options.bodyJSON;
    seen.push({ method, url: new URL(url).href === `${url}/` ? url : url, headers: Object.entries(headers).map(([k, v]) => `${k}: ${v}`).sort(), body });
    const reply = test.replies.find((r) => `${method} ${url}`.includes(r.matches)) ?? { error: "offline" };
    if (reply.error) throw { message: reply.error, transportClass: reply.error, retryable: true };
    return { status: 200, body: "", ...reply, url: reply.url || url };
  }
  function request(url, options, method) {
    let reply;
    const again = options.retryPolicy === "transientIdempotent" && method === "GET";
    try {
      reply = once(url, options, method);
      if (again && RETRYABLE.has(reply.status)) reply = once(url, options, method);
    } catch (e) {
      if (!again || !e.transportClass) throw e;
      reply = once(url, options, method);
    }
    return reply;
  }
  const payload = (r, wantsJSON) => {
    const headers = Object.fromEntries((r.headers ?? []).map((h) => [h.name.toLowerCase(), h.value]));
    const out = { status: r.status, headers, bodyText: r.body, url: r.url };
    if (wantsJSON) out.json = JSON.parse(r.body);
    return out;
  };
  const ok = (s) => s >= 200 && s < 300;
  const host = {
    http(url, options, method, wantsJSON, resolve, reject) {
      try {
        const r = request(url, options, method);
        const out = payload(r, wantsJSON);
        if (options.optionalRequest) {
          out.optional = null;
          if (ok(r.status)) {
            try {
              const o = once(options.optionalRequest.url, options.optionalRequest.options, options.optionalRequest.method);
              if (ok(o.status)) out.optional = payload(o, wantsJSON);
            } catch {}
          }
        }
        resolve(out);
      } catch (e) {
        reject(e instanceof Error ? { message: e.message } : e);
      }
    },
    settingGet: (key) => settings[key]?.trim() || undefined,
    storage: (op, key) => (op === "get" ? settings[`memory.${key}`] : undefined),
    cookieBrowserNames: "Safari, Chrome, or Firefox",
    cookieAvailability: () => settings.COOKIE_MODE ?? (sessions.length ? "available" : "unavailable"),
    acceptCookie() {},
    rejectCookie() {},
    cookieSession(domain, cachedOnly, resolve) {
      const turn = `${domain} ${cachedOnly}`;
      host.turns ??= {};
      const n = (host.turns[turn] ??= 0);
      const needed = definition.cookiePolicy?.requiredCookies ?? [];
      const list = sessions.filter((s) => (!cachedOnly || s.cached !== undefined) && (!s.domain || s.domain === domain) && needed.every((n) => cookie(s.header, n)));
      host.turns[turn] = n < list.length ? n + 1 : 0;
      resolve(JSON.stringify(list[n] ? { ...list[n], cachedAt: list[n].cached } : null));
    },
    cookieHeader(domain, cachedOnly, resolve, reject) {
      if (sessions[0]) resolve(sessions[0].header);
      else reject(new Error("no cookies"));
    },
    log() {},
    cacheGet: () => undefined,
    cacheSet() {},
    formatCurrency: currency,
    pct: (used, limit) => (Number.isFinite(used) && Number.isFinite(limit) && limit > 0 ? Math.min(100, Math.max(0, (used / limit) * 100)) : 100),
    amountFromPercent: (percent, limit) => (percent / 100) * limit,
    isDetailLabel: (v) => v.trim().length > 0 && [...v.trim()].length <= 120,
    nextDailyReset(zone, hour) {
      if (zone !== "UTC") throw new Error("only UTC is replayed");
      const d = new RealDate(NOW);
      const at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour);
      return at > NOW ? at : at + 86400000;
    },
    addMonths(ms, months) {
      const d = new RealDate(ms);
      const first = new RealDate(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
      const last = new RealDate(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
      return first.getTime() + (Math.min(d.getUTCDate(), last) - 1) * 86400000 + (ms % 86400000);
    },
  };
  const ctx = prelude({ __codexbarNowMillis: NOW, env: { timeZone: "UTC", supportsIconProvider: true, supportsMenuBarItems: true, platform: "macOS" } }, host);
  try {
    return { seen, out: { snapshot: snapshot(unwrap(adapt(await definition.fetchUsage(ctx))), definition.snapshotPolicy?.percent === "preserve-overage") } };
  } catch (e) {
    const m = /^__CODEXBAR_FAILURE_V2__:([^:]+):([^:]*):([\s\S]*)$/.exec(e.message ?? "");
    if (m) return { seen, out: { kind: m[1], message: m[3], retry: m[2] ? Number(m[2]) : undefined } };
    if (e.invalid) return { seen, out: { kind: "invalid-snapshot" } };
    if (e.transportClass === "http") return { seen, out: { kind: "http", message: e.message } };
    if (e.transportClass) return { seen, out: { kind: "transport" } };
    // The script's own words, unless JavaScript or this harness stopped it.
    const own = e.constructor === Error && !/auth secret|no cookies|JSON Parse error/.test(e.message);
    return { seen, out: { kind: "error", message: own ? e.message : undefined }, detail: e.message };
  }
}

const unwrap = (v) => (v?.usage && "sourceLabel" in v ? v.usage : v);

// The checks CodexBar applies to every script result.
function snapshot(v, overage) {
  const refuse = () => {
    throw Object.assign(new Error("invalid"), { invalid: true });
  };
  if (!v || typeof v !== "object") refuse();
  const text = (x) => (x == null ? undefined : typeof x === "string" ? x.trim() || undefined : refuse());
  const short = (x) => {
    const t = text(x);
    return t && [...t].length > 120 ? refuse() : t;
  };
  const need = (x) => short(x) ?? refuse();
  const finite = (x) => (x == null ? undefined : typeof x === "number" && Number.isFinite(x) ? x : refuse());
  const number = (x) => finite(x) ?? refuse();
  const when = (x) => {
    if (x == null) return undefined;
    const t = x instanceof RealDate ? x.getTime() : typeof x === "string" && STAMP.test(x) ? RealDate.parse(x) : refuse();
    return Number.isFinite(t) ? t : refuse();
  };
  const limit = (w) => {
    if (w == null) return undefined;
    const used = number(w.usedPercent);
    const minutes = finite(w.windowMinutes);
    if (minutes !== undefined && !(minutes > 0 && Number.isSafeInteger(minutes))) refuse();
    const quota = finite(w.quotaLimit);
    if (quota !== undefined && quota <= 0) refuse();
    const regen = finite(w.nextRegenPercent);
    return {
      usedPercent: Math.max(0, overage ? used : Math.min(100, used)), windowMinutes: minutes, resetsAt: when(w.resetsAt), resetDescription: text(w.resetDescription),
      quotaLimit: quota, quotaUnit: text(w.quotaUnit), nextRegenPercent: regen === undefined ? undefined : Math.min(100, Math.max(0, regen)), title: text(w.title),
    };
  };
  const extras = v.extraWindows ?? [];
  const details = v.details ?? [];
  if (extras.length > 64 || details.length > 8) refuse();
  const unit = (x) => {
    const n = finite(x);
    return n !== undefined && (n < 0 || n > 1) ? refuse() : n;
  };
  const out = {
    primary: limit(v.primary), secondary: limit(v.secondary), tertiary: limit(v.tertiary),
    extraWindows: extras.map((e) => ({ id: text(e.id) ?? refuse(), title: text(e.title) ?? refuse(), window: { ...limit(e.window ?? e), ...(e.window ? {} : { title: undefined }) }, usageKnown: e.usageKnown ?? true })),
    details: details.map((d) => {
      if ((d.rows ?? []).length > 24) refuse();
      return {
        title: short(d.title),
        rows: (d.rows ?? []).map((r) => ({
          label: need(r.label), value: need(r.value), secondaryValue: short(r.secondaryValue), progress: unit(r.progress),
          pace: r.progress == null ? undefined : unit(r.pace), severity: text(r.severity), usageValue: finite(r.usageValue),
        })),
        chart: d.chart && (d.chart.points.length > 120 ? refuse() : {
          kind: d.chart.kind ?? "bars", title: short(d.chart.title), unit: short(d.chart.unit),
          points: d.chart.points.map((p) => ({ label: need(p.label), value: number(p.value) })),
        }),
      };
    }),
    subscriptionRenewsAt: when(v.subscriptionRenewsAt), subscriptionExpiresAt: when(v.subscriptionExpiresAt),
    dataConfidence: text(v.dataConfidence), tokensPerMinute: v.tokensPerMinute, empty: v.empty === true,
  };
  if (v.cost) {
    const c = v.cost;
    const code = c.currency ?? "USD";
    if (!/^[A-Z]{3}$/.test(code)) refuse();
    out.cost = { used: number(c.used), limit: finite(c.limit) ?? 0, currency: code, period: text(c.period), resetsAt: when(c.resetsAt), nextRegenAmount: finite(c.nextRegenAmount), balance: finite(c.balance) };
  }
  if (v.costUsage) out.costUsage = v.costUsage;
  if (v.identity) {
    const i = { email: text(v.identity.email), organization: text(v.identity.organization), loginMethod: text(v.identity.loginMethod), accountID: text(v.identity.accountID) };
    if (Object.values(i).some(Boolean)) out.identity = i;
  }
  if (!out.empty && !out.primary && !out.secondary && !out.tertiary && !out.extraWindows.length && !out.cost && !out.costUsage && !out.details.length && !out.identity) refuse();
  return out;
}

// --- damaged copies ---
const VALUES = [null, "", " ", "abc", "12.5", 0, -1, 1.5, 7, 1e21, 0.1 + 0.2, true, false, [], {}, "2026-12-30T00:00:00Z", "2020-01-01T00:00:00Z", 1798700000, 1798700000000];
const GONE = Symbol("gone");
function* paths(v, at = []) {
  if (at.length) yield at;
  if (Array.isArray(v)) for (let i = 0; i < Math.min(v.length, 3); i++) yield* paths(v[i], [...at, i]);
  else if (v && typeof v === "object") for (const k of Object.keys(v)) yield* paths(v[k], [...at, k]);
}
function edited(v, at, to) {
  const root = structuredClone(v);
  let o = root;
  for (const k of at.slice(0, -1)) o = o[k];
  const k = at.at(-1);
  if (to === GONE) Array.isArray(o) ? o.splice(k, 1) : delete o[k];
  else o[k] = to;
  return root;
}
function* damaged(base) {
  yield ["as recorded", base];
  const swap = (i, change) => ({ ...base, replies: base.replies.map((r, n) => (n === i ? { ...r, ...change } : r)) });
  for (let i = 0; i < base.replies.length; i++) {
    const r = base.replies[i];
    for (const status of [201, 204, 302, 400, 401, 402, 403, 404, 408, 422, 429, 500, 503]) yield [`reply ${i} status ${status}`, swap(i, { status })];
    for (const wait of ["7", "120", "-3", "soon", "Mon, 28 Dec 2026 14:31:00 GMT"]) yield [`reply ${i} 429 wait ${wait}`, swap(i, { status: 429, headers: [{ name: "Retry-After", value: wait }] })];
    for (const body of ["", "null", "[]", "{}", "3", '"x"', "{", "<html>"]) yield [`reply ${i} body ${body}`, swap(i, { body })];
    yield [`reply ${i} offline`, swap(i, { error: "offline" })];
    yield [`reply ${i} timeout`, swap(i, { error: "timeout" })];
    if (r.data === undefined) continue;
    const all = [...paths(r.data)];
    const values = all.length > 120 ? VALUES.filter((_, n) => n % 2 === 0) : VALUES;
    for (const at of all) for (const to of [GONE, ...values]) yield [`reply ${i} ${at.join(".")} = ${to === GONE ? "gone" : JSON.stringify(to)}`, swap(i, { data: edited(r.data, at, to) })];
  }
  for (let i = 0; i < base.settings.length; i++) {
    yield [`no ${base.settings[i].name}`, { ...base, settings: base.settings.filter((_, n) => n !== i) }];
    for (const value of base.probes?.[base.settings[i].name] ?? []) yield [`${base.settings[i].name} = ${value}`, { ...base, settings: base.settings.map((s, n) => (n === i ? { ...s, value } : s)) }];
  }
  if (base.sessions?.length) yield ["no sessions", { ...base, sessions: [] }];
}

function sealed(test) {
  return {
    provider: test.provider, now: NOW, zone: "UTC", sessions: test.sessions ?? [],
    settings: test.settings, files: test.files ?? [], tools: test.tools ?? [],
    replies: test.replies.map((r) => ({ matches: r.matches, status: r.status ?? 200, body: r.body ?? (r.wrap ?? JSON.stringify)(r.data ?? null), url: r.url ?? "", bytes: r.bytes ?? "", error: r.error ?? "", headers: r.headers ?? [] })),
  };
}
const NAMES = (s) => s?.replace("network error: Error: ", "network error: ").replaceAll("CodexBar", "BloodBar").replaceAll("codexbar", "bloodbar").replaceAll("CODEXBAR", "BLOODBAR");
const near = (a, b) => a === b || (Math.abs(a) > 1e12 && Math.abs(a - b) < 90000) || (Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b)));
function differs(a, b, at = "") {
  a ??= undefined;
  b ??= undefined;
  if (Array.isArray(a) && !a.length) a = undefined;
  if (Array.isArray(b) && !b.length) b = undefined;
  if (a === false) a = undefined;
  if (b === false) b = undefined;
  if (typeof a === "number" && typeof b === "number") return near(a, b) ? "" : `${at}: ${a} vs ${b}`;
  if (typeof a === "string" && typeof b === "string") return NAMES(a) === b ? "" : `${at}: ${JSON.stringify(NAMES(a))} vs ${JSON.stringify(b)}`;
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = differs(a[k], b[k], `${at}.${k}`);
      if (d) return d;
    }
    return "";
  }
  return a === b ? "" : `${at}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
}

const cases = {};
for (const file of readdirSync(join(here, "cases")).sort()) Object.assign(cases, (await import(join(here, "cases", file))).default);
// Native providers have no script. CodexBar's Swift code runs instead, in a sandbox without Keychain, network or
// the user's files. Build it with tools/compare/oracle/build.sh.
function swift(entry, tests) {
  const home = mkdtempSync("/tmp/bloodbar-oracle-");
  const lines = tests.map(([, t]) =>
    JSON.stringify({
      provider: t.provider, mode: t.settings.find((s) => s.name === "SOURCE_MODE")?.value ?? "auto", replies: t.replies, files: [...(t.files ?? []), ...(t.tools ?? []).map((x) => ({ name: `bin/${x.program}`, value: `#!/bin/sh\ncase "$*" in *"${x.name.split(" ").slice(1).join(" ")}"*) cat <<'END'\n${x.value}\nEND\n;; esac\n` }))],
      ...entry.oracle(Object.fromEntries(t.settings.map((s) => [s.name, s.value])), t),
    }));
  const rules = `(version 1)(allow default)(deny network*)(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc"))(deny file-read* (subpath "${process.env.HOME}"))(allow file-read* (subpath "${process.env.CODEXBAR_ORACLE}"))(allow file-read-metadata)`;
  const run = spawnSync("/usr/bin/sandbox-exec", ["-p", rules, join(process.env.CODEXBAR_ORACLE, ".build/debug/Oracle")], {
    input: lines.join("\n") + "\n", maxBuffer: 1 << 30, encoding: "utf8", cwd: "/tmp", env: { HOME: home, CFFIXED_USER_HOME: home, PATH: "/usr/bin:/bin", TMPDIR: home },
  });
  rmSync(home, { recursive: true, force: true });
  const out = run.stdout.split("\n").filter((l) => l.startsWith("= ")).map((l) => JSON.parse(l.slice(2)));
  if (out.length < tests.length) console.log(`  the Swift checker stopped after ${out.length} of ${tests.length}: ${run.stderr.slice(-300)}`);
  return out;
}
const wanted = args.length ? args : Object.keys(cases);
let failed = 0;
let total = 0;
for (const id of wanted) {
  const entry = cases[id];
  if (!entry) { console.log(`${id}: no recorded case`); failed++; continue; }
  if (entry.oracle && !process.env.CODEXBAR_ORACLE) { console.log(`skip ${id}: set CODEXBAR_ORACLE`); continue; }
  const definition = entry.oracle ? {} : load(entry.script ?? id);
  const tests = [];
  const clock = entry.oracle ? RealDate.now() : NOW;
  for (const base of typeof entry.cases === "function" ? entry.cases(clock) : entry.cases) {
    const settings = Object.entries({ ...entry.settings, ...base.settings }).filter(([, v]) => v !== undefined).map(([name, value]) => ({ name, value }));
    for (const [name, test] of damaged({ provider: id, ...base, sessions: base.sessions ?? entry.sessions, probes: entry.probes, settings })) tests.push([`${base.name ?? ""} ${name}`.trim(), { ...sealed(test), now: clock }]);
  }
  const native = entry.oracle && swift(entry, tests);
  const run = spawnSync(join(here, "../../build/replay"), { input: tests.map(([, t]) => JSON.stringify({ ...t, settings: t.settings.map((s) => ({ ...s, name: NAMES(s.name).replace("memory.actionID", "memory.museai.action") })) })).join("\n"), maxBuffer: 1 << 30, encoding: "utf8", env: process.env });
  const results = [];
  let seen = [];
  for (const line of run.stdout.split("\n")) {
    if (line.startsWith("> ")) seen.push(JSON.parse(line.slice(2)));
    else if (line.startsWith("= ")) { results.push({ seen, out: JSON.parse(line.slice(2)) }); seen = []; }
  }
  total += tests.length;
  let bad = 0;
  let kinder = 0;
  const kinds = {};
  for (let i = 0; i < tests.length; i++) {
    const a = native ? { seen: native[i]?.seen ?? [], out: { kind: native[i]?.kind, message: native[i]?.message, snapshot: native[i]?.snapshot }, detail: native[i]?.detail } : await original(definition, tests[i][1], entry.adapt);
    const b = results[i];
    if (native) for (const s of [a, b ?? {}]) entry.tidy?.(s, clock);
    // For a port that shows more than the script: brings its answer back to the script's form.
    else if (b) entry.reduce?.(a.out, b.out, tests[i][1]);
    kinds[a.out.kind ?? "usage"] = (kinds[a.out.kind ?? "usage"] ?? 0) + 1;
    // Once an answer is refused, the port may skip requests that can no longer matter.
    const asked = a.out.kind ? a.seen.slice(0, Math.max(1, b?.seen.length ?? 0)) : a.seen;
    const refused = native && a.out.kind && b?.out.kind;
    let why = !b ? `the port stopped: ${run.stderr.slice(-400)}` : refused ? "" : differs(asked, b.seen, "request");
    if (!why) {
      const left = { ...a.out, message: a.out.message || undefined };
      const right = { ...b.out, kind: b.out.kind || undefined, message: b.out.message || undefined };
      if (native && left.kind) { left.kind = right.kind; delete left.message; delete right.message; delete left.retry; delete right.retry; }
      if (native) for (const w of [left, right].flatMap((x) => (x.snapshot ? [x.snapshot.primary, x.snapshot.secondary, x.snapshot.tertiary, ...(x.snapshot.extraWindows ?? []).map((e) => e.window)] : []))) if (w) {
        if (w.resetDescription?.startsWith("Resets ")) delete w.resetDescription;
        // The port has no window of zero minutes, negative use or resets in 1970.
        w.usedPercent = Math.max(0, w.usedPercent);
        if (w.windowMinutes <= 0) delete w.windowMinutes;
        if (w.resetsAt <= 0) delete w.resetsAt;
      }
      // The checker leaves out account IDs and gives empty names as null.
      if (native) for (const x of [left, right]) if (x.snapshot?.identity) {
        delete x.snapshot.identity.accountID;
        if (!Object.values(x.snapshot.identity).some((v) => v?.trim())) delete x.snapshot.identity;
      }
      if (native && left.snapshot) { delete left.snapshot.more; if (right.snapshot) { for (const k of ["empty", "dataConfidence"]) delete right.snapshot[k]; } }
      // Only hooks use these. CodexBar keeps the plan next to its snapshot and has no used amount.
      if (right.snapshot) {
        delete right.snapshot.planSeen;
        delete right.snapshot.quotasUnread;
        delete right.snapshot.via;
        for (const w of [right.snapshot.primary, right.snapshot.secondary, right.snapshot.tertiary, ...(right.snapshot.extraWindows ?? []).map((e) => e.window)]) if (w) delete w.quotaUsed;
      }
      if (["transport", "invalid-snapshot"].includes(left.kind) || (left.kind === "error" && !left.message)) { delete left.message; delete right.message; }
      why = differs(left, right, "result");
    }
    // Missing credentials are refused before the script runs, in the app's own words.
    if (why && b?.out.kind === "missing-credential" && definition.auth && !tests[i][1].settings.some((s) => s.name === definition.auth.secret)) why = "";
    // Without a setting the app always supplies, the script only crashes.
    if (why && a.out.kind === "error" && / ?no [A-Z_]+$/.test(tests[i][0])) why = "";
    if (why && entry.accept?.test(tests[i][0])) why = "";
    // Swift refuses a whole answer when one field has the wrong type. The port keeps what it can read.
    if (why && native && a.out.kind && / = | body |^no | no /.test(tests[i][0])) { kinder++; continue; }
    // Swift also reads true as 1, and cuts huge numbers to 64 bits.
    if (why && native && / = (true|false|1e\+21)$/.test(tests[i][0])) { kinder++; continue; }
    if (!why) continue;
    bad++;
    if (bad <= show) console.log(`  ${tests[i][0]}\n    ${why}${a.detail ? `  (${a.detail})` : ""}`);
    if (!b) break;
  }
  if (bad) failed++;
  console.log(`${bad ? "DIFF" : "same"} ${id}: ${tests.length} cases, ${bad} differ${kinder ? `, ${kinder} readable only by the port` : ""}  ${JSON.stringify(kinds)}`);
}
console.log(`${wanted.length - failed} of ${wanted.length} providers match over ${total} cases`);
process.exit(failed ? 1 : 0);
