// Claude Code's sign-in with the usage address, and agy's usage report, checked against CodexBar's Swift code.
// Everything here is invented; some shapes come from CodexBar's own tests.
import { noAgent } from "../native.mjs";
const at = (now, minutes) => new Date(now + minutes * 60000).toISOString();
const TOKEN = "sk-ant-oat-TEST";
let count = 0;

export default {
  claude: {
    settings: { CLAUDE_CONFIG_DIR: "/claude", SOURCE_MODE: "oauth" },
    // CodexBar remembers a rate limit and a profile per token, so every case gets its own.
    oracle: (s, t) => {
      const own = `${TOKEN}-${++count}`;
      const env = [{ name: "CLAUDE_CONFIG_DIR", value: "$HOME/claude" }, { name: "CLAUDE_CLI_PATH", value: "$HOME/bin/claude" }];
      for (const name of ["CODEXBAR_CLAUDE_OAUTH_TOKEN", "CODEXBAR_CLAUDE_OAUTH_SCOPES"]) if (s[name] !== undefined) env.push({ name, value: s[name].replace(TOKEN, own) });
      return {
        config: '{"id":"claude"}', env,
        files: [{ name: "bin/claude", value: "#!/bin/sh\nexit 1\n" }, ...(t.files ?? []).map((f) => ({ name: f.name.slice(1), value: f.value.replace(TOKEN, own) }))],
      };
    },
    tidy: (s, now) => {
      noAgent(s, now);
      // CodexBar also asks for the account's profile, only to label its usage history. No figure comes from it.
      if (s.seen) s.seen = s.seen.filter((r) => !r.url.endsWith("/api/oauth/profile"));
      const shot = s.out?.snapshot;
      // CodexBar adds "Jan 1 at 3:24PM" to each window: the reset time again, which BloodBar writes when it shows it.
      for (const w of [shot?.primary, shot?.secondary, shot?.tertiary, ...(shot?.extraWindows ?? []).map((e) => e.window)]) if (w?.resetsAt && /^[A-Z][a-z]{2} \d+ at \d+:\d\d[AP]M$/.test(w.resetDescription ?? "")) w.resetDescription = null;
      for (const r of (shot?.details ?? []).flatMap((d) => d.rows)) {
        // Swift puts a narrow space before AM and PM. The checker does not export the plain number behind a row.
        if (r.secondaryValue) r.secondaryValue = r.secondaryValue.replaceAll("\u202f", " ");
        delete r.usageValue;
      }
      if (shot?.cost) shot.cost.currency = shot.cost.currency.toUpperCase();
      for (const r of s.seen ?? []) r.headers = r.headers.map((h) => h.replace(/(sk-ant-oat-TEST)-\d+/, "$1"));
    },
    // The app always supplies the config folder. CodexBar shows an unknown currency such as "12.5"; the port leaves that spend out.
    accept: /no CLAUDE_CONFIG_DIR$|extra_usage\.currency = "(12\.5|20\d\d-[^"]*)"/,
    cases: (now) => {
      const login = (more) => ({ claudeAiOauth: { accessToken: TOKEN, refreshToken: "sk-ant-ort-TEST", expiresAt: now + 7200000, scopes: ["user:inference", "user:profile"], subscriptionType: "max", rateLimitTier: "default_claude_max_20x", ...more } });
      const file = (o) => [{ name: "/claude/.credentials.json", value: typeof o === "string" ? o : JSON.stringify(o) }];
      const w = (utilization, minutes) => ({ utilization, resets_at: at(now, minutes) });
      const scoped = (percent, model, more) => ({ kind: "weekly_scoped", group: "weekly", percent, resets_at: at(now, 5000), scope: { model }, is_active: false, ...more });
      const usage = {
        five_hour: w(12.5, 100), seven_day: w(40, 6000), seven_day_oauth_apps: null, seven_day_opus: w(3, 6000), seven_day_sonnet: w(7, 6000), seven_day_cowork: w(1, 6000),
        limits: [scoped(22, { id: null, display_name: "Fable" }), scoped(5, { id: "all-models", display_name: "All models" }), { kind: "session", group: "session", percent: 12 }, scoped(9, { id: "claude-opus-5", display_name: "Opus 5" })],
        extra_usage: { is_enabled: true, monthly_limit: 5000, used_credits: 1234, utilization: 24.68, currency: "USD" },
      };
      const more = {
        cedar_ember: { eligible: true, grants: [{ resets_left: 1, resets_total: 1, starts_at: at(now, -100), ends_at: at(now, 4 * 1440), paused: false }, { resets_left: 2, resets_total: 3, starts_at: null, ends_at: null, paused: false }, { resets_left: 1, starts_at: at(now, 100), ends_at: null, paused: false }, { resets_left: 1, paused: true }] },
        iguana_necktie: { limit_dollars: 100, used_dollars: 25.5, remaining_dollars: 74.5, resets_at: "2027-02-01T00:00:00Z", locked_reason: null },
        seven_day_breakdown: { rows: [{ key: "chat", display_name: "Chat", percent: 30 }, { key: "code", display_name: "Claude Code", percent: 69.6 }, { key: "cowork", display_name: " ", percent: 0 }] },
      };
      const profile = { matches: "/api/oauth/profile", body: '{"account":{"uuid":"u-1"}}' };
      const answer = (data, x) => ({ matches: "/api/oauth/usage", data, ...x });
      const whole = (list) => list.map(({ data, ...r }) => (data === undefined ? r : { ...r, body: JSON.stringify(data) }));
      const fine = [profile, answer(usage)];
      const plain = whole(fine);
      const plan = (subscriptionType, rateLimitTier) => ({ name: `plan ${subscriptionType} ${rateLimitTier}`, files: file(login({ subscriptionType, rateLimitTier })), replies: plain });
      const only = (name, data) => ({ name, files: file(login()), replies: whole([profile, answer(data)]) });
      const spend = (name, extra_usage, x) => ({ name, files: file(login(x)), replies: whole([profile, answer({ extra_usage })]) });
      return [
        { files: file(login()), replies: fine },
        { name: "details", files: file(login()), replies: [profile, answer({ seven_day: usage.seven_day, ...more })] },
        plan("pro", "default_claude_ai"), plan("max", "default_claude_max_5x"), plan("team", null), plan("enterprise", "x"), plan(null, "default_claude_max_20x"), plan(null, null), plan("Claude Ultra", ""), plan("maximum", "default_raven_pro"),
        only("weekly only", { seven_day: usage.seven_day }), only("app window", { seven_day_oauth_apps: usage.seven_day }), only("opus only", { seven_day_opus: usage.seven_day }), only("scoped only", { limits: usage.limits }),
        only("routines only", { routines: w(5, 100) }), only("two routines", { seven_day: w(1, 2), seven_day_routines: null, routines: { utilization: null }, cowork: w(5, 100) }), only("nothing", {}), only("null windows", { five_hour: null, seven_day: null }),
        only("credit used up", { seven_day: usage.seven_day, iguana_necktie: { limit_dollars: 100, used_dollars: 100 } }), only("credit over", { seven_day: usage.seven_day, iguana_necktie: { ...more.iguana_necktie, resets_at: at(now, -100) } }),
        only("credit locked", { seven_day: usage.seven_day, iguana_necktie: { ...more.iguana_necktie, locked_reason: "region" } }), only("breakdown without week", { five_hour: usage.five_hour, seven_day_breakdown: more.seven_day_breakdown }),
        ...[1, 1440, 2 * 1440, 6 * 1440, 7 * 1440, 40 * 1440].map((m) => only(`reset credit in ${m}`, { seven_day: usage.seven_day, cedar_ember: { eligible: true, grants: [{ resets_left: 1, ends_at: at(now, m), paused: false }] } })),
        only("too many credits", { seven_day: usage.seven_day, cedar_ember: { eligible: true, grants: [{ resets_left: 51, paused: false }] } }),
        spend("spend", usage.extra_usage), spend("spend no cap", { is_enabled: true, monthly_limit: null, used_credits: 500 }), spend("spend zero cap", { is_enabled: true, monthly_limit: 0, used_credits: 500 }),
        spend("spend enterprise", { ...usage.extra_usage, currency: "eur" }, { subscriptionType: "enterprise" }), spend("spend off", { ...usage.extra_usage, is_enabled: false }),
        { name: "cap enterprise", files: file(login({ subscriptionType: "enterprise" })), replies: plain }, only("cap euro", { ...usage, extra_usage: { ...usage.extra_usage, currency: " eur " } }), only("cap missing", { ...usage, extra_usage: { is_enabled: true, used_credits: 5 } }),
        { name: "environment", settings: { CODEXBAR_CLAUDE_OAUTH_TOKEN: ` ${TOKEN} ` }, files: [], replies: plain },
        { name: "environment and file", settings: { CODEXBAR_CLAUDE_OAUTH_TOKEN: TOKEN }, files: file(login({ accessToken: "other" })), replies: plain },
        { name: "environment scopes", settings: { CODEXBAR_CLAUDE_OAUTH_TOKEN: TOKEN, CODEXBAR_CLAUDE_OAUTH_SCOPES: "user:inference, user:profile" }, files: [], replies: plain },
        { name: "environment wrong scopes", settings: { CODEXBAR_CLAUDE_OAUTH_TOKEN: TOKEN, CODEXBAR_CLAUDE_OAUTH_SCOPES: "user:inference" }, files: [], replies: plain },
        { name: "wrong scopes", files: file(login({ scopes: ["user:inference"] })), replies: plain }, { name: "no scopes", files: file(login({ scopes: undefined })), replies: plain },
        { name: "no token", files: file(login({ accessToken: " " })), replies: plain }, { name: "no login", files: file({ mcpOAuth: {} }), replies: plain }, { name: "no json", files: file("{"), replies: plain }, { name: "no files", files: [], replies: plain },
        { name: "expired", files: file(login({ expiresAt: now - 1000 })), replies: whole([answer(usage)]) }, { name: "no expiry", files: file(login({ expiresAt: undefined })), replies: whole([answer(usage)]) },
        { name: "old address", files: file(login()), replies: [profile, answer({ error: { type: "invalid_request_error" } }, { matches: "cedar_ember", status: 400 }), answer(usage)] },
        { name: "scope refused", files: file(login()), replies: [profile, answer({ error: { message: "requires scope user:profile" } }, { status: 403 })] },
        { name: "server", files: file(login()), replies: [profile, { matches: "/api/oauth/usage", status: 529, body: `Overloaded\n${"x".repeat(500)}` }] },
      ];
    },
  },
  antigravity: {
    settings: { SOURCE_MODE: "cli" },
    // ANTIGRAVITY_CLI_PATH keeps CodexBar away from a real agy.
    oracle: (s, t) => ({
      config: '{"id":"antigravity"}', env: [{ name: "ANTIGRAVITY_CLI_PATH", value: "$HOME/bin/agy" }],
      files: t.tools.map((x) => ({ name: "bin/agy", value: `#!/bin/sh\nif [ "$1" = --version ]; then echo 1.5.22; exit 0; fi\ncat <<'END'\n${x.value}\nEND\n` })),
    }),
    tidy: noAgent,
    cases: (now) => {
      const bucket = (bucket_id, display_name, remaining_fraction, minutes, more) => ({ bucket_id, display_name, remaining_fraction, reset_time: at(now, minutes), ...more });
      const gemini = { display_name: "Gemini Models", description: "Models within this group: Gemini 3 Pro, Gemini 3 Flash", buckets: [bucket("gemini-weekly", "Weekly Limit", 0.8, 9000), bucket("gemini-5h", "Five Hour Limit", 0.45, 120)] };
      const others = { display_name: "Premium 2 Models", description: "Models within this group: Claude Opus 5, GPT-OSS 120B", buckets: [bucket("3p-5h", "Five Hour Limit", 1, 120), bucket("3p-weekly", "Weekly Limit", 0.25, 9000)] };
      const report = (...groups) => ({ status: "SUCCESS", command: { name: "usage", data: { description: "Quota", groups } } });
      const test = (name, value) => ({ name, replies: [], tools: [{ name: "agy usage --json", program: "agy", value: typeof value === "string" ? value : JSON.stringify(value) }] });
      const one = (name, b, g) => test(name, report({ ...gemini, ...g, buckets: [b] }));
      const VALUES = [undefined, null, "", " ", "abc", "12.5", 0, -1, 0.5, 1.5, true, false, [], {}, "2027-01-01T00:00:00Z", "1798700000", "0", "1970-01-01T00:00:00Z"];
      const damage = (o, path = []) => Object.keys(path.reduce((v, k) => v[k], o)).flatMap((k) => {
        const inner = path.reduce((v, p) => v[p], o)[k];
        return VALUES.map((to) => {
          const root = structuredClone(o);
          const place = path.reduce((v, p) => v[p], root);
          if (to === undefined) delete place[k]; else place[k] = to;
          return test(`${[...path, k].join(".")} = ${JSON.stringify(to) ?? "gone"}`, root);
        }).concat(inner && typeof inner === "object" ? damage(o, [...path, k]) : []);
      });
      return [
        test("report", report(gemini, others)), test("order", report(others, { name: "Extra", buckets: [bucket("x", "Monthly", 0.5, 5)] }, gemini)),
        test("old shape", { code: 0, response: { groups: [gemini, others] } }), test("old summary", { summary: { groups: [others] } }), test("old groups", { groups: [gemini] }), test("old failure", { code: "PERMISSION_DENIED", response: { groups: [gemini] } }), test("old ok", { code: "OK", groups: [gemini] }),
        test("failed", { ...report(gemini), status: "ERROR" }), test("other command", { status: "SUCCESS", command: { name: "models", data: { groups: [gemini] } } }), test("status without command", { status: "SUCCESS", groups: [gemini] }),
        test("no groups", report()), test("no buckets", report({ ...gemini, buckets: [] })), test("unreadable", "Usage: agy [command]"), test("empty", ""), { name: "no agy", replies: [], tools: [] },
        one("oneof", { bucket_id: "gemini-5h", remaining: { case: "remainingFraction", value: 0.3 } }), one("nested", { id: "gemini-weekly", name: "W", remaining: { remaining_fraction: 0.3 } }), one("amount", { bucket_id: "gemini-5h", remaining: { case: "remainingAmount", value: 3 } }),
        one("off", bucket("gemini-5h", "5h", 0.5, 5, { disabled: true })), one("used up", bucket("gemini-5h", "5h", 0, 5)), one("over", bucket("gemini-5h", "5h", 1.7, 5)), one("under", bucket("gemini-5h", "5h", -0.2, 5)),
        one("window", bucket("a", "b", 0.5, 5, { window: "WEEKLY LIMIT" })), one("window other", bucket("gemini-5h", "Monthly cap", 0.5, 5, { window: "month" })), one("underscore", bucket("GEMINI_FIVE_HOUR", "x", 0.5, 5)),
        one("numbered", bucket("q-5h", "x", 0.5, 5), { display_name: "Gemini 3 Ultra" }), one("claude", bucket("q-5h", "x", 0.5, 5), { display_name: "Claude", description: null }), one("gpt", bucket("q-weekly", "x", 0.5, 5), { display_name: "OpenAI models", description: "" }),
        one("roster mixed", bucket("q-5h", "x", 0.5, 5), { display_name: "Premium 2", description: "Models within this group: Claude, Llama" }), one("camel", { bucketId: "gemini-5h", displayName: "x", remainingFraction: 0.4, resetTime: at(now, 5) }),
        test("special gemini", report({ ...gemini, buckets: [bucket("gemini-ultra-5h", "Ultra", 0.1, 5), bucket("gemini-5h", "5h", 0.9, 5)] })), test("equal", report(gemini, { ...others, buckets: [bucket("3p-weekly", "w", 0.5, 5), bucket("3p-5h", "5", 0.5, 9)] })),
        test("weekly used up", report({ ...gemini, buckets: [bucket("gemini-weekly", "w", 0, 900), bucket("gemini-5h", "5", 0.5, 9, { disabled: true })] })),
        ...damage(report(gemini, others)),
      ];
    },
  },
};
