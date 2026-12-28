// Native providers of Alibaba, ByteDance, MiniMax and StepFun, checked against CodexBar's Swift code. Everything here is invented.
import { createHash, createHmac, randomUUID } from "node:crypto";
import { noAgent } from "../native.mjs";
const at = (now, minutes) => now + minutes * 60000;
const env = (s, ...names) => names.filter((n) => s[n] !== undefined).map((name) => ({ name, value: s[name] }));
/** Form bodies as sorted fields without the random trace ID; addresses without the part after #. */
export function forms(s) {
  noAgent(s);
  for (const r of s.seen ?? []) {
    r.url = r.url.replace(/#.*/, "");
    if (!/^[\w-]+=/.test(r.body)) continue;
    const fields = [...new URLSearchParams(r.body)].map(([k, v]) => { try { const j = JSON.parse(v); if (j.Data?.cornerstoneParam) delete j.Data.cornerstoneParam.feTraceId; return [k, j]; } catch { return [k, v]; } });
    r.body = JSON.stringify(sorted(Object.fromEntries(fields)));
  }
}
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);

const aliCookies = "login_aliyunid_ticket=t; login_aliyunid_pk=1; login_aliyunid_csrf=c1; cna=guest; sec_token=from-cookie";
const aliPage = { matches: "/?tab=", body: '<script>window.X={SEC_TOKEN: "from-page"}</script>' };
const aliInfo = { matches: "/tool/user/info.json", data: { code: "200", data: { secToken: "from-info" } } };
const aliQuota = (now, more) => ({ per5HourUsedQuota: 52, per5HourTotalQuota: "1000", per5HourQuotaNextRefreshTime: at(now, 90), perWeekUsedQuota: 800, perWeekTotalQuota: 5000, perWeekQuotaNextRefreshTime: Math.floor(at(now, 5000) / 1000), perBillMonthUsedQuota: 1200, perBillMonthTotalQuota: 20000, perBillMonthQuotaNextRefreshTime: "2027-01-20 10:00", ...more });
const aliPlan = (now) => ({ data: { codingPlanInstanceInfos: [{ planName: "Coding Plan Lite", status: "EXPIRED", codingPlanQuotaInfo: aliQuota(now, { per5HourUsedQuota: 1 }) }, { planName: "Alibaba Coding Plan Pro", status: "VALID", codingPlanQuotaInfo: aliQuota(now) }] }, status_code: 0 });

const seat = (now, id, total, left, more) => ({ SeatId: id, Status: "NORMAL", StartTime: at(now, -9000), EndTime: at(now, 90000), EquityList: [{ EquityType: "CREDITS", CycleStartTime: at(now, -900), CycleEndTime: at(now, 9000), CycleTotalValue: total, CycleSurplusValue: left }, { EquityType: "PACK" }], ...more });
const seats = (now, n, total, items) => ({ name: `bl token-plan list-seats --page-no ${n}`, program: "bl", value: JSON.stringify({ Success: true, Data: { Items: items, Total: total, PageNo: n, PageSize: 10 } }) });
/** One program that answers several command lines; the checker keeps only the last file of a name. */
const program = (t) => (t.tools?.length ? [{ name: `bin/${t.tools[0].program}`, value: `#!/bin/sh\ncase "$*" in ${t.tools.map((x) => `*"${x.name.split(" ").slice(1).join(" ")}"*) cat <<'END'\n${x.value}\nEND\n;;`).join(" ")} esac\n` }] : []);
const solo = (now) => ({ code: "200", successResponse: true, data: { DataV2: { data: { data: JSON.stringify({ per5HourPercentage: 0.125, per5HourResetTime: at(now, 100), per1WeekPercentage: "0.4", per1WeekResetTime: at(now, 5000), per1MonthPercentage: 0.61, per1MonthResetTime: at(now, 20000) }) } } } });
const soloPlan = { matches: "v2/subscription", data: { code: "200", data: { specCode: "PRO", status: "NORMAL" } } };
const soloLimits = { matches: "v2/quota-config", data: { data: { lite: { five_hour: 1 }, pro: { five_hour: 1200, weekly: "12000", monthly: 45000.5 } } } };

const DAY = 86400000;
const qwenInfo = { matches: "/info.json", data: { code: "200", data: { secToken: "t 1" } } };
const qwen = (data) => ({ code: "200", successResponse: true, data });
const qwenHuman = { matches: "action=LoadHumanInfo", data: qwen({ Data: { SellerInfoDto: { Nbid: "26" } } }) };
const qwenSeats = (now) => ({ matches: "action=GetSeat", data: qwen({ Success: true, Data: { ProductCode: "sfm_tokenplanteams_dp_intl", StartTime: now - 5 * DAY, EndTime: String(now + 25 * DAY), SubscriptionGroupList: [{ SpecType: "standard", SubscriptionAssignedNumber: 3, SubscriptionTotalNumber: 5, NextCycleFlushTime: now + 25 * DAY, EquityList: [{ EquityCode: "credit_value", TotalValue: "25000", SurplusValue: 12345.678 }] }] } }) });
const qwenNoTeam = { matches: "action=GetSeat", body: JSON.stringify(qwen({ Success: true, Data: null })) };
const qwenPage = { matches: "token-plan-individual", body: '<script>{"secToken":"from-page"}</script>' };
const qwenCookies = "login_qwencloud_ticket=t; login_aliyunid_csrf=c; cna=guest";

/** Signatures depend on the second. Each is worked out again here and replaced by the result. */
function signed(s) {
  noAgent(s);
  for (const r of s.seen ?? []) {
    const get = (n) => r.headers.find((h) => h.startsWith(`${n}: `))?.slice(n.length + 2);
    const auth = get("authorization") ?? "";
    r.headers = r.headers.filter((h) => !h.startsWith("host: "));
    if (!auth.startsWith("HMAC")) continue;
    const [, id, scope, names, sent] = auth.match(/Credential=([^/]+)\/(\S+), SignedHeaders=(\S+), Signature=(\S+)/) ?? [];
    const hash = (x) => createHash("sha256").update(x).digest("hex");
    const date = get("x-date"), body = hash(r.body);
    const values = { "content-type": "application/x-www-form-urlencoded; charset=utf-8", host: new URL(r.url).host, "x-content-sha256": body, "x-date": date };
    const canonical = [r.method, "/", new URL(r.url).search.slice(1), ...names.split(";").map((n) => `${n}:${values[n]}`), "", names, body].join("\n");
    const key = [...scope.split("/"), ["HMAC-SHA256", date, scope, hash(canonical)].join("\n")].reduce((k, x) => createHmac("sha256", k).update(x).digest(), "volc-secret");
    const good = sent === key.toString("hex") && get("x-content-sha256") === body && date.startsWith(scope.split("/")[0]);
    r.headers = [...r.headers.filter((h) => !/^(authorization|x-date): /.test(h)), `authorization: ${id} ${scope.split("/").slice(1)} ${names} ${good ? "signed" : "WRONG SIGNATURE"}`].sort();
  }
}
const volc = { VOLCENGINE_ACCESS_KEY_ID: "AKLTtest", VOLCENGINE_SECRET_ACCESS_KEY: "volc-secret" };
const coding = (now) => ({ matches: "GetCodingPlanUsage", data: { Result: { Status: "Running", UpdateTimestamp: Math.floor(now / 1000), QuotaUsage: [{ Level: "session", Percent: 12.5, ResetTimestamp: Math.floor(at(now, 90) / 1000) }, { Level: "weekly", Percent: 40, ResetTimestamp: Math.floor(at(now, 5000) / 1000) }, { Level: "monthly", Percent: 120, ResetTimestamp: -1 }] } } });
const agentPlan = (now) => ({ matches: "GetAFPUsage", data: { Result: { AFPFiveHour: { Quota: 1000, Used: 250, ResetTime: at(now, 60) }, AFPDaily: { Quota: 1, Used: 1 }, AFPWeekly: { Quota: 8000, Used: 8100.5, ResetTime: at(now, 600) }, AFPMonthly: { Quota: 0, Used: 0 } } } });
const noAgentPlan = { matches: "GetAFPUsage", status: 403, body: '{"ResponseMetadata":{"Error":{"Code":"AccessDenied","Message":"no plan"}}}' };
const ark = (status, headers) => ({ matches: "/chat/completions", status, body: '{"id":"x","usage":{"total_tokens":2}}', headers: Object.entries(headers).map(([k, value]) => ({ name: `x-ratelimit-${k}-requests`, value })) });
const arkcli = (value) => [{ name: "arkcli usage plan", program: "arkcli", value: JSON.stringify(value) }];

/** CodexBar keeps subscription dates apart, as seconds since 2001, and calls points a currency of their own. */
function minimaxTidy(s) {
  noAgent(s);
  const x = s.out?.snapshot;
  if (!x) return;
  for (const k of ["subscriptionExpiresAt", "subscriptionRenewsAt"]) if (x.more?.[k] !== undefined) x[k] = Math.round((x.more[k] + 978307200) * 1000);
  if (x.cost?.currency === "Points") x.cost.currency = "Credits";
  // Only the port trims spaces around these texts.
  for (const w of [x.primary, x.secondary, x.tertiary]) if (typeof w?.resetDescription === "string") w.resetDescription = w.resetDescription.trim();
  // The Swift checker prints no charts. This one must be in order and add up to the rows, which are compared; then it goes.
  for (const d of x.details ?? []) {
    if (!d.chart) continue;
    const row = (label) => Number(d.rows.find((r) => r.label === label)?.value.replaceAll(",", ""));
    const { points, title, unit } = d.chart, days = points.map((p) => p.label);
    const today = points.find((p) => p.label === new Date(minimaxToday).toLocaleDateString("sv"))?.value ?? 0;
    if (title === "Daily tokens" && unit === "tokens" && String(days) === String([...new Set(days)].sort()) && points.reduce((n, p) => n + p.value, 0) === row("30d tokens") && today === row("Today tokens")) delete d.chart;
  }
}
let minimaxToday = 0;
const soon = (now, minutes) => at(now, minutes) + 30000;
const general = (now, more) => ({ model_name: "general", start_time: soon(now, -200), end_time: soon(now, 100), remains_time: 6000000, current_interval_total_count: 0, current_interval_usage_count: 0, current_interval_status: 1, current_interval_remaining_percent: 96, weekly_start_time: soon(now, -5000), weekly_end_time: soon(now, 5080), current_weekly_status: 1, current_weekly_remaining_percent: 70, weekly_boost_permille: 1500, ...more });
const video = (now) => ({ model_name: "video", start_time: soon(now, -700), end_time: soon(now, 740), current_interval_total_count: 0, current_interval_usage_count: 0, current_interval_status: 3, current_interval_remaining_percent: 100 });
const okay = { status_code: 0, status_msg: "success" };
const json = [{ name: "Content-Type", value: "application/json" }];
const page = (body) => ({ matches: "coding-plan?cycle_type", body, headers: [{ name: "Content-Type", value: "text/html" }] });
const bill = (now) => ({ matches: "/account/amount", data: { base_resp: okay, total_cnt: 4, charge_records: [{ consume_token: 1200, consume_cash: "0.5", consume_cash_after_voucher: 0.25, created_at: Math.floor(now / 1000) - 5, method: "chat", model: "M2.5", result: "SUCCESS" }, { consume_input_token: "300", consume_output_token: 45, consume_cash: 1, ymd: new Date(now - 3 * 86400000).toISOString().slice(0, 10), method: "speech", model: "speech-hd", status: "success" }, { consume_token: 9, consume_time: new Date(now - 5 * 86400000).toISOString().slice(0, 19).replace("T", " "), model: "M2.5" }, { consume_token: 7, created_at: now - 60000, result: "FAILED" }] } });
const mini = "_token=abc; minimax_group_id_v2=123456";
const combo = { matches: "/combo/cycle_audio", data: { base_resp: { status_code: 0 }, data: { current_subscribe: { name: "TokenPlanPlus-年度会员", current_subscribe_end_time: "03/15/2027" }, packages: ["Token Plan Max"], renewal_trigger_time_ts: 1805000000000 } } };

const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
const stepToken = `${jwt({ app_id: 10300, device_id: "access-device" })}...${jwt({ app_id: "10300", device_id: "dev-1" })}`;
const stepPlan = { matches: "GetStepPlanStatus", data: { status: 1, subscription: { name: " Step Plan Plus ", plan_type: 2, status: 1 } } };
const stepRates = (now) => ({ matches: "QueryStepPlanRateLimit", data: { status: 1, code: 0, message: "", desc: "", five_hour_usage_left_rate: 1, weekly_usage_left_rate: 0.75, five_hour_usage_reset_time: String(Math.floor(at(now, 90) / 1000)), weekly_usage_reset_time: Math.floor(at(now, 5000) / 1000), plan_family: 1 } });
const stepLogin = [{ matches: "RegisterDevice", data: { accessToken: { raw: "guest" }, refreshToken: { raw: "guest-r" } } }, { matches: "SignInByPassword", data: { accessToken: { raw: jwt({ app_id: 10300, device_id: "mine" }) }, refreshToken: { raw: "renew" } } }];
const stepHome = (host) => ({ matches: `https://platform.stepfun.${host}/`, body: "<html>", headers: [{ name: "Set-Cookie", value: "INGRESSCOOKIE=in-1; Path=/; HttpOnly" }] });

export default {
  alibaba: {
    oracle: (s, t) => ({
      env: env(s, "ALIBABA_CODING_PLAN_HOST", "ALIBABA_CODING_PLAN_QUOTA_URL"),
      config: JSON.stringify({ id: "alibaba", apiKey: s.ALIBABA_CODING_PLAN_API_KEY, region: s.ALIBABA_CODING_PLAN_REGION, cookieSource: t.sessions[0] ? "manual" : "off", cookieHeader: t.sessions[0]?.header }),
    }),
    tidy: forms,
    cases: (now) => [
      { settings: { ALIBABA_CODING_PLAN_API_KEY: "k-test" }, replies: [{ matches: "/data/api.json", data: aliPlan(now) }] },
      { name: "web", settings: { SOURCE_MODE: "web" }, sessions: [{ id: "s1", header: aliCookies }], replies: [aliPage, aliInfo, { matches: "/data/api.json", data: { successResponse: true, data: { DataV2: { data: { data: JSON.stringify(aliPlan(now).data) } } } } }] },
      { name: "moved", settings: { ALIBABA_CODING_PLAN_API_KEY: "k-test" }, replies: [{ matches: "modelstudio", status: 404 }, { matches: "bailian.console", data: { data: { codingPlanInstanceInfos: [{ instanceName: "Main", planUsage: "3%", isActive: "yes" }] } } }] },
      { name: "both", settings: { ALIBABA_CODING_PLAN_API_KEY: "k-test" }, sessions: [{ id: "s1", header: "a=1" }], replies: [{ matches: "/?tab=", body: "<html>" }, { matches: "/data/api.json", data: { code: "200", data: { planName: "Pro", endTime: "2030-01-01", perFiveHourUsedQuota: 5, quota: { perWeekUsedQuota: "7", perWeekTotalQuota: 10 } } } }] },
      { name: "host", settings: { ALIBABA_CODING_PLAN_API_KEY: "k-test", ALIBABA_CODING_PLAN_HOST: "proxy.test:8443" , ALIBABA_CODING_PLAN_REGION: "cn" }, replies: [{ matches: "/data/api.json", data: { data: { codingPlanQuotaInfo: aliQuota(now, { per5HourQuotaNextRefreshTime: at(now, -400) }) } } }] },
    ],
  },
  alibabatokenplan: {
    oracle: (s, t) => ({
      env: env(s, "ALIBABA_TOKEN_PLAN_HOST", "ALIBABA_TOKEN_PLAN_QUOTA_URL"), files: program(t),
      config: JSON.stringify({ id: "alibabatokenplan", region: s.ALIBABA_TOKEN_PLAN_REGION, cookieSource: t.sessions[0] ? "manual" : "off", cookieHeader: t.sessions[0]?.header }),
    }),
    tidy: forms,
    cases: (now) => [
      { settings: { SOURCE_MODE: "web", ALIBABA_TOKEN_PLAN_REGION: "cn" }, sessions: [{ id: "s1", header: aliCookies }], replies: [aliPage, aliInfo, { matches: "/data/api.json", data: { code: "200", successResponse: true, data: { Success: true, Data: { TotalCount: 1, EquityList: [{ TotalValue: "25,000", TotalSurplusValue: 24000.255, SpecType: "pro", NearestExpireDate: at(now, 20000) }] } } } }] },
      { name: "intl", settings: { SOURCE_MODE: "web", ALIBABA_TOKEN_PLAN_REGION: "intl" }, sessions: [{ id: "s1", header: "login_aliyunid_ticket=t; sec_token=mine" }], replies: [{ matches: "?tab=plan", body: "<html>" }, { matches: "info.json", status: 500 }, { matches: "/data/api.json", data: { code: 200, data: { planName: "Team", used: 5, quota: 20, resetTime: "2027-01-20" } } }] },
      { name: "count", settings: { SOURCE_MODE: "web", ALIBABA_TOKEN_PLAN_HOST: "proxy.test:8443" }, sessions: [{ id: "s1", header: "a=1" }], replies: [{ matches: "?tab=plan", body: "<html>" }, { matches: "info.json", status: 404 }, { matches: "/data/api.json", data: { Data: { TotalCount: 0 } } }] },
      { name: "personal", settings: { SOURCE_MODE: "web", ALIBABA_TOKEN_PLAN_REGION: "cn-personal" }, sessions: [{ id: "s1", header: aliCookies }], replies: [aliPage, aliInfo, soloPlan, soloLimits, { matches: "v2/usage", data: solo(now) }] },
      { name: "personal-intl", settings: { SOURCE_MODE: "web", ALIBABA_TOKEN_PLAN_REGION: "intl-personal", ALIBABA_TOKEN_PLAN_QUOTA_URL: "https://proxy.test/q?x=1&api=old&y=2" }, sessions: [{ id: "s1", header: aliCookies }], replies: [{ matches: "?tab=plan", status: 302, headers: [{ name: "Location", value: "https://signin.aliyun.com/" }] }, aliInfo, { matches: "v2/subscription", status: 500 }, { matches: "v2/quota-config", status: 500 }, { matches: "v2/usage", data: { data: { per1MonthPercentage: 0.5 } } }] },
      { name: "hollow", settings: { SOURCE_MODE: "web", ALIBABA_TOKEN_PLAN_REGION: "cn-personal" }, sessions: [{ id: "s1", header: aliCookies }], replies: [aliPage, soloPlan, soloLimits, { matches: "v2/usage", body: '{"code":"200","success":true,"data":{}}' }] },
      { name: "cli-team", settings: { SOURCE_MODE: "cli", ALIBABA_TOKEN_PLAN_REGION: "cn" }, replies: [], tools: [seats(now, 1, 11, Array.from({ length: 10 }, (_, i) => seat(now, `s${i}`, 1000, 990.5))), seats(now, 2, 11, [seat(now, "last", 5, 1, { Status: "RELEASED" })])] },
      { name: "cli-personal", settings: { SOURCE_MODE: "cli", ALIBABA_TOKEN_PLAN_REGION: "intl-personal" }, replies: [], tools: [{ name: "bl console call", program: "bl", value: JSON.stringify({ data: { per5HourPercentage: 0.25, per5HourResetTime: at(now, 60), per1WeekPercentage: 2, per1WeekResetTime: at(now, 600), per1MonthPercentage: 0.5 } }) }] },
      { name: "cli-uneven", settings: { SOURCE_MODE: "cli", ALIBABA_TOKEN_PLAN_REGION: "intl" }, replies: [], tools: [seats(now, 1, 3, [seat(now, "a", 100, 40), seat(now, "b", 1000.5, 0, { EquityList: [{ EquityType: "CREDITS", CycleStartTime: at(now, -9), CycleEndTime: at(now, 77), CycleTotalValue: 1000.5, CycleSurplusValue: 0 }] }), seat(now, "c", 5, 9, { EndTime: at(now, -5) })])] },
      { name: "auto-cli", settings: { ALIBABA_TOKEN_PLAN_REGION: "cn" }, sessions: [{ id: "s1", header: aliCookies }], replies: [], tools: [seats(now, 1, 1, [seat(now, "a", 100, 40)])] },
      { name: "auto-web", settings: { ALIBABA_TOKEN_PLAN_REGION: "cn" }, sessions: [{ id: "s1", header: aliCookies }], replies: [aliPage, { matches: "/data/api.json", body: '{"code":"200","data":{"Data":{"TotalValue":100,"SurplusValue":40}}}' }] },
      { name: "auto", settings: { ALIBABA_TOKEN_PLAN_REGION: "cn" }, sessions: [{ id: "s1", header: aliCookies }], replies: [aliPage, { matches: "/data/api.json", data: { code: "200", data: { Data: { TotalValue: 100, SurplusValue: 40 } } } }], tools: [{ name: "bl token-plan", program: "bl", value: "not json" }] },
    ],
  },
  qwencloud: {
    oracle: (s, t) => ({
      env: env(s, "QWEN_CLOUD_HOST", "QWEN_CLOUD_QUOTA_URL"),
      config: JSON.stringify({ id: "qwencloud", cookieSource: t.sessions[0] ? "manual" : "off", cookieHeader: t.sessions[0]?.header }),
    }),
    tidy: forms,
    sessions: [{ id: "s1", header: qwenCookies }],
    cases: (now) => [
      { name: "team", replies: [qwenInfo, qwenHuman, qwenSeats(now)] },
      { name: "personal", replies: [qwenInfo, qwenHuman, qwenNoTeam, qwenPage, soloPlan, soloLimits, { matches: "v2/usage", data: solo(now) }] },
      { name: "no-details", replies: [qwenInfo, qwenHuman, qwenNoTeam, qwenPage, { matches: "v2/subscription", status: 500 }, { matches: "v2/usage", data: { data: { per1MonthPercentage: 0.5, per1MonthResetTime: at(now, 900) } } }] },
      { name: "older", settings: { QWEN_CLOUD_HOST: "qwen.test:8443" }, sessions: [{ id: "s1", header: "sec_token=mine; csrf=z" }], replies: [{ matches: "token-plan-individual", body: "<html>login.qwencloud.com secToken='no'" }, { matches: "v2/usage", data: qwen({ Data: { TotalCount: 1, TotalValue: "25,000", TotalSurplusValue: 24000, NearestExpireDate: at(now, 9000) } }) }] },
      { name: "own-url", settings: { QWEN_CLOUD_QUOTA_URL: "https://qwen.test/q" }, replies: [{ matches: "token-plan-individual", status: 404 }, { matches: "/info.json", data: { data: { csrfToken: "from-info" } } }, { matches: "qwen.test/q", data: solo(now) }] },
    ],
  },
  doubao: {
    // Half a key pair can only come from CodexBar's settings, not from its environment.
    oracle: (s) => ({
      env: env(s, "ARK_API_KEY", "VOLCENGINE_REGION", ...(s.VOLCENGINE_SECRET_ACCESS_KEY ? ["VOLCENGINE_ACCESS_KEY_ID", "VOLCENGINE_SECRET_ACCESS_KEY"] : [])),
      config: JSON.stringify({ id: "doubao", ...(s.VOLCENGINE_ACCESS_KEY_ID && !s.VOLCENGINE_SECRET_ACCESS_KEY ? { apiKey: s.VOLCENGINE_ACCESS_KEY_ID } : {}) }),
    }),
    tidy: signed,
    cases: (now) => [
      { settings: volc, replies: [coding(now), agentPlan(now)] },
      { name: "coding", settings: { ...volc, VOLCENGINE_REGION: "cn-shanghai" }, replies: [coding(now), noAgentPlan] },
      { name: "agent", settings: volc, replies: [{ matches: "GetCodingPlanUsage", data: { Result: { Status: "Reclaimed" } } }, agentPlan(now)] },
      { name: "none", settings: volc, replies: [{ matches: "GetCodingPlanUsage", data: { Result: { Status: "Reclaimed" } } }, noAgentPlan] },
      { name: "half", settings: { VOLCENGINE_ACCESS_KEY_ID: "AKLTtest" }, replies: [] },
      { name: "key", settings: { ARK_API_KEY: "ark-test" }, replies: [ark(200, { limit: "1000", remaining: "750", reset: "1h30m" })] },
      { name: "zero", settings: { ARK_API_KEY: "ark-test" }, replies: [ark(200, { limit: "1000", remaining: "0", reset: "60" })] },
      { name: "throttled", settings: { ARK_API_KEY: "ark-test", SOURCE_MODE: "api" }, replies: [ark(429, { limit: "1000", reset: "250ms" })] },
      { name: "bare", settings: { ARK_API_KEY: "ark-test" }, replies: [ark(200, {})] },
      { name: "both", settings: { ...volc, ARK_API_KEY: "ark-test" }, replies: [{ matches: "GetCodingPlanUsage", status: 403, body: '{"ResponseMetadata":{"Error":{"Code":"SignatureExpired"}}}' }, ark(200, { limit: "10", remaining: "4" })] },
      { name: "cli", settings: { SOURCE_MODE: "cli" }, replies: [], tools: arkcli({ viewer: { auth_method: " sso " }, items: [{ product: "coding-plan", subscribed: true, updated_at: Math.floor(now / 1000), periods: [{ label: "5h", percent: 3.5, reset_at: at(now, 100) }, { label: "week", percent: 20, reset_at: Math.floor(at(now, 900) / 1000) }, { label: "month", percent: 30 }] }, { product: "agent-plan", subscribed: false, error: "not subscribed" }, { product: "other", periods: [] }] }) },
      { name: "cli-teams", replies: [], tools: arkcli({ items: [{ product: "Agent-Plan-Team", periods: [{ label: "5-hour", percent: 1, reset_at: "2027-01-02T03:04:05Z" }, { label: "daily", percent: 9 }] }, { product: "coding-plan-team", periods: [{ label: "weekly", percent: 2, reset_at: 0 }] }, { product: "agent-plan", periods: [{ label: "monthly", percent: 3 }] }] }) },
      { name: "cli-signed-out", replies: [], tools: arkcli({ viewer: { auth_method: "none" }, items: [] }) },
      { name: "cli-partial", replies: [], tools: arkcli({ items: [{ product: "coding-plan", periods: [{ label: "5h", percent: 1 }] }, { product: "agent-plan", subscribed: true, periods: [], error: "timeout" }] }) },
    ],
  },
  minimax: {
    oracle: (s, t) => ({
      env: env(s, "MINIMAX_HOST", "MINIMAX_CODING_PLAN_URL", "MINIMAX_REMAINS_URL", "MINIMAX_BILLING_HISTORY_URL"),
      // CodexBar takes the session's bearer token from a pasted request.
      config: JSON.stringify({ id: "minimax", apiKey: s.MINIMAX_API_KEY, region: s.MINIMAX_REGION, cookieSource: t.sessions[0] ? "manual" : "off", cookieHeader: t.sessions[0] && (s.COOKIE_MODE !== "manual" && t.sessions[0].header.includes("HERTZ-SESSION") ? `Cookie: ${t.sessions[0].header}\nAuthorization: Bearer ${/HERTZ-SESSION=([^;]+)/.exec(t.sessions[0].header)[1]}` : t.sessions[0].header) }),
    }),
    tidy: (s, now) => { minimaxToday = now; minimaxTidy(s); },
    // With a session read from the browser, CodexBar asks again without the bearer token when it is refused (attemptFetch in
    // MiniMaxProviderDescriptor.swift), and so does the port. The checker can only run a pasted request, which asks once.
    accept: /^session reply 4 status 40[13]$/,
    cases: (now) => [
      { settings: { MINIMAX_API_KEY: "sk-cp-test" }, replies: [{ matches: "/v1/token_plan/remains", data: { base_resp: okay, points_balance: "1250.5", model_remains: [video(now), general(now)] } }] },
      { name: "counts", settings: { MINIMAX_API_KEY: "sk-cp-test", MINIMAX_REGION: "cn" }, replies: [{ matches: "/v1/token_plan/remains", status: 404 }, { matches: "coding_plan/remains", data: { base_resp: okay, data: { current_subscribe_title: " Max ", model_remains: [{ model_name: "MiniMax-M2.5", start_time: soon(now, -200), end_time: soon(now, 100), current_interval_total_count: 1500, current_interval_usage_count: 1100, current_weekly_total_count: 9000, current_weekly_usage_count: 4000, weekly_start_time: soon(now, -5000), weekly_end_time: soon(now, 5080) }, { model_name: "speech-hd", start_time: soon(now, -700), end_time: soon(now, 740), current_interval_total_count: 11000, current_interval_usage_count: 11000 }, { model_name: "MiniMax-Hailuo-2.3-Fast", current_interval_total_count: 3, current_interval_usage_count: 1, remains_time: 7230 }] } } }] },
      { name: "moved", settings: { MINIMAX_API_KEY: "key" }, replies: [{ matches: "api.minimax.io", status: 401 }, { matches: "api.minimaxi.com/v1/token_plan", data: { base_resp: okay, model_remains: [{ current_interval_total_count: 1000, current_interval_usage_count: 250, start_time: soon(now, -200), end_time: soon(now, 100) }] } }] },
      { name: "refused", settings: { MINIMAX_API_KEY: "sk-cp-test", SOURCE_MODE: "api" }, replies: [{ matches: "minimax", data: { base_resp: { status_code: 1004, status_msg: "login fail" } } }] },
      { name: "services", settings: { MINIMAX_API_KEY: "sk-cp-test" }, replies: [{ matches: "/v1/token_plan/remains", data: { data: { services: [{ service_type: "Text Generation Pro", window_type: "5 hours", time_range: "10:00-15:00(UTC+8)", usage: 40, limit: "1500" }, { service_type: "image", window_type: "Today", time_range: "2027/01/01 00:00 - 2027/01/02 00:00", usage: 5, limit: 50, percent: 10 }, { service_type: "Lyrics_x", window_type: "Month", time_range: "-", usage: 1, limit: 3 }] } } }] },
      { name: "web", settings: { MINIMAX_API_KEY: "sk-api-payg", COOKIE_MODE: "manual" }, sessions: [{ id: "s1", header: mini }], replies: [page(`<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { x: [1, { planName: "Pro", baseResp: okay, modelRemains: [general(now)] }] } })}</script></html>`), combo, bill(now)] },
      { name: "web-text", settings: { SOURCE_MODE: "web", COOKIE_MODE: "manual" }, sessions: [{ id: "s1", header: "_token=abc" }], replies: [page("<div>Coding Plan <b>Star</b></div><p>Available usage: 1,500 prompts / 5 hours</p><p>12.5% used</p><p>Resets in 90 minutes</p>"), { matches: "remains", status: 500 }, { matches: "/account/amount", status: 404 }] },
      { name: "web-clock", settings: { SOURCE_MODE: "web", COOKIE_MODE: "manual" }, sessions: [{ id: "s1", header: "_token=abc" }], replies: [page('<i>{"packageName":"max plan"}</i> Available usage 40 prompts / 90 mins, used 3 % resets at 15:00 (UTC+8)'), { matches: "remains", data: { nothing: 1 }, headers: json }] },
      { name: "web-cn", settings: { SOURCE_MODE: "web", COOKIE_MODE: "manual", MINIMAX_REGION: "cn" }, sessions: [{ id: "s1", header: mini }], replies: [{ matches: "/console/usage", status: 302 }, { matches: "remains_percent", headers: json, data: { base_resp: okay, model_remains: [{ model_name: "general", current_interval_used_percent: "8%", current_interval_total_percent: "100%", remains_time: 3630000, current_weekly_used_percent: "0%", current_weekly_total_percent: "150%", current_weekly_status: 3 }] } }, { matches: "/combo/", status: 500 }, bill(now)] },
      { name: "session", settings: { SOURCE_MODE: "web" }, sessions: [{ id: "s1", header: "HERTZ-SESSION=jwt.a.b; group_id=98765" }], replies: [page("<html><body>nothing here</body></html>"), { matches: "platform.minimax.io/v1/api/openplatform/coding_plan/remains", status: 404 }, { matches: "www.minimax.io/v1/api/openplatform/coding_plan/remains", headers: json, data: { base_resp: okay, model_remains: [general(now)] } }, combo, bill(now)] },
      { name: "pasted", settings: { SOURCE_MODE: "web", COOKIE_MODE: "manual" }, sessions: [{ id: "s1", header: "curl 'https://platform.minimax.io' -H 'Authorization: Bearer jwt.a.b' -H 'Cookie: HERTZ-SESSION=jwt.a.b; group_id=98765'" }], replies: [page("<html><body>nothing here</body></html>"), { matches: "platform.minimax.io/v1/api/openplatform/coding_plan/remains", headers: json, data: { base_resp: okay, model_remains: [general(now)] } }, combo, bill(now)] },
      { name: "signed-out", settings: { SOURCE_MODE: "web", COOKIE_MODE: "manual" }, sessions: [{ id: "s1", header: "_token=abc" }], replies: [page("<html><h1>Sign in</h1></html>")] },
      { name: "own-urls", settings: { SOURCE_MODE: "web", COOKIE_MODE: "manual", MINIMAX_HOST: "proxy.test:8443", MINIMAX_BILLING_HISTORY_URL: "https://bill.test/x?a=1&page=9" }, sessions: [{ id: "s1", header: mini }], replies: [{ matches: "coding-plan?cycle", status: 405 }, { matches: "proxy.test:8443/v1/api/openplatform/coding_plan/remains", headers: json, data: { model_remains: [general(now)] } }, combo, { ...bill(now), matches: "bill.test" }] },
      { name: "fallback", settings: { MINIMAX_API_KEY: "sk-cp-test", COOKIE_MODE: "manual" }, sessions: [{ id: "s1", header: "_token=abc" }], replies: [{ matches: "https://api.", status: 403 }, { ...page(""), body: JSON.stringify({ base_resp: okay, model_remains: [general(now)] }), headers: json }, bill(now)] },
    ],
  },
  stepfun: {
    // CodexBar keeps its sign-in for the next refresh. A session of its own keeps one case from answering for another.
    oracle: (s) => ({ env: env(s, "STEPFUN_TOKEN", "STEPFUN_USERNAME", "STEPFUN_PASSWORD"), config: JSON.stringify({ id: "stepfun", stepfunRegion: s.STEPFUN_REGION ?? "cn", [`stepfunSession-${s.STEPFUN_REGION ?? "cn"}`]: randomUUID() }) }),
    // The port never renews a token: a pasted one belongs to the browser, and for its own it signs in again.
    tidy: (s) => { noAgent(s); s.seen = (s.seen ?? []).filter((r) => !r.url.endsWith("/RefreshToken")); },
    cases: (now) => [
      { settings: { STEPFUN_TOKEN: stepToken }, replies: [stepRates(now), stepPlan] },
      { name: "cookie", settings: { STEPFUN_TOKEN: "a=1; Oasis-Token=plain-token; Oasis-Webid=x", STEPFUN_REGION: "intl" }, replies: [{ matches: "QueryStepPlanRateLimit", data: { status: 1, subscription_credit_left_rate: "0.4", subscription_credit_reset_time: Math.floor(at(now, 9000) / 1000) } }, { matches: "GetStepPlanStatus", status: 500 }] },
      { name: "credits", settings: { STEPFUN_TOKEN: "plain" }, replies: [{ matches: "QueryStepPlanRateLimit", data: { status: 1, five_hour_usage_left_rate: 0, weekly_usage_left_rate: 0, five_hour_usage_reset_time: "0", weekly_usage_reset_time: "0", plan_family: 2, plan_credit_rate_limit: { subscription_credit_left_rate: 0.9, subscription_credit_reset_time: String(Math.floor(at(now, 9000) / 1000)), topup_credit_left_rate: 1, credit_buckets: [{ credit_total: "1000", credit_residual: 400, expire_at: "1" }, { credit_total: 500, credit_residual: "500", next_reset_at: 2 }] } } }, stepPlan] },
      { name: "wrong-region", settings: { STEPFUN_TOKEN: stepToken, STEPFUN_REGION: "intl" }, replies: [] },
      { name: "refused", settings: { STEPFUN_TOKEN: "plain" }, replies: [{ matches: "QueryStepPlanRateLimit", data: { status: 0, code: 16, message: " ", desc: "token expired" } }] },
      { name: "login", settings: { STEPFUN_USERNAME: "ada", STEPFUN_PASSWORD: "p\"w" }, replies: [...stepLogin, stepRates(now), stepPlan, stepHome("com")] },
      { name: "again", settings: { STEPFUN_TOKEN: "old", STEPFUN_USERNAME: "ada", STEPFUN_PASSWORD: "pw" }, replies: [{ matches: "RefreshToken", status: 401 }, { matches: "QueryStepPlanRateLimit", status: 401 }, ...stepLogin, stepHome("com")] },
    ],
  },
};
