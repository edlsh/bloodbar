// Coding agents, checked against CodexBar's Swift code. Everything here is invented.
import { noAgent } from "../native.mjs";
const at = (now, minutes) => new Date(now + minutes * 60000).toISOString().replace(/\.\d+Z/, "Z");

// --- Grok ---
const varint = (n) => { const out = []; let x = BigInt(n); do { const b = Number(x & 127n); x >>= 7n; out.push(x ? b | 128 : b); } while (x); return out; };
const num = (field, n) => [...varint(field * 8), ...varint(n)];
const float = (field, x) => [...varint(field * 8 + 5), ...new Uint8Array(new Float32Array([x]).buffer)];
const msg = (field, ...parts) => { const b = parts.flat(); return [...varint(field * 8 + 2), ...varint(b.length), ...b]; };
const frame = (b, flags = 0) => [flags, b.length >>> 24, (b.length >> 16) & 255, (b.length >> 8) & 255, b.length & 255, ...b];
const text = (s) => [...Buffer.from(s)];
const b64 = (b) => Buffer.from(b).toString("base64");
const BILLING = "GetGrokCreditsConfig";
const RESETS = "GetRemainingResets";
const print = (s) => `cat <<'END'\n${s}\nEND\n`;
const sleepy = ([hello, ...rest]) => `#!/bin/sh\ncase "$*" in\n*"agent stdio")\nread -r x\n${print(hello ?? "")}read -r x\n${print(rest.join("\n"))}read -r x\n;;\n`;
// Without a CLI, CodexBar asks a login shell for one, twice in each case. This shell answers at once.
const NO_SHELL = { name: "SHELL", value: "/usr/bin/false" };
// The checker shows a binary request as text when it happens to be valid text.
const sameBody = (r) => { if (r.body?.startsWith?.("base64:")) { const b = Buffer.from(r.body.slice(7), "base64"); if (Buffer.from(b.toString()).equals(b)) r.body = b.toString(); } };
let turn = 0;
const grokOracle = (s, t) => {
  // A new token each time: CodexBar keeps the resets of a token for a minute.
  turn += 1;
  const files = (t.files ?? []).map((f) => ({ name: f.name.slice(1), value: f.value.replaceAll("tok-0", `tok-${turn}`) }));
  const talk = t.tools?.find((x) => x.name === "grok agent stdio");
  const usage = t.tools?.find((x) => x.name === "grok usage --json");
  if (talk || usage) files.push({ name: "bin/grok", value: `${sleepy(talk ? talk.value.split("\n") : [])}*"usage --json")\n${print(usage?.value ?? "")};;\nesac\n` });
  const cookie = t.sessions[0]?.header;
  return {
    config: JSON.stringify(cookie ? { id: "grok", cookieSource: "manual", cookieHeader: cookie } : { id: "grok" }), files,
    env: [NO_SHELL, ...(s.GROK_HOME ? [{ name: "GROK_HOME", value: "$HOME/grok" }] : []), ...(s.GROK_OAUTH_TOKEN ? [{ name: "GROK_OAUTH_TOKEN", value: s.GROK_OAUTH_TOKEN }] : [])],
  };
};
const grokTidy = (s) => {
  noAgent(s);
  // Sent in the background, so not always before the answer.
  s.seen = (s.seen ?? []).filter((r) => !(r.url.endsWith(`ConsumerUiSvc/${RESETS}`) && r.method === "POST" && ["base64:AAAAAAA=", "\0\0\0\0\0"].includes(r.body)));
  for (const r of s.seen) { sameBody(r); r.headers = r.headers.map((h) => h.replace(/tok-\d+/, "tok-0")); }
  const u = s.out?.snapshot;
  // The port also reads how long the period is from grok.com's answer.
  if (u?.primary && s.seen.some((r) => r.url.endsWith(BILLING))) delete u.primary.windowMinutes;
  // CodexBar gives the reason for missing usage beside the snapshot, not in it.
  if (u?.details) u.details = u.details.filter((d) => d.title !== "Usage");
  // Apple puts a narrow space before AM and PM.
  for (const d of u?.details ?? []) for (const r of d.rows) r.secondaryValue = r.secondaryValue?.replace("\u202f", " ");
};
const grokCases = (now) => {
  const sec = Math.floor(now / 1000);
  const auth = (more) => ({ name: "/grok/auth.json", value: JSON.stringify({ "https://accounts.x.ai/sign-in": { key: "old", auth_mode: "session" }, "https://auth.x.ai::abc": { key: "tok-0", auth_mode: "oidc", email: "a@example.com", team_id: "t1", expires_at: at(now, 600), ...more } }) });
  const team = auth({ principal_type: "Team" });
  const reset = (id, seconds) => msg(10, ...(id ? [msg(10, text(id))] : []), msg(20, num(1, sec - 99)), ...(seconds ? [msg(30, num(1, sec + seconds))] : []));
  const resets = {
    "two and one gone": [...frame([...reset("one", 900000), ...reset("two", 800000), ...reset("gone", -5)]), ...frame(text("grpc-status:0\r\n"), 128)], soon: frame(reset("one", 3600)), day: frame(reset("one", 86400)), days: frame(reset("one", 4 * 86400)),
    week: frame(reset("one", 7 * 86400)), "no id": frame([...reset("one", 900000), ...reset("", 800000)]), "no end": frame(reset("one")), old: frame(reset("one", -60)), none: frame(num(3, 1)), cut: frame(reset("one", 900000).slice(0, -1)),
    refused: [...frame(reset("one", 900000)), ...frame(text("grpc-status:7\r\n"), 128)], "odd time": frame(msg(10, msg(10, text("a")), msg(30, num(1, 5), num(1, sec + 900000)))),
  };
  const web = { settings: { SOURCE_MODE: "web" }, sessions: [{ id: "s1", header: "sso=abc" }] };
  const settings = { matches: "/v1/settings", data: { subscription_tier_display: "SuperGrok Heavy" } };
  const credits = { config: { creditUsagePercent: 6.5, currentPeriod: { start: at(now, -1000), end: at(now, 9080) }, billingPeriodStart: at(now, -20000), billingPeriodEnd: at(now, 23200), onDemandCap: { val: 50 }, onDemandUsed: { val: 5 }, subscriptionTier: "supergrok", productUsage: [{ product: "GrokBuild", usagePercent: 2 }, { product: "GrokChat", usagePercent: 4 }], prepaidBalance: { val: 1250 } }, subscriptionTier: "x" };
  const brief = { config: { creditUsagePercent: 6.5, currentPeriod: { end: at(now, 9080) } } };
  const proxy = (data) => ({ matches: "/v1/billing", data });
  const period = msg(8, num(1, 2), msg(2, num(1, sec - 86400)), msg(3, num(1, sec + 500000)));
  const share = (id, x) => msg(7, num(1, id), ...(x === undefined ? [] : [float(2, x)]));
  const full = msg(1, float(1, 12.25), msg(4, num(1, sec - 86400)), msg(5, num(1, sec + 400000)), share(2, 8), share(4, 4), share(9), period);
  const grpc = (b, more) => ({ matches: BILLING, bytes: b64(b), ...more });
  const good = grpc([...frame(full), ...frame(text("grpc-status: 0\r\ngrpc-message: \r\n"), 128)]);
  const cookies = [{ id: "s1", header: "sso=abc; sso-rw=def" }];
  const rpc = (...lines) => [{ name: "grok agent stdio", program: "grok", value: [{ jsonrpc: "2.0", id: 1, result: {} }, ...lines].map((l) => JSON.stringify(l)).join("\n") }];
  const answer = (result) => rpc({ method: "note" }, { jsonrpc: "2.0", id: 2, result });
  const gone = { jsonrpc: "2.0", id: 2, error: { code: -32601, message: "Method not found" } };
  const usage = (more) => [...rpc(gone), { name: "grok usage --json", program: "grok", value: JSON.stringify({ status: "ok", partialFailure: null, usedPercent: 33.5, period: "Weekly", resetsAt: at(now, 5000), plan: "Super Grok", ...more }) }];
  const files = [auth()];
  const trailer = (s) => frame(text(s), 128);
  const wire = {
    raw: full, "no trailer": frame(full), "two frames": [...frame(full), ...frame(msg(1, float(1, 3)))], "cut frame": frame(full).slice(0, -3), "bad flags": frame(full, 1), "cut field": frame(full.slice(0, -2)),
    "implied zero": frame(msg(1, period)), "zero by history": frame(msg(1, msg(6, num(1, 5)), msg(5, num(1, sec + 90000)))), "old period": frame(msg(1, msg(8, num(1, 1), msg(2, num(1, sec - 99)), msg(3, num(1, sec - 9))), msg(5, num(1, sec + 90000)))),
    "no reset": frame(msg(1, float(1, 50))), "too much": frame(msg(1, float(1, 150), period)), nan: frame(msg(1, float(1, NaN), period)), "deep share": frame(msg(1, period, share(1, 5), msg(12, float(1, 7)))), negative: frame(msg(1, float(1, -2), msg(2, float(1, 9)))),
    "strange product": frame(msg(1, float(1, 12), share(2, 8), share(9, 4))), "twice": frame(msg(1, float(1, 16), share(2, 8), share(2, 8))), "sum off": frame(msg(1, float(1, 12), share(2, 3))), "long number": frame([...full, 8, ...Array(10).fill(255), 1]), "field zero": frame([...full, 0, 1]),
    "fixed 64": frame(msg(1, float(1, 5), [...varint(9 * 8 + 1), 1, 2, 3, 4, 5, 6, 7, 8], msg(11, text("hi")))), empty: frame([]), "status 7": trailer("grpc-status: 7\r\ngrpc-message: OAuth2 access token lacks scope"), "status 16": trailer("grpc-status:16\ngrpc-message:no%20credentials%20presented"),
    "status 4": trailer("GRPC-Status: 4"), "status 1": trailer("grpc-status:1\ngrpc-message:Timeout expired"), "status bad": [...frame(full), ...trailer("grpc-status: x")],
  };
  return [
    { files, replies: [proxy(credits), settings] },
    { name: "capped", files, replies: [proxy({ config: { onDemandCap: { val: 40 }, onDemandUsed: { val: 10.5 }, billingPeriodStart: at(now, -20000), billingPeriodEnd: at(now, 23200) }, subscriptionTier: "Heavy" }), { matches: "/v1/settings", data: {} }] },
    { name: "unknown", files, replies: [proxy({ config: { currentPeriod: { start: at(now, -1000), end: at(now, 9080) }, prepaidBalance: { val: "300" } } }), good, settings] },
    { name: "oauth", settings: { SOURCE_MODE: "oauth" }, files: [auth({ expires_at: undefined })], replies: [{ matches: "/v1/billing", status: 500 }, good, settings] },
    { name: "pasted", settings: { GROK_OAUTH_TOKEN: "Bearer pasted-token" }, replies: [proxy(brief), settings, good] },
    { name: "session file", files: [{ name: "/grok/auth.json", value: '{"https://accounts.x.ai/sign-in":{"key":"old","auth_mode":"session"}}' }], replies: [proxy(brief), settings] },
    { name: "expired", files: [auth({ expires_at: at(now, -5) })], sessions: cookies, replies: [proxy(brief), settings, good] },
    { name: "broken file", files: [{ name: "/grok/auth.json", value: "{" }], sessions: cookies, replies: [good] },
    { name: "web", settings: { SOURCE_MODE: "web" }, sessions: cookies, replies: [good] },
    { name: "team", files: [team], replies: [{ matches: "/v1/billing", status: 404 }, grpc([], { headers: [{ name: "grpc-status", value: "9" }, { name: "grpc-message", value: "No%20personal%20team" }] }), settings] },
    { name: "no team", files, replies: [{ matches: "/v1/billing", status: 404 }, grpc([], { headers: [{ name: "grpc-status", value: "9" }, { name: "grpc-message", value: "No%20personal%20team" }] }), settings] },
    { name: "cli", files, tools: answer({ ...credits, subscription_tier: "Grok Team" }), replies: [{ matches: "/v1/settings", status: 500 }] },
    { name: "cli wallet", files, tools: answer({ config: { prepaidBalance: {} } }), replies: [good, settings] },
    { name: "cli monthly", settings: { SOURCE_MODE: "cli" }, files: [auth({ expires_at: at(now, -5) })], tools: answer({ billingCycle: { billingPeriodStart: at(now, -20000), billingPeriodEnd: at(now, 23200) }, monthlyLimit: { val: 2000 }, usage: { totalUsed: { val: 500 } } }), replies: [settings] },
    { name: "cli empty", files, tools: answer({ config: {} }), replies: [proxy(brief), settings] },
    { name: "cli login", tools: rpc({ id: 2, error: { code: -32000, message: "Authentication required" } }), replies: [settings] },
    { name: "cli team", files: [team], tools: rpc(gone), replies: [proxy(brief), settings] },
    { name: "command", settings: { SOURCE_MODE: "cli" }, files, tools: usage(), replies: [settings] },
    { name: "command last", files, tools: usage({ period: null, plan: "" }), replies: [{ matches: "/v1/billing", status: 401 }, { matches: BILLING, status: 403 }, settings] },
    { name: "command key", tools: usage({ status: "modelEndpoint" }), replies: [settings] },
    { name: "command partial", files, tools: usage({ partialFailure: "x" }), replies: [{ matches: "/v1/billing", status: 401 }] },
    ...["first", "again"].flatMap((when) => Object.entries(resets).map(([name, b], i) => ({ name: `resets ${name} ${when}`, ...web, sessions: [{ id: "s1", header: `sso=abc-${i}` }], replies: [good, { matches: RESETS, bytes: b64(b) }] }))),
    ...Object.entries(wire).map(([name, b]) => ({ name: `wire ${name}`, settings: { SOURCE_MODE: "web" }, sessions: cookies, replies: [grpc(b)] })),
    ...Object.entries(wire).filter(([name]) => /two|cut|zero|old|no reset|deep|strange|long|fixed|empty|status 7/.test(name)).map(([name, b]) => ({ name: `fill ${name}`, files, replies: [grpc(b), proxy({ config: { prepaidBalance: { val: 5 } } })] })),
  ];
};

export default {
  // CodexBar fetches resets in the background, keeps them a minute, and shows them from the second fetch on.
  // accept: on the first fetch it has none yet, and when the request fails later it shows the ones it kept. "again" compares the rest.
  grok: { settings: { GROK_HOME: "/grok" }, oracle: grokOracle, tidy: grokTidy, cases: grokCases, accept: /^resets .* (first |again reply 1 )/ },
};
