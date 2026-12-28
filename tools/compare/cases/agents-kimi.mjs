// Kimi, checked against CodexBar's Swift code. Everything here is invented.
import { noAgent } from "../native.mjs";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const token = (more) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ device_id: "d-1", ssid: "s-1", sub: "u-1", exp: 4102444800, ...more })}.c2ln`;
const iso = (now, minutes) => new Date(now + minutes * 60000).toISOString();
const membership = (r) => r.url.includes("MembershipService");
export default {
  kimi: {
    settings: { HOME: "/home", KIMI_CODE_HOME: "/kimi" },
    // The app always supplies the home folders.
    accept: / no (HOME|KIMI_CODE_HOME)$/,
    oracle: (s, t) => {
      // CodexBar reads only the chosen site's cookies from the browser.
      const cookie = t.sessions.find((x) => !x.domain || x.domain.endsWith(s.KIMI_REGION === "international" ? "kimi.ai" : "kimi.com"))?.header;
      return {
        config: JSON.stringify({ id: "kimi", ...(cookie ? { cookieSource: "manual", cookieHeader: cookie } : {}), ...(s.KIMI_REGION ? { region: s.KIMI_REGION } : {}) }),
        env: [{ name: "KIMI_CODE_HOME", value: "$HOME/kimi" }, ...["KIMI_CODE_API_KEY", "KIMI_AUTH_TOKEN", "KIMI_CODE_BASE_URL", "KIMI_CODE_OAUTH_HOST"].filter((n) => s[n]).map((name) => ({ name, value: s[name] }))],
        files: (t.files ?? []).map((f) => ({ ...f, name: f.name.slice(1) })),
      };
    },
    tidy: (s) => {
      noAgent(s);
      s.seen ??= [];
      // CodexBar asks for the extras at the same time as usage, and drops them when usage fails.
      const usage = s.seen.findLast((r) => !membership(r));
      if (!s.out?.snapshot) s.seen = s.seen.filter((r) => !membership(r));
      else if (usage?.url.includes("GetUsages")) { const own = (r) => r.headers.find((h) => h.startsWith("authorization")); s.seen = s.seen.filter((r) => !membership(r) || own(r) === own(usage)); }
      // A request that the case before left running can arrive here.
      s.seen = s.seen.filter((r, i) => !membership(r) || s.seen.findIndex((x) => x.url === r.url) === i);
      s.seen = [...s.seen.filter((r) => !membership(r)), ...s.seen.filter(membership).sort((a, b) => a.url.localeCompare(b.url))];
      // CodexBar also names this Mac and its own version, and creates a device ID when the CLI has none.
      for (const r of s.seen) r.headers = r.headers.filter((h) => !/^x-msh-(version|device-name|device-model|os-version):|^x-msh-device-id: [0-9a-f]{8}-/.test(h)).map((h) => h.replace(/^r-timezone: [A-Z].+/, "r-timezone: here"));
      // Apple puts a narrow space before AM and PM.
      for (const d of s.out?.snapshot?.details ?? []) for (const r of d.rows) {
        r.secondaryValue = r.secondaryValue?.replace("\u202f", " ");
        // The Swift checker does not print progress bars, so compare the bar with the row's own percentage.
        const shown = /^(<1|\d+)% (used|left)$/.exec(r.value);
        const bar = r.progress == null || !shown ? NaN : (shown[2] === "left" ? 1 - r.progress : r.progress) * 100;
        if (shown?.[1] === "<1" ? bar > 0 && bar < 1 : Math.abs(bar - shown?.[1]) <= 0.500001) delete r.progress;
      }
    },
    cases: (now) => {
      const web = [{ id: "s", header: `theme=dark; kimi-auth=${token()}` }];
      const saved = (more) => [{ name: "/kimi/credentials/kimi-code.json", value: JSON.stringify({ access_token: "cli-token", refresh_token: "r", expires_at: Math.floor(now / 1000) + 9000, ...more }) }, { name: "/kimi/device_id", value: "device-7\n" }];
      const limits = [{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "200", used: "139", remaining: "61", resetTime: iso(now, 100) } }];
      const usages = (detail, more) => ({ matches: "GetUsages", data: { usages: [{ scope: "FEATURE_CODING", detail, limits, ...more }] } });
      const detail = { limit: "2048", used: "214", remaining: "1834", resetTime: iso(now, 5000) };
      const code = (data) => ({ matches: "/coding/v1/usages", data });
      const pool = (used_ratio, minutes) => ({ used_ratio, reset_time: iso(now, minutes) });
      const stats = { matches: "GetSubscriptionStats", data: { subscriptionBalance: { feature: "FEATURE_OMNI", type: "SUBSCRIPTION", amountUsedRatio: 0.42, kimiCodeUsedRatio: 0.3, expireTime: iso(now, 20000) }, ratelimitCode7d: { ratio: 0.25, enabled: true, resetTime: iso(now, 6000) },
        giftBalances: [{ feature: "FEATURE_OMNI", type: "GIFT", amountUsedRatio: 0.995, expireTime: iso(now, 30000), displayName: " Welcome gift " }, { amountUsedRatio: 0.1 }, { amountUsedRatio: 0.2, expireTime: iso(now, -5) }] } };
      const plan = { matches: "GetSubscription", data: { subscription: { active: true, status: "SUBSCRIPTION_STATUS_ACTIVE", goods: { title: "Allegretto" } } } };
      const full = { usage: { limit: 100, used: 30, remaining: 70, reset_at: iso(now, 5000) }, limits, user: { membership: { level: "LEVEL_BASIC" } }, version: "GOODS_VERSION_V1" };
      const pools = { usages: { limit_5h: pool(0.5, 100), limit_7d: pool(0.123, 5000), limit_month_total: pool(0.8, 20000), limit_month_code: pool(0.796, 20000) }, usage: { limit: 100, used: 30, resetTime: iso(now, 5000) }, limits, user: { membership: { level: "LEVEL_NEW" } }, version: "V9" };
      const key = { KIMI_CODE_API_KEY: "sk-test" };
      return [
        { settings: key, sessions: web, replies: [code(full), stats, plan] },
        { name: "pools", settings: { ...key, SOURCE_MODE: "api" }, replies: [code(pools)] },
        { name: "pools no plan", settings: { ...key, KIMI_AUTH_TOKEN: token({ sub: 4 }) }, replies: [code({ ...pools, user: 3 }), stats, plan] },
        { name: "cli", files: saved(), sessions: web, replies: [code({ usage: detail, limits: [{ window: { duration: 5, timeUnit: "TIME_UNIT_HOUR" }, detail: { limit: 10, remaining: 4, reset_time: iso(now, 100) } }] }), stats, plan] },
        { name: "cli expired", files: saved({ expires_at: String(Math.floor(now / 1000) + 30) }), replies: [code(full)] },
        { name: "cli expired web", files: saved({ access_token: "" }), sessions: web, replies: [usages(detail), stats, plan] },
        { name: "cli refused web", files: saved(), sessions: web, replies: [{ matches: "/coding/v1/usages", status: 401 }, usages(detail), stats, plan] },
        { name: "key then cli", settings: key, files: saved(), replies: [{ matches: "/coding/v1/usages", status: 403 }] },
        { name: "bad request", settings: key, files: saved(), sessions: web, replies: [{ matches: "/coding/v1/usages", status: 400 }, usages(detail), stats, plan] },
        { name: "web", settings: { SOURCE_MODE: "web" }, sessions: web, replies: [usages(detail), stats, plan] },
        { name: "web abroad", settings: { SOURCE_MODE: "web", KIMI_REGION: "international" }, sessions: web, replies: [usages({ limit: 0 }, { limits: null }), { matches: "GetSubscriptionStats", status: 500 }, { matches: "GetSubscription", data: { subscription: { active: false } } }] },
        { name: "web lapsed", settings: { SOURCE_MODE: "web" }, sessions: web, replies: [{ matches: "GetUsages", data: { usages: null } }, stats, plan] },
        { name: "web odd limits", settings: { SOURCE_MODE: "web" }, sessions: web, replies: [usages({ limit: 50, used: -4, remaining: 60 }, { limits: [{ window: { duration: 1, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: 5, used: 9 } }] }), { ...stats, data: { ratelimitCode7d: { ratio: 0.1, enabled: false } } }, plan] },
        { name: "web hour", settings: { SOURCE_MODE: "web" }, sessions: web, replies: [usages({ limit: "50", used: 12.5 }, { limits: [{ window: { duration: 1, timeUnit: "TIME_UNIT_HOUR" }, detail: { limit: 5, used: 1 } }] }), stats, plan] },
        { name: "same week", settings: { SOURCE_MODE: "web" }, sessions: web, replies: [usages({ limit: 100, used: 25, resetTime: iso(now, 6003) }), stats, plan] },
        { name: "env token", settings: { KIMI_AUTH_TOKEN: "opaque-token" }, replies: [usages(detail), stats, plan] },
        { name: "env cookie", settings: { KIMI_AUTH_TOKEN: "kimi-auth: abc.def" }, replies: [usages(detail), stats, plan] },
        { name: "own address", settings: { ...key, KIMI_CODE_BASE_URL: "https://proxy.example.com/kimi/coding/" }, files: saved(), replies: [{ matches: "/kimi/coding/v1/usages", data: full }] },
        { name: "own address v1", settings: { ...key, KIMI_CODE_BASE_URL: "https://proxy.example.com/coding/v1" }, replies: [code(full)] },
        { name: "unsafe address", settings: { ...key, KIMI_CODE_BASE_URL: "http://proxy.example.com" }, replies: [code(full)] },
        { name: "other host", settings: { KIMI_CODE_OAUTH_HOST: "https://auth.example.com" }, files: saved(), replies: [code(full)] },
        { name: "other site", settings: { SOURCE_MODE: "web" }, sessions: [{ ...web[0], domain: "www.kimi.ai" }], replies: [usages(detail), stats, plan] },
        { name: "both sites", settings: { SOURCE_MODE: "web", KIMI_REGION: "international" }, sessions: [{ id: "a", header: "kimi-auth=home", domain: "kimi.com" }, { ...web[0], domain: "www.kimi.ai" }], replies: [usages(detail), stats, plan] },
        { name: "nothing", replies: [code(full)] },
      ];
    },
  },
};
