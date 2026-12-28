// Invented answers in each provider's documented shape. No real accounts or keys.
export default {
  linkup: { settings: { LINKUP_API_KEY: "k-test" }, cases: [{ replies: [{ matches: "/v1/credits/balance", data: { balance: 1234.567 } }] }] },
  atlascloud: {
    settings: { ATLASCLOUD_API_KEY: "k-test" },
    cases: [{ replies: [{ matches: "/v1/balance", data: { object: "balance", scope: "account", available: { value: "-42.505", currency: "usd" } } }] }],
  },
  exa: {
    settings: { EXA_SERVICE_KEY: "k-test", EXA_API_KEY_ID: "key/1 (a)" },
    probes: { EXA_API_KEY_ID: [".", "..", " x "] },
    cases: [{ replies: [{ matches: "/usage", data: { total_cost_usd: 12.345, period: { start: "2026-12-01T00:00:00Z", end: "2026-12-28T14:30:15.000Z" } } }] }],
  },
  abliteration: {
    settings: { ABLITERATION_API_KEY: "k-test" },
    cases: [{ replies: [{ matches: "/v1/credits", data: { data: { total_credits: 50, total_usage: 12.25 } } }] }],
  },
};
