const bearer = (name, more) => ({ [name]: "k-test", ...more });
const two = [{ id: "s1", header: "a=1" }, { id: "s2", header: "b=2" }];
const DAY = 86400;
const now = Date.UTC(2026, 11, 28, 14, 30, 15) / 1000;
const id40 = "0123456789abcdef0123456789abcdef01234567";
const muse = { success: true, subscription: { usage: { percentUsed: 12.5, resetsAt: now + DAY }, usageRowValueLabel: "12% (3.5M tokens left)", usageRowLabel: "Plus", topupBalance: 5000000, topupTotal: 20000000, topupRowLabel: "Top-up", topupRowValueLabel: "$5 left", agreement: { currentPeriodEndTime: now + 9 * DAY }, tier: { name: "Muse Plus" } } };
const museBody = (d) => `0:{"a":1}\n1a:${JSON.stringify(d)}\n2:["x"]\n`;
const usageInfo = { subscriptionTier: "TIER1", pools: [{ poolType: "GXU_FIVE_HOURLY", percentageUsed: 0.125, gxu: { windowRefreshesAt: "2026-12-28T18:00:00Z" } }, { poolType: "GXU_WEEKLY", percentageUsed: 1.2, gxu: { windowRefreshesAt: "2027-01-01T00:00:00Z" } }] };
const hiddenError = { path: ["viewer", "if_can_see_usage_limits", "x"], extensions: { status: { code: 7 } } };
const googlePage = `<script>{"SNlM0e":"tok\\u003d1","oPEP7c":"a@example.com"}</script>`;
const offer = [null, [now + 9 * DAY], 0, 0, 0, 0, [["USD", 45, 500000000], ["USD", 12, 340000000], "billingAccounts/01-AB"], 0, 0, 0, 0, 0, 0, 0, 0, 0, [now - 9 * DAY]];
const batch = (inner) => `)]}'\n\n123\n${JSON.stringify([["wrb.fr", "Ro0AYc", inner === null ? null : JSON.stringify(inner), null], ["di", 1]])}\n25\n[["e",4]]\n`;
const benefit = (o) => [19, 0, 0, 0, 0, 0, 0, 0, 0, o];
const qwen = (data) => ({ code: "200", successResponse: true, data });

export default {
  museai: {
    sessions: two,
    cases: [
      { settings: { "memory.actionID": id40 }, replies: [{ matches: "POST https://muse.ai/", data: muse }].map((r) => ({ ...r, wrap: museBody })) },
      { name: "stale", settings: { "memory.actionID": "old" }, replies: [{ matches: "POST https://muse.ai/", status: 404, body: "" }, { matches: "GET https://muse.ai/", body: `static/chunks/a-1.js static/immutable/chunks/b~2.js static/chunks/a-1.js` }] },
      {
        name: "discover",
        replies: [
          { matches: "POST https://muse.ai/", wrap: museBody, data: { ...muse, subscription: { ...muse.subscription, tier: null, topupRowValueLabel: null, topupRowLabel: null } } },
          { matches: "/chunks/a.js", body: `e.A(77).then(({default:x,Settings:y})=>1)` },
          { matches: "/chunks/b.js", body: `x={77,e=>{e.v(t=>Promise.all(["static/chunks/set.js","static/chunks/a.js"].map(1)))}` },
          { matches: "/chunks/set.js", body: `("${id40}",r.callServer,void 0,r.find,"fetchSubscriptionAction")` },
          { matches: "GET https://muse.ai/", body: `static/chunks/a.js static/chunks/b.js` },
        ],
      },
      { name: "out", replies: [{ matches: "GET https://muse.ai/", body: String.raw`{\"prelude\":{\"user\":{\"kind\":\"loggedOut\"` }] },
      { name: "auth", replies: [{ matches: "GET https://muse.ai/", status: 307, headers: [{ name: "Location", value: "https://auth.muse.ai/x" }] }] },
    ],
  },
  typesafe: {
    accept: /no sessions/,
    sessions: two,
    cases: [
      { replies: [{ matches: "/overview", data: { billing: { spent: 12.345, balance: 50, cycleLabel: " Dec ", plan: "team-pro_plan", credits: [{ amount: 1000, remaining: 12.5, expiresAt: "2027-01-31T12:00:00Z" }, { amount: 5, remaining: 0, expiresAt: "2027-01-31" }] } } }] },
      { name: "many", replies: [{ matches: "/overview", data: { billing: { spent: 1, balance: 2, plan: "free_plan", credits: Array.from({ length: 30 }, (_, i) => ({ amount: i + 1, remaining: i + 1, expiresAt: "2027-01-15T12:00:00Z" })) } } }] },
      ...["/login?x=1", "https://console.typesafe.ai/billing", "https://typesafe.ai:443/sso", "//evil.test/", "/other", ""].map((value) => ({ name: `to ${value}`, replies: [{ matches: "/overview", status: 302, headers: [{ name: "Location", value }] }] })),
      { name: "page", replies: [{ matches: "/overview", body: " <html>Sign-in" }] },
      { name: "page2", replies: [{ matches: "/overview", body: "<html>" }] },
      { name: "cross", replies: [{ matches: "/overview", status: 403, body: "Cross-Origin request refused" }] },
    ],
  },
  "qwencloud-team": {
    sessions: two,
    cases: [{
      replies: [
        { matches: "/info.json", data: { code: "200", data: { secToken: "t 1" } } },
        { matches: "action=LoadHumanInfo", data: qwen({ Data: { SellerInfoDto: { Nbid: "26\"é" } } }) },
        { matches: "action=GetSeat", data: qwen({ Success: true, Data: { ProductCode: "sfm_tokenplanteams_dp_intl", StartTime: (now - 5 * DAY) * 1000, EndTime: String((now + 25 * DAY) * 1000), SubscriptionGroupList: [{ SpecType: "standard", SubscriptionAssignedNumber: 3, SubscriptionTotalNumber: 5, NextCycleFlushTime: (now + 25 * DAY) * 1000, EquityList: [{ EquityCode: "other" }, { EquityCode: "credit_value", TotalValue: "25000", SurplusValue: 12345.678 }] }] } }) },
      ],
    }],
  },
  "gemini-web": {
    sessions: two,
    probes: { ACCOUNT_INDEX: ["12", "x"] },
    cases: [
      { replies: [{ matches: "/u/1/_/", data: [{ data: { viewer: { if_can_see_usage_limits: { rpcs: { getUsageInfo: usageInfo } } } } }] }, { matches: "gemini.google.com/_/", data: [{ data: 1 }, { data: { viewer: { if_can_see_usage_limits: null } }, errors: [hiddenError, { path: ["x"] }] }] }] },
      { name: "legacy", settings: { ACCOUNT_INDEX: "2" }, replies: [{ matches: "/u/2/_/", data: [{ data: { viewer: { rpcs: { getUsageInfo: null } } }, errors: [{ path: ["viewer", "rpcs", "getUsageInfo"], extensions: { status: { code: 16 } } }] }] }] },
      { name: "prefixed", replies: [{ matches: "gemini.google.com", wrap: (d) => `)]}'\n\n${JSON.stringify(d)}`, data: [{ data: { viewer: { rpcs: { getUsageInfo: usageInfo } } } }] }] },
      ...["https://accounts.google.com/x", "https://www.google.com/sorry/index", "https://example.com/"].map((value) => ({ name: `to ${value}`, replies: [{ matches: "gemini.google.com", status: 302, headers: [{ name: "location", value }] }] })),
      { name: "page", replies: [{ matches: "gemini.google.com", body: "\n<html>" }] },
    ],
  },
  googledeveloper: {
    sessions: two,
    cases: [
      { replies: [{ matches: "/benefits?", body: googlePage }, { matches: "batchexecute", wrap: batch, data: [[[1], benefit(offer), benefit([null, null, 0, 0, 0, 0, [["USD", 10], ["USD", null, null]]])]] }] },
      { name: "unapplied", replies: [{ matches: "authuser=1", status: 302 }, { matches: "/benefits?", body: googlePage }, { matches: "batchexecute", wrap: batch, data: [[benefit([null, null, 0, 0, 0, 0, [["USD", 10], null]])]] }] },
      { name: "nothing", replies: [{ matches: "/benefits?", body: googlePage }, { matches: "batchexecute", body: batch(null) }] },
      { name: "out", replies: [{ matches: "/benefits?", body: "<html>" }] },
    ],
  },
  longcat: {
    sessions: two,
    cases: [
      { replies: [{ matches: "/user-current", data: { code: 0, data: { name: "Cat", nickName: "Kitty" } } }, { matches: "/summary", data: { code: "200", data: { currentLot: { status: "active", totalToken: "5000000", consumedToken: 1250000.7 } } } }, { matches: "/pending-fuel-packages", data: { data: { totalQuota: 1000, list: [{ availableToken: 400, expireTime: "2027-01-05 10:00:00" }, { availableToken: "100", expireTime: 1799000000 }] } } }] },
      { name: "plain", replies: [{ matches: "/user-current", data: { data: { nickName: 7 } } }, { matches: "/summary", status: 500 }, { matches: "/tokenUsage", data: { usage: { totalToken: 1e22, availableToken: 5e21 } } }, { matches: "/pending", data: { code: 9, msg: "no" } }] },
      { name: "code", replies: [{ matches: "/user-current", data: { code: 5, message: "Busy" } }] },
    ],
  },
  v0: {
    settings: bearer("V0_API_KEY", { V0_SCOPE: "team a" }),
    probes: { V0_SCOPE: ["x".repeat(130)] },
    cases: [
      { replies: [{ matches: "/user/billing", data: { billingType: "token", data: { balance: { total: 100, remaining: 40.125 }, billingCycle: { end: now + DAY }, onDemand: { balance: 5.5 } } } }, { matches: "/rate-limits", data: { limit: 200, remaining: 150, reset: (now + 60) * 1000 } }] },
      { name: "legacy", replies: [{ matches: "/user/billing", data: { billingType: " legacy ", data: { limit: 10, reset: 0 } } }, { matches: "/rate-limits", data: { limit: 0 } }] },
    ],
  },
  poe: {
    settings: bearer("POE_API_KEY"),
    cases: [{
      replies: [
        { matches: "current_balance", data: { current_point_balance: "12345.6" } },
        { matches: "starting_after=q%2F2", data: { items: [{ created_at: "2026-12-10T00:00:00Z", points: 10, bot_name: "alpha", usage_type: "Chat" }] } },
        { matches: "points_history", data: { has_more: true, data: [{ creation_time: (now - 60) * 1e6, cost_points: 1500, cost_usd: "0.05", bot_name: "Zed", usage_type: "API" }, { creation_time: now - 3 * DAY, cost_points: 10.25, bot_name: "Alpha", usage_type: "Chat" }, null, { creation_time: now - 40 * DAY, points: 1 }, { creation_time: now - 4 * DAY, points: "3", usd: 1, query_id: "q/2" }] } },
      ],
    }],
  },
  chatbox: {
    settings: { CHATBOX_LICENSE_KEY: "k-test" },
    probes: { CHATBOX_LICENSE_KEY: ["a b", "a\u0085b", "x".repeat(4097)] },
    cases: [{
      replies: [{
        matches: "/license/detail/realtime",
        data: { data: { name: " Pro\n Plus ", status: "active", unified_token_usage: 5, unified_token_limit: 50, unified_token_usage_details: [{ type: "plan", token_usage: 250, token_limit: 1000 }, { type: "reward", token_usage: 5, token_limit: 20, expires_at: "2027-06-01T00:00:00Z" }, { type: "reward", token_usage: 5, token_limit: 20, expires_at: "2026-01-01T00:00:00Z" }], expansion_pack_usage: 30, expansion_pack_limit: 20, image_used_count: 0, image_total_quota: 0, token_expire_time: "2027-03-01T00:00:00Z", token_next_refresh_time: "2027-01-01T00:00:00Z" } },
      }],
    }],
  },
  "ollama-api": {
    settings: bearer("OLLAMA_API_KEY"),
    cases: [
      {
        settings: { OPTIONAL_USAGE: "true" },
        replies: [
          { matches: "/api/balance", data: { purchased: { balance_usd: "12.5" }, included: { allowance_usd: 20, balance_usd: 5.5, period: { until: "2027-01-01T00:00:00Z" } } } },
          { matches: "range=30d", data: { range: "30d", scope: "self", group_by: "model", granularity: "day", totals: { groups: [{ model: "qwen3:8b", request_count: 1234567, usage_usd: 0.0012, input_tokens: 999950, output_tokens: 12 }], remainder: { request_count: 1, usage_usd: 1e-9 } }, buckets: [{ from: "2026-12-27T00:00:00Z", request_count: 5 }, { from: "2026-02-30T00:00:00Z", request_count: 5 }] } },
          { matches: "range=24h", data: { totals: { groups: [{ model: "a b", request_count: 1 }, { model: "ok", request_count: 2, usage_usd: 1 }] } } },
        ],
      },
      { name: "legacy", replies: [{ matches: "/api/balance", data: { included: { session: { remaining_percent: 87.5, resets_at: "2026-12-28T18:00:00Z" }, weekly: { remaining_percent: "40" } } } }] },
    ],
  },
  nous: {
    settings: bearer("NOUS_PORTAL_ACCESS_TOKEN", { PORTAL_URL: "https://portal.test" }),
    cases: [
      { replies: [{ matches: "/api/oauth/account", data: { user: { email: "a@example.com" }, organisation: { name: "Org" }, subscription: { plan: "Plus", monthly_credits: "20", credits_remaining: 5.5, rollover_credits: 1, current_period_end: "2027-01-20T12:00:00Z" }, purchased_credits_remaining: 3, paid_service_access: { total_usable_credits: "+9.5", has_active_subscription: true } } }] },
      { name: "gauges", replies: [{ matches: "/api/oauth/account", data: { usage_window: { gauges: [{ id: "day", scope: "all", used_bp: 1250, resets_at_ms: (now + DAY) * 1000 }, { id: "week", scope: "all", used_bp: 100 }, { id: "month", scope: "all", used_bp: 0 }, { id: "top_tier", scope: "top_tier", used_bp: 5000 }, { id: "x", scope: "all", used_bp: 1, label: "Other" }, { id: "day", scope: "all", used_bp: 9 }] }, paid_service_access: { purchased_credits_remaining: 2 } } }] },
    ],
  },
};
