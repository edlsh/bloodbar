const bearer = (name, more) => ({ [name]: "k-test", ...more });
const at = (id, domain, header, more) => ({ id, domain, header, ...more });
const now = Date.UTC(2026, 11, 28, 14, 30, 15) / 1000;
const DAY = 86400;
const grant = (name, granted, remaining, expires_at, program_id) => ({ name, granted_amount_minor_units: granted, remaining_amount_minor_units: remaining, expires_at, program_id });
const budget = (id, more) => ({
  id, scope: "team", interval: "monthly", enforcement: "hard", shared: true, limit_usd: "100", spend_status: "available", spend_usd: 5, remaining_usd: 95,
  starts_at: "2026-12-01T00:00:00Z", resets_at: "2027-01-01T00:00:00Z", applies_to: [{ api_key_id: "k1", project_id: "p1" }],
  availability: { status: "available", spent_usd: "20.5", reserved_usd: 1, remaining_usd: 78.5 }, ...more,
});
const model = (name, more) => ({ model: name, cap: 1000000, tokensUsed: 250000, ...more });
const qoderSession = [at("s1", "qoder.com", "a=1", { source: "Chrome", origin: "https://qoder.com" }), at("s2", "qoder.com.cn", "b=2", { source: "Safari / qoder.com.cn", origin: "https://www.qoder.com.cn" })];
const summary = (used, limit, remaining, pct) => ({ usedValue: used, limitValue: limit, remainingValue: remaining, usagePercentage: pct, unit: "credits" });
const emptyPlan = { totalQuota: { quotaSummary: summary(0, 0, 0, null) }, nextResetAt: now + DAY };
const wallet = (p) => `<html><div class="a" data-props="${JSON.stringify(p).replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"></div><div data-props='{"x":&#49;}'></div>`;
const html = [{ name: "Content-Type", value: "text/html; charset=utf-8" }];

export default {
  sub2api: {
    accept: /no SUB2API_BASE_URL/,
    settings: bearer("SUB2API_API_KEY", { SUB2API_BASE_URL: "https://sub.test//" }),
    probes: { SUB2API_BASE_URL: ["https://sub.test/v1", "https://sub.test/v1/usage/", "http://127.0.0.1:3000/x"] },
    cases: [
      { replies: [{ matches: "/v1/usage", data: { mode: "quota", isValid: true, status: "ok", planName: "Pro", remaining: 5, balance: -12.345, unit: "CNY", quota: { limit: 100, used: 40.5, remaining: 59.5, unit: "usd" }, rate_limits: [{ window: "5H", limit: 10, used: 2.5, remaining: 7.5, reset_at: "2026-12-28T18:00:00Z" }, { window: "2w", limit: 0, used: 2.5, remaining: 0 }], usage: { today: { requests: 12, total_tokens: 34567, actual_cost: 1.25 }, total: { requests: 1200 } }, expires_at: "2027-06-01T00:00:00Z" } }] },
      { name: "plan", replies: [{ matches: "/v1/usage", data: { subscription: { daily_usage_usd: 1, weekly_usage_usd: 2, monthly_usage_usd: 3, daily_limit_usd: 10, weekly_limit_usd: null, monthly_limit_usd: 30, expires_at: "2027-01-01" }, quota: null } }] },
      { name: "invalid", replies: [{ matches: "/v1/usage", data: { isValid: false } }] },
    ],
  },
  aixy: {
    settings: bearer("AIXY_API_KEY"),
    cases: [
      {
        settings: { AIXY_BASE_URL: "https://aixy.test/v1/" },
        replies: [{ matches: "/v1/usage", data: { object: "key.usage", currency: "USD", as_of: "2026-12-28T14:00:00Z", key: { id: "k1", name: null, project_id: "p1", project_name: "Main" }, budgets: [budget("b2", { enforcement: "monitor", scope: "api_key", shared: false }), budget("b1"), budget("b3", { availability: { status: "unavailable" } }), budget("b4", { interval: "lifetime", starts_at: null, resets_at: null })], usage: { window: "7d", requests: 1200, total_tokens: "34567", attributed_requests: 1000, partial_requests: 3, spend_usd: "12.345" } } }],
      },
      { name: "many", replies: [{ matches: "/v1/usage", data: { object: "key.usage", currency: "USD", as_of: "2026-12-28T14:00:00Z", key: { id: "k1", project_id: "p1" }, budgets: Array.from({ length: 50 }, (_, i) => budget(`x${i}`)), usage: null } }] },
      { name: "query", settings: { AIXY_BASE_URL: "https://aixy.test/?a" }, replies: [] },
    ],
  },
  synthetic: {
    settings: bearer("SYNTHETIC_API_KEY"),
    cases: [
      { replies: [{ matches: "/v2/quotas", data: { rollingFiveHourLimit: { limit: 100, remaining: 40, nextTickAt: now + 60, tickPercent: 0.05, windowHours: 5 }, weeklyTokenLimit: { percentRemaining: 87.5, maxCredits: "$36.00", remainingCredits: "$31.50", nextRegenCredits: "$0.72", nextRegenAt: "2026-12-29T00:00:00Z" }, search: { hourly: { limit: 250, requests: 25, window: "1 hour" } }, subscription: { plan: "x" }, tier: "Pro" } }] },
      { name: "weekly", replies: [{ matches: "/v2/quotas", data: { data: { planWeeklyLimit: { percentUsed: 0.5, maxCredits: 24 }, rollingFiveHourLimit: { used: 1, limit: 2 }, packageName: " Max " } } }] },
      { name: "list", replies: [{ matches: "/v2/quotas", data: [{ name: "a", used: "5", remaining: "15", periodDays: 2 }, { b: { usedPercent: 0.25, window: "90 mins" } }, [{ limit: 10 }], { c: { d: { left: 3, limit: 4, period: ".5h" } } }] }] },
      { name: "nested", replies: [{ matches: "/v2/quotas", data: { data: { limits: { z: { used: 1, max: 4, windowSeconds: 90 }, a: { used: 2, max: 4, windowMinutes: 2880 } } } } }] },
    ],
  },
  claudeplatform: {
    sessions: [{ id: "s0", header: "x=1" }, { id: "s1", header: "sessionKey=a" }, { id: "s2", header: "x=1; sessionKey=b" }],
    cases: [
      { replies: [{ matches: "/o-1/prepaid/credits", status: 403 }, { matches: "/prepaid/credits", data: { amount: 12345, currency: "USD", balance: { credits: { exponent: 2 } }, promo_tranches: [grant("Gift", 1000, 400, "2027-01-05T00:00:00Z"), grant(null, 2000, 1500, "2026-12-30T00:00:00Z", "subscription_api_credit"), grant("Old", 5, 5, "2026-01-01T00:00:00Z")], tranches: [grant("Spent", 500, 0, null), grant("Bought", 10000, 9000, null), grant("More", 10000, 12000, "2027-12-01T00:00:00Z")] } }, { matches: "/current_spend", data: { amount: 250 } }, { matches: "/api/organizations", data: [{ uuid: "chat", capabilities: ["chat"] }, { uuid: "o-1", capabilities: ["api"], name: "One" }, { uuid: "o-2", capabilities: ["chat", "api"], name: " Two " }] }] },
      { name: "bare", replies: [{ matches: "/prepaid/credits", data: { amount: 5, currency: "JPY", balance: { credits: { exponent: 0 } }, tranches: [grant("Empty", 500, 0, null)] } }, { matches: "/current_spend", status: 401 }, { matches: "/api/organizations", data: [{ uuid: "o-1", capabilities: ["api"] }] }] },
    ],
  },
  helmcode: {
    sessions: [at("s1", "cloud-api.nan.builders", "n=1"), at("s2", "cloud-api.helmcode.com", ""), at("s3", "cloud-api.helmcode.com", "h=1")],
    cases: [
      { replies: [{ matches: "/api/usage/credits", data: { enabled: true, allowanceCredits: 1000, usedCredits: 250.1256, periodStart: "2026-12-01T00:00:00Z", periodEnd: "2027-01-01T00:00:00Z", packCredits: 50, frozen: true, models: [{ model: "m1", creditsThisMonth: 12.5, approxCreditsPerMTokens: null }, ...Array.from({ length: 21 }, (_, i) => ({ model: `n${i}`, creditsThisMonth: i, approxCreditsPerMTokens: 1 }))] } }] },
      { name: "quota", replies: [{ matches: "/api/usage/credits", status: 404 }, { matches: "/api/usage/quota", data: { periodStart: "2026-12-01", models: [model("b"), model("a", { creditTokens: 500 }), model("c", { tokensUsed: 900000, windowHours: 5, periodEnd: "2026-12-28T18:00:00Z" }), model("d", { cap: 0 })] } }, { matches: "/api/billing/credits", data: { balanceMicros: 12345678, currency: "usd" } }, { matches: "/api/billing", data: { subscription: { premium: true } } }] },
      { name: "other site", replies: [{ matches: "helmcode.com", status: 401 }, { matches: "/api/usage/credits", data: { enabled: false } }, { matches: "/api/usage/quota", data: { periodStart: "x", models: [model("a", { windowHours: 1 })] } }] },
    ],
  },
  qoder: {
    sessions: qoderSession,
    cases: [
      { replies: [{ matches: "/usages/big_model_credits", data: { totalQuota: { quotaSummary: summary(120.555, 1000, 879.445, 12.5) }, sharedQuota: { quota_summary: { used_value: 5, limit_value: 10 } }, next_reset_at: "2027-01-01T00:00:00Z" } }] },
      { name: "own", settings: { CREDITS_UNIT: "Kredite", REQUEST_TIMEOUT: "20" }, replies: [{ matches: "/usages/big_model_credits", data: { totalQuota: { quotaSummary: summary(1, 4, 3, 30) }, nextResetAt: (now + DAY) * 1000 } }] },
      { name: "team", replies: [{ matches: "/usages/big_model_credits", data: emptyPlan }, { matches: "/sash/api/v2/me/usage", data: { displayMode: "qoder", qoderUsage: { usageType: "credits", userType: "teams", refreshAt: now + 2 * DAY, expiresAt: now + 3 * DAY, isQuotaExceeded: false, orgResourcePackage: { available: true, used: 50, cap: 200, remaining: 125.5 } } } }] },
      { name: "enterprise", replies: [{ matches: "/usages/big_model_credits", data: emptyPlan }, { matches: "/sash/api/v2/me/usage", data: { displayMode: "enterprise" } }, { matches: "/organization-shared-usages/", data: { shared_quota: { quota_summary: summary(20, 80, 60, null) } } }, { matches: "/userplan", data: { next_refresh_date: null, end_date: "2027-02-01" } }] },
      ...["/login", "https://www.qoder.com/signin?x", "https://qoder.com.cn/login", "https://example.com/login"].map((value) => ({ name: `to ${value}`, replies: [{ matches: "/usages/big_model_credits", status: 302, headers: [{ name: "location", value }] }] })),
    ],
  },
  huggingface: {
    accept: /no HF_TOKEN/,
    settings: { HF_TOKEN: "hf-test" },
    sessions: [{ id: "s1", header: "token=1" }],
    cases: [
      { replies: [{ matches: "/billing/usage-v2", data: { usage: { inferenceProviders: { usedNanoUsd: 3500000000, includedNanoUsd: 2000000000, limitNanoUsd: 10000000000, numRequests: 1234 } } } }, { matches: "/zero-gpu/quota", data: { base: 1500, current: 400, resetsAt: now + 60 } }, { matches: "/api/whoami-v2", data: { type: "user", id: "u1", name: "octo", email: "a@example.com", isPro: true } }, { matches: "/settings/billing", wrap: wallet, headers: html, data: { note: "a&b", entity: { type: "user", currentBalanceUsd: 12.5 } } }] },
      { name: "legacy", replies: [{ matches: "/billing/usage-v2", data: { usage: { inferenceProviders: { usedNanoUsd: 1, includedNanoUsd: 0 } } } }, { matches: "/api/whoami-v2", data: { type: "user", id: "u1" } }, { matches: "/settings/billing", wrap: wallet, headers: html, data: { invoiceCreditsCents: 1250 } }] },
    ],
  },
};
