const bearer = (name, more) => ({ [name]: "k-test", ...more });
export default {
  chutes: {
    settings: bearer("CHUTES_API_KEY"),
    cases: [
      { replies: [{ matches: "/subscription_usage", data: { subscription: { planName: "Pro", status: "active" }, rolling: { used: 12.5, limit: 50, reset_at: "2026-12-28T18:00:00Z" }, monthly: { used: 100, limit: 400, unit: "requests", period_end: 1799000000 } } }] },
      {
        name: "quotas",
        settings: { BASE_URL: "https://chutes.test/api/?x=1" },
        replies: [
          { matches: "/subscription_usage", data: { active: false, renewsAt: "2027-01-05" } },
          { matches: "/quota_usage/a%2Fb", data: { data: { used: 5.125, percent_used: 0.5 } } },
          { matches: "/quota_usage/", data: { result: { remaining: "3,000", quota: "$4,000" } } },
          { matches: "/me/quotas", data: [{ chute_id: "a/b", quota: 200, window: "4 hours" }, { id: 7, name: "Monthly", duration: "30d" }, { name: "spare", limit: 10, used: 1 }] },
        ],
      },
      { name: "nested", replies: [{ matches: "/subscription_usage", data: { data: { quotas: { items: [{ label: "x", percentRemaining: 40, windowHours: 1 }, { label: "y", used: 1, left: 3 }] } } } }, { matches: "/me/quotas", data: { data: { quotas: [{ max: 8, used: 2 }] } } }] },
    ],
  },
  aiand: {
    settings: bearer("AIAND_API_KEY"),
    cases: [{
      replies: [
        { matches: "after_id=p%2F2", data: { data: [{ cost: "1e-3", currency: "usd" }], has_more: false } },
        { matches: "/logs", data: { data: [{ cost: "0.0120", currency: " usd " }, { cost: "4.5", currency: "EUR" }, { cost: null, currency: "USD" }], has_more: true, next_after: "2026-12-01 a", next_after_id: "p/2" } },
      ],
    }],
  },
  siliconflow: {
    settings: bearer("SILICONFLOW_API_KEY", { SILICONFLOW_BASE_URL: "https://api.siliconflow.com" }),
    probes: { SILICONFLOW_BASE_URL: ["https://api.siliconflow.cn", "https://x.test"] },
    cases: [{ replies: [{ matches: "/user/info", data: { code: 20000, status: true, data: { totalBalance: "88.005", chargeBalance: "88.00", balance: 0.88, status: "frozen" } } }] }],
  },
  cosmic: {
    settings: bearer("COSMIC_TOKEN", { COSMIC_PROJECT_ID: "p 1" }),
    cases: [
      { replies: [{ matches: "/usage", data: { usage: { ai: { input_tokens: 1200000, output_tokens: 90 } }, plan_info: { ai_tokens: { max_input: "1.5M", max_output: 50 } } } }] },
      { name: "words", replies: [{ matches: "/usage", data: { usage: { ai: { input_tokens: 12 } }, plan_info: { ai_tokens: { max_input: "Unlimited", max_output: "300 k" } } } }] },
    ],
  },
  fal: { settings: bearer("FAL_KEY"), cases: [{ replies: [{ matches: "/billing", data: { username: " team ", credits: { current_balance: 24.505, currency: "EUR" } } }] }] },
  xapi: {
    sessions: [{ id: "s0", header: "auth_token=a" }, { id: "s1", header: "auth_token=a; ct0=token1" }, { id: "s2", header: "ct0=token2; auth_token=b" }],
    cases: [
      { replies: [{ matches: "/api/me", data: { account: { id: 42 } } }, { matches: "/accounts/42/credits", data: { credits: { balance: 10.5 }, freeCredits: { balance: 2 } } }] },
      { name: "old", replies: [{ matches: "/api/me", status: 400, data: { errors: [{ code: 215 }] } }] },
    ],
  },
  flora: {
    settings: bearer("FLORA_API_KEY", { FLORA_WORKSPACE_ID: "ws_a1B2" }),
    probes: { FLORA_WORKSPACE_ID: ["ws_", "ws_a-b", "a1", "ws_a_b"] },
    cases: [
      { replies: [{ matches: "/usage", data: { available_cost: 41.2, currency: "USD", balance_scope: "caller", member_limit: { limit_cost: 50, period: "month" }, spend: { status: "available", total_cost: 8.8, classified_runs: 1234 } } }] },
      { name: "no spend", replies: [{ matches: "/usage", data: { available_cost: 41.2, balance_scope: "workspace", spend: { status: "unavailable", reason: "permission_missing" } } }] },
    ],
  },
  raycast: {
    sessions: [{ id: "s0", header: "x=1; __raycast_session= " }, { id: "s1", header: "x=1; __raycast_session=abc; csrf_token=d" }, { id: "s2", header: "__raycast_session=2" }],
    settings: { webTimeoutSeconds: "20" },
    cases: [{ replies: [{ matches: "/ai_credits", data: { remaining_balance_credits: "120.50", total_balance_credits: 500, next_credits_at: "2027-01-01T00:00:00Z", funding_subscription: { tier: "pro_plus" } } }] }],
  },
  parallel: {
    sessions: [{ id: "s1", header: "a=1" }, { id: "s2", header: "b=2" }],
    cases: [
      { replies: [{ matches: "/refresh-balance", data: { kind: "ok", data: { balance: 1234.5, pendingDebitBalanceCents: 99 } } }] },
      { name: "page", replies: [{ matches: "/refresh-balance", body: "<html>", headers: [{ name: "Content-Type", value: "text/html; charset=utf-8" }] }] },
    ],
  },
};
