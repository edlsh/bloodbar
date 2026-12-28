const bearer = (name, more) => ({ [name]: "k-test", ...more });
const quota = (used, max, at) => ({ usage_percentage: used / max, max_flows: max, used_flows: used, remaining_flows: max - used, resets_at: at });
export default {
  lumo: {
    settings: { UID: "u1", TOKEN: "t1" },
    cases: [
      { replies: [{ matches: "lumo-credit", data: { Code: 1000, Balance: "120.5000" } }] },
      { name: "code", settings: { CLIENT_ID: "cli-lumo" }, replies: [{ matches: "lumo-credit", data: { Code: 1000, Balance: "1.00" } }] },
      { name: "moved", replies: [{ matches: "lumo-credit", url: "https://account.proton.me/", data: { Code: 1000, Balance: "3" } }] },
    ],
  },
  deepinfra: {
    settings: bearer("DEEPINFRA_API_KEY"),
    cases: [{
      replies: [
        { matches: "/checklist", data: { stripe_balance: -12.625, recent: 2.5, limit: 20, suspended: true, suspend_reason: " late ", topup: false } },
        { matches: "/usage", data: { initial_month: "2026.01", months: [{ period: "2026.11", total_cost: 5 }, { period: "2026.12", total_cost: 312.5 }] } },
      ],
    }],
  },
  sailresearch: {
    settings: bearer("SAIL_API_KEY"),
    cases: [{ replies: [{ matches: "/summary", data: { object: "usage.summary", available: true, has_metronome_customer: true, balance_unavailable: false, balance: 4210, period_spend: 100.5, effective_range: "30d" } }] }],
  },
  soniox: {
    settings: bearer("SONIOX_ORG_API_KEY"),
    cases: [{
      replies: [
        { matches: "/balance", data: { available_balance_usd: "42.10", invoice_billing_enabled: false } },
        { matches: "/monthly", data: { usage_usd: "12.345", monthly_budget_usd: "100", month: "2026-12" } },
      ],
    }],
  },
  mimo: {
    settings: bearer("MIMO_API_KEY", { REGION: "sgp" }),
    probes: { REGION: ["cn", "us"] },
    cases: [{ replies: [{ matches: "/token_plan", data: { object: "token_plan", plan_code: "max", quota: { total_credits: 1000, used_credits: 1250, remaining_credits: 0 }, period: { start_at: "2026-12-01 00:00:00", end_at: "2027-01-01 00:00:00" } } }] }],
  },
  aerostack: {
    settings: bearer("AEROSTACK_TOKEN"),
    cases: [{ replies: [{ matches: "/usage", data: { tier: " Pro ", period: "2026-12", usage: { ai_tokens: { used: 120000, limit: 100000 } } } }] }],
  },
  xkiro: {
    settings: bearer("XKIRO_API_KEY"),
    cases: [{ replies: [{ matches: "/v1/usage", data: { object: "usage", plan: null, user: { email: "a@example.com" }, free_tokens: { used_today: 1200, limit_per_day: 5000, remaining: 3800 } } }] }],
  },
  zenmux: {
    settings: bearer("ZENMUX_MANAGEMENT_API_KEY", { INCLUDE_PAYG: "1" }),
    cases: [{
      replies: [
        { matches: "/subscription/detail", data: { success: true, data: { plan: { tier: "ultra max", expires_at: "2027-01-12T08:26:56.000Z" }, account_status: "past-due", quota_5_hour: quota(12.625, 50, "2026-12-28T18:00:00Z"), quota_7_day: quota(100, 400, null) } } },
        { matches: "/payg/balance", data: { success: true, data: { currency: "usd", total_credits: 482.74 } } },
      ],
    }],
  },
  vercel: {
    settings: bearer("AI_GATEWAY_API_KEY"),
    cases: [
      { replies: [{ matches: "/v1/credits", data: { balance: "95.50", total_used: "4.50", token_pass: { remaining: "80", resets_at: "2027-01-05T00:00:00Z", window: { limit: "20", used: "5", started_at: "2026-12-28T12:00:00Z", resets_at: "2026-12-28T17:00:00Z" } } } }] },
      { name: "tight", replies: [{ matches: "/v1/credits", data: { balance: "-5.50", total_used: "4.50", token_pass: { remaining: "8", resets_at: "2027-01-05T23:30:00Z", window: { limit: "20", used: "5" } } } }] },
    ],
  },
  trustedrouter: {
    settings: bearer("TRUSTEDROUTER_API_KEY"),
    cases: [
      { replies: [{ matches: "/v1/key", data: { data: { usage_microdollars: 9500000, usage_daily_microdollars: 1000, usage_weekly_microdollars: 5000, usage_monthly_microdollars: 1234567, limit_microdollars: 20000000, limit_remaining_microdollars: 12500000 } } }] },
      { name: "open", replies: [{ matches: "/v1/key", data: { data: { usage_microdollars: 1, usage_daily_microdollars: 1, usage_weekly_microdollars: 5, usage_monthly_microdollars: 1, limit_microdollars: null, limit_remaining_microdollars: null } } }] },
    ],
  },
  devpass: {
    settings: bearer("DEVPASS_API_KEY"),
    cases: [
      { replies: [{ matches: "/v1/key", data: { data: { devPlan: "pro", usage: "10.5", limit: "50", devPlanCreditsUsed: "20", devPlanCreditsLimit: "100", devPlanCreditsRemaining: "80", devPlanPremiumCreditsUsed: "3", devPlanPremiumWeeklyLimit: "30", devPlanPremiumWeekResetsAt: "2027-01-01T00:00:00Z" } } }] },
      { name: "none", replies: [{ matches: "/v1/key", data: { data: { devPlan: "none", usage: "10.5", limit: null } } }] },
    ],
  },
  langdock: {
    sessions: [{ id: "s0", header: "x=1" }, { id: "s1", header: "auth_token=abc" }],
    cases: [
      { replies: [{ matches: "getPersonalUsage", data: [{ result: { data: { json: { hasIncludedUsageLimits: true, planUsage: { sessionUsageLimitsEnabled: true, sessionUsagePercent: 120.5, sessionResetsAt: "2026-12-28T18:00:00Z", weeklyUsagePercent: 40, weeklyResetsAt: null } } } } }] }] },
      { name: "error", replies: [{ matches: "getPersonalUsage", data: [{ error: { json: { data: { code: "FORBIDDEN" } } } }] }] },
    ],
  },
};
