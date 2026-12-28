// Amp, checked against CodexBar's Swift code. Everything here is invented; the texts follow upstream's tests.
import { noAgent } from "../native.mjs";
const cli = (value) => [{ name: "amp usage", program: "amp", value }];
const web = [{ id: "s", header: "theme=x; session=abc" }];
const ME = "Signed in as a@example.com (team)\n";
const TEXT = {
  tier: ME + "Amp Megawatt Tier: agent usage $18.57 of $20 remaining (93%), orb usage 732.8h of 750h a1.small orb hours remaining (98%) - period 2026-12-13 to 2027-01-13, resets upon renewal in 16 days\nIndividual credits: $20 remaining (replenishes automatically) - https://ampcode.com/settings",
  "tier no dates": "**Amp Example Tier:** agent usage $250 of $1,000 remaining - resets upon renewal in 1 month",
  "tier bad dates": "Amp Example Tier: agent usage $18 of $20 remaining - period 2026-02-30 to 2026-03-30, resets upon renewal in 27 days",
  "tier back dates": "Amp Example Tier: agent usage $1,100 of $1,000 remaining, orb usage 1,600h of 1,500h a1.small orb hours remaining - period 2026-10-13 to 2026-09-13, resets upon renewal in 1,000 days",
  "tier small orb": "Amp Example Tier: agent usage $3 of $20 remaining, orb usage 0.5h of 750h a1.small orb hours remaining - resets upon renewal in 02 Days",
  "tier no orb": "Amp Example Tier: agent usage $3 of $20 remaining (15%), orb usage 0h of 0h a1.small orb hours remaining - resets upon renewal in 2 days",
  "tier zero": "Amp Megawatt Tier: agent usage $0 of $0 remaining - resets upon renewal in 27 days\nIndividual credits: $12 remaining",
  "tier and plan": "Amp Megawatt Tier: agent usage $0 of $0 remaining - resets upon renewal in 27 days\nAmp Old Subscription: 10% other usage and 20% orb usage remaining - resets upon renewal in 3 days",
  free: "\u001b[2m" + ME.trim() + "\u001b[0m\nAmp Free: $4.71/$10 remaining (replenishes +$0.42/hour) - https://ampcode.com/settings#amp-free\nIndividual credits: $25.64 remaining\nWorkspace meow: $1,010.22 remaining (set up automatic top-up) - https://ampcode.com/workspaces/meow",
  "free full": "Amp Free: 12/10 remaining\nWorkspace a: b: $3 remaining",
  percent: ME + "**Amp Free:** 61% remaining today (resets daily)\nWorkspace x: $5.33 remaining",
  "percent only": "Signed in as a@example.com\nAmp Free: 61.5 % remaining",
  plan: ME + "Amp Free: 0% remaining today (resets daily)\nAmp Gigawatt Subscription: 73% other usage and 91% orb usage remaining - resets upon renewal in 1 month - https://ampcode.com/settings\nIndividual credits: $17.23 remaining",
  "plan months": "Subscription Giga Watt: 73.5% other usage and 191% orb usage remaining - resets upon renewal in 14 months",
  "plan days": "Subscription Megawatt: 97% other usage and 100% orb usage remaining - resets upon renewal in 29 days",
  "plan one day": "Subscription Megawatt: 97% other usage and 100% orb usage remaining - resets upon renewal in 1 days",
  enterprise: ME + "Workspace Big Co: usage paid by your enterprise\nWorkspace Other: $2 remaining",
  "enterprise only": "Workspace Big Co: Usage paid by your enterprise",
  "signed out": "Please log in with amp login", odd: "Nothing useful",
};
const page = (o) => "<html><script>const a={x:1,freeTierUsage:" + o + "};</script></html>";
const PAGES = {
  page: page('{bucket:"ubi}\\"",quota:1000,hourlyReplenishment:42,windowHours:24,used:338.5}'), "page other name": '<p>"getFreeTierUsage":{ quota : 10, used: 20, hourlyReplenishment: 0 }</p>',
  "page no hours": page("{quota:0,used:0,hourlyReplenishment:5,windowHours:0}"), "page half": page("{quota:10,used:1}"), "page open": page("{quota:10,used:1,hourlyReplenishment:1").replace(/}/g, ""),
  "page signed out": "<html>Sign in to Amp</html>", "page odd": "<html></html>",
};
export default {
  amp: {
    settings: {},
    oracle: (s, t) => {
      const cookie = t.sessions[0]?.header;
      const tool = t.tools?.[0];
      return {
        config: JSON.stringify({ id: "amp", ...(cookie ? { cookieSource: "manual", cookieHeader: cookie } : {}) }),
        env: [{ name: "SHELL", value: "/usr/bin/false" }, ...(tool ? [{ name: "AMP_CLI_PATH", value: "$HOME/bin/amp" }] : []), ...(s.AMP_API_KEY ? [{ name: "AMP_API_KEY", value: s.AMP_API_KEY }] : [])],
        files: tool ? [{ name: "bin/amp", value: "#!/bin/sh\n[ \"$*\" = usage ] || exit 2\ncat <<'END'\n" + tool.value + "\nEND\n" }] : [],
      };
    },
    tidy: noAgent,
    // Each case names its source: in automatic mode CodexBar first searches the Mac for the CLI, and its clock runs ahead of ours.
    cases: [
      ...Object.entries(TEXT).map(([name, text]) => ({ name: "cli " + name, tools: cli(text), replies: [] })),
      ...Object.entries(TEXT).map(([name, displayText]) => ({ name: "api " + name, settings: { AMP_API_KEY: "'k-1'", SOURCE_MODE: "api" }, replies: [{ matches: "/api/internal", data: { ok: true, result: { displayText } } }] })),
      ...Object.entries(PAGES).map(([name, body]) => ({ name, settings: { SOURCE_MODE: "web" }, sessions: web, replies: [{ matches: "/settings", body }] })),
      { name: "all three", settings: { AMP_API_KEY: "k-1" }, tools: cli("odd"), sessions: web, replies: [{ matches: "/api/internal", data: { ok: false, error: { code: "auth-required", message: "x" } } }, { matches: "/settings", body: PAGES.page }] },
      { name: "api error", settings: { AMP_API_KEY: "k-1", SOURCE_MODE: "api" }, sessions: web, replies: [{ matches: "/api/internal", data: { ok: false, error: { code: "other", message: "Try later" } } }] },
      { name: "api refused", settings: { AMP_API_KEY: "k-1", SOURCE_MODE: "api" }, replies: [{ matches: "/api/internal", status: 401 }] },
      { name: "only web", settings: { AMP_API_KEY: "k-1", SOURCE_MODE: "web" }, tools: cli(TEXT.tier), sessions: web, replies: [{ matches: "/settings", body: PAGES.page }] },
      { name: "only cli", settings: { AMP_API_KEY: "k-1", SOURCE_MODE: "cli" }, tools: cli(""), sessions: web, replies: [] },
      { name: "nothing", replies: [] },
    ],
  },
};
