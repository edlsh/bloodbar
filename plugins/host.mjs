// Trusted host. Never import a provider into Node. Even manifest evaluation runs
// in an interruptible QuickJS/WASM context without host functions or a module loader.
import {createHash} from "node:crypto";
import {lookup} from "node:dns/promises";
import {once} from "node:events";
import {readFileSync, openSync, closeSync, readSync, fstatSync, constants} from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import * as module from "node:module";
import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import {newQuickJSWASMModuleFromVariant} from "quickjs-emscripten-core";

const guest = readFileSync(new URL("./guest.js", import.meta.url), "utf8");
const size = 1024 * 1024;
function requireThat(ok) {
  if (!ok) throw new Error("Invalid or unsupported plugin");
}
function checkedText(value, cap = 128) {
  requireThat(typeof value === "string" && value.length > 0 && value.length <= cap &&
              !/[\p{Cc}\p{Cf}]/u.test(value));
  return value;
}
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

function urlFor(raw) {
  const url = new URL(checkedText(raw, 4096));
  requireThat(!url.username && !url.password && !url.hash);
  requireThat(url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "127.0.0.1"));
  requireThat(!url.hostname.startsWith("[") && (!net.isIP(url.hostname) || url.hostname === "127.0.0.1"));
  return url;
}

function validate(p) {
  requireThat(p && /^[a-z][a-z0-9-]{0,63}$/.test(checkedText(p.id)));
  const name = checkedText(p.name);
  const capabilities = p.capabilities ?? [];
  requireThat(Array.isArray(capabilities) && capabilities.every(c => c === "http-status"));
  const settings = p.settings ?? [];
  requireThat(Array.isArray(settings) && settings.length <= 32);
  const keys = new Set();
  const plain = [], secure = [];
  for (const s of settings) {
    requireThat(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(checkedText(s.key)) && !keys.has(s.key));
    keys.add(s.key);
    requireThat(["plain", "secure"].includes(s.type ?? "secure"));
    (s.type === "plain" ? plain : secure).push(s.key);
  }
  requireThat(Array.isArray(p.endpoints) && p.endpoints.length >= 1 && p.endpoints.length <= 16);
  const endpoints = p.endpoints.map(raw => {
    const url = urlFor(raw);
    requireThat(url.pathname === "/" && !url.search);
    return url.origin;
  });
  let auth = null;
  if (p.auth && p.auth.type !== "none") {
    const {type, secret, header, scheme} = p.auth;
    requireThat(secure.includes(secret) && endpoints.length === 1 && endpoints[0].startsWith("https://"));
    if (type === "bearer") auth = {header: "Authorization", prefix: "Bearer ", secret};
    else if (type === "x-api-key") auth = {header:"X-Api-Key", prefix:"", secret};
    else if (type === "header" && /^x-[a-z0-9-]{1,60}$/i.test(checkedText(header))) auth = {header, prefix:"", secret};
    else if (type === "authorization-scheme" && /^[a-zA-Z0-9_-]{1,32}$/.test(checkedText(scheme)))
      auth = {header:"Authorization", prefix:scheme + " ", secret};
    else throw new Error("Unsupported authentication");
  }
  requireThat(secure.length === (auth ? 1 : 0));
  return {id:p.id, name, endpoints, auth, plain, capabilities};
}

// Resolve once and pin that address for the request. No redirects, credentials
// from the caller's environment, private network targets or unapproved hosts.
async function destination(url) {
  if (url.hostname === "127.0.0.1") return url.hostname;
  const {address} = await lookup(url.hostname, {family:4});
  const [a,b] = address.split(".").map(Number);
  requireThat(a > 0 && a !== 10 && a !== 127 && a < 224 &&
    !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && (b === 168 || b === 0)) &&
    !(a === 198 && [18,19].includes(b)));
  return address;
}

async function take(socket, count, signal) {
  for (;;) {
    const bytes = socket.read(count);
    if (bytes) { requireThat(bytes.length === count); return bytes; }
    requireThat(!socket.readableEnded && !socket.destroyed);
    await once(socket, "readable", {signal});
  }
}

// A connection to the service through the user's proxy, never around it. The proxy looks up the name, so no address can be pinned
// here. Only origins that the user approved get this far.
async function tunnel(proxy, url, signal) {
  const host = proxy.host.replace(/^\[|\]$/g, "");
  const place = {host, port:proxy.port};
  const raw = proxy.scheme === "https" ? tls.connect({...place, servername: net.isIP(host) ? "" : host}) : net.connect(place);
  const stop = () => raw.destroy();
  signal.addEventListener("abort", stop, {once:true});
  try {
    await once(raw, proxy.scheme === "https" ? "secureConnect" : "connect", {signal});
    const port = Number(url.port || 443);
    if (proxy.scheme === "socks5") {
      raw.write(Buffer.from([5, 1, 0]));
      requireThat((await take(raw, 2, signal)).equals(Buffer.from([5, 0])));
      const name = Buffer.from(url.hostname);
      requireThat(name.length < 256);
      raw.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([port >> 8, port & 255])]));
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
    const secure = tls.connect({socket:raw, servername:url.hostname});
    await once(secure, "secureConnect", {signal});
    return secure;
  } catch (error) {
    raw.destroy();
    throw error;
  }
}

async function request(call, manifest, secret, until, proxies) {
  const url = urlFor(call.url);
  requireThat(manifest.endpoints.includes(url.origin) && ["GET","POST"].includes(call.method));
  const headers = Object.create(null);
  for (const [key, value] of Object.entries(call.options?.headers ?? {})) {
    requireThat(/^(accept|content-type|x-[a-z0-9-]+)$/i.test(key) && key.toLowerCase() !== manifest.auth?.header.toLowerCase());
    headers[key.toLowerCase()] = checkedText(value, 2048);
  }
  if (manifest.auth) headers[manifest.auth.header] = manifest.auth.prefix + checkedText(secret, 4096);
  let body;
  if (call.method === "POST") {
    body = JSON.stringify(call.options.body);
    requireThat(body && Buffer.byteLength(body) <= 65536);
    headers["content-type"] = "application/json";
  }
  const transport = url.protocol === "https:" ? https : http;
  const signal = AbortSignal.timeout(Math.max(1, Math.min(10000, until - Date.now())));
  let way;
  if (Object.hasOwn(proxies, url.origin)) {
    requireThat(url.protocol === "https:");
    const socket = await tunnel(proxies[url.origin], url, signal);
    way = {createConnection: () => socket};
  } else {
    const address = await destination(url);
    way = {agent:false, family:4, lookup: (_host, _opts, cb) => cb(null, address, 4)};
  }
  return new Promise((resolve, reject) => {
    const req = transport.request(url, {headers, method: call.method, signal, ...way}, res => {
      const bytes = [];
      let count = 0;
      res.on("data", raw => {
        count += raw.length;
        if (count > size) res.destroy(new Error("Maximum response size exceeded"));
        else bytes.push(raw);
      });
      res.on("error", reject);
      res.on("end", () => {
        const status = res.statusCode;
        if (!manifest.capabilities.includes("http-status") && (status < 200 || status >= 300))
          return reject(new Error("Provider request failed"));
        const bodyText = Buffer.concat(bytes).toString("utf8");
        if (secret && bodyText.includes(secret)) return reject(new Error("Credential reflected"));
        resolve({bodyText, status, url: url.href, headers: {"content-type":res.headers["content-type"] ?? ""}});
      });
    });
    req.on("error", reject);
    req.end(body);
  });
}

function snapshot(data) {
  if (data?.snapshot) data = data.snapshot;
  requireThat(data && typeof data === "object");
  const out = {};
  for (const key of ["primary", "secondary", "tertiary"]) {
    const item = data[key];
    if (!item) continue;
    const {usedPercent, windowMinutes, title} = item;
    requireThat(Number.isFinite(usedPercent) && usedPercent >= 0 && usedPercent <= 100);
    const lane = {usedPercent};
    if (title) lane.title = checkedText(title);
    if (windowMinutes != null) {
      requireThat(Number.isFinite(windowMinutes) && windowMinutes > 0);
      lane.windowMinutes = windowMinutes;
    }
    if (item.resetsAt != null) {
      const at = new Date(item.resetsAt).getTime();
      requireThat(Number.isFinite(at));
      lane.resetsAt = at;
    }
    out[key] = lane;
  }
  if (data.cost) {
    const {used, limit, currency} = data.cost;
    requireThat(Number.isFinite(used) && (limit == null || Number.isFinite(limit)));
    out.cost = {used, limit:limit ?? 0, currency:checkedText(currency ?? "USD", 16)};
  }
  if (data.details) {
    requireThat(Array.isArray(data.details) && data.details.length <= 8);
    out.details = data.details.map(s => {
      requireThat(Array.isArray(s.rows) && s.rows.length <= 16);
      return {title:s.title ? checkedText(s.title) : null, rows:s.rows.map(r => ({
        label:checkedText(r.label), value:checkedText(r.value, 512),
      }))};
    });
  }
  requireThat(out.primary || out.secondary || out.tertiary || out.cost || out.details?.length);
  return out;
}

async function run() {
  const [path, mode, approval] = process.argv.slice(2);
  const raw = source(path);
  const js = path.endsWith(".ts") ? module.stripTypeScriptTypes(raw) : raw;
  const engine = await newQuickJSWASMModuleFromVariant(variant);
  const c = engine.newContext();
  c.runtime.setMemoryLimit(16 * size);
  c.runtime.setMaxStackSize(256 * 1024);
  const until = Date.now() + 20000;
  let deadline;
  c.runtime.setInterruptHandler(() => Date.now() >= deadline);
  function evaluate(code, output = false) {
    deadline = Math.min(until, Date.now() + 500);
    const result = c.evalCode(code, "provider.js", {type:"global"});
    if (result.error) { result.error.dispose(); throw new Error("Plugin failed"); }
    try {
      if (output) {
        requireThat(c.typeof(result.value) === "string");
        const json = c.getString(result.value);
        requireThat(Buffer.byteLength(json) <= 128 * 1024);
        return JSON.parse(json);
      }
    } finally { result.value.dispose(); }
  }
  try {
    evaluate(guest);
    evaluate(js);
    const manifest = validate(evaluate("bloodbar.manifest()", true));
    const digest = createHash("sha256").update(JSON.stringify([raw, manifest])).digest("hex");
    if (mode === "inspect") return {...manifest, digest};
    requireThat(mode === "fetch" && digest === approval);
    const {secret, settings, proxies = {}} = JSON.parse(readFileSync(0, "utf8"));
    const plain = Object.create(null);
    for (const name of manifest.plain) if (Object.hasOwn(settings, name)) plain[name] = settings[name];
    evaluate("bloodbar.start(JSON.parse(" + JSON.stringify(JSON.stringify(plain)) + "))");
    for (let i = 0; i <= 8; ++i) {
      deadline = Math.min(until, Date.now() + 500);
      const jobs = c.runtime.executePendingJobs(512);
      if (jobs.error) { jobs.error.dispose(); throw new Error("Plugin job failed"); }
      const result = evaluate("bloodbar.next()", true);
      if (result.snapshot) return snapshot(result.snapshot);
      requireThat(result.call && i < 8 && Date.now() < until);
      const reply = await request(result.call, manifest, secret, until, proxies);
      evaluate("bloodbar.respond(JSON.parse(" + JSON.stringify(JSON.stringify(reply)) + "))");
    }
  } finally { c.dispose(); }
}

const timeout = setTimeout(() => process.exit(1), 25000);
try {
  const output = JSON.stringify(await run());
  requireThat(Buffer.byteLength(output) <= 128 * 1024);
  process.stdout.write(output);
} catch {
  // Never emit plugin exceptions, source, URLs, or provider responses.
  process.exitCode = 1;
} finally { clearTimeout(timeout); }
