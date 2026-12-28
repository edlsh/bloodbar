// Kilo, checked against CodexBar's Swift code. Everything here is invented.
import { noAgent } from "../native.mjs";
const batch = (a, b, c) => [{ matches: "/api/trpc/", data: [a, b, c].map((json) => ({ result: { data: { json } } })) }];
const plain = (a, b, c) => [{ matches: "/api/trpc/", data: [a, b, c].map((data) => ({ result: { data } })) }];
const file = (value) => [{ name: "/home/.local/share/kilo/auth.json", value: JSON.stringify(value) }];
const signedIn = file({ kilo: { type: "oauth", access: "cli-token" } });
const blocks = { creditBlocks: [{ id: "a", balance_mUsd: 12000000, amount_mUsd: 19000000 }, { id: "b", balance_mUsd: 500000, amount_mUsd: 1500000 }], totalBalance_mUsd: 12500000, autoTopUpEnabled: true };
const pass = { subscription: { tier: "tier_49", currentPeriodUsageUsd: 12.345, currentPeriodBaseCreditsUsd: 49, currentPeriodBonusCreditsUsd: 24.5, nextBillingAt: "2026-12-30T00:00:00Z" } };
const none = { autoTopUpEnabled: false, creditBlocks: [], totalBalance_mUsd: 0 };
export default {
  kilo: {
    // The app always supplies the home folder.
    accept: / no HOME$/,
    settings: { HOME: "/home", KILO_API_KEY: "k-test" },
    oracle: (s, t) => ({
      config: '{"id":"kilo"}', env: [{ name: "HOME", value: "$HOME/home" }, ...(s.KILO_API_KEY ? [{ name: "KILO_API_KEY", value: s.KILO_API_KEY }] : [])],
      files: (t.files ?? []).map((f) => ({ ...f, name: f.name.slice(1) })),
    }),
    tidy: (s) => {
      noAgent(s);
      // Swift writes the three empty inputs in any order.
      for (const r of s.seen ?? []) { const u = new URL(r.url); u.searchParams.set("input", JSON.stringify(Object.entries(JSON.parse(u.searchParams.get("input"))).sort())); r.url = u.href; }
    },
    cases: [
      { replies: batch(blocks, pass, { enabled: true, amountCents: 5000, paymentMethod: null }) },
      { name: "cli", settings: { KILO_API_KEY: undefined }, files: signedIn, replies: plain(blocks, { subscription: null }, { status: "Active", paymentMethod: " stripe " }) },
      { name: "cli only", settings: { SOURCE_MODE: "cli" }, files: file({ kilo: { access: "'quoted'" } }), replies: plain(none, pass, null) },
      { name: "cli broken", settings: { KILO_API_KEY: undefined }, files: file({ kilo: {} }), replies: plain(none, pass, null) },
      { name: "cli not there", settings: { KILO_API_KEY: undefined }, replies: plain(none, pass, null) },
      { name: "api only", settings: { SOURCE_MODE: "api" }, files: signedIn, replies: batch(none, { subscription: { tier: "tier_199" } }, { isEnabled: false, method: "card" }) },
      { name: "refused then cli", files: signedIn, replies: [{ matches: "/api/trpc/", status: 401, data: {} }] },
      { name: "old blocks", replies: batch({ blocks: [{ usedCredits: 3.25, totalCredits: "20" }, { remainingCredits: 16.75 }] }, { planName: "Kilo Pass Max", amount_mUsd: 28500000, used_mUsd: 3500000, bonus_mUsd: 9500000, nextRenewalAt: 1798700000 }, { active: "yes", cardBrand: "visa" }) },
      { name: "cents", replies: batch({ creditsUsed: 5, creditsRemaining: 7 }, { state: { name: "Pass A", totalCents: 4900, remainingCents: 1200, resetsAt: "1798700000000" } }, { enabled: 1, topUpAmount: 12.5 }) },
      { name: "plain pass", replies: batch({ nested: { limit: 80, spent: 20 } }, { plan: { name: "Growth" }, used: 5, left: 10 }, {}) },
      { name: "named", replies: batch({ total: 0 }, { name: "Kilo Pass Lite", usage: 1, value: 0 }, { status: "none" }) },
      { name: "state text", replies: batch({ remaining: 5 }, { state: "active", expiresAt: "2026-12-30T00:00:00Z" }, null) },
      { name: "flat pass", replies: batch(null, { tier: "custom", currentPeriodUsageUsd: "3", renewsAt: 1798700000 }, null) },
      { name: "one entry", replies: [{ matches: "/api/trpc/", data: { result: { data: { json: blocks } } } }] },
      { name: "numbered", replies: [{ matches: "/api/trpc/", data: { 0: { result: { json: blocks } }, 1: { result: { data: { json: pass } } }, 7: {} } }] },
      ...["UNAUTHORIZED", "NOT_FOUND", "INTERNAL"].flatMap((code) => [0, 1, 2].map((at) => ({ name: `error ${code} ${at}`, files: signedIn, replies: [{ matches: "/api/trpc/", data: [0, 1, 2].map((i) => (i === at ? { error: { json: { message: "No", data: { code } } } } : { result: { data: { json: [blocks, pass, { enabled: true }][i] } } })) }] }))),
      { name: "error text", replies: [{ matches: "/api/trpc/", data: [{ error: { message: "Forbidden", code: 3 } }] }] },
    ],
  },
};
