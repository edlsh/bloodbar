const bearer = (name, more) => ({ [name]: "k-test", ...more });
const two = [{ id: "s1", header: "a=1" }, { id: "s2", header: "b=2" }];
const budget = (more) => ({ scopeType: "user", scopeId: "u1", active: true, archived: false, limitAmount: 50, currentSpend: 12.5, refreshPeriod: "weekly", ...more });
const page = (first, second) => `<div class="x" data-slot="card-title"><b></b><span> Max </span>\n<span class="y"> $20/mo </span></div>
<p class="l">5-hour</p><p>${first}% used</p><p>Resets on December 28, 2026 at 6:05 PM</p>
<p>Weekly</p><p class="z">${second}% used </p><p> Resets on January 2, 2027 at 12:00 AM </p><div data-slot="card"><p>99% used</p>`;
const payg = `<h2>Credit balance</h2><div><p class="tabular-nums text-xl" id="b">$1,234.505</p></div><h2>Usage</h2> <span>Total<!-- -->: <!-- -->$12.30</span>
<button aria-label="Usage date range" type="button">Dec 1<!-- --> \n - Dec 28</button>`;
const props = (data) => `<html><script>var a = 1</script><script id="react-component-props-1" type="application/json">${JSON.stringify(data)}</script></html>`;
const routed = (name, cost, requests) => ({ provider: name, requestCount: requests, successCount: requests, errorCount: 0, totalTokens: 100, actualCostMicros: cost });

export default {
  "vercel-budget": {
    settings: bearer("VERCEL_ACCESS_TOKEN", { VERCEL_TEAM_ID: "team_1" }),
    probes: { VERCEL_TEAM_ID: ["a b"] },
    cases: [
      { replies: [{ matches: "/v2/user", data: { user: { id: "u1", email: "a@example.com" } } }, { matches: "cursor=c1", data: { budgets: [budget({ scopeId: "usr_u1" })] } }, { matches: "/budgets/list", data: { budgets: [budget({ source: "default", limitAmount: 5 }), budget({ scopeId: "u2" }), budget({ active: false })], nextCursor: "c1" } }] },
      { name: "daily", replies: [{ matches: "/v2/user", data: { user: { id: "u1" } } }, { matches: "/budgets/list", data: { budgets: [budget({ source: "default", refreshPeriod: "daily" })], nextCursor: null } }] },
      { name: "monthly", replies: [{ matches: "/v2/user", data: { user: { id: "u1" } } }, { matches: "/budgets/list", data: { budgets: [budget({ refreshPeriod: "monthly", currentSpend: 100 })] } }] },
      { name: "none", replies: [{ matches: "/v2/user", data: { user: { id: "u1" } } }, { matches: "/budgets/list", data: { budgets: [budget({ refreshPeriod: "none" })] } }] },
      { name: "no budget", replies: [{ matches: "/v2/user", data: { user: { id: "u1" } } }, { matches: "/budgets/list", data: { budgets: [] } }] },
    ],
  },
  abacus: {
    sessions: two,
    cases: [
      { replies: [{ matches: "ComputePoints", data: { success: true, result: { totalComputePoints: 25000, computePointsLeft: 24512.25 } } }, { matches: "BillingInfo", data: { success: true, result: { nextBillingDate: "2027-03-31T10:00:00Z", currentTier: " Basic " } } }] },
      { name: "refused", replies: [{ matches: "ComputePoints", data: { success: false, error: "Session Expired" } }] },
      { name: "error", replies: [{ matches: "ComputePoints", data: { success: false, error: "Broken Thing" } }] },
    ],
  },
  sakana: {
    settings: { SAKANA_COOKIE: "a=1" },
    cases: [
      { replies: [{ matches: "tab=payAsYouGo", body: payg }, { matches: "/billing", body: page("12.5", "60") }] },
      { name: "plain", settings: { OPTIONAL_USAGE: "false", TIMEOUT: "20" }, replies: [{ matches: "/billing", body: page("0", "101") }] },
      { name: "one", replies: [{ matches: "tab=payAsYouGo", status: 500 }, { matches: "/billing", body: "<P>weekly</P><p>7% used</p><p>Resets on Febtober 3, 2027 at 1:00 AM</p>" }] },
      { name: "bare", replies: [{ matches: "/billing", body: "<p>5-hour</p>   " }] },
      { name: "moved", replies: [{ matches: "/billing", url: "https://console.sakana.ai.example.com/", body: page("1", "2") }] },
    ],
  },
  lithosai: {
    sessions: [{ id: "s0", header: "__Host-console_session=a" }, { id: "s1", header: "__Host-console_session=a; __Host-console_csrf=c1" }, { id: "s2", header: "__Host-console_csrf=c2; __Host-console_session=b" }],
    cases: [{
      replies: [
        { matches: "/api/me", data: { user: { email: "a@example.com" }, activeOrganization: { id: "org_1", name: " Team " } } },
        { matches: "/api/billing/spend", data: { start: "2026-12-01", end: "2026-12-28", days: [{ day: "2026-12-02", nanos: 1500000000 }, { day: "2026-12-28", nanos: 5000000 }] } },
        { matches: "/api/billing", data: { balanceNanos: 12345678901, hasCard: true, onHold: false } },
      ],
    }],
  },
  gitkraken: {
    settings: bearer("GITKRAKEN_API_TOKEN", { GITKRAKEN_ORG_ID: "org1", CLIENT_VERSION: "1.2.3" }),
    probes: { GITKRAKEN_ORG_ID: ["a b"], GITKRAKEN_API_TOKEN: ["Bearer x"] },
    cases: [
      { replies: [{ matches: "/ai-tasks/usage", data: { data: { used: 12.345, limit: 100, resetsOn: "2027-01-04T00:00:00Z", sharedUsed: 5, organization: { used: 50, limit: 1000 } }, error: null } }] },
      { name: "open", replies: [{ matches: "/ai-tasks/usage", data: { data: { used: 12, limit: -1, resetsOn: "2027-01-04T00:00:00+02:00", organization: { used: 50, limit: 0 } } } }] },
    ],
  },
  zed: {
    accept: /no sessions/,
    cases: [
      {
        settings: { API_URL: "https://cloud.zed.dev/client/users/me", EDITOR_AUTH: "1 tok" },
        replies: [{ matches: "/client/users/me", data: { user: { id: 7, github_login: "octo", name: "Octo Cat" }, plan: { plan_v3: "zed_pro_trial", has_overdue_invoices: true, usage: { edit_predictions: { used: 120, limit: { limited: 2000 } } }, subscription_period: { started_at: "2026-12-20T00:00:00Z", ended_at: "2027-01-20T03:30:00Z" } } } }],
      },
      {
        name: "soon",
        settings: { API_URL: "https://cloud.zed.dev/client/users/me", EDITOR_AUTH: "1 tok" },
        replies: [{ matches: "/client/users/me", data: { user: { id: 7, github_login: " " }, plan: { plan_v3: "free", has_overdue_invoices: false, usage: { edit_predictions: { used: 0, limit: "unlimited" } }, subscription_period: { started_at: "2026-12-20T00:00:00", ended_at: "2026-12-28T17:00:00" } } } }],
      },
      { name: "web", settings: { SOURCE: "web" }, sessions: two, replies: [{ matches: "/frontend/billing/usage", data: { plan: "zed_pro", current_usage: { edit_predictions: { used: 5, limit: null }, token_spend: { spend_in_cents: 1234.5, limit_in_cents: 2000 } } } }] },
    ],
  },
  llmproxy: {
    settings: bearer("LLM_PROXY_API_KEY", { LLM_PROXY_BASE_URL: "http://10.0.0.5:8000/" }),
    probes: { LLM_PROXY_BASE_URL: ["https://x.test/v1", "https://x.test/v1/?a=1"] },
    accept: /no LLM_PROXY_BASE_URL/,
    cases: [{
      replies: [{
        matches: "/quota-stats",
        data: {
          summary: { total_requests: null, total_tokens: 123456, approx_cost: null },
          providers: {
            openai: { credential_count: 3, active_count: 2, exhausted_count: 1, total_requests: 1500, tokens: { input_cached: 10, input_uncached: 20, output: 30 }, approx_cost: 1.255, quota_groups: { a: { remaining_percent: 40.5, reset_time: "2026-12-29T00:00:00Z" }, b: { remaining_percent: 70, reset_time: "2026-12-28T18:00:00Z" } } },
            anthropic: { credential_count: 1, active_count: 1, total_requests: 1500, tokens: null, quota_groups: [{ remaining_percent: 90 }] },
            zeta: { total_requests: 2, approx_cost: 0.5 },
            alpha: { total_requests: 1 },
          },
        },
      }],
    }],
  },
  xai: {
    settings: bearer("XAI_MANAGEMENT_API_KEY", { XAI_TEAM_ID: "team 1" }),
    probes: { XAI_TEAM_ID: ["..", "a/b"] },
    cases: [{
      replies: [
        { matches: "/prepaid/balance", data: { total: { val: "-4250" } } },
        { matches: "/invoice/preview", data: { coreInvoice: { amountAfterVat: "1250", prepaidCreditsUsed: { val: "-250" } } } },
        { matches: "/usage", data: { limitReached: false, timeSeries: [{ dataPoints: [{ timestamp: "2026-12-28T00:00:00Z", values: [1.25] }, { timestamp: "2026-12-27T00:00:00Z", values: [2] }] }, { dataPoints: [{ timestamp: "2026-12-28T00:00:00Z", values: [0.5] }] }] } },
      ],
    }],
  },
  fireworks: {
    settings: bearer("FIREWORKS_API_KEY"),
    cases: [
      { replies: [{ matches: "/billing/summary", data: { lineItems: [{ totalCost: { units: "12", nanos: 345000000, currencyCode: "USD" } }, { totalCost: { units: "1", nanos: 0, currencyCode: "EUR" } }, { totalCost: null }] } }, { matches: "pageToken=p%202", data: { accounts: [] } }, { matches: "/v1/accounts", data: { accounts: [{ name: "accounts/my-team" }], nextPageToken: " p 2 " } }] },
      { name: "named", settings: { ACCOUNT_SLUG: "old" }, replies: [{ matches: "/old/billing/summary", status: 404 }, { matches: "/billing/summary", data: { lineItems: [] } }, { matches: "/v1/accounts", data: { accounts: [{ accountId: "a", id: "b" }] } }] },
      { name: "bare", settings: { ACCOUNT_SLUG: "old" }, replies: [{ matches: "/billing/summary", data: {} }, { matches: "/v1/accounts", data: { accounts: [{ accountId: "a" }, { id: "b" }] } }] },
      { name: "wrong", settings: { ACCOUNT_SLUG: "a b" }, replies: [] },
    ],
  },
  replicate: {
    accept: /no sessions/,
    sessions: two,
    cases: [
      { replies: [{ matches: "/account/billing", body: props({ x: [1, { account: { kind: "organization", username: " my team " } }], account: null }) }, { matches: "/invoices", data: { invoices: [{ type: "other" }, { type: "monthly-usage", ended_before: "2026-12-01T00:00:00Z", total_cost_before_adjustments: "9" }, { type: "monthly-usage", ended_before: null, total_cost_before_adjustments: "12.345" }] } }, { matches: "/unused-credit", data: { unused_credit: "5.00" } }] },
      { name: "user", replies: [{ matches: "/account/billing", body: props({ account: { kind: "user", username: "octo" } }).replaceAll('"react-component-props-1"', "'react-component-props'") }, { matches: "/invoices", data: { invoices: [{ type: "monthly-usage", ended_before: "2027-01-01T00:00:00Z", total_cost_before_adjustments: "0" }] } }] },
      { name: "signed out", replies: [{ matches: "/account/billing", body: `<title>Sign in | Replicate</title><a class="b" href="/login/github/?next=/">` }] },
    ],
  },
  munito: {
    settings: bearer("MUNITO_API_KEY"),
    cases: [{
      replies: [
        { matches: "/limits", data: { usage_tier: "tier 2", periods: [{ period: "day", spent_usd: "4.255", limit_usd: 10, organization_limit_usd: 100, account_limit_usd: 10, stopped_until: "2026-12-29T00:00:00Z" }, { period: "month", spent_usd: 40, limit_usd: null, account_limit_usd: "500" }, { period: "year" }] } },
        { matches: "/organization", data: { id: "org_1", name: "Team", status: "active", data_region: "eu" } },
      ],
    }],
  },
  deepgram: {
    settings: bearer("DEEPGRAM_API_KEY"),
    cases: [
      { replies: [{ matches: "/projects/p%201/usage", data: { start: "2026-11-28", end: "2026-12-28", resolution: { units: "day", amount: 1 }, results: [{ hours: 12.34, total_hours: 20, agent_hours: 1.5, tokens_in: 1000, tokens_out: 234, tts_characters: 5000, requests: 1234 }, { requests: 1 }] } }, { matches: "/projects/p2/usage", data: { start: "2026-11-01", end: "2026-12-01", results: [] } }, { matches: "/projects", data: { projects: [{ project_id: "p 1", name: "Main" }, { project_id: "p2", name: null }] } }] },
      { name: "one", settings: { DEEPGRAM_PROJECT_ID: "p2", DEEPGRAM_API_URL: "https://dg.test/v1//" }, replies: [{ matches: "/projects/p2/usage", data: { results: [{ hours: 0.05, requests: 5 }] } }] },
    ],
  },
  clawrouter: {
    settings: bearer("CLAWROUTER_API_KEY"),
    cases: [
      {
        settings: { CLAWROUTER_BASE_URL: "https://claw.test/v1/" },
        replies: [{ matches: "/usage", data: { budget: { configured: true, ledger: "durable", limitMicros: 20000000, spentMicros: 5123456, remainingMicros: 14876544, windowKey: "policy:2026-12" }, usage: { summary: { requestCount: 12, successCount: 11, errorCount: 1, inputTokens: 100, outputTokens: 20, totalTokens: 120, actualCostMicros: 5123456 }, providers: [routed("openai", 1000, 2), routed(" ", 5000, 1), routed("anthropic", 1000, 2)] } } }],
      },
      { name: "many", replies: [{ matches: "/usage", data: { budget: { configured: false, ledger: "none", windowKey: null }, usage: { summary: { requestCount: 1, successCount: 1, errorCount: 0, inputTokens: 1, outputTokens: 0, totalTokens: 1, actualCostMicros: 1 }, providers: Array.from({ length: 125 }, (_, i) => routed(`p${i}`, i, 1)) } } }] },
    ],
  },
};
