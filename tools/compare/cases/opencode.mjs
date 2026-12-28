// OpenCode and OpenCode Go, checked against CodexBar's Swift code. Answers follow upstream's tests; everything is invented.
// The estimate from OpenCode's own database needs a real database: probe/probe.mjs checks it, with values from upstream's tests.
import { noAgent } from "../native.mjs";
export const both = "auth=old1; __Host-console_session=new1; theme=dark";
const old = "auth=old1";
const only = "__Host-console_session=new1";
const session = (header) => [{ id: "s1", header }];
const manual = (id, setting) => (s, t) => ({
  mode: s.SOURCE_MODE ?? "auto", env: s.OPENCODE_API_KEY ? [{ name: "OPENCODE_API_KEY", value: s.OPENCODE_API_KEY }] : [],
  config: JSON.stringify({ id, ...(t.sessions?.length ? { cookieSource: "manual", cookieHeader: t.sessions[0].header } : {}), ...(s[setting] ? { workspaceID: s[setting] } : {}) }),
});
// The number of each call is random. Accept is the app's own.
export function tidy(s) {
  noAgent(s);
  for (const r of s.seen ?? []) r.headers = r.headers.filter((h) => !/^x-server-instance:/.test(h));
  if (!s.out?.snapshot?.cost) return;
}
const iso = (t) => new Date(t).toISOString();
const orgs = { matches: "/console/api/orgs", data: [{ id: "bad id" }, { id: "wrk_ONE1", name: "Mine" }, { id: "org_two-2" }] };
const servers = "def39973159c7f0483d8793a822b8dbb10d067e12c65455fcb4608459ba0234f";
const workspaces = { matches: `_server?id=${servers}`, body: ';0x1;((self.$R=self.$R||{})["server-fn:1"]=[],($R=>$R[0]=[$R[1]={id:"wrk_OLD1",name:"Default"}])($R["server-fn:1"]))' };
const plan = "7abeebee372f304e050aaaf92be863f4a86490e382f8c79db68fd94040d691b4";
const bill = "c83b78a614689c38ebee981f9b39a8b377716db85c1fd7dbab604adc02d3313d";
const usage = (body, more) => ({ matches: `_server?id=${plan}`, body, ...more });
const script = '$R[16]($R[30],$R[41]={rollingUsage:$R[42]={status:"ok",resetInSec:5944,usagePercent:17},weeklyUsage:$R[43]={status:"ok",resetInSec:278201,usagePercent:75.5},monthlyUsage:{resetInSec:900000,usagePercent:3}});';
const billing = '$R[0]={customerID:"cus_1",balance:$R[3]=1234567890,reload:false,monthlyLimit:20,monthlyUsage:250000000,timeMonthlyUsageUpdated:$R[4]=new Date("2026-12-20T00:00:00.000Z"),subscription:null}';
const json = (data) => usage(JSON.stringify(data));
const payg = { matches: "/billing/status", data: { billingMode: "prepaid", mode: "pay-as-you-go", balanceMicroCents: "1050000000" } };
const meters = (now) => ({ access: { endsAt: iso(now + 9 * 86400000), meters: {
  fiveHour: { usedMicroCents: 300000000, limitMicroCents: 1200000000, resetsAt: iso(now + 3600000) },
  week: { usedMicroCents: 900000000, limitMicroCents: 3000000000, resetsAt: iso(now + 3 * 86400000) },
  month: { usedMicroCents: 1500000000, limitMicroCents: 6000000000, resetsAt: null } } } });

export default {
  opencode: {
    settings: {},
    sessions: session(both),
    oracle: manual("opencode", "OPENCODE_WORKSPACE_ID"),
    tidy,
    // Swift takes the JSON number 0 for "false" there and hides a balance of $0; the port shows it.
    accept: /^paid json reply 2 result\.balance = 0$/,
    cases: (now) => {
      const status = { matches: "/go/status", data: meters(now) };
      const nothing = { matches: "/go/status", body: "null" };
      const current = { matches: "/orgs/current", data: { id: "wrk_ONE1", hasGoSubscription: false } };
      const summary = { matches: "/usage/summary", data: { totalCostMicroCents: "725000000" } };
      const olds = [{ ...orgs, status: 500, body: "x" }, workspaces];
      return [
        { name: "console", replies: [orgs, status] },
        { name: "console paid", sessions: session(only), replies: [current, orgs, nothing, payg, summary] },
        { name: "console invoiced", sessions: session(only), replies: [current, orgs, { matches: "/go/status", data: { access: null } }, { ...payg, data: { billingMode: "seat", mode: "pay-as-you-go" } }, { ...summary, data: { totalCostMicroCents: 5 } }] },
        { name: "console refused", replies: [orgs, { matches: "/go/status", status: 403, data: { error: "scope" } }, usage(script)] },
        { name: "signed out", sessions: session(only), replies: [{ ...orgs, status: 401 }] },
        { name: "chosen", settings: { OPENCODE_WORKSPACE_ID: "https://opencode.ai/console/org_two-2/go" }, replies: [status] },
        { name: "script", sessions: session(old), replies: [workspaces, usage(script)] },
        { name: "moved", replies: [...olds, { matches: "/go/status", status: 500 }, usage(script)] },
        { name: "json", sessions: session(old), replies: [workspaces, json({ data: { renewAt: iso(now + 5 * 86400000), usage: { rollingUsage: { usagePercent: 0.25, resetInSec: "600" }, weeklyUsage: { used: 3, limit: 12, resetAt: iso(now + 86400000) } } } })] },
        { name: "nested", sessions: session(old), replies: [workspaces, json({ info: { hourly: { percent: 12, resetsAt: now + 3600000 }, thisWeek: { percent: 40, reset_at: Math.floor(now / 1000) + 90000 } } })] },
        { name: "unnamed", sessions: session(old), replies: [workspaces, json([{ percent: 30, resetInSec: 500 }, { percent: 60, resetInSec: 90000 }, { percent: 10, resetInSec: 700 }])] },
        { name: "paid", sessions: session(old), replies: [workspaces, usage('((self.$R=self.$R||{})["server-fn:1"]=[],null)'), { matches: `_server?id=${bill}`, body: billing }] },
        { name: "paid json", sessions: session(old), replies: [workspaces, usage("null"), { matches: `_server?id=${bill}`, data: { result: { customerID: "cus_1", balance: 500000000, monthlyUsage: 100000000, monthlyLimit: null, subscription: null } } }] },
        { name: "plan hidden", sessions: session(old), replies: [workspaces, usage("null"), { matches: `_server?id=${bill}`, body: billing.replace("subscription:null", 'subscription:$R[9]={plan:"20"}') }] },
        { name: "login page", sessions: session(old), replies: [{ ...workspaces, body: "<title>Login</title>" }] },
        { name: "posted", sessions: session(old), replies: [workspaces, usage("{}"), { matches: "opencode.ai/_server", body: script }] },
      ];
    },
  },
  opencodego: {
    settings: { HOME: "/home", COOKIE_MODE: "manual" },
    sessions: session(both),
    oracle: (s, t) => {
      const files = (t.files ?? []).map((f) => ({ ...f, name: f.name.replace("/home/", "") }));
      return { ...manual("opencodego", "OPENCODE_GO_WORKSPACE_ID")(s, t), files };
    },
    tidy,
    // As above: Swift skips a balance that is the JSON number 0 and looks for it elsewhere.
    accept: /^old json reply 3 a\.currentBalance = 0$/,
    cases: (now) => {
      const status = { matches: "/go/status", data: meters(now) };
      const nothing = { matches: "/go/status", body: "null" };
      const off = { matches: "/console/", status: 500 };
      const auto = { COOKIE_MODE: undefined };
      const key = { ...auto, OPENCODE_API_KEY: "sk-go" };
      const usageApi = { matches: "/zen/go/v1/usage", data: { renewAt: iso(now + 20 * 86400000), usage: {
        rolling: { usagePercent: 0.5, resetInSec: 1200 }, weekly: { percent: 42, resetsAt: iso(now + 86400000) }, monthly: { usedMicroCents: 5, limitMicroCents: 50 } } } };
      const auth = (entry) => [{ name: "/home/.local/share/opencode/auth.json", value: JSON.stringify({ "opencode-go": entry }) }];
      return [
        { name: "console", replies: [orgs, status, payg] },
        { name: "only console", sessions: session(only), replies: [orgs, status, { ...payg, data: { billingMode: "seat", mode: "invoiceable" } }] },
        { name: "balance only", replies: [orgs, nothing, payg] },
        { name: "no plan", sessions: session(only), replies: [orgs, nothing, { ...payg, data: { billingMode: "legacy", mode: "invoiceable" } }] },
        { name: "chosen", settings: { OPENCODE_GO_WORKSPACE_ID: "org_two-2" }, replies: [status, payg] },
        { name: "old page", sessions: session(old), replies: [off, workspaces, { matches: "/workspace/wrk_OLD1/go", body: script }, { matches: "/workspace/wrk_OLD1", body: "<p>Current balance <b>$1,234.50</b></p>" }] },
        { name: "old balance", sessions: session(old), replies: [off, workspaces, { matches: "/workspace/wrk_OLD1/go", body: "<p>Nothing</p>" }, { matches: "/workspace/wrk_OLD1", body: "<p>Hi</p>" }, { matches: `_server?id=${bill}`, body: billing }] },
        { name: "old json", sessions: session(old), replies: [off, workspaces, { matches: "/workspace/wrk_OLD1/go", data: { usage: { rolling: { used: 1, limit: 4, resetInSec: 60 } } } }, { matches: "/workspace/wrk_OLD1", data: { a: { currentBalance: "3.25" } } }] },
        { name: "signed out", sessions: session(only), replies: [{ ...orgs, status: 401 }] },
        { name: "key", settings: { ...key, SOURCE_MODE: "api" }, sessions: [], replies: [usageApi] },
        { name: "key auto", settings: key, sessions: [], replies: [usageApi] },
        { name: "cli key", settings: auto, sessions: [], files: auth({ type: "api", key: "sk-cli" }), replies: [usageApi] },
        { name: "cli other", settings: auto, sessions: [], files: auth({ type: "oauth", access: "x" }), replies: [usageApi] },
      ];
    },
  },
};
