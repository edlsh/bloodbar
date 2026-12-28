const now = Date.UTC(2026, 11, 28, 14, 30, 15) / 1000;
const DAY = 86400;
const two = [{ id: "s1", header: "a=1" }, { id: "s2", header: "b=2" }];
const zoomStatus = { data: { credit_status: { budget_cap: 1000, used_credit: 250.5, remaining_credit: 749.5, overage_credit: 0, allow_overage: false, is_quota_available: true, is_unlimited: false, cycle_start_date: (now - 10 * DAY) * 1000, cycle_end_date: (now + 20 * DAY) * 1000 } } };
const zoomHistory = { data: { total: 3, records: [{ cost: 12.345, time: "2026-12-28T10:00:00Z", session_id: "a", title: "x", is_running: false, is_deleted: false }, { cost: 5, time: "2026-12-20T03:00:00Z" }, { cost: 7, time: "2026-12-20T18:00:00Z", is_deleted: true }] } };
const key = { matches: "/key/info", data: { info: { user_id: " u1 ", team_id: "t1", key_name: "k", spend: 1, expires: "2027-06-01T00:00:00Z" } } };
const bfBudget = (id, more) => ({ id, max_limit: 100, current_usage: 12.345, reset_duration: "1M", last_reset: "2026-12-01T00:00:00Z", ...more });
const muse = (more) => ({ require_payment: false, is_subs_active: true, subs_tier_name: "Muse Pro", user_email: "A@example.com", ...more });
const museQuota = { tier: "Muse Pro", weekly_resets_at: now + 3 * DAY, weekly_weighted_used: "250", weekly_weighted_limit: 1000, window_duration_secs: 18000, window_resets_at: now + 3600, window_weighted_used: 5, window_weighted_limit: "20" };
const pack = (more) => ({ CapacityUnit: "credits", CycleTotalCapacity: "1000", CycleRemainCapacity: 400.5, CycleFrozenCapacity: 5, ...more });
const account = (end, code, more) => ({ CapacityUnit: "credits", CycleEndTime: end, PackageCode: code, CycleCapacityRemain: "3", ...more });
const summary = { code: 0, data: { SubscriptionPackageName: " Pro ", Packages: [pack(), pack({ CapacityUnit: "tokens" })], CreditGroups: [{ Kind: "benefit", CapacityUnit: "credits", CycleTotalCapacity: 50, CycleRemainCapacity: "20" }] } };
const pplx = [{ id: "s1", domain: "www.perplexity.ai", header: "x=1; authjs.session-token.1=b; authjs.session-token.0=a" }, { id: "s2", domain: "www.perplexity.ai", header: "Cookie: __Secure-authjs.session-token=z; next-auth.session-token=q" }, { id: "s3", domain: "console.perplexity.ai", header: "authjs.session-token=c" }];
const credits = (more) => ({ balance_cents: 5000, renewal_date_ts: now + 9 * DAY, current_period_purchased_cents: 0, total_usage_cents: 1250.5, credit_grants: [{ type: "recurring", amount_cents: 1000 }, { type: "promotional", amount_cents: 500, expires_at_ts: now + 5 * DAY }, { type: "promotional", amount_cents: 70, expires_at_ts: now - 5 }, { type: "purchased", amount_cents: 200 }], ...more });
const notionSessions = [{ id: "s0", header: "x=1" }, { id: "s1", header: "token_v2=a", cached: 1 }, { id: "s2", header: "x=1; token_v2=b" }];
const space = (id, tier, name) => ({ value: { value: { id, subscription_tier: tier, name } } });
const spaces = { matches: "/getSpaces", data: { u1: { notion_user: { u1: { value: { value: { id: "u1", email: "a@example.com" } } } }, space: { b: space("0A1b2c3d-0000-4000-8000-00000000000f", "business", "Work"), a: space("x-2", "free", "Home") } } } };
const allowance = (bucketId, more) => ({ bucketId, cadence: "billing_period", state: "resolved", used: 12.5, limit: 100, periodStartMs: (now - 10 * DAY) * 1000, periodEndMs: (now + 20 * DAY) * 1000, credits: { used: 250.25, limit: 1000 }, ...more });
const eligibility = { matches: "/getAIUsageEligibilityV2", data: { premiumCredits: { totalCreditBalance: 1234.5 } } };

export default {
  zoommate: {
    // The original sends a blank token.
    accept: /data\.nak = " "/,
    sessions: two,
    cases: [
      { replies: [{ matches: "/login/", data: { data: { nak: "tok", user_profile: { email: " a@example.com " } } } }, { matches: "credits/status", data: zoomStatus }, { matches: "credits/history", data: zoomHistory }] },
      { name: "second host", settings: { HOST: "zoommate.zoom.us" }, replies: [{ matches: "https://zoommate.zoom.us", status: 502 }, { matches: "/login/", data: { data: { nak: "Bearer t" } } }, { matches: "credits/status", data: { data: { credit_status: { is_unlimited: true } } } }, { matches: "credits/history", data: { data: { records: null } } }] },
      { name: "manual", settings: { COOKIE_MODE: "manual", AUTHORIZATION: "bearer z", HEADERS: '{"accept-language":"de","X-Zm":"1","origin":"x"}' }, replies: [{ matches: "credits/status", data: zoomStatus }, { matches: "&page=0&", data: { data: { total: 60, records: [{ cost: 1, time: "2026-12-28T10:00:00Z" }] } } }, { matches: "&page=1&", data: { data: { records: [{ cost: 2, time: "2026-12-27T10:00:00Z" }] } } }] },
    ],
  },
  litellm: {
    accept: /no LITELLM_BASE_URL/,
    // The port keeps spend per day and model. The script has one row per model, without spend, and lists tools too.
    reduce(script, port) {
      if (script.snapshot) {
        script.snapshot.details = (script.snapshot.details ?? []).map((d) => ({ ...d, rows: d.rows.filter((r) => !r.value.startsWith("0 tokens")) })).filter((d) => d.rows.length);
        if (!script.snapshot.details.length) delete script.snapshot.details;
      }
      const all = port.snapshot?.costUsage?.entries;
      if (!all) return;
      delete port.snapshot.costUsage;
      const sums = new Map();
      for (const e of all) {
        const m = sums.get(e.model) ?? sums.set(e.model, { in: 0, all: 0, asks: 0 }).get(e.model);
        m.in += e.inputTokens; m.all += e.inputTokens + e.outputTokens; m.asks += e.requests;
      }
      const rows = [...sums].filter(([, m]) => m.all > 0).sort(([a, x], [b, y]) => y.all - x.all || a.localeCompare(b)).slice(0, 20)
        .map(([label, m]) => ({ label, value: `${m.all} tokens · ${m.asks} requests` }));
      if (rows.length) port.snapshot.details = [{ title: "Model activity · 30d UTC", rows }];
      for (const d of script.snapshot?.details ?? []) for (const r of d.rows) delete r.secondaryValue;
    },
    settings: { LITELLM_API_KEY: "k-test", LITELLM_BASE_URL: "http://10.0.0.5:4000/v1/" },
    probes: { LITELLM_BASE_URL: ["https://x.test/a?b=1"] },
    cases: [
      {
        settings: { LITELLM_MODEL_USAGE_ENABLED: "true" },
        replies: [key, { matches: "/user/info", data: { user_id: "u1", user_info: { user_id: "u1", user_email: null, user_alias: " ", metadata: { preferred_username: "neo" }, spend: 12.345, max_budget: 50, budget_reset_at: "2027-01-01T00:00:00Z" }, teams: [{ team_id: "t0" }, { team_id: "t1", team_alias: "Core", spend: 200, max_budget: 1000, budget_duration: "30d" }] } }, { matches: "&page=1&", data: { results: [{ date: "2026-12-28", breakdown: { models: { "gpt-b": { metrics: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, api_requests: 2 } }, "Gpt-a": { prompt_tokens: 1, completion_tokens: 1, total_tokens: 15, api_requests: 1 } } } }], metadata: { page: 1, total_pages: 2 } } }, { matches: "&page=2&", data: { results: [{ date: "2026-12-01", breakdown: { models: { "gpt-b": { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2, api_requests: 1 } } } }], metadata: { page: 2, total_pages: 2, has_more: false } } }],
      },
      { name: "member", replies: [key, { matches: "/user/info", data: { user_info: { user_email: "a@example.com", spend: 3 }, teams: [{ team_id: "t1", team_memberships: [{ user_id: "u2" }, { user_id: "u1", team_id: "t1", spend: 4.5, litellm_budget_table: { max_budget: null } }] }] } }, { matches: "/team/info", data: { team_id: "t1", team_info: { team_id: "t1", team_member_budget_table: { max_budget: 20, budget_reset_at: "2027-01-05T00:00:00Z" }, team_memberships: [{ user_id: "u1", spend: 9, litellm_budget_table: { max_budget: 30 } }] } } }] },
      { name: "team", replies: [{ matches: "/key/info", data: { info: { team_id: "t1" } } }, { matches: "/team/info", data: { team_id: "t1", team_info: { team_alias: null, spend: 5, max_budget: null } } }] },
      { name: "report", replies: [{ matches: "/key/info", status: 403 }, { matches: "/key/spend/report", status: 404 }, { matches: "/user/spend/report", data: [{ total_cost: 1.5 }, { total_cost: 2 }] }] },
    ],
  },
  bifrost: {
    accept: /no BIFROST_BASE_URL/,
    settings: { BIFROST_API_KEY: "k-test", BIFROST_BASE_URL: "https://bf.test/?x=1" },
    cases: [
      { replies: [{ matches: "/quota", data: { is_active: true, virtual_key_name: "vk", budgets: [bfBudget("b1", { source_name: "Team budget with a long name", override_amount: 5, override_mode: "cycles", override_cycles_remaining: 2, per_model_usage: [{ model: "us.anthropic.claude-x-20250101-v1:0", provider: "bedrock", total_cost: 5, total_tokens: 1234567, total_requests: 3 }, { model: "gpt-a", provider: "openai", total_cost: 5, total_tokens: 999500 }, { model: "openai.gpt-a", provider: "openai", total_tokens: 12.7 }, { model: "zero", total_cost: 0 }] }), bfBudget("b0", { reset_duration: "1h30m", max_limit: 10 }), bfBudget("b3", { reset_duration: "1h30m" })], rate_limit: { token_max_limit: 1000, token_current_usage: 250, token_reset_duration: "1h", token_last_reset: "2026-12-28T14:00:00Z", request_reset_duration: "1d", source_name: "Tier" }, provider_configs: [{ provider: "openai", budgets: [bfBudget("p1", { max_limit: 0 })] }], model_configs: [{ model_name: null, provider: "x", rate_limits: [{ request_max_limit: 5, request_current_usage: 1 }] }] } }] },
      { name: "inactive", replies: [{ matches: "/quota", data: { is_active: false, budgets: [bfBudget("b1", { reset_duration: "0.5s", per_model_usage: Array.from({ length: 7 }, (_, i) => ({ model: `m${i}`, total_cost: i })) })] } }] },
      { name: "off", replies: [{ matches: "/quota", data: { is_active: false } }] },
    ],
  },
  muse: {
    settings: { MUSE_DEVICE_TOKEN: "dca:abc" },
    probes: { MUSE_DEVICE_TOKEN: ["abc"] },
    sessions: two,
    cases: [
      { replies: [{ matches: "/muse-code/key", data: muse({ subs_usage: { window: { window_duration_mins: 300, used_percent: 12.5, resets_at: now + 60 }, weekly: { used_percent: 140, resets_at: now + DAY } } }) }] },
      { name: "web", settings: { MUSE_WEB_TEAM_ID: "22" }, replies: [{ matches: "/muse-code/key", data: muse() }, { matches: "/api/auth/me", data: { email: "a@Example.com" } }, { matches: "/subscription-quota", data: { subscription_quota: museQuota } }, { matches: "/api/portal/teams", data: { teams: [{ team_id: 11, team_name: " " }, { team_id: "22", team_name: "Work" }] } }] },
      { name: "unnamed", replies: [{ matches: "/muse-code/key", data: muse() }, { matches: "/api/auth/me", data: { userId: 7 } }, { matches: "/members", data: { members: [null, { user_id: 7, email: "a@example.com" }] } }, { matches: "/api/portal/teams", data: { teams: [{ team_id: "11", team_name: "One" }] } }] },
    ],
  },
  workbuddy: {
    sessions: two,
    settings: { chromeMajorVersion: "143", webTimeoutSeconds: "12" },
    probes: { chromeMajorVersion: ["1", "x"] },
    cases: [
      { replies: [{ matches: "summary", data: summary }, { matches: "paid-packages", data: { code: 0, data: { Accounts: [account("2027-01-10 00:00:00", "p"), account("2027-01-05 23:59:59", "p"), account("2026-01-05 23:59:59", "p")] } } }, { matches: "free-packages", data: { code: 0, data: { Accounts: [account("2027-01-02 12:00:00", "TCACA_code_007_nzdH5h4Nl0"), account("2027-01-03 12:00:00", "f")] } } }] },
      { name: "empty", settings: { COOKIE_MODE: "manual", manualUserAgent: "Agent/1" }, replies: [{ matches: "summary", data: { code: 0, data: { Packages: [] } } }, { matches: "paid-packages", data: { code: 7 } }, { matches: "free-packages", data: { code: 0, data: { Accounts: [account("2027-01-03 12:00:00", "f")] } } }] },
      { name: "agent", settings: { COOKIE_MODE: "manual", manualUserAgent: "Agént" }, replies: [] },
    ],
  },
  perplexity: {
    // Summer time in the year 58968.
    accept: /expires_at_ts = 1798700000000/,
    sessions: pplx,
    settings: { SESSION_COOKIE: "bare" },
    probes: { SESSION_COOKIE: ["next-auth.session-token=s"] },
    cases: [
      { replies: [{ matches: "/rest/billing/credits", data: credits() }] },
      { name: "team", replies: [{ matches: "/rest/billing/credits", data: credits({ org_pool_draws_cents: 100, org_user_cap_cents: null, is_org_pool_depleted: false, credit_grants: [{ type: "recurring", amount_cents: 20000 }] }) }] },
      { name: "camel", replies: [{ matches: "/rest/billing/credits", data: { balanceCents: 0, renewalDateTs: now, currentPeriodPurchasedCents: 0, totalUsageCents: 0, creditGrants: [] } }] },
      { name: "console", replies: [{ matches: "/rest/billing/credits", status: 404, data: { detail: { error_code: "no_ubb_customer" } } }, { matches: "/groups/o-2", data: { customerInfo: { balance: 12.345 }, apiOrganization: { display_name: "Two" } } }, { matches: "/groups/", data: { customerInfo: { balance: 5 } } }, { matches: "/v2/groups?", data: { orgs: [{ api_org_id: "o-1", display_name: " " }, { api_org_id: "o-2", is_default_org: true }, { api_org_id: "o-1" }] } }] },
      { name: "one org", replies: [{ matches: "/rest/billing/credits", status: 404, data: { detail: { error_code: "no_ubb_customer" } } }, { matches: "/groups/", data: { customerInfo: { balance: -5 } } }, { matches: "/v2/groups?", data: { orgs: [{ api_org_id: "o-1", display_name: "Solo" }] } }] },
      { name: "no console", sessions: pplx.slice(0, 1), settings: { COOKIE_MODE: "manual" }, replies: [{ matches: "/rest/billing/credits", status: 404, data: { detail: { error_code: "no_ubb_customer" } } }] },
    ],
  },
  notion: {
    sessions: notionSessions,
    cases: [
      { settings: { WORKSPACE_ID: "X2" }, replies: [spaces, { matches: "/getCreditRateLimitStatus", data: { allowances: [allowance("auto"), allowance("flex", { credits: null })] } }, eligibility] },
      { name: "windows", replies: [spaces, { matches: "/getCreditRateLimitStatus", data: { status: "ok", enforcement: null, resetsInSeconds: 3600.5, window: { used: 150, limit: 100, window: "5H", creditType: "ai" }, billingPeriodWindow: { used: 5, limit: 1000, periodEndMs: (now + DAY) * 1000 } } }, eligibility] },
      { name: "untracked", settings: { OPTIONAL_USAGE: "false" }, replies: [spaces, { matches: "/getCreditRateLimitStatus", data: { status: "NOT_APPLICABLE", allowances: [{ bucketId: "auto" }], window: null } }] },
      { name: "large", settings: { WORKSPACE_ID: "0A1b2c3d-0000-4000-8000-00000000000f", HEADERS: '{"x-notion":"1"}' }, replies: [{ matches: "/getSpaces", error: "Provider plugin HTTP error: response exceeded the 1048576-byte limit" }, { matches: "/getCreditRateLimitStatus", data: { allowances: [allowance("flex")] } }] },
    ],
  },
};
