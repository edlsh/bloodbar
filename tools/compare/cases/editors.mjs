// Editors, checked against CodexBar's Swift code. Everything here is invented.
import { createCipheriv, pbkdf2Sync } from "node:crypto";
import { noAgent } from "../native.mjs";
const at = (now, minutes) => new Date(now + minutes * 60000).toISOString().replace(/\.\d+Z/, "Z");
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (o) => `e30.${b64(o)}.c2ln`;
const hex = (s) => Buffer.from(s).toString("hex").toUpperCase();
const byUrl = (s) => (s.seen ?? []).sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : a.body < b.body ? -1 : 1));

/**
 * A SQLite database that is also plain ASCII, because the checker can only write text files. Text of more than
 * 57 characters needs a byte above 127, so the value is cut into rows and a view puts it together again.
 */
export function database(key, value) {
  const SIZE = 4096;
  const page = (cells, head) => {
    const b = Buffer.alloc(SIZE);
    const start = head ? 100 : 0;
    if (head) {
      b.write("SQLite format 3\0", 0, "latin1");
      b.writeUInt16BE(SIZE, 16);
      Buffer.from([1, 1, 0, 64, 32, 32, 0, 0, 0, 1]).copy(b, 18);
      for (const [i, n] of [[40, 1], [44, 4], [56, 1]]) b.writeUInt32BE(n, i);
    }
    if (cells.length > 13) throw new Error("too long for one page");
    b[start] = 13;
    b.writeUInt16BE(cells.length, start + 3);
    b.writeUInt16BE((16 - cells.length) * 256, start + 5);
    cells.forEach((fields, n) => {
      const types = fields.map((f) => (typeof f === "number" ? 1 : 13 + 2 * f.length));
      const body = Buffer.concat([Buffer.from([types.length + 1, ...types]), ...fields.map((f) => (typeof f === "number" ? Buffer.from([f]) : Buffer.from(f, "latin1")))]);
      if (body.length > 127 || types.some((t) => t > 127)) throw new Error("field too long");
      Buffer.concat([Buffer.from([body.length, n + 1]), body]).copy(b, (15 - n) * 256);
      b.writeUInt16BE((15 - n) * 256, start + 8 + 2 * n);
    });
    return b;
  };
  const pages = [
    page([
      ["table", "c", "c", 2, "CREATE TABLE c(v)"],
      ["table", "k", "k", 3, "CREATE TABLE k(k)"],
      ["view", "a", "a", 0, "CREATE VIEW a AS SELECT group_concat(v,'')v FROM c"],
      ["view", "ItemTable", "ItemTable", 0, "CREATE VIEW ItemTable AS SELECT k key,v value FROM k,a"],
    ], true),
    page(value.match(/[^]{1,57}/g).map((v) => [v])),
    page([[key]]),
  ];
  return Buffer.concat(pages).toString("latin1");
}

const cursorPath = "Library/Application Support/Cursor/User/globalStorage/state.vscdb";
const cursorToken = (now, more) => jwt({ sub: "auth0|user_1", email: "app@example.com", exp: Math.floor(now / 1000) + 86400, ...more });
const cursorCases = (now) => {
  const cycle = { billingCycleStart: at(now, -14400), billingCycleEnd: at(now, 28800) };
  const me = { matches: "/api/auth/me", data: { email: "a@example.com", email_verified: true, name: "Ada", sub: "auth0|user_1" } };
  const sand = (more) => ({ matches: "/get-sand-usage-status", data: { currentPeriodStart: at(now, -2000), nextResetTimestampUtc: at(now, 8000), usagePercent: 22.5, hasAvailableUsage: true, includedLimitZero: false, ...more } });
  const summary = (data) => ({ matches: "/api/usage-summary", data: { ...cycle, ...data } });
  const none = { matches: "/api/usage?user=", data: { "gpt-4": { numRequests: 5, numTokens: 9, maxRequestUsage: null }, startOfMonth: at(now, -9000) } };
  const team = [{ matches: "/dashboard/teams", data: { teams: [{ id: 7 }] } }, { matches: "/get-team-spend", data: { teamMemberSpend: [{ email: "b@example.com", overallSpendCents: 5 }, { email: "A@example.com ", overallSpendCents: 1250, effectivePerUserLimitDollars: 50, monthlyLimitDollars: 90 }], totalPages: 1 } }];
  return [
    { replies: [summary({ membershipType: "pro", limitType: "user", isUnlimited: false, individualUsage: { plan: { enabled: true, used: 1500, limit: 2000, remaining: 500, breakdown: { included: 1500, bonus: 0, total: 1500 }, autoPercentUsed: 36.5, apiPercentUsed: 72.25, totalPercentUsed: 48.75 }, onDemand: { enabled: true, used: 500, limit: 5000, remaining: 4500 } }, teamUsage: {} }), me, sand({}), none] },
    { name: "requests", replies: [summary({ membershipType: "enterprise", individualUsage: { plan: { used: 0, limit: 0 } }, teamUsage: { onDemand: { used: 9000, limit: 100000 } } }), me, sand({}), { matches: "/api/usage?user=", data: { "gpt-4": { numRequests: 120, numRequestsTotal: 240, maxRequestUsage: 500 } } }] },
    { name: "team", replies: [summary({ membershipType: "team", limitType: "team", individualUsage: { plan: { used: 10, limit: 2000, autoPercentUsed: 1, apiPercentUsed: 2 }, onDemand: { used: 321, limit: 0 } }, teamUsage: { onDemand: { used: 9000, limit: 100000 } } }), me, sand({ includedLimitZero: true, sandTrialExpiresAt: at(now, 500) }), ...team, none] },
    { name: "caps", replies: [summary({ membershipType: "business", individualUsage: { overall: { enabled: true, used: 7384, limit: 10000, remaining: 2616 } }, teamUsage: { pooled: { enabled: true, used: 500, limit: 1000, remaining: 500 } } }), me] },
    { name: "pool", replies: [summary({ membershipType: "free_trial", individualUsage: {}, teamUsage: { pooled: { used: 500, limit: 1000 } } }), me] },
    { name: "unified", replies: [summary({ membershipType: "unified_plus", limitType: "user", individualUsage: { plan: { totalPercentUsed: 12 }, onDemand: { used: 0, limit: 100 } } }), me, sand({ isUnified: true, hasNonZeroIncludedLimit: true }), { matches: "/v2/usage-status?scope=user", data: { availability: "available", monthlyUsage: { usedCents: 1234.5, limitCents: 5000, periodStart: at(now, -9000), resetsAt: at(now, 9000) } } }] },
  ];
};
// The app trims names, and hides them when they are blank.
const names = (s) => {
  const i = s.out?.snapshot?.identity;
  for (const k of Object.keys(i ?? {})) if (typeof i[k] === "string") i[k] = i[k].trim() || undefined;
};
const cursorTidy = (s) => {
  noAgent(s);
  names(s);
  byUrl(s);
  // CodexBar shows personal spend beside a shared team budget inside the cost card.
  if (s.out?.snapshot) s.out.snapshot.details = (s.out.snapshot.details ?? []).filter((d) => d.title !== "On-demand");
};
const manual = (id) => (s, t) => ({ mode: s.SOURCE_MODE ?? "auto", env: [], files: [], config: JSON.stringify({ id, cookieSource: "manual", cookieHeader: t.sessions[0]?.header ?? "" }) });
// With files the sign-in comes from the editor's database. CodexBar opens the file itself; the port gets what sqlite3 prints.
const local = (id) => (s, t) => (t.files.length ? { mode: s.SOURCE_MODE ?? "auto", env: [], files: t.files.map((x) => (s.CURSOR_SAFE_STORAGE || !t.tools[0]?.value.startsWith(hex("cursor-safe")) ? x : { ...x, value: database(t.tools[0].name, "x") })), config: JSON.stringify({ id }) } : manual(id)(s, t));
const stored = (path, key, value, printed = value) => ({ files: [{ name: path, value: database(key, value) }], tools: [{ name: key, program: "sqlite3", value: hex(printed) }] });
/** The value as Chromium's safe storage keeps it, for a password of "pepper". */
const locked = (value) => {
  const c = createCipheriv("aes-128-cbc", pbkdf2Sync("pepper", "saltysalt", 1003, 16, "sha1"), Buffer.alloc(16, 32));
  return Buffer.concat([Buffer.from("v10"), c.update(value), c.final()]);
};

const copilotCases = (now) => {
  const reset = at(now, 20000);
  const reply = (data) => [{ matches: "/copilot_internal/user", data: { copilot_plan: "individual_pro", assigned_date: at(now, -90000), quota_reset_date: reset, ...data } }];
  const quota = (id, more) => ({ entitlement: 300, remaining: 240, percent_remaining: 80, quota_id: id, unlimited: false, overage_count: 0, ...more });
  const zero = { entitlement: 0, remaining: 0, percent_remaining: 100, unlimited: false };
  return [
    { replies: reply({ quota_snapshots: { premium_interactions: quota("premium"), chat: quota("chat", { entitlement: "50", remaining: "12.5", percent_remaining: undefined }) } }) },
    { name: "over", replies: reply({ quota_reset_date: reset.slice(0, 10), quota_snapshots: { premium_interactions: quota("premium", { remaining: -90, percent_remaining: -30.4 }), chat: { unlimited: true, quota_id: "chat" } } }) },
    { name: "free", replies: reply({ copilot_plan: "free", monthly_quotas: { chat: 500, completions: "4000" }, limited_user_quotas: { chat: 410, completions: 1000 } }) },
    { name: "seat", replies: reply({ copilot_plan: "business", token_based_billing: true, quota_snapshots: { premium_interactions: { ...zero, credits_used: 1234.567 }, chat: zero } }) },
    { name: "open", replies: reply({ copilot_plan: "enterprise", quota_snapshots: { premium_interactions: { unlimited: true, credits_used: 42 }, chat: quota("chat") }, monthly_quotas: { completions: 100 }, limited_user_quotas: { completions: 25 } }) },
    { name: "stale", replies: reply({ copilot_plan: "pro", token_based_billing: true, quota_snapshots: { premium_interactions: quota("premium", { remaining: 300, percent_remaining: 100, credits_used: 0, overage_count: 7 }) } }) },
    { name: "odd", replies: reply({ quota_snapshots: { mystery: quota("mystery") } }) },
    { name: "named", replies: reply({ quota_snapshots: { code_review: quota("code"), chat_lite: quota("lite", { percent_remaining: 10 }) } }) },
    { name: "ended", replies: reply({ access_type_sku: "subscription_ended", quota_snapshots: {} }) },
  ];
};
// GitHub budgets, the seat's credit allowance and the enterprise address are settings of CodexBar's app that its shared code cannot
// read from a config file, so the checker cannot turn them on. The answers and results come from CodexBarTests:
// CopilotBudgetWebFetcherTests, CopilotUsageFetcherTests and CopilotDeviceFlowTests.
const budgetSite = "https://github.com/settings/billing/budgets";
const budgetPage = '<meta name="x-fetch-nonce" content="v2:abc-123"><meta content="999" name="octolytics-actor-id"><meta name="user-login" content="octocat">';
const budgetList = (more, budgets) => JSON.stringify({ payload: { budgets, has_next_page: more } });
const budgetReplies = [
  { matches: "api.github.com/user", body: '{"id":999,"login":"octocat"}' },
  { matches: "budgets?page=1&", body: budgetList(true, [{ id: "product-budget", skus: ["copilot"], budgetAmount: 100, currentAmount: 15 }, { id: "agent-budget", skus: ["copilot_agent_premium_request"], budgetAmount: 20, currentAmount: 5 }, { id: "zero-budget", skus: ["spark_premium_request"], budgetAmount: 0, currentAmount: 0 }]) },
  { matches: "budgets?page=2&", body: budgetList(false, [{ id: 42, uuid: "ignored", skus: [{ displayName: "Spark Premium Requests" }], budget_amount: { cents: 2500 }, limit: 99, current_usage: { cents: "5" } }, { uuid: "budget-1", targetName: "Example", pricingTargetType: "BundlePricing", pricingTargetId: "premium_requests", targetAmount: 30, currentAmount: 0 }, { uuid: "budget-1", pricingTargetId: "premium_requests", targetAmount: "-$15.00", currentAmount: "$5.00" }]) },
  { matches: "/settings/billing/budgets", body: budgetPage },
];
const budgetWindows = [["product-budget", "Copilot", 15], ["agent-budget", "Copilot Agent Premium Requests", 25], ["42", "Spark Premium Requests", 20], ["budget-1", "All Premium Request SKUs", 0]]
  .map(([id, title, used]) => `copilot-budget-${id} | Budget - ${title} | ${used}`);
const usageUrl = (host) => `https://${host}/copilot_internal/user`;
// What the port must show, by plan name. Compared only on the undamaged answers: there is no Swift result to hold damaged ones against.
const byHand = {
  Seat_Case: { rows: ["Credits used | 31 / 3000 | 0.0103"], windows: [], urls: [usageUrl("api.github.com")] },
  Zero_Case: { rows: ["Credits used | 0 / 3000 | 0.0000"], windows: [], urls: [usageUrl("api.github.com")] },
  Host_Case: { rows: [], windows: [], urls: [usageUrl("api.example.ghe.com:8443")] },
  Budget_Case: { rows: [], windows: budgetWindows, urls: [usageUrl("api.github.com"), "https://api.github.com/user", budgetSite, `${budgetSite}?page=1&page_size=10&scope=customer`, `${budgetSite}?page=2&page_size=10&scope=customer`] },
};
const copilotTidy = (s, now) => {
  noAgent(s);
  names(s);
  const shown = s.out?.snapshot;
  const name = shown?.identity?.loginMethod ?? "";
  if (name.startsWith("Swift_")) { s.out = { byHand: byHand[name.slice(6)] }; s.seen = []; return; }
  if (byHand[name]) {
    const month = new Date(new Date(now).getFullYear(), new Date(now).getMonth() + 1, 1).getTime();
    const pages = s.seen.filter((r) => r.url.includes("page="));
    const safe = pages.every((r) => r.headers.includes("x-fetch-nonce: v2:abc-123") && !r.headers.some((h) => h.startsWith("authorization")));
    s.out = { byHand: {
      rows: (shown.details ?? []).flatMap((d) => d.rows).map((r) => `${r.label} | ${r.value} | ${r.progress?.toFixed(4)}`),
      windows: (shown.extraWindows ?? []).map((e) => `${e.id} | ${e.title} | ${e.window.usedPercent}${e.window.resetsAt === month ? "" : " wrong reset"}`),
      urls: s.seen.map((r) => r.url + (safe ? "" : " wrong headers")),
    } };
    s.seen = [];
    return;
  }
  for (const r of (shown?.details ?? []).flatMap((d) => d.rows)) {
    // CodexBar adds the clock time to the reset day, and names the weekday in the last week.
    const day = r.secondaryValue?.match(/^[A-Z][a-z]{2} \d+(?=$|\D)/)?.[0];
    const near = [-1, 0, 1].some((y) => Math.abs(Date.parse(`${day} ${new Date(now).getFullYear() + y}`) - now) < 9 * 86400000);
    r.secondaryValue = day && !near ? day : undefined;
    // CodexBar sets this too, but the checker does not print it.
    delete r.usageValue;
  }
};

const varint = (n) => { const out = []; let x = BigInt(n); while (x > 127n) { out.push(Number(x & 127n) | 128); x >>= 7n; } return Buffer.from([...out, Number(x)]); };
const field = (n, v) => (typeof v === "number" ? Buffer.concat([varint(n * 8), varint(v)]) : Buffer.concat([varint(n * 8 + 2), varint(v.length), Buffer.from(v)]));
const plan = (...fields) => ({ matches: "/GetPlanStatus", body: "", bytes: field(1, Buffer.concat(fields)).toString("base64") });
const unix = (now, minutes) => Math.floor(now / 1000) + minutes * 60;
const bundle = { devin_session_token: "devin-session-token$" + "a".repeat(150), devin_auth1_token: "auth1_invented", devin_account_id: "account-1", devin_primary_org_id: "org-1" };
const windsurfPath = "Library/Application Support/Windsurf/User/globalStorage/state.vscdb";

/** A Chromium local storage log for one site, in plain ASCII. Only short values fit. */
const logged = (site, values, browser = "Google/Chrome/Default") => {
  const text = (s) => { if (s.length > 126) throw new Error("too long"); return String.fromCharCode(s.length) + s; };
  const all = Object.entries(values);
  const batch = "\0".repeat(8) + String.fromCharCode(all.length) + "\0\0\0" + all.map(([k, v]) => "\x01" + text(`_${site}\0\x01${k}`) + text(`\x01${v}`)).join("");
  const parts = batch.match(/[^]{1,120}/g);
  const value = parts.map((p, i) => "\0\0\0\0" + String.fromCharCode(p.length) + "\0" + (parts.length === 1 ? "\x01" : i === 0 ? "\x02" : i === parts.length - 1 ? "\x04" : "\x03") + p).join("");
  return { name: `Library/Application Support/${browser}/Local Storage/leveldb/000003.log`, value };
};
const storage = (site, values) => ({ sessions: [{ id: "s1", header: JSON.stringify(values) }], files: [logged(site, values)] });
// Without a session the browser's storage is not there either.
const browserFiles = (t) => t.files.filter((f) => t.sessions.length || !f.name.includes("leveldb"));

const devinToken = "auth1_invented_token_000001";
const devinCases = (now) => {
  const usage = (data) => [{ matches: "/billing/quota/usage", data }];
  const current = { plan_name: "pro_plus", hide_daily_quota: false, daily_percentage: 0.25, daily_reset_at: at(now, 300), weekly_percentage: 42, weekly_reset_at: unix(now, 5000), overage_balance: 12.5, overage_balance_cents: 999 };
  const auto = { DEVIN_BEARER_TOKEN: undefined, DEVIN_ORGANIZATION: undefined };
  const site = "https://app.devin.ai";
  const signed = { auth1_session: JSON.stringify({ token: devinToken }) };
  const failing = (matches, status, data = {}) => ({ matches, status, data });
  // The app's secret as VS Code stores it: a Buffer in JSON, encrypted with the password "pepper".
  const secret = JSON.stringify({ type: "Buffer", data: [...locked(JSON.stringify([{ id: "1", accessToken: "app-session-token", scopes: [] }]))] });
  const row = (key, value = "") => `${hex(key)}|${hex(value)}\n`;
  const rows = row('secret://{"extensionId":"codeium.windsurf","key":"windsurf_auth.sessions"}', secret) + row("devin.desktopShell.tabs.org-abcdef123456");
  return [
    { replies: usage(current) },
    { name: "cents", settings: { DEVIN_ORGANIZATION: "https://app.devin.ai/org/acme/settings" }, replies: usage({ ...current, hide_daily_quota: true, overage_balance: undefined, overage_balance_cents: 1250 }) },
    { name: "nested", replies: usage({ data: [{ tier: "team-max", quotas: { daily: { used: 25, limit: 100, resets_at: at(now, 60) }, weekly: { remaining_percent: 0.4, reset: now + 9e6 } } }] }) },
    { name: "left", replies: usage({ day_quota: { remaining: 20, total: 50 }, week_quota: { inner: { percent: "33" } } }) },
    { name: "second path", replies: [failing("/api/org/acme/", 404), ...usage(current)] },
    { name: "no organization", replies: [failing("/billing", 403, { detail: "No organizations found for auth1 user" })] },
    { name: "internal", settings: { DEVIN_ORGANIZATION: "org-abcdef123456", DEVIN_BEARER_TOKEN: `Authorization: Bearer ${devinToken}` }, replies: usage(current) },
    { name: "browser", settings: auto, replies: usage(current), ...storage(site, { ...signed, "last-internal-org-for-external-org-v1-acme": "org-abcdef123456" }) },
    { name: "browser chosen", settings: { ...auto, DEVIN_ORGANIZATION: "other" }, replies: usage(current), ...storage(site, { ...signed, "last-internal-org-for-external-org-v1-acme": "org-abcdef123456", x: '{"org_name":"other","org_id":"org-zzzzzzzz9"}' }) },
    { name: "browser auth0", settings: auto, replies: usage(current), ...storage(site, { "@@auth0spajs@@::a::b": '{"body":{"access_token":"eyJhbGciOi.invented.value1"}}', "post-auth-org_name-acme": '{"list":[{"externalOrgId":"beta","internalOrgId":"org-bbbbbbbb1"}]}' }) },
    { name: "browser null", settings: auto, replies: usage(current), ...storage(site, { ...signed, "last-internal-org-for-external-org-v1-null": '"org-abcdef123456"' }) },
    { name: "browser lost", settings: auto, replies: usage(current), ...storage(site, signed) },
    // The checker has no Keychain. CodexBar gets the same token and organization by hand; the port opens the locked database.
    { name: "app", settings: { ...auto, DEVIN_SAFE_STORAGE: "pepper" }, replies: usage(current), tools: [{ name: "desktopShell", program: "sqlite3", value: rows }] },
  ];
};
const devinOracle = (s, t) => {
  const app = s.DEVIN_SAFE_STORAGE && t.tools.length;
  const token = s.DEVIN_BEARER_TOKEN || (app ? "app-session-token" : "");
  const org = s.DEVIN_ORGANIZATION || (app ? "org-abcdef123456" : "");
  return {
    mode: s.SOURCE_MODE ?? "auto", files: browserFiles(t), env: org ? [{ name: "DEVIN_ORGANIZATION", value: org }] : [],
    config: JSON.stringify(token ? { id: "devin", cookieSource: "manual", cookieHeader: token } : { id: "devin" }),
  };
};

// CodexBar looks for auggie with the user's login shell, so the case brings a shell profile that finds the invented one.
const augmentOracle = (s, t) => ({
  ...manual("augment")(s, t),
  files: t.tools.length ? [{ name: ".zshrc", value: 'export PATH="$HOME/bin:/usr/bin:/bin"\n' }, ...t.tools.map((x) => ({ name: "bin/auggie", value: `#!/bin/sh\ncat <<'END'\n${x.value}\nEND\n` }))] : [],
});
const augmentCases = (now) => {
  const day = new Date(now + 9 * 86400000);
  const ends = `9 days remaining in this billing cycle (ends ${day.getMonth() + 1}/${day.getDate()}/${day.getFullYear()})`;
  const cli = (name, value, more = {}) => ({ name, replies: [], sessions: [], tools: [{ name: "auggie account", program: "auggie", value }], ...more });
  const web = [{ matches: "/api/credits", data: { usageUnitsRemaining: 375, usageUnitsConsumedThisBillingCycle: 125.5, usageUnitsAvailable: 0 } }, { matches: "/api/subscription", data: { planName: "Indie", billingPeriodEnd: at(now, 9000), email: "a@example.com", organization: null } }];
  return [
    { replies: web },
    { name: "available", replies: [{ matches: "/api/credits", data: { usageUnitsRemaining: 100, usageUnitsAvailable: 400 } }, { matches: "/api/subscription", status: 500, data: {} }] },
    cli("old cli", `Max Plan 450,000 credits / month\n11,657 remaining · 950,000 / 964,827 credits used\n${ends}\n`),
    cli("new cli", `319,054 credits remaining                     Max Plan\n450,000 credits / month\n${ends}\n`),
    cli("cli mode", `1,000 credits remaining\n4,000 credits / month\n`, { settings: { SOURCE_MODE: "cli" } }),
    cli("signed out cli", "Authentication failed. Run auggie login\n", { sessions: undefined, replies: web }),
    cli("odd cli", "Hello\n", { sessions: undefined, replies: web }),
  ].map((c) => { if (c.sessions === undefined) delete c.sessions; return c; });
};

export default {
  devin: {
    settings: { DEVIN_BEARER_TOKEN: devinToken, DEVIN_ORGANIZATION: "acme", HOME: "/home" },
    oracle: devinOracle,
    // A quota whose limit is zero or less has no percentage. CodexBar then takes any number in it, in Swift's random key order,
    // so its own answer changes from run to run. The port takes the first one.
    accept: /^(nested|left) reply 0 .*\.(limit|total) = (0|-1)$/,
    tidy: (s) => { noAgent(s); names(s); },
    cases: devinCases,
  },
  augment: {
    settings: { COOKIE_MODE: "manual" },
    sessions: [{ id: "s1", header: "_session=abc; other=1" }],
    oracle: augmentOracle,
    tidy: (s) => { noAgent(s); names(s); byUrl(s); },
    cases: augmentCases,
  },
  windsurf: {
    settings: { WINDSURF_SESSION: JSON.stringify(bundle), HOME: "/home" },
    // Without a session bundle, CodexBar gets the same browser storage and the same database as the port.
    oracle: (s, t) => ({
      mode: s.SOURCE_MODE ?? "auto", env: [], files: browserFiles(t),
      config: JSON.stringify(s.WINDSURF_SESSION ? { id: "windsurf", cookieSource: "manual", cookieHeader: s.WINDSURF_SESSION } : { id: "windsurf" }),
    }),
    tidy: (s) => {
      noAgent(s);
      names(s);
      // The checker prints a binary body as text when it happens to be readable.
      for (const r of byUrl(s)) if (r.body.startsWith("base64:")) r.body = Buffer.from(r.body.slice(7), "base64").toString();
    },
    cases: (now) => {
      const info = field(1, Buffer.concat([field(1, 2), field(2, Buffer.from("Pro"))]));
      const ends = field(3, Buffer.concat([field(1, unix(now, 20000)), field(2, 500)]));
      const full = plan(info, field(2, field(1, unix(now, -9000))), ends, field(8, 500), field(10, field(1, 1)), field(12, 1), field(14, 68), field(15, 84), field(17, unix(now, 300)), field(18, unix(now, 5000)));
      const saved = (o) => stored(windsurfPath, "windsurf.settings.cachedPlanInfo", JSON.stringify(o));
      const app = (name, o, more = {}) => ({ name, replies: [], settings: { WINDSURF_SESSION: undefined }, ...saved(o), ...more });
      const quota = { planName: "Pro", startTimestamp: now - 1e9, endTimestamp: now + 1e9, usage: { messages: 50000, usedMessages: 35650, remainingMessages: 14350 }, quotaUsage: { dailyRemainingPercent: 9.5, weeklyRemainingPercent: 54, dailyResetAtUnix: unix(now, 400), weeklyResetAtUnix: unix(now, 4000) } };
      const short = { ...bundle, devin_session_token: '"devin-session-token-1"' };
      return [
        { replies: [full] },
        { name: "used up", replies: [plan(info, field(17, unix(now, 300)), field(15, 0), field(18, 0))] },
        { name: "free", replies: [plan(field(1, field(2, Buffer.from("Free"))))] },
        { name: "wide", replies: [plan(Buffer.from([0x99, 6, 1, 2, 3, 4, 5, 6, 7, 8, 0x9d, 6, 1, 2, 3, 4]), info, field(14, 120))] },
        { name: "cut", replies: [{ ...full, bytes: Buffer.from(full.bytes, "base64").subarray(0, 40).toString("base64") }] },
        { name: "group", replies: [plan(info, Buffer.from([0x1b]))] },
        { name: "lines", settings: { WINDSURF_SESSION: Object.entries(bundle).map(([k, v]) => `${k}="${v}"`).join("\n") }, replies: [full] },
        { name: "web", settings: { SOURCE_MODE: "web" }, replies: [full] },
        { name: "chrome", settings: { WINDSURF_SESSION: undefined }, replies: [full], ...storage("https://app.devin.ai", short) },
        { name: "site", settings: { WINDSURF_SESSION: undefined, SOURCE_MODE: "web" }, replies: [full], ...storage("https://windsurf.com", short) },
        app("app quota", quota),
        app("app counts", { planName: "Pro", usage: { messages: 500, remainingMessages: 125, flowActions: 1500, usedFlowActions: 2000 } }),
        app("app plan", { planName: "Free" }, { settings: { WINDSURF_SESSION: undefined, SOURCE_MODE: "cli" } }),
        app("app after web", quota, { settings: {}, replies: [{ ...full, status: 401 }] }),
      ];
    },
  },
  copilot: {
    settings: { COPILOT_API_TOKEN: "gho_invented" },
    // In a case checked by hand the plan name tells tidy which side is Swift.
    oracle: (s, t) => ({ env: [], config: JSON.stringify({ id: "copilot", apiKey: s.COPILOT_API_TOKEN ?? "" }), replies: t.replies.map((r) => ({ ...r, body: r.body.replace(/"copilot_plan":"(\w+_case)"/, '"copilot_plan":"swift_$1"') })) }),
    // Damaged copies of the cases checked by hand have no Swift result. The same damage is compared in the other cases.
    accept: /^hand .*(?<!as recorded)$/,
    tidy: copilotTidy,
    cases: (now) => {
      const hand = (name, plan, settings, quota, more) => ({ name: `hand ${name}`, settings, replies: [{ matches: "/copilot_internal/user", data: { copilot_plan: plan, quota_snapshots: { premium_interactions: quota } } }], ...more });
      const metered = { entitlement: 300, remaining: 300, percent_remaining: 100, unlimited: false, credits_used: 0 };
      const all = [
        hand("seat", "seat_case", { COPILOT_SEAT_CREDITS: "3000" }, { entitlement: 0, remaining: 0, percent_remaining: 100, unlimited: true, credits_used: 31 }),
        hand("zero", "zero_case", { COPILOT_SEAT_CREDITS: "3000" }, metered),
        hand("host", "host_case", { COPILOT_ENTERPRISE_HOST: "https://example.ghe.com.:8443/path", COPILOT_BUDGETS: "on" }, metered, { sessions: [{ id: "s1", header: "user_session=abc" }] }),
        hand("budgets", "budget_case", { COPILOT_BUDGETS: "on" }, metered, { sessions: [{ id: "s1", header: "user_session=abc" }] }),
      ];
      all[3].replies.push(...budgetReplies);
      return [...copilotCases(now), ...all];
    },
  },
  cursor: {
    settings: { COOKIE_MODE: "manual" },
    sessions: [{ id: "s1", header: "WorkosCursorSessionToken=user_1%3A%3Aabc; team_id=7" }],
    oracle: local("cursor"),
    tidy: cursorTidy,
    cases: (now) => {
      const all = cursorCases(now);
      const app = (name, token, printed, settings = {}) => ({ name, replies: all[0].replies, sessions: [], settings: { COOKIE_MODE: undefined, HOME: "/home", ...settings }, ...stored(cursorPath, "cursorAuth/accessToken", token, printed) });
      const token = cursorToken(now);
      // The checker has no Keychain, so CodexBar gets the open token and the port the locked one.
      return [...all, app("app", token), app("old app", cursorToken(now, { exp: 1000 })), app("odd app", "abc"),
        app("locked app", token, `cursor-safe-storage:v1:${locked(token).toString("base64")}`, { CURSOR_SAFE_STORAGE: "pepper" })];
    },
  },
};
