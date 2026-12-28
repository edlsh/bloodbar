const uuid = "0a1b2c3d-0000-4000-8000-00000000000f";
const bearer = (name, more) => ({ [name]: "k-test", ...more });
export default {
  meshy: { settings: bearer("MESHY_API_KEY", { CLIENT_VERSION: "0.1.0" }), cases: [{ replies: [{ matches: "/balance", data: { balance: 12500 } }] }] },
  tripo: { settings: bearer("TRIPO_API_KEY"), cases: [{ replies: [{ matches: "/balance", data: { code: 0, data: { balance: 1300.555, frozen: 20 } } }] }] },
  tinyapi: {
    sessions: [{ id: "s1", header: "a=1" }, { id: "s2", header: "b=2" }],
    cases: [{ replies: [{ matches: "/api/user/credits", data: { success: true, data: { totalAvailable: 812.5 } } }] }],
  },
  higgsfield: {
    settings: bearer("ACCESS_TOKEN", { WORKSPACE_ID: uuid }),
    probes: { WORKSPACE_ID: ["nope", uuid.toUpperCase(), uuid.slice(1)] },
    cases: [{ replies: [{ matches: "/balance", data: { credits: 120.1234567, subscription_plan_type: " pro " } }] }],
  },
  moonshot: {
    settings: bearer("MOONSHOT_API_KEY", { BASE_URL: "https://api.moonshot.ai" }),
    probes: { BASE_URL: ["https://api.moonshot.cn", "https://example.com"] },
    cases: [{ replies: [{ matches: "/balance", data: { code: 0, scode: "0x0", status: true, data: { available_balance: 49.58894, voucher_balance: 46.58893, cash_balance: -3.00001 } } }] }],
  },
  tavily: {
    settings: bearer("TAVILY_API_KEY"),
    cases: [
      { replies: [{ matches: "/usage", data: { key: { usage: 150, limit: 1000 }, account: { current_plan: "Bootstrap", plan_usage: 500, plan_limit: 15000, paygo_usage: 25, paygo_limit: 100 } } }] },
      { name: "open", replies: [{ matches: "/usage", data: { key: { usage: 150, limit: null }, account: { plan_usage: 500, plan_limit: 0 } } }] },
    ],
  },
  "sakana-api": {
    settings: bearer("CODEXBAR_SAKANA_API_KEY"),
    cases: [
      { replies: [{ matches: "/v1/usage", data: { billing_mode: "subscription_then_payasyougo", window_usage: { usage_percent: 12.5, reset_at: "2026-12-28T18:00:00Z" }, weekly_usage: { usage_percent: 60, reset_at: "2027-01-02T00:00:00.5Z" }, pay_as_you_go: { available_amount_micro_usd: 12345678 } } }] },
      { name: "no extra", settings: { OPTIONAL_USAGE: "false" }, replies: [{ matches: "/v1/usage", data: { billing_mode: "payasyougo", pay_as_you_go: { available_amount_micro_usd: 1 } } }] },
    ],
  },
  neuralwatt: {
    // The original counts a null start as 1970, and stops without an address.
    accept: /current_period_start = null|no BASE_URL/,
    settings: bearer("NEURALWATT_API_KEY", { BASE_URL: "https://api.neuralwatt.com/v1/" }),
    probes: { BASE_URL: ["https://api.neuralwatt.com", "https://x.test/a%2Fv1?q=1"] },
    cases: [{
      replies: [{
        matches: "/quota",
        data: {
          snapshot_at: "2026-12-28T00:00:00Z",
          balance: { credits_remaining_usd: 32.67, total_credits_usd: 52.34, credits_used_usd: 19.67, accounting_method: "energy" },
          usage: { lifetime: { cost_usd: 19.67, requests: 243, tokens: 3235, energy_kwh: 3.9 }, current_month: { cost_usd: 1, requests: 2, tokens: 3, energy_kwh: 1 } },
          limits: { overage_limit_usd: null, rate_limit_tier: "standard" },
          subscription: { plan: "pro_monthly", status: "active", billing_interval: "month", current_period_start: "2026-12-01T00:00:00Z", current_period_end: "2027-01-01T00:00:00Z", auto_renew: true, kwh_included: 20, kwh_used: 6.125, kwh_remaining: 13.875, in_overage: false },
          key: { name: "main", allowance: { limit_usd: 10, period: "monthly", spent_usd: 2.5, remaining_usd: 7.5, blocked: false } },
        },
      }],
    }],
  },
  sofya: {
    settings: bearer("SOFYA_API_KEY"),
    cases: [{ replies: [{ matches: "/v1/auth/me", data: { credits: 90.5, plan_credits: 40, purchased_credits: 50.1234567, is_free_tier: true, credits_reset_at: "2027-01-01T00:00:00.250Z" } }] }],
  },
};
