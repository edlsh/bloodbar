// DeepSeek, checked against CodexBar's Swift code. Everything here is invented.
import { createHash } from "node:crypto";
import { noAgent } from "../native.mjs";
// CodexBar only uses a browser session with the API key it was chosen for.
const scope = (key) => (key ? `v1:${createHash("sha256").update(`com.steipete.codexbar.deepseek-profile-scope.v1\0environment\0${key}`).digest("hex")}` : "browser:v1");
const day = (t) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 10); };
const balance = (more) => ({ matches: "api.deepseek.com/user/balance", data: { is_available: true, balance_infos: [{ currency: "CNY", total_balance: "110.00", granted_balance: "10.00", topped_up_balance: "100.00" }], ...more } });
const biz = (biz_data) => ({ code: 0, msg: "", data: { biz_code: 0, biz_msg: "", biz_data } });

export default {
  deepseek: {
    settings: { DEEPSEEK_API_KEY: "sk-test" },
    oracle: (s) => ({
      mode: s.SOURCE_MODE ?? "auto", config: '{"id":"deepseek"}',
      env: [{ name: "DEEPSEEK_API_KEY", value: s.DEEPSEEK_API_KEY ?? "" }, { name: "DEEPSEEK_PLATFORM_TOKEN", value: s.DEEPSEEK_PLATFORM_TOKEN ?? "" }, { name: "CODEXBAR_DEEPSEEK_PROFILE_SCOPE", value: scope(s.DEEPSEEK_API_KEY) }],
    }),
    tidy(s) {
      noAgent(s);
      s.seen = (s.seen ?? []).sort((a, b) => (a.url < b.url ? -1 : 1));
      // Swift stops the second of two parallel requests when the first fails, sometimes before it is sent.
      if (s.seen.some((r) => /usage\/(amount|cost)/.test(r.url))) s.seen = s.seen.filter((r) => !r.url.includes("by_api_key"));
      // A stopped request can also show up late, in the next case.
      s.seen = s.seen.filter((r, i, all) => all.findIndex((x) => x.url === r.url) === i);
      // The checker prints no charts.
      for (const d of s.out?.snapshot?.details ?? []) delete d.chart;
    },
    // Without a key or a session, CodexBar shows an empty card with a hint. The port fails and says how to sign in.
    // Swift also refuses an answer whose unused `msg` is not text; the port still reads the usage in it.
    accept: /^(key|blocked|empty) no DEEPSEEK_API_KEY$|^web no DEEPSEEK_PLATFORM_TOKEN$| (msg|data\.biz_msg) = /,
    cases: (now) => {
      const at = (days) => Math.floor(now / 1000) - days * 86400;
      const month = new Date(now).toISOString().slice(0, 8);
      const amount = { matches: "/usage/by_api_key/amount", data: biz({ series: [
        { api_key: { name: "Laptop", tracking_id: "k1" }, model: "deepseek-chat", buckets: [{ time: at(0), usage: { PROMPT_CACHE_HIT_TOKEN: "1200", PROMPT_CACHE_MISS_TOKEN: 300, RESPONSE_TOKEN: "50", REQUEST: "4", OTHER: 9 } }, { time: at(3), usage: { RESPONSE_TOKEN: "7000", REQUEST: 2 } }, { time: at(40), usage: { RESPONSE_TOKEN: "9" } }] },
        { api_key: "k2", model: "deepseek-reasoner", buckets: [{ time: at(3), usage: { response_token: "1234567", REQUEST: 11 } }] },
      ], function_series: [{ api_key: { name: "Laptop" }, buckets: [{ time: at(0), usage: { FUNCTION_CALL: "3" } }] }] }) };
      const cost = { matches: "/usage/by_api_key/cost", data: biz({ data: [
        { currency: "USD", series: [{ api_key: "k1", model: "deepseek-chat", buckets: [{ time: at(0), cost: "0" }] }] },
        { currency: "CNY", series: [{ api_key: "k1", model: "deepseek-chat", buckets: [{ time: at(0), cost: "0.12345" }, { time: at(3), cost: 1.5 }] }, { api_key: { name: "CI" }, model: "deepseek-reasoner", buckets: [{ time: at(3), cost: "2.25" }] }] },
      ] }) };
      const items = (n, m) => [{ type: "PROMPT_CACHE_HIT_TOKEN", amount: n }, { type: "RESPONSE_TOKEN", amount: m }, { type: "REQUEST", amount: "5" }];
      const monthAmount = { matches: "/usage/amount", data: biz({ total: [{ model: "deepseek-chat", usage: items("100", "20") }, { model: "deepseek-reasoner", usage: items("90", "30") }], days: [{ date: `${month}01`, data: [{ model: "deepseek-chat", usage: items("60", "10") }] }, { date: day(now), data: [{ model: "deepseek-chat", usage: items("40", "10") }, { model: "deepseek-reasoner", usage: items("90", "30") }] }, { date: "2020-01-01", data: [{ model: "deepseek-chat", usage: items("1", "1") }] }] }) };
      const monthCost = { matches: "/usage/cost", data: biz([{ currency: "USD", total: [{ model: "deepseek-chat", usage: items("0.10", "0.02") }], days: [{ date: `${month}01`, data: [{ model: "deepseek-chat", usage: items("0.06", "0.01") }] }, { date: day(now), data: [{ model: "deepseek-chat", usage: items("0.04", "0.01") }] }] }]) };
      const summary = { matches: "/users/get_user_summary", data: biz({ normal_wallets: [{ balance: "12.5", currency: "USD" }, { balance: 3, currency: "CNY" }], bonus_wallets: [{ balance: 1.25, currency: "USD" }] }) };
      return [
        { name: "key", replies: [balance({ balance_infos: [{ currency: "USD", total_balance: "0.00", granted_balance: "0", topped_up_balance: "0" }, { currency: "CNY", total_balance: "110.005", granted_balance: "10.00", topped_up_balance: "100.00" }] })] },
        { name: "blocked", replies: [balance({ is_available: false })] },
        { name: "empty", replies: [balance({ balance_infos: [] })] },
        { name: "usage", settings: { DEEPSEEK_PLATFORM_TOKEN: "tok-platform-0123456789" }, replies: [balance(), amount, cost] },
        { name: "month", settings: { DEEPSEEK_PLATFORM_TOKEN: "tok-platform-0123456789" }, replies: [balance(), { matches: "/usage/by_api_key/", status: 404, body: "" }, monthAmount, monthCost] },
        { name: "web", settings: { DEEPSEEK_API_KEY: undefined, SOURCE_MODE: "web", DEEPSEEK_PLATFORM_TOKEN: "tok-platform-0123456789" }, replies: [summary, amount, cost] },
      ];
    },
  },
};
