const now = Date.UTC(2026, 11, 28, 14, 30, 15) / 1000;
const DAY = 86400;
const today = Date.UTC(2026, 11, 28) / 1000;
const zlimit = (type, unit, number, percentage, more) => ({ type, unit, number, percentage, ...more });
const zquota = (limits, more) => ({ success: true, code: 200, msg: "ok", data: { limits, planName: " ", level: "pro", ...more } });
const zmodels = { matches: "/model-usage", data: { success: true, code: 200, data: { x_time: ["2026-12-28 10:00", "2026-12-28 11:00", "2026-12-28 12:00"], modelDataList: [{ modelName: "glm-b", tokensUsage: [0, 1234567, 5] }, { modelName: "GLM-a", tokensUsage: [0, 1234567, 5, 9] }, { tokensUsage: [0, 12300000000] }, { modelName: "none", tokensUsage: null }] } } };
const mcp = zlimit("TIME_LIMIT", 5, 1, 12, { usage: 1000, currentValue: 125, remaining: 875, nextResetTime: (now + 9 * DAY) * 1000, usageDetails: [{ modelCode: "search", usage: 20 }, { modelCode: 5 }] });

const bucket = (start, results) => ({ start_time: start, end_time: start + DAY, results });
const page = (data, more) => ({ object: "page", data, has_more: false, next_page: null, ...more });
const tokens = (model, n, more) => ({ model, input_tokens: n, input_cached_tokens: 5, output_tokens: 10, num_model_requests: 2, input_audio_tokens: 0, output_audio_tokens: 0, ...more });
const minute = Math.floor(now / 60) * 60;
const openaiReplies = [
  { matches: "bucket_width=1m", data: page([{ start_time: minute - 60, end_time: minute, results: [tokens("gpt-a", 100, { batch: true }), tokens(null, 50)] }]) },
  { matches: "page=p%202", data: page([bucket(today - DAY, [{ amount: { value: "1.5", currency: "usd" }, line_item: "Images" }])]) },
  { matches: "/organization/costs", data: page([bucket(today, [{ amount: { value: 0.255, currency: "usd" }, line_item: "gpt-a, input" }, { amount: null, line_item: null }]), bucket(today + DAY, [])], { has_more: true, next_page: " p 2 " }) },
  { matches: "/usage/completions", data: page([bucket(today - DAY, [tokens("gpt-a", 1000)]), bucket(today, [tokens("gpt-a", 2500000), tokens(" gpt-b ", 7)])]) },
];
const busy = [
  { matches: "bucket_width=1m", data: page([59, 58, 40, 12, 11, 7, 2, 0].map((ago, i) => ({ start_time: minute - ago * 60, end_time: minute - ago * 60 + 60, results: ago === 7 ? [] : [tokens("gpt-a", 1000 * (i + 1)), tokens("gpt-b", 40000 / (ago + 1), { batch: ago % 2 === 0 })] }))) },
  { matches: "/organization/costs", data: page([9, 8, 7, 6, 5, 2, 1, 0].map((ago) => bucket(today - ago * DAY, [{ amount: { value: 10 ** (ago % 4), currency: "usd" }, line_item: "gpt-a" }]))) },
  { matches: "/usage/completions", data: page([9, 7, 6, 3, 0].map((ago) => bucket(today - ago * DAY, [tokens("gpt-a", 100 ** (ago % 3 + 1))]))) },
];
// Nothing for more than ten minutes, so the last complete minute counts as none.
const quiet = [{ matches: "bucket_width=1m", data: page([[59, 9], [30, 70000], [12, 5]].map(([ago, n]) => ({ start_time: minute - ago * 60, end_time: minute - ago * 60 + 60, results: [tokens("gpt-a", n)] }))) }, ...busy.slice(1)];
const denied = [{ matches: "/organization/", status: 403 }];
const grants = { matches: "/credit_grants", data: { total_granted: 100, total_used: 25.5, total_available: 74.5, grants: { data: [{ grant_amount: 50, used_amount: 1, expires_at: now + 9 * DAY }, { expires_at: now + 3 * DAY }, { expires_at: now - DAY }] } } };

const group = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const money = (x) => Math.abs(x) >= 1e21 ? `$${x}` : `${x < 0 ? "-" : ""}$${group(Math.trunc(Math.abs(x)))}${Math.abs(x).toFixed(2).slice(-3)}`;
const compact = (x) => {
  let u = 0;
  while (x >= 999.95 && u < 4) { x /= 1000; u++; }
  return `${Math.round(x * 10) / 10}${["", "K", "M", "B", "T"][u]}`;
};
const clock = (seconds) => {
  const d = new Date(seconds * 1000);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${d.getHours() < 12 ? "AM" : "PM"}`;
};
// The minutes that CodexBar's Swift code counts as reported (reportingFrontier in OpenAILiveUsage.swift).
function reported(live) {
  const grid = Array.from({ length: 60 }, (_, i) => ({ start: live.startTime + i * 60, tokens: 0 }));
  for (const b of live.buckets) for (const m of b.models) grid[(b.startTime - live.startTime) / 60].tokens += m.inputTokens + m.outputTokens;
  const complete = grid.filter((m) => m.start + 60 <= live.fetchedAt);
  const last = complete.at(-1).start;
  const frontier = complete.findLast((m) => m.start >= last - 9 * 60 && m.tokens > 0)?.start ?? last;
  return grid.filter((m) => m.start <= frontier);
}
// CodexBar draws the history on a card of its own; the port lists the same numbers.
function openaiCard(v) {
  const card = v.card?.openAIAPIUsage;
  if (!card) return v;
  const add = (map, key, x) => {
    const old = map.get(key) ?? {};
    for (const [k, n] of Object.entries(x)) if (typeof n === "number") old[k] = (old[k] ?? 0) + n;
    map.set(key, old);
  };
  const total = new Map([["", { requests: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, totalTokens: 0 }]]);
  const models = new Map();
  const lines = new Map();
  for (const d of card.daily) {
    add(total, "", d);
    for (const m of d.models) add(models, m.name, m);
    for (const l of d.lineItems) add(lines, l.name, l);
  }
  const t = total.get("");
  const span = (label, days) => {
    if (!days.length) return [];
    const sum = (key) => days.reduce((s, d) => s + d[key], 0);
    return [{ label, value: money(sum("costUSD")), secondaryValue: `${compact(sum("totalTokens"))} tokens · ${compact(sum("requests"))} requests` }];
  };
  const since = (days) => card.daily.filter((d) => d.endTime > today - days * DAY);
  const rows = [{ label: "Requests", value: group(t.requests) }, { label: "Tokens", value: group(t.totalTokens), secondaryValue: `${compact(t.inputTokens)} in · ${compact(t.cachedInputTokens)} cached · ${compact(t.outputTokens)} out` }, ...(card.daily.length > 7 ? span("Last 7 days", since(6)) : []), ...span("Today (UTC)", since(0))];
  if (card.live) {
    const all = card.live.buckets.flatMap((b) => b.models);
    rows.push({ label: "Last 60 minutes", value: `${group(all.reduce((s, m) => s + m.inputTokens + m.outputTokens, 0))} tokens`, secondaryValue: `${group(all.reduce((s, m) => s + m.requests, 0))} requests` });
  }
  const points = card.daily.slice(-120).filter((d) => Math.abs(d.startTime) <= 8.64e12).map((d) => ({ label: new Date(d.startTime * 1000).toISOString().slice(0, 10), value: d.costUSD }));
  const by = (key) => (a, b) => b[1][key] - a[1][key] || (a[0] < b[0] ? -1 : 1);
  const top = (map, key, show) => [...map].sort(by(key)).slice(0, 8).map(show);
  const details = [{ title: "API usage", rows, chart: points.length ? { title: "Daily spend", unit: "USD", points } : undefined }];
  const minutes = card.live && reported(card.live);
  if (minutes?.some((m) => m.tokens)) {
    const peak = minutes.reduce((a, m) => (m.tokens > a.tokens ? m : a));
    const recent = minutes.slice(-5);
    details.push({
      title: "Tokens per minute",
      rows: [
        { label: "Latest", value: group(minutes.at(-1).tokens), secondaryValue: clock(minutes.at(-1).start) },
        { label: "Peak", value: group(peak.tokens), secondaryValue: clock(peak.start) },
        { label: "Average of 5 minutes", value: group(Math.round(recent.reduce((s, m) => s + m.tokens, 0) / recent.length)) },
      ],
      chart: { title: "Last hour", unit: "tokens", points: minutes.map((m) => ({ label: clock(m.start), value: m.tokens })) },
    });
  }
  const spend = top(lines, "costUSD", ([label, x]) => ({ label, value: money(x.costUSD) }));
  const used = top(models, "totalTokens", ([label, x]) => ({ label, value: `${group(x.totalTokens)} tokens`, secondaryValue: `${group(x.requests)} requests` }));
  if (spend.length) details.push({ title: "Top costs", rows: spend });
  if (used.length) details.push({ title: "Top models", rows: used });
  const tokensPerMinute = minutes && { values: minutes.map((m) => m.tokens), lastMinute: minutes.at(-1).start * 1000 };
  return { ...v, usage: { ...v.usage, details, tokensPerMinute } };
}

const amountOf = (text) => Number(text.replace(/[$,]/g, ""));
// CodexBar counts a cost that OpenAI has not told as $0, and a minute that it says nothing about as unused. The port says that it does
// not know. The sum of what is known has to be the same.
function openaiKnown(theirs, ours, test) {
  const a = theirs.snapshot, b = ours.snapshot;
  if (!a || !b) return;
  delete b.cost?.incomplete;
  // CodexBar does not say whether OpenAI told the last minute.
  if (b.tokensPerMinute) delete b.tokensPerMinute.told;
  for (const d of b.details ?? []) for (const p of d.chart?.points ?? []) delete p.incomplete;
  const partly = test.replies.some((r) => r.matches === "bucket_width=1m" && /"has_more":\s*true/.test(JSON.stringify(r.data ?? r.body ?? "").replaceAll("\\", "")));
  if (partly && a.tokensPerMinute && !b.tokensPerMinute) {
    delete a.tokensPerMinute;
    a.details = a.details.filter((d) => d.title !== "Tokens per minute");
    a.details[0].rows = a.details[0].rows.filter((r) => r.label !== "Last 60 minutes");
  }
  for (const d of b.details ?? []) for (const [i, r] of (d.rows ?? []).entries()) {
    const old = a.details?.find((x) => x.title === d.title)?.rows?.[i];
    if (!old || old.label !== r.label) continue;
    if (r.value === "cost not known yet" && old.value === "$0.00") r.value = old.value;
    // "over" is rounded down.
    else if (r.value.startsWith("over ") && Math.abs(amountOf(r.value.slice(5)) - amountOf(old.value)) < 0.0101 + 1e-12 * Math.abs(amountOf(old.value))) r.value = old.value;
    else if (d.title === "Tokens per minute" && r.label === "Latest" && r.value === "–" && old.value === "0") { r.value = old.value; r.secondaryValue = old.secondaryValue; }
  }
}

const activity = (date, model, more) => ({ date, model_permaslug: model, model, endpoint_id: "e1", provider_name: "P", prompt_tokens: 100, completion_tokens: 50, reasoning_tokens: 70, requests: 3, usage: 0.25, byok_usage_inference: 0.05, ...more });
const orKey = (more) => ({ matches: "/api/v1/key", data: { data: { limit: 50, limit_remaining: 37.5, limit_reset: "monthly", usage: 30, usage_daily: 1, usage_weekly: 5.555, usage_monthly: 12.5, is_management_key: false, ...more } } });
const orCredits = { matches: "/credits", data: { data: { total_credits: 100, total_usage: 45.5 } } };
const orActivity = [
  { matches: "/activity?date=2026-12-27", data: { data: [activity("2026-12-27", "a/x"), activity("2026-12-26 00:00:00", "b/y")] } },
  { matches: "/activity", data: { data: [activity("2026-12-26", "b/y"), activity("2026-10-01", "old"), activity("2026-12-01", null, { reasoning_tokens: null, byok_usage_inference: null, model: "m" })] } },
];

export default {
  zai: {
    settings: { Z_AI_API_KEY: "k-test" },
    cases: [
      { replies: [{ matches: "/quota/limit", data: zquota([mcp, zlimit("TOKENS_LIMIT", 6, 1, 40, { nextResetTime: (now + 3 * DAY) * 1000 }), zlimit("TOKENS_LIMIT", 3, 5, 10, { usage: 800, currentValue: 127, remaining: 673, nextResetTime: (now + 3600) * 1000 }), { type: "NEW" }]) }, zmodels] },
      { name: "credit", replies: [{ matches: "/quota/limit", data: zquota([zlimit("CREDIT_LIMIT", 1, 2, 55, { usage: 1000, currentValue: 333 }), zlimit("CREDIT_LIMIT", 3, 5, 10, { nextResetTime: (now + 6 * 3600) * 1000 })], { planName: "Max" }) }] },
      { name: "mcp", replies: [{ matches: "/quota/limit", data: zquota([mcp]) }] },
      { name: "team", settings: { Z_AI_USAGE_SCOPE: "team", Z_AI_ORGANIZATION: "o", Z_AI_PROJECT: "p", Z_AI_QUOTA_ENDPOINT: "https://z.test/q?type=1&a=b" }, replies: [{ matches: "/q?", data: zquota([]) }, zmodels] },
      { name: "china", settings: { Z_AI_REGION: "bigmodel-cn" }, replies: [{ matches: "/quota/limit", data: { success: false, code: 500, msg: "当前用户不存在coding plan" } }, { matches: "account-report", data: { success: true, data: { availableBalance: "12.345", rechargeAmount: 50, giveAmount: 5, totalSpendAmount: "42.655" } } }] },
      { name: "china plan", settings: { Z_AI_REGION: "bigmodel-cn" }, replies: [{ matches: "/quota/limit", data: zquota([zlimit("TOKENS_LIMIT", 3, 5, 10)]) }, { matches: "account-report", data: { success: true, data: { balance: -3 } } }, zmodels] },
    ],
  },
  openai: {
    settings: { OPENAI_API_KEY: "k-test" },
    adapt: openaiCard,
    reduce: openaiKnown,
    cases: [
      { settings: { OPENAI_HISTORY_DAYS: "40", OPENAI_PROJECT_ID: "proj 1" }, replies: openaiReplies },
      { name: "today", settings: { OPENAI_HISTORY_DAYS: "1", OPENAI_LIVE_MINUTES: "0" }, replies: openaiReplies },
      { name: "busy", replies: busy },
      { name: "quiet", replies: quiet },
      { name: "balance", settings: { OPENAI_ALLOW_BALANCE_FALLBACK: "1", OPENAI_ORGANIZATION_ID: "org" }, replies: [...denied, grants] },
      { name: "no fallback", replies: denied },
    ],
  },
  openrouter: {
    settings: { OPENROUTER_API_KEY: "k-test" },
    cases: [
      { settings: { OPENROUTER_MANAGEMENT_API_KEY: "m-test", OPENROUTER_HTTP_REFERER: "https://a.test" }, replies: [...orActivity, orKey(), orCredits] },
      { name: "manager", replies: [...orActivity, orKey({ limit: null, is_management_key: true }), orCredits] },
      { name: "open", settings: { OPENROUTER_API_URL: "https://proxy.test/api/v1//" }, replies: [orKey({ limit: null, limit_remaining: null, is_management_key: true, usage_monthly: null }), orCredits] },
      { name: "weekly", replies: [orKey({ limit_remaining: null, limit_reset: "weekly" }), { matches: "/credits", status: 500 }] },
      { name: "spend", replies: [orKey({ limit: 0, limit_remaining: null, usage_monthly: null, limit_reset: null })] },
    ],
  },
};
