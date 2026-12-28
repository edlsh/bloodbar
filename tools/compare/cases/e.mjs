const bearer = (name, more) => ({ [name]: "k-test", ...more });
const two = [{ id: "s1", header: "a=1" }, { id: "s2", header: "b=2" }];
const team = "0a1b2c3d-0000-4000-8000-00000000000f";
export default {
  traecn: {
    sessions: two,
    cases: [{
      replies: [
        { matches: "GetUserToken", data: { Result: { Token: "tok" }, ResponseMetadata: { Error: null } } },
        { matches: "entitlement_list", data: { is_credits_billing: true, usage_summary: { total_amount: 100, consumed_amount: 12.5 }, user_entitlement_pack_list: [{ group_type: 1, display_desc: "Gift" }, { group_type: 0, status: 1, display_desc: " Pro " }] } },
      ],
    }],
  },
  "siliconflow-web": {
    sessions: two,
    cases: [
      {
        replies: [
          { matches: "/me/expensebill", body: "<html>", headers: [{ name: "x-subject-id", value: "sub_1" }] },
          { matches: "/profile/peek", data: { code: 20000, data: { financialInfo: { balance: "-88125000000000" } } } },
        ],
      },
      { name: "login", replies: [{ matches: "/me/expensebill", status: 302, headers: [{ name: "Location", value: "https://account.siliconflow.cn/login?x=1" }] }] },
    ],
  },
  opendesign: {
    sessions: two,
    cases: [{
      replies: [
        { matches: "/workspaces/current", data: { workspaceId: "w_1", workspaceName: "Team", personalMembershipTier: "free" } },
        { matches: "/coding-plan-usage", data: { workspaceId: "w_1", eligible: true, tier: "pro", windows: [{ durationSeconds: 18000, usedCredits: "12.5", limitCredits: 100, resetsAt: "2026-12-28T18:00:00Z" }, { durationSeconds: 604800, usedCredits: 5, limitCredits: "50", resetsAt: "2027-01-01T00:00:00" }] } },
      ],
    }],
  },
  futureagi: {
    settings: bearer("FI_API_KEY", { FI_SECRET_KEY: "s-test" }),
    cases: [{
      replies: [{
        matches: "/usage-overview/",
        data: { status: true, result: { billing_period_start: "2026-12-01", billing_period_end: "2027-01-01T00:00:00Z", plan_display_name: "Free", total_estimated_cost: 1.5, dimensions: [{ key: "ai_credits", display_name: "AI credits", display_unit: "credits", current_usage: 1250, free_allowance: 2000 }, { key: "gateway_requests", display_name: "Requests", display_unit: "req", current_usage: 5, free_allowance: 0 }] } },
      }],
    }],
  },
  morse: {
    settings: bearer("MORSE_API_KEY"),
    cases: [{ replies: [{ matches: "/v1/key", data: { account: { balance_micros: -1250000 }, spend_limit: { limit_micros: 20000000, spent_micros: 5000000, reset: "monthly", resets_at: "2027-01-01T00:00:00Z" }, spend_remaining: { micros: 15000000 } } }] }],
  },
  manus: {
    settings: { SESSION_TOKEN: "envtoken" },
    probes: { SESSION_TOKEN: ["a=b", "x=1; Session_ID = tok ; y=2"] },
    sessions: [{ id: "s1", header: "session_id=one; x=2" }, { id: "s2", header: "nothing=1" }],
    cases: [
      { replies: [{ matches: "GetAvailableCredits", data: { data: { totalCredits: 1900.5, freeCredits: "300", periodicCredits: 100, refreshCredits: 250, maxRefreshCredits: 300, proMonthlyCredits: 1900, refreshInterval: "daily reset", nextRefreshTime: 820000000 } } }] },
      { name: "text", sessions: [], replies: [{ matches: "GetAvailableCredits", data: { totalCredits: -5.5, maxRefreshCredits: 10, nextRefreshTime: "2026-12-29T00:00:00" } }] },
    ],
  },
  clinepass: {
    settings: bearer("CLINE_API_KEY", { CLINE_AUTH_SOURCE: "oauth" }),
    cases: [{ replies: [{ matches: "/usage-limits", data: { success: true, data: { limits: [{ type: "five_hour", percentUsed: 12.5, resetsAt: "2026-12-28T18:00:00Z" }, { type: "weekly", percentUsed: 130, resetsAt: null }, { type: "monthly", percentUsed: 1 }, { type: "other" }] } } }] }],
  },
  hyper: {
    settings: { HYPER_API_KEY: "k-test" },
    probes: { HYPER_API_KEY: ["x"] },
    cases: [
      { replies: [{ matches: "/v1/credits", data: { balance: 1234.567 } }] },
      { name: "both", sessions: two, replies: [{ matches: "/v1/credits", data: { balance: 7 } }, { matches: "GET https://hyper.charm.land/", url: `https://hyper.charm.land/teams/${team}`, body: `<p>Hypercredits Available</p>\n<b class="text-5xl font-bold">\n 12,345.50 </b>` }] },
      { name: "web", settings: { SOURCE_MODE: "web" }, sessions: two, replies: [{ matches: "hyper.charm.land/", body: `<a href="/teams/${team}">Hypercredits Available<b class="text-5xl font-bold">x</b><b class="text-5xl font-bold">9</b>` }] },
      { name: "signed out", settings: { SOURCE_MODE: "web" }, sessions: two, replies: [{ matches: "hyper.charm.land/", body: "<html>sign in" }] },
    ],
  },
  venice: {
    settings: bearer("VENICE_API_KEY"),
    cases: [
      { replies: [{ matches: "/billing/balance", data: { canConsume: true, consumptionCurrency: "diem", balances: { diem: 12.345, usd: "4.5" }, diemEpochAllocation: 50 } }] },
      { name: "usd", replies: [{ matches: "/billing/balance", data: { canConsume: true, consumptionCurrency: "USD", balances: { diem: null, usd: 4.5 } } }] },
      { name: "blocked", replies: [{ matches: "/billing/balance", data: { canConsume: false, consumptionCurrency: null, balances: { diem: 3, usd: 1234.5 } } }] },
      { name: "key", replies: [{ matches: "/billing/balance", status: 401, data: {} }, { matches: "/rate_limits", data: { data: { accessPermitted: true, balances: { DIEM: "2.5", USD: 1 } } } }] },
    ],
  },
  elevenlabs: {
    settings: bearer("ELEVENLABS_API_KEY"),
    probes: { ELEVENLABS_API_KEY: ["x"] },
    cases: [
      { replies: [{ matches: "/subscription", data: { tier: "creator_plus", status: "past_due", character_count: 12500, character_limit: 100000, voice_slots_used: 3, voice_limit: 30, professional_voice_slots_used: 1, professional_voice_limit: 0, next_character_count_reset_unix: 1799000000, current_overage: { amount: "0", currency: "usd" } } }] },
      { name: "denied", settings: { BASE_URL: "https://eleven.test/v1/sub" }, replies: [{ matches: "eleven.test", status: 401, data: { detail: { code: null, status: " Missing_Permissions " } } }] },
    ],
  },
  llmman: {
    // The app always supplies an address.
    accept: /no LLMMAN_HOST/,
    settings: { LLMMAN_HOST: "http://127.0.0.1:9000/v1//", LLMMAN_API_KEY: "k-test" },
    cases: [{ replies: [{ matches: "/llmman/node", data: { memory: 64000000000, loaded: { "b-model": 8250000000, "a-model": 8250000000, tiny: 999 }, stored: { "b-model": 8250000000, small: 1500 } } }, { matches: "/api/version", data: { version: "0.4.1" } }] }],
  },
  t3chat: {
    accept: /no sessions/,
    sessions: two,
    cases: [
      { replies: [{ matches: "getCustomerData", data: [{ x: { usageFourHourPercentage: 12.5, usageMonthPercentage: null, usagePeriodPercentage: 40, usageBand: "high", usageFourHourNextResetAt: 1798700000, usageWindowNextResetAt: 1798700000000, subTier: "pro", subscription: { productName: "pro-monthly", status: "active", currentPeriodEnd: 1799000000 } } }] }] },
      { name: "lines", replies: [{ matches: "getCustomerData", body: '{"json":1}\r\nnot json\r\n{"a":[null,{"subscription":null,"usageBand":null}]}\r\n' }] },
    ],
  },
};
