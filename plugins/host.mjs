// Trusted host. Never import a provider into Node. Even manifest evaluation runs in an interruptible
// QuickJS/WASM context without a module loader. The only host function computes dates and currencies.
import {createHash} from "node:crypto";
import {lookup} from "node:dns/promises";
import {once as heard} from "node:events";
import {readFileSync, openSync, closeSync, readSync, fstatSync, constants} from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import * as module from "node:module";
import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import {newQuickJSWASMModuleFromVariant, newVariant} from "quickjs-emscripten-core";
import * as calculations from "./calc.mjs";
import {usage} from "./answer.mjs";
import {Refusal, checkedText, isNobody, isPrivate, parsed, requireThat, reserved, validate} from "./manifest.mjs";

const guest = readFileSync(new URL("./guest.js", import.meta.url), "utf8");
const size = 1024 * 1024;
const TOTAL = 20000;
// A busy computer needs many times longer than usual: up to 1.2 seconds were seen for loading a script, and 2.2 for one calculation.
const LOAD = 5000, STRETCH = 10000;
/** The script used up its time. BloodBar knows it by the exit code. */
class Slow extends Error {}
const SLOW = 3;
// Every request that leaves in one run, with repeated and optional ones.
const REQUESTS = 64;
// What a script reads for the key that only the host attaches.
const STAND_IN = "attached-by-bloodbar";

function source(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const file = fstatSync(fd);
    requireThat(file.isFile() && file.size <= size && file.uid === process.getuid() && !(file.mode & 0o022));
    const bytes = Buffer.alloc(size + 1);
    const n = readSync(fd, bytes);
    requireThat(n === file.size && n <= size);
    return new TextDecoder("utf-8", {fatal:true}).decode(bytes.subarray(0, n));
  } finally { closeSync(fd); }
}

// Resolve once and pin that address for the request. No redirects, credentials
// from the caller's environment, private network targets or unapproved hosts.
// Only an address that the user entered may be in a private network.
async function destination(url, entered) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return host;
  if (!entered) {
    const {address} = await lookup(host, {family:4});
    const [a,b] = address.split(".").map(Number);
    requireThat(a > 0 && a !== 10 && a !== 127 && a < 224 &&
      !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) &&
      !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && (b === 168 || b === 0)) &&
      !(a === 198 && [18,19].includes(b)), "The address of the service is in a private network");
    return address;
  }
  const all = (await lookup(host, {all:true})).map(x => x.address);
  const address = all.find(x => net.isIPv4(x)) ?? all[0];
  requireThat(!isNobody(address) && (url.protocol === "https:" || isPrivate(address)), "Without HTTPS the server must be in your own network");
  return address;
}

async function take(socket, count, signal) {
  for (;;) {
    const bytes = socket.read(count);
    if (bytes) { requireThat(bytes.length === count); return bytes; }
    requireThat(!socket.readableEnded && !socket.destroyed);
    await heard(socket, "readable", {signal});
  }
}
/** An address as SOCKS wants it: 4 or 16 bytes, or a name with its length. */
function socksAddress(host) {
  if (net.isIPv4(host)) return Buffer.from([1, ...host.split(".").map(Number)]);
  if (net.isIPv6(host)) {
    const [before, after] = host.split("::").map(part => part ? part.split(":") : []);
    const groups = after ? [...before, ...Array(8 - before.length - after.length).fill("0"), ...after] : before;
    return Buffer.from([4, ...groups.flatMap(x => [parseInt(x, 16) >> 8, parseInt(x, 16) & 255])]);
  }
  const name = Buffer.from(host);
  requireThat(name.length < 256);
  return Buffer.concat([Buffer.from([3, name.length]), name]);
}
// A connection to the service through the user's proxy, never around it. The proxy looks up the name, so no address can be pinned here.
// What answers has to prove with its certificate that it is the approved service.
async function tunnel(proxy, url, signal) {
  const bare = name => name.replace(/^\[|\]$/g, "");
  const secure = host => ({host, servername: net.isIP(host) ? "" : host});
  const host = bare(url.hostname), port = Number(url.port || 443), at = {host: bare(proxy.host), port: proxy.port};
  const raw = proxy.scheme === "https" ? tls.connect({...at, ...secure(at.host)}) : net.connect(at);
  // Nobody listens between two steps, and an error without a listener would end the process.
  raw.on("error", () => {});
  signal.addEventListener("abort", () => raw.destroy(), {once: true});
  try {
    signal.throwIfAborted();
    await heard(raw, proxy.scheme === "https" ? "secureConnect" : "connect", {signal});
    if (proxy.scheme === "socks5") {
      raw.write(Buffer.from([5, 1, 0]));
      requireThat((await take(raw, 2, signal)).equals(Buffer.from([5, 0])));
      raw.write(Buffer.concat([Buffer.from([5, 1, 0]), socksAddress(host), Buffer.from([port >> 8, port & 255])]));
      const [version, code, , kind] = await take(raw, 4, signal);
      requireThat(version === 5 && code === 0 && [1, 3, 4].includes(kind));
      await take(raw, (kind === 1 ? 4 : kind === 4 ? 16 : (await take(raw, 1, signal))[0]) + 2, signal);
    } else {
      raw.write(`CONNECT ${url.hostname}:${port} HTTP/1.1\r\nHost: ${url.hostname}:${port}\r\n\r\n`);
      let head = "";
      while (!head.endsWith("\r\n\r\n")) {
        requireThat(head.length < 16384);
        head += (await take(raw, 1, signal)).toString("latin1");
      }
      requireThat(/^HTTP\/1\.[01] 2\d\d[ \r]/.test(head));
    }
    const socket = tls.connect({socket: raw, ...secure(host)}).on("error", () => {});
    await heard(socket, "secureConnect", {signal});
    return socket;
  } catch {
    raw.destroy();
    // One error for all of it. Otherwise a plugin could learn whether something answers at an address in the proxy's network.
    throw Object.assign(new Error("tunnel"), {code: "TUNNEL"});
  }
}

function headersFor(call, manifest, secrets) {
  const headers = {accept: "application/json", "user-agent": "BloodBar"};
  for (const [key, value] of Object.entries(call.options?.headers ?? {})) {
    const name = key.toLowerCase();
    requireThat((name === "content-type" || !reserved(name)) && name !== manifest.auth?.header.toLowerCase(), "The plugin set a header that it may not set");
    // Without a key of its own a plugin has nothing to sign in with.
    requireThat(name !== "authorization" || manifest.readableKeys, "The plugin set a header that it may not set");
    headers[name] = checkedText(value, 8192);
  }
  headers["accept-encoding"] = "identity";
  if (manifest.auth) headers[manifest.auth.header.toLowerCase()] = manifest.auth.prefix + checkedText(secrets[manifest.auth.secret], 4096);
  return headers;
}
function bodyFor(call, headers) {
  if (call.method !== "POST") return undefined;
  const {form, body} = call.options;
  const text = form ? Object.entries(form).map(pair => pair.map(encodeURIComponent).join("=")).join("&") : JSON.stringify(body);
  requireThat(typeof text === "string" && Buffer.byteLength(text) <= 65536, "The plugin sent a request body that is missing or too long");
  headers["content-type"] ??= form ? "application/x-www-form-urlencoded" : "application/json";
  return text;
}
function seconds(value, least, most, otherwise) {
  if (value === undefined) return otherwise * 1000;
  requireThat(Number.isFinite(value) && value >= least && value <= most, `A time limit must be from ${least} through ${most} seconds`);
  return value * 1000;
}

// Foundation's names and numbers, which CodexBar's plugins compare with.
function transport(error) {
  const code = String(error?.code ?? "");
  const [transportClass, transportCode, retryable] =
    ["AbortError", "TimeoutError"].includes(error?.name) || code === "ETIMEDOUT" ? ["timeout", -1001, true]
    : ["ENOTFOUND", "EAI_AGAIN"].includes(code) ? ["dns", -1003, true]
    : ["ENETUNREACH", "ENETDOWN", "EHOSTUNREACH"].includes(code) ? ["offline", -1009, false]
    : code === "ECONNREFUSED" ? ["connection", -1004, true]
    : ["ECONNRESET", "EPIPE", "TUNNEL"].includes(code) ? ["connection", -1005, true]
    : /TLS|SSL|CERT|SIGNED|VERIFY/.test(code) ? ["tls", -1200, false] : ["other", -1, false];
  const message = {timeout: "The service did not answer in time.", dns: "The address of the service was not found.",
    offline: "There is no connection to the service.", connection: "The connection to the service failed.",
    tls: "The service has no valid certificate.", other: "The request failed."}[transportClass];
  return {message: code === "TUNNEL" ? "The service could not be reached through the proxy." : message, kind: "network-failure", transportClass, transportCode, retryable};
}
const transient = [408, 429, 500, 502, 503, 504];
function refused(reply, replay) {
  const {status} = reply;
  const kind = status === 401 ? "authentication-expired" : status === 403 ? "permission-denied" : status === 429 ? "rate-limited"
    : status === 408 || (status >= 500 && status < 600) ? "provider-unavailable" : "api-failure";
  const retryable = transient.includes(status);
  return {message: `The service answered with HTTP ${status}.`, kind, status, transportClass: "http", retryable,
    retryAfter: retryable && replay ? delay(reply) / 1000 : undefined};
}
function delay(reply) {
  const after = Number(reply?.headers["retry-after"] || NaN);
  return Math.min(10, Number.isFinite(after) && after >= 0 ? after : 1) * 1000;
}
/** JSON can write the same text differently, such as "\/" for a slash. */
const unescaped = text => text.replace(/\\(?:u([0-9a-f]{4})|(.))/gi, (_, code, sign) => code ? String.fromCharCode(parseInt(code, 16)) : sign);
const rest = ms => new Promise(resolve => setTimeout(resolve, ms));

/** One plugin run: its approved addresses, the proxies in front of them, its keys and the time it has left. */
function network({manifest, entered}, secrets, proxies, until) {
  const stop = new AbortController();
  const secret = manifest.auth && secrets[manifest.auth.secret];
  let sent = 0;

  // AbortSignal.any does the same, but is missing before Node.js 18.17 and 20.3.
  function within(ms) {
    const either = new AbortController(), end = () => either.abort();
    stop.signal.addEventListener("abort", end);
    if (stop.signal.aborted) end();
    setTimeout(end, ms).unref();
    return either.signal;
  }
  function prepare(call) {
    const url = parsed(call.url);
    requireThat(manifest.endpoints.includes(url.origin), `The plugin asked for ${url.origin}, which it does not declare`);
    requireThat(["GET", "POST"].includes(call.method));
    const headers = headersFor(call, manifest, secrets);
    return {url, method: call.method, headers, body: bodyFor(call, headers), limit: seconds(call.options?.timeoutSeconds, 1, 90, 15)};
  }
  async function send({url, method, headers, body, limit}) {
    requireThat(++sent <= REQUESTS, `The plugin sent more than ${REQUESTS} requests`);
    const signal = within(Math.max(1, Math.min(limit, until - Date.now())));
    let way;
    if (Object.hasOwn(proxies, url.origin)) {
      requireThat(url.protocol === "https:", "Without HTTPS no request goes through a proxy");
      const socket = await tunnel(proxies[url.origin], url, signal);
      way = {createConnection: () => socket, defaultPort: 443};
    } else {
      const address = await destination(url, entered.has(url.origin)), family = net.isIP(address);
      way = {agent: false, family, lookup: (_host, _opts, cb) => cb(null, address, family)};
    }
    return new Promise((resolve, reject) => {
      const req = (url.protocol === "https:" ? https : http).request(url, {
        headers, method, signal, ...way,
      }, res => {
        const bytes = [];
        let count = 0;
        res.on("data", raw => {
          count += raw.length;
          if (count > size) res.destroy(new Refusal("The answer of the service is larger than 1 MiB"));
          else bytes.push(raw);
        });
        res.on("error", reject);
        res.on("end", () => {
          if (!["", "identity"].includes(res.headers["content-encoding"] ?? "")) return reject(new Refusal("The service sent a compressed answer"));
          const bodyText = Buffer.concat(bytes).toString("utf8");
          if (secret && [bodyText, unescaped(bodyText), ...res.rawHeaders].some(text => text.includes(secret))) return reject(new Refusal("The service sent the key back"));
          const headers = Object.fromEntries(Object.entries(res.headers).filter(([k]) => !/^set-cookie/.test(k)).map(([k, v]) => [k, String(v)]));
          resolve({bodyText, status: res.statusCode, url: url.href, headers});
        });
      });
      req.on("error", reject);
      req.end(body);
    });
  }
  const good = reply => reply.status >= 200 && reply.status < 300;
  async function once(ready, again) {
    let reply, error;
    try { reply = await send(ready); } catch (e) {
      if (e instanceof Refusal) throw e;
      error = transport(e);
    }
    const wait = delay(reply);
    if (!again || !(error ? error.retryable : transient.includes(reply.status)) || Date.now() + wait >= until) return {reply, error};
    await rest(wait);
    return once(ready, false);
  }
  async function answer(call) {
    const {optional, optionalBudgetSeconds, retryPolicy} = call.options ?? {};
    requireThat(retryPolicy === undefined || retryPolicy === "transientIdempotent", "Unknown retryPolicy");
    const again = retryPolicy !== undefined && call.method === "GET";
    const budget = seconds(optionalBudgetSeconds, 0, 5, 0.2);
    // Both are checked before either starts.
    const ready = prepare(call), second = optional && prepare(optional);
    const spent = optional && rest(budget);
    const extra = second && once({...second, limit: Math.min(second.limit, 5000)}, false).then(r => r.reply && good(r.reply) ? r.reply : null, () => null);
    const {reply, error} = await once(ready, again);
    if (error) return {error};
    if (!good(reply) && !manifest.capabilities.includes("http-status")) return {error: refused(reply, !again)};
    if (optional) reply.optional = good(reply) ? await Promise.race([extra, spent.then(() => null)]) : null;
    return {reply};
  }
  return {answer, stop: () => stop.abort()};
}

/** The plugin's functions, called one at a time with a deadline each. */
async function sandbox(js) {
  // QuickJS does not count everything in its own limit, such as the contents of typed arrays. 1024 pages are 64 MiB, as in CodexBar.
  const wasmMemory = new WebAssembly.Memory({initial: 256, maximum: 1024});
  const engine = await newQuickJSWASMModuleFromVariant(newVariant(variant, {wasmMemory}));
  const c = engine.newContext();
  c.runtime.setMemoryLimit(64 * size);
  c.runtime.setMaxStackSize(256 * 1024);
  let deadline, late = false;
  // What was stopped here can come back as an ordinary error of the script.
  c.runtime.setInterruptHandler(() => Date.now() >= deadline && (late = true));
  const value = result => {
    if (result.error) { result.error.dispose(); throw late ? new Slow() : new Error("Plugin failed"); }
    return result.value;
  };
  const calc = c.newFunction("calc", (...args) => {
    const [name, ...given] = args.map(x => ({number: () => c.getNumber(x), string: () => c.getString(x)})[c.typeof(x)]?.());
    requireThat(["nextDailyReset", "addMonths", "currency"].includes(name));
    const result = calculations[name](...given);
    return typeof result === "string" ? c.newString(result) : c.newNumber(result);
  });
  deadline = Date.now() + LOAD;
  const install = value(c.evalCode(guest, "bloodbar.js", {type:"global"}));
  const entry = value(c.callFunction(install, c.undefined, calc));
  value(c.evalCode(js, "provider.js", {type:"global"})).dispose();
  return {
    late: () => late,
    call(name, limit, text) {
      deadline = Date.now() + limit;
      const f = c.getProp(entry, name), given = text === undefined ? [] : [c.newString(text)];
      try {
        const result = value(c.callFunction(f, entry, ...given));
        try {
          if (c.typeof(result) !== "string") return undefined;
          const json = c.getString(result);
          requireThat(json.length <= 4 * size, "The plugin's answer is too long");
          return JSON.parse(json);
        } finally { result.dispose(); }
      } finally { f.dispose(); given.forEach(x => x.dispose()); }
    },
    settle(limit) {
      deadline = Date.now() + limit;
      while (c.runtime.hasPendingJob()) {
        if (Date.now() >= deadline) throw new Slow();
        const jobs = c.runtime.executePendingJobs(512);
        if (jobs.error) { jobs.error.dispose(); throw late ? new Slow() : new Error("Plugin job failed"); }
      }
    },
  };
}

// The script shares its engine with guest.js and can change what that returns, so nothing from there is trusted.
const KINDS = ["authentication-expired", "missing-credential", "permission-denied", "rate-limited", "provider-unavailable",
  "parse-failure", "network-failure", "api-failure"];
/** What a plugin may store: the limits of guest.js again, and none of its keys. */
function storable(values, known) {
  if (!values || typeof values !== "object" || Array.isArray(values)) return undefined;
  const all = Object.entries(values);
  const fits = all.length <= 64 && all.every(([k, v]) => k && typeof v === "string" && Buffer.byteLength(k) <= 128 && Buffer.byteLength(v) <= 16384) &&
    all.reduce((n, [k, v]) => n + Buffer.byteLength(k) + Buffer.byteLength(v), 0) <= 65536;
  return fits && !known.some(secret => all.some(pair => pair.some(text => text.includes(secret)))) ? values : undefined;
}

async function attempt(plugin, web, input, until) {
  plugin.call("start", STRETCH, JSON.stringify(input));
  const running = new Map();
  for (;;) {
    const left = () => Math.max(1, Math.min(STRETCH, until - Date.now()));
    plugin.settle(left());
    const turn = plugin.call("next", left());
    if (!turn.calls) return turn;
    for (const {id, ...call} of turn.calls) {
      running.set(id, web.answer(call).then(result => ({id, ...result}), stopped => ({id, stopped})));
    }
    requireThat(running.size, "The plugin never finished");
    if (Date.now() >= until) throw new Slow();
    const done = await Promise.race(running.values());
    running.delete(done.id);
    if (done.stopped) throw done.stopped;
    plugin.call("respond", left(), JSON.stringify(done));
  }
}

async function fetchUsage(plugin, checked, {settings, secrets, values, proxies = {}}) {
  const {manifest} = checked, until = Date.now() + TOTAL;
  const plain = Object.create(null), readable = Object.create(null);
  for (const name of manifest.plain) if (Object.hasOwn(settings, name)) plain[name] = settings[name];
  for (const name of manifest.readableKeys ?? []) if (Object.hasOwn(secrets, name)) readable[name] = secrets[name];
  const secure = [...manifest.readableKeys ?? []];
  if (manifest.auth) {
    requireThat(Object.hasOwn(secrets, manifest.auth.secret));
    secure.push(manifest.auth.secret);
    readable[manifest.auth.secret] = STAND_IN;
  }
  const stores = manifest.capabilities.includes("persistent-storage");
  const input = {settings: plain, secrets: readable, plain: manifest.plain, secure, values: stores ? values : {}, stores,
    now: Date.now(), timeZone: zone()};
  // Short values, such as a number that identifies an account, can occur anywhere by chance.
  const known = Object.values(secrets).filter(secret => secret.length >= 8);
  const clean = text => known.reduce((t, secret) => t.replaceAll(secret, "[key]"), String(text)).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim();
  const web = network(checked, secrets, proxies, until);
  const out = {};
  try {
    let turn = await attempt(plugin, web, input, until);
    const wait = Math.min(10, Number(turn.failure?.retryAfter ?? NaN)) * 1000;
    if (wait >= 0 && Date.now() + wait < until) {
      await rest(wait);
      turn = await attempt(plugin, web, {...input, now: Date.now()}, until);
    }
    if (plugin.late()) throw new Slow();
    if (turn.failure) {
      const named = KINDS.includes(turn.failure.kind);
      out.kind = named ? turn.failure.kind : "script";
      out.error = named ? `The plugin says: ${clean(turn.failure.message ?? "").slice(0, 220) || out.kind}` : "The plugin stopped with an error. Add --log to see it.";
    } else {
      out.usage = usage(turn.data);
      const text = JSON.stringify(out.usage);
      requireThat(Buffer.byteLength(text) <= size / 2, "The plugin's answer is too long");
      requireThat(!known.some(secret => text.includes(JSON.stringify(secret).slice(1, -1))), "The plugin's answer contains a key");
      out.overage = checked.overage;
    }
  } catch (error) {
    out.usage = undefined;
    out.kind = error instanceof Slow ? "plugin-slow" : "script";
    out.error = error instanceof Slow ? `The plugin ${Date.now() >= until ? "took longer than 20 seconds" : `calculated for more than ${STRETCH / 1000} seconds at a stretch`}.` : error instanceof Refusal ? clean(error.message) + "." : "The plugin stopped with an error or took too long.";
  } finally { web.stop(); }
  try {
    const kept = plugin.call("kept", LOAD);
    out.log = kept.log.slice(0, 100).map(line => clean(line).slice(0, 500));
    if (stores) out.values = storable(kept.values, known);
  } catch { /* A script stopped in the middle can leave nothing behind. */ }
  return out;
}
function zone() {
  const name = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return !name || /^(Etc\/)?(GMT|UTC|Greenwich|Universal|Zulu)$/.test(name) ? "UTC" : name;
}

async function run() {
  const [path, mode, approval] = process.argv.slice(2);
  const raw = source(path);
  const js = path.endsWith(".ts") ? module.stripTypeScriptTypes(raw) : raw;
  const given = JSON.parse(readFileSync(0, "utf8"));
  const plugin = await sandbox(js);
  const checked = validate(plugin.call("manifest", LOAD), given.settings);
  const digest = createHash("sha256").update(JSON.stringify([raw, checked.manifest])).digest("hex");
  if (mode === "inspect") return {...checked.manifest, digest, ...checked.look};
  requireThat(mode === "fetch" && digest === approval && !checked.manifest.missingSettings);
  return fetchUsage(plugin, checked, given);
}

const timeout = setTimeout(() => process.exit(SLOW), 40000);
try {
  const output = JSON.stringify(await run());
  requireThat(Buffer.byteLength(output) <= 2 * size);
  process.stdout.write(output, () => process.exit(0));
} catch (error) {
  // Never emit plugin exceptions, source, URLs, or provider responses. An unfinished request must not hold the process.
  process.exit(error instanceof Slow ? SLOW : 1);
} finally { clearTimeout(timeout); }
