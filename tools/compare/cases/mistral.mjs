// Mistral, checked against CodexBar's Swift code. Everything here is invented.
import { noAgent } from "../native.mjs";
const header = "ory_session_abc=one; csrftoken=csrf1; other=2";
const push = (text) => `<script>self.__next_f.push(${JSON.stringify([1, text])})</script>`;
// The subscription page: rows of React data, cut into pieces.
const page = (budget) => {
  const text = `1:T5,{"a":\n2:I["x"]\n7:${JSON.stringify(["$", "$L1", null, { budget }])}\n`;
  return `<html><script>self.__next_f.push([0])</script>${push(text.slice(0, 60))}${push(text.slice(60))}</html>`;
};
const money = (x, code) => { const s = new Intl.NumberFormat("en-US", { style: "currency", currency: code, roundingMode: "halfEven" }).format(x); return s; };

const DAY = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
// What CodexBar's cost card is built from (toCostUsageTokenSnapshot), worked out again from the bill in its snapshot.
function spent(bill, now) {
  const date = (x) => (x == null ? undefined : (x + 978307200) * 1000);
  const [from, to] = [date(bill.startDate), date(bill.endDate)];
  const last = Math.floor(Math.min(to ?? now, now) / DAY) * DAY, first = last - 29 * DAY;
  const tokens = (d) => d.inputTokens + d.cachedTokens + d.outputTokens;
  const real = (d) => /^\d{4}-\d\d-\d\d$/.test(d.day) && !Number.isNaN(Date.parse(d.day)) && iso(Date.parse(d.day)) === d.day;
  const good = (d) => Math.min(d.inputTokens, d.cachedTokens, d.outputTokens) >= 0;
  const all = bill.daily.reduce((n, d) => n + d.cost, 0), count = bill.daily.reduce((n, d) => n + tokens(d), 0);
  const rows = bill.daily.filter((d) => real(d) && Date.parse(d.day) >= first && Date.parse(d.day) <= last);
  let days = 0;
  if (from !== undefined && to !== undefined && from < last + DAY) days = (last - Math.max(Math.floor(from / DAY) * DAY, first)) / DAY + 1;
  else if (rows.length) days = (Date.parse(rows.at(-1).day) - Date.parse(rows[0].day)) / DAY + 1;
  const paid = days > 0 && bill.totalCost >= 0 && bill.daily.every((d) => d.cost >= 0 && d.models.every((m) => m.cost >= 0) && (real(d) || d.cost === 0))
    && Math.abs(all - bill.totalCost) <= Math.min(1e-6, Math.max(1e-9, Math.max(all, bill.totalCost) * 1e-12));
  const total = { inputTokens: bill.totalInputTokens, cachedTokens: bill.totalCachedTokens, outputTokens: bill.totalOutputTokens };
  const counted = days > 0 && good(total) && bill.daily.every((d) => good(d) && d.models.every(good) && (real(d) || tokens(d) === 0)) && tokens(total) === count;
  if (!rows.length || (!paid && !counted)) return;
  const line = (cost, n) => [paid && `${bill.currencySymbol}${cost.toFixed(4)}`, counted && `${n.toLocaleString("en-US")} tokens`].filter(Boolean).join(" · ");
  const recent = rows.at(-1);
  const month = from !== undefined && to !== undefined && new Date(from).getUTCDate() === 1 && iso(from).slice(0, 7) === iso(now).slice(0, 7) && Math.floor(to / DAY) >= Math.floor(now / DAY);
  return {
    title: "API spend", days: rows.map((d) => [d.day, Number((paid ? d.cost : tokens(d)).toFixed(9))]),
    rows: [{ label: recent.day === iso(now) ? "Today (UTC)" : recent.day, value: line(recent.cost, tokens(recent)) },
      { label: month ? "This month" : `Last ${days} days`, value: line(rows.reduce((n, d) => n + d.cost, 0), rows.reduce((n, d) => n + tokens(d), 0)) }],
  };
}

export default {
  mistral: {
    settings: {},
    sessions: [{ id: "s1", header }],
    oracle: (s, t) => ({
      mode: s.SOURCE_MODE ?? "auto",
      config: JSON.stringify({ id: "mistral", ...(t.sessions?.length ? { cookieSource: "manual", cookieHeader: t.sessions[0].header } : { cookieSource: "manual" }) }),
      env: s.MISTRAL_API_KEY ? [{ name: "MISTRAL_API_KEY", value: s.MISTRAL_API_KEY }] : [],
    }),
    // CodexBar shows the bill and the credits on cards of their own; the port has them as sections.
    tidy(s, now) {
      noAgent(s);
      const snap = s.out?.snapshot;
      if (!snap) return;
      const bill = snap.more?.mistralUsage;
      if (bill) {
        if (bill.credits) {
          const sum = Math.max(0, bill.credits.walletAmount + bill.credits.creditNotesAmount - bill.credits.ongoingUsageBalance);
          let text;
          try { text = money(sum, bill.credits.currency); } catch { text = null; }
          snap.details = [{ title: "Credits", rows: [{ label: "Balance", value: text }] }, ...(snap.details ?? [])];
        }
        const spend = spent(bill, now);
        if (spend) snap.details = [...(snap.details ?? []), spend];
      } else {
        const spend = snap.details?.find((d) => d.title === "API spend");
        if (spend) { spend.days = spend.chart.points.map((p) => [p.label, Number(p.value.toFixed(9))]); delete spend.chart; }
      }
      for (const d of snap.details ?? []) for (const r of d.rows) delete r.usageValue;
    },
    // Money in a currency code that does not exist ("12.5") is written without the code by Swift.
    // A credit balance with a blank currency is a bare number in the port; this file cannot work out what Swift prints.
    accept: /currency = "(12\.5|20\d\d-)|reply [23] currency = " ?"$/,
    cases: (now) => {
      const stamp = (days) => new Date(now - days * 86400000).toISOString();
      const entry = (days, value, more) => ({ event_type: "api_tokens", billing_metric: "mistral-small", billing_group: "input", timestamp: stamp(days), value, value_paid: value, ...more });
      const first = new Date(now); first.setUTCDate(1); first.setUTCHours(0, 0, 0, 0);
      const usage = { matches: "/api/billing/v2/usage", data: {
        completion: { models: { "mistral-small-latest::api": { input: [entry(0, 12000, { billing_display_name: "Mistral Small" }), entry(2, 5000)], output: [entry(0, 700, { billing_group: "output", value_paid: 600 })] } } },
        ocr: { models: { "mistral-ocr::x": { input: [entry(1, 20, { billing_metric: "ocr", billing_group: "pages", event_type: undefined })] } } },
        start_date: first.toISOString(), end_date: new Date(now + 3 * 86400000).toISOString(), currency: "EUR", currency_symbol: "€",
        prices: [{ event_type: "api_tokens", billing_metric: "mistral-small", billing_group: "input", price: "0.0000002" }, { event_type: "api_tokens", billing_metric: "mistral-small", billing_group: "output", price: "0.0000006" }, { billing_metric: "ocr", billing_group: "pages", price: "0.002" }],
      } };
      const credits = { matches: "/api/billing/credits", data: { wallet_amount: 20, credit_notes_amount: 5.5, ongoing_usage_balance: 1.25, currency: "EUR" } };
      const api = { usage_percentage: 2, initial_budget: 25.5, currency: "eur", reset_at: "2027-01-01T00:00:00.000Z" };
      const vibe = { usage_percentage: 12.5, initial_budget: 255, currency: "eur", reset_at: "2027-01-01T00:00:00.000Z" };
      const both = { matches: "/subscription", wrap: page, data: { api_budget: api, vibe_budget: vibe } };
      const one = { matches: "/subscription", wrap: page, data: { api_budget: api } };
      const none = { matches: "/subscription", body: "<html></html>" };
      const console_ = { matches: "console.mistral.ai", data: [{ result: { data: { json: { usage_percentage: 41.5, reset_at: "2027-01-01T00:00:00Z" } } } }] };
      return [
        { name: "all", replies: [usage, both, credits] },
        { name: "console", replies: [usage, one, console_, credits] },
        { name: "bill only", replies: [{ ...usage, data: { chat: { models: {} }, currency: "USD" } }, none, { matches: "console.mistral.ai", status: 404 }, { matches: "/credits", status: 404 }] },
        { name: "library", replies: [{ ...usage, data: { ...usage.data, libraries_api: { tokens: { models: { "lib::x": { input: [entry(1, 900)] } } } }, fine_tuning: { training: { ft: { output: [entry(1, 3)] } } } } }, both, credits] },
        { name: "partial", replies: [{ matches: "/v2/usage", status: 503 }, both, credits] },
        { name: "credits only", replies: [{ matches: "/v2/usage", body: "{}" }, none, credits] },
        { name: "login", replies: [{ matches: "/v2/usage", status: 302, headers: [{ name: "Location", value: "https://auth.mistral.ai/self-service/login/browser?return_to=x" }] }] },
        { name: "key", settings: { SOURCE_MODE: "api", MISTRAL_API_KEY: "key-test" }, sessions: [], replies: [{ matches: "api.mistral.ai/v1/billing/budget", data: { api_budget: api, vibe_budget: vibe } }] },
      ];
    },
  },
};
