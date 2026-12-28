// Ollama's settings page, checked against CodexBar's Swift code. Pages follow upstream's tests; names and numbers are invented.
import { noAgent } from "../native.mjs";
const sessions = [{ id: "s1", header: "__Secure-session=abc; theme=dark" }];
const time = (t) => `<div class="local-time" data-time="${t}">Resets soon</div>`;
const legacy = (first) => `<div><h2 class="text-xl"><span>Cloud Usage</span> <span class="text-xs">free</span></h2><h2 id="header-email"> user@example.com </h2>
  <div><span>${first} usage</span><span>0.1% Used</span>${time("2026-12-28T20:00:00Z")}</div><div><span>Weekly usage</span><span>0.7% used</span>${time("2027-01-02T00:00:00Z")}</div></div>`;
const monthly = (text, more = "") => `<h2><span>Included usage</span>\n<span\n class="x"\n >pro</span\n></h2><h2 id="header-email">nobody</h2>
  <div><span class="text-sm">Monthly usage</span><span class="text-sm"\n>${text}</span\n></div>${more}${time("2027-01-10T15:14:29Z")}`;
const wallet = `<section><script>var a = "<h2>Usage credits</h2><span>$9</span>";</script><div><h2>Usage credits<span>max</span></h2><div class="a"><span>$1,218.25</span></div><p>Refills to $30 in 3 weeks.</p></div>
  <div><span>Monthly credits used</span>&nbsp;<span>$4.50</span></div></section><section><span>Monthly credits used</span><span>$99.00</span></section>`;
const signIn = `<h1>Sign in to Ollama</h1><form action='/auth/signin'><input type="email"/></form>`;
const page = (body, more) => ({ matches: "/settings", body, ...more });
const balance = { matches: "/api/balance", data: { purchased: { balance_usd: "12.5" }, included: { session: { remaining_percent: 40, resets_at: "2026-12-28T20:00:00Z" } } } };
const usage = { matches: "/api/usage", status: 404 };

export default {
  ollama: {
    settings: { OPTIONAL_USAGE: "true" },
    sessions,
    oracle: (s, t) => ({
      mode: s.SOURCE_MODE ?? "auto", config: JSON.stringify({ id: "ollama", cookieSource: "manual", cookieHeader: t.sessions?.[0]?.header ?? "" }),
      env: s.OLLAMA_API_KEY ? [{ name: "OLLAMA_API_KEY", value: s.OLLAMA_API_KEY }] : [],
    }),
    tidy: (s) => { noAgent(s); (s.seen ?? []).sort((a, b) => (a.url < b.url ? -1 : 1)); },
    // The Swift checker always has optional usage switched on, so it cannot show what happens without it.
    accept: / no OPTIONAL_USAGE$/,
    cases: () => [
      { name: "legacy", replies: [page(legacy("Session"))] },
      { name: "hourly", replies: [page(legacy("Hourly"))] },
      { name: "monthly", replies: [page(monthly("$7.50 of $60 used", '<div style="width: 80%"></div>'))] },
      { name: "thousands", replies: [page(monthly("$1,250 of $5,000 used"))] },
      { name: "bad money", replies: [page(monthly("$1,25 of $5,000 used", '<div style="width: 17%;"></div>'))] },
      { name: "no limit", replies: [page(monthly("$0 of $0 used", '<div style="width: 25%; "></div>'))] },
      { name: "nothing", replies: [page(monthly("$0 of $0 used"))] },
      { name: "wallet", replies: [page(wallet)] },
      { name: "wallet and month", replies: [page(wallet + monthly("$7.50 of $60 used"))] },
      { name: "wallet without balance", replies: [page(wallet.replace("<span>$1,218.25</span>", ""))] },
      { name: "wallet without dot", replies: [page(wallet.replace("weeks.</p>", "weeks</p>"))] },
      { name: "wallet refill only", replies: [page("<section><h3>Usage credits</h3><p>Refills to $30 in 3 weeks.</p></section>")] },
      { name: "signed out", replies: [page(signIn)] },
      { name: "gone", replies: [page("", { status: 401 })] },
      { name: "broken", replies: [page("", { status: 500 })] },
      { name: "key", settings: { SOURCE_MODE: "api", OLLAMA_API_KEY: "k-test" }, replies: [balance, usage] },
      { name: "fall back", settings: { OLLAMA_API_KEY: "k-test" }, replies: [page(signIn), balance, usage] },
      { name: "web first", settings: { OLLAMA_API_KEY: "k-test" }, replies: [page(legacy("Session")), balance] },
    ],
  },
};
