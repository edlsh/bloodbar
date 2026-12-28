// Native providers, checked against CodexBar's Swift code. Everything here is invented.
import { noAgent } from "../native.mjs";
const at = (now, minutes) => new Date(now + minutes * 60000).toISOString().replace(/\.\d+Z/, "Z");
const env = (...names) => (s) => names.filter((n) => s[n] !== undefined).map((name) => ({ name, value: s[name] }));
const keyed = (id, ...names) => (s) => ({ config: JSON.stringify({ id }), env: env(...names)(s) });
const cookies = (id) => (s, t) => ({ mode: "web", env: [], config: JSON.stringify({ id, cookieSource: "manual", cookieHeader: t.sessions[0]?.header ?? "" }) });
const one = [{ id: "s1", header: "commandcode_prod.session_token=abc" }];

export default {
  warp: {
    settings: { WARP_API_KEY: "k-test" },
    oracle: keyed("warp", "WARP_API_KEY"),
    tidy: noAgent,
    // The expiry shows as "Jan 5" without a time.
    accept: /bonusGrants|expiration/,
    cases: (now) => [
      { replies: [{ matches: "/graphql", data: { data: { user: { __typename: "UserOutput", user: { requestLimitInfo: { isUnlimited: false, nextRefreshTime: at(now, 900), requestLimit: 1500, requestsUsedSinceLastRefresh: "375" }, bonusGrants: [], workspaces: [{ bonusGrantsInfo: { grants: [{ requestCreditsGranted: 100, requestCreditsRemaining: 40, expiration: null }] } }] } } } } }] },
      { name: "open", replies: [{ matches: "/graphql", data: { data: { user: { user: { requestLimitInfo: { isUnlimited: "yes", requestLimit: 0 } } } } } }] },
      { name: "error", replies: [{ matches: "/graphql", data: { errors: [{ message: "Nope" }, "Again"] } }] },
    ],
  },
  codebuff: {
    settings: { CODEBUFF_API_KEY: "k-test" },
    oracle: keyed("codebuff", "CODEBUFF_API_KEY"),
    tidy: noAgent,
    cases: (now) => [{ replies: [{ matches: "/api/v1/usage", data: { usage: 1250, quota: "5000", remainingBalance: 3750.55, next_quota_reset: at(now, 9000), autoTopupEnabled: true } }, { matches: "/api/user/subscription", data: { email: "a@example.com", subscription: { status: "active", tier: "pro", billingPeriodEnd: at(now, 9000) }, rateLimit: { weeklyUsed: 30, weeklyLimit: 120, weeklyResetsAt: (now + 86400000) / 1000 } } }] }],
  },
  coderabbit: {
    settings: {},
    oracle: () => ({ mode: "cli", config: '{"id":"coderabbit"}', env: [] }),
    cases: () => [{ replies: [], tools: [{ name: "coderabbit usage", program: "coderabbit", value: "\u001b[1mOrganization:\u001b[0m Acme\nUser: octo\nPlan: Pro\nYour reviews: 12\nUsage billing: Off\nPeriod resets: Jan 1, 2027" }] }, { name: "out", replies: [], tools: [{ name: "coderabbit usage", program: "coderabbit", value: "Please log in" }] }],
  },
  azureopenai: {
    settings: { AZURE_OPENAI_API_KEY: "k-test", AZURE_OPENAI_ENDPOINT: "https://acme.openai.azure.com/", AZURE_OPENAI_DEPLOYMENT_NAME: "gpt main" },
    probes: { AZURE_OPENAI_ENDPOINT: ["https://acme.openai.azure.com/openai", "http://x.test"] },
    oracle: keyed("azureopenai", "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_DEPLOYMENT_NAME", "AZURE_OPENAI_API_VERSION"),
    tidy: noAgent,
    cases: () => [{ replies: [{ matches: "/chat/completions", data: { model: "gpt-x" } }] }, { name: "v1", settings: { AZURE_OPENAI_API_VERSION: "v1" }, replies: [{ matches: "/chat/completions", data: { model: null } }] }],
  },
  ibmbob: {
    settings: { BOBSHELL_API_KEY: "k-test" },
    oracle: keyed("ibmbob", "BOBSHELL_API_KEY"),
    tidy: noAgent,
    cases: (now) => [{ replies: [{ matches: "/users/u1", data: { usage: 12.5, budget_limit: 100 } }, { matches: "/users/", data: { usage: 3, budget_limit: null } }, { matches: "/admin/v1/profile", data: { instances: [{ instance_id: "i1", instance_name: "Acme", user_id: "u1", plan_name: "Pro", refresh_at: Math.floor(now / 1000) + 86400, region_domain: "eu-de.bob.ibm.com", teams: [{ id: "t1", name: "Core" }, { id: "t2", name: "Acme" }] }, { instance_id: "i2", user_id: "u2", refresh_at: at(now, 60), teams: [{ id: "t3", budget_limit: 50 }] }] } }] }],
  },
  groq: {
    settings: { GROQ_API_KEY: "k-test" },
    oracle: (s) => ({ mode: "api", config: '{"id":"groq"}', env: env("GROQ_API_KEY")(s) }),
    // CodexBar asks all four questions at once, in any order.
    tidy: (s) => { noAgent(s); (s.seen ?? []).sort((a, b) => (a.url < b.url ? -1 : 1)); },
    cases: () => { const v = (x) => ({ status: "success", data: { resultType: "vector", result: x.map((n) => ({ metric: {}, value: [1798470000.1, n] })) } }); return [{ replies: [{ matches: "requests", data: v(["0.5", 1.25]) }, { matches: "tokens_in", data: v(["120.5"]) }, { matches: "tokens_out", data: v([]) }, { matches: "cache_hits", data: v(["0.01"]) }] }]; },
  },
  wayfinder: {
    settings: { WAYFINDER_BASE_URL: "http://127.0.0.1:8088" },
    oracle: keyed("wayfinder", "WAYFINDER_BASE_URL"),
    tidy: noAgent,
    cases: () => [{ replies: [{ matches: "/healthz", data: { status: "degraded", offline: false, missing_keys: ["a", "b"] } }, { matches: "/router/models", data: { models: [{ name: "a" }, { name: "b" }], dry_run: false } }, { matches: "/v1/savings", data: { priced: true, requests: 12345, tokens: 9, realized: 1, baseline: 3, saved: 12.345, saved_pct: 41.25, by_route: { local: { requests: 11000, saved: 1, tokens: 5 }, cloud: { requests: 1345, saved: 1, tokens: 4 } } } }, { matches: "/metrics", body: "# HELP x\nwayfinder_router_decision_latency_seconds_sum 1.5\nwayfinder_router_decision_latency_seconds_count 1000\n" }] }],
  },
  commandcode: {
    sessions: one,
    oracle: cookies("commandcode"),
    tidy: (s) => { noAgent(s); (s.seen ?? []).sort((a, b) => (a.url < b.url ? -1 : 1)); },
    // CodexBar remembers the plan of an earlier case when the second answer is damaged.
    accept: /no sessions|reply 1 |free /,
    cases: (now) => [
      { replies: [{ matches: "/billing/credits", data: { credits: { monthlyCredits: 12.5, purchasedCredits: "150.255" }, windowLimits: { fiveHour: { cap: 10, used: 2.5, resetAt: now + 3600000 }, weekly: { cap: 40, used: 30, resetAt: at(now, 9000) } } } }, { matches: "/billing/subscriptions", data: { success: true, data: { planId: "individual-pro", status: "active", currentPeriodEnd: at(now, 9000) } } }] },
      { name: "free", replies: [{ matches: "/billing/credits", data: { credits: { monthlyCredits: 5 } } }, { matches: "/billing/subscriptions", data: { success: true, data: null } }] },
    ],
  },
};
