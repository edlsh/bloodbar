// Native providers, checked against CodexBar's Swift code. Everything here is invented.
import { noAgent } from "../native.mjs";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (o) => `e30.${b64(o)}.c2ln`;
const at = (now, minutes) => new Date(now + minutes * 60000).toISOString().replace(/\.\d+Z/, "Z");

export default {
  codex: {
    settings: { SOURCE_MODE: "oauth", CODEX_HOME: "/codex" },
    oracle: (s, t) => ({ config: '{"id":"codex"}', env: [{ name: "CODEX_HOME", value: "$HOME/codex" }], files: t.files.map((f) => ({ ...f, name: f.name.slice(1) })) }),
    // Without the main limits CodexBar also drops the extra ones.
    accept: /rate_limit( = |\.\w+ = )|no CODEX_HOME/,
    // Reset credits and workspace balances arrive on cards of their own, and the port keeps the workspace's ID.
    tidy: (s) => { noAgent(s); s.seen = (s.seen ?? []).filter((r) => r.url.endsWith("/usage")); if (s.out?.snapshot?.identity?.loginMethod) s.out.snapshot.identity.loginMethod = s.out.snapshot.identity.loginMethod.toLowerCase().replace(/[^a-z0-9]/g, "") || undefined; if (s.out?.snapshot) { delete s.out.snapshot.cost; delete s.out.snapshot.details; if (s.out.snapshot.identity) delete s.out.snapshot.identity.accountID; } },
    cases: (now) => {
      const login = (more) => ({ name: "/codex/auth.json", value: JSON.stringify({ tokens: { access_token: jwt({ exp: Math.floor(now / 1000) + 86400 }), refresh_token: "r", id_token: jwt({ email: "a@example.com", "https://api.openai.com/auth": { chatgpt_plan_type: "pro" } }), account_id: "acc-1" }, last_refresh: at(now, -60), ...more }) });
      const w = (used, seconds, minutes) => ({ used_percent: used, limit_window_seconds: seconds, reset_at: Math.floor(now / 1000) + minutes * 60 });
      return [
        { files: [login()], replies: [{ matches: "/wham/usage", data: { account_id: "acc-1", plan_type: "plus", rate_limit: { primary_window: w(12, 18000, 60), secondary_window: w(45, 604800, 3000) }, credits: { has_credits: true, unlimited: false, balance: "12.5" }, additional_rate_limits: [{ limit_name: "GPT Spark", metered_feature: "spark", rate_limit: { primary_window: w(1, 18000, 9), secondary_window: w(2, 604800, 99) } }, { limit_name: "Big Model", metered_feature: "big_model", rate_limit: { primary_window: w(3, 86400, 9) } }] } }] },
        { name: "weekly", files: [login()], replies: [{ matches: "/wham/usage", data: { rate_limit: { primary_window: w(7, 604800, 3000), secondary_window: null }, credits: null } }] },
      ];
    },
  },
  factory: {
    // Blank names, dates as names, and resets in the year 31 billion.
    accept: /(name|Tier|Preference) = "( |20\S*)?"|1e\+21/,
    settings: { FACTORY_API_KEY: "fk-test" },
    oracle: (s) => ({ mode: "api", config: '{"id":"factory"}', env: [{ name: "FACTORY_API_KEY", value: s.FACTORY_API_KEY ?? "" }] }),
    // The port adds Droid Computers, an organization's own limits, the renewal date and clearer plan names.
    tidy: (s) => {
      noAgent(s);
      if (s.seen) s.seen = s.seen.filter((r) => !/v0\/computers|shared-usage-limits/.test(r.url));
      const x = s.out?.snapshot;
      if (!x) return;
      if (x.cost) delete x.cost.balance;
      delete x.details;
      delete x.subscriptionRenewsAt;
      if (x.identity) { delete x.identity.loginMethod; delete x.identity.email; }
      if (x.extraWindows) x.extraWindows = x.extraWindows.filter((w) => !["factory-computers", "factory-share"].includes(w.id));
    },
    cases: (now) => {
      const me = { matches: "/api/app/auth/me", data: { userProfile: { id: "u1" }, organization: { id: "o1", name: "Org", subscription: { factoryTier: "team", orbSubscription: { plan: { name: "Growth" }, status: "active" } } } } };
      const w = (usedPercent, secondsRemaining) => ({ usedPercent, secondsRemaining, windowEnd: null });
      return [
        { replies: [me, { matches: "/billing/limits", data: { usesTokenRateLimitsBilling: true, extraUsageBalanceCents: 1250, overagePreference: "core", limits: { standard: { fiveHour: w(12.5, 3600), weekly: w(40, 86400), monthly: w(5, 864000) }, core: { fiveHour: w(1, 60), weekly: w(0, null), monthly: w(0, null) } } } }] },
        { name: "tokens", replies: [me, { matches: "/billing/limits", status: 404 }, { matches: "/subscription/usage", data: { usage: { startDate: now - 864000000, endDate: now + 864000000, standard: { userTokens: 5000000, orgTotalTokensUsed: 9000000, totalAllowance: 20000000, usedRatio: 0.25 }, premium: { userTokens: 5, totalAllowance: 0 } } } }] },
      ];
    },
  },
};
