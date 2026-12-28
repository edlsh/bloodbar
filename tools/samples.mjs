// Invented settings, figures and history for pictures and for trying the app: node tools/samples.mjs FOLDER
// Then: BLOODBAR_HOME=FOLDER, or the programs in src/preview and src/settings_preview.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
const folder = process.argv[2];
if (!folder) throw new Error("Give a folder.");
mkdirSync(folder, { recursive: true });
const now = Date.now(), MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
let seed = 11;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const day = (i) => new Date(now - i * DAY).toLocaleDateString("sv");
const limit = (usedPercent, windowMinutes, left, resetDescription) => ({ usedPercent, windowMinutes, resetsAt: now + left, resetDescription });
const costs = (models, scale) => ({
  currency: "USD", historyDays: 30, historyLabel: "Last 30 days", windowEnd: day(0),
  entries: Array.from({ length: 30 }, (_, i) => 29 - i).flatMap((i) => models.filter(() => rnd() > 0.22).map(([model, weight]) => {
    const n = weight * scale * (0.25 + rnd()) * ([0, 6].includes(new Date(now - i * DAY).getDay()) ? 0.35 : 1);
    return { date: day(i), model, inputTokens: Math.round(n * 9e5), outputTokens: Math.round(n * 1.4e4), requests: Math.ceil(n * 4), cost: n };
  })),
});
const activity = () => Array.from({ length: 91 }, (_, i) => (rnd() > 0.24 ? rnd() * rnd() * 22 * (0.4 + i / 91) : 0));
const report = (provider, usage, more = {}) => ({ provider, at: now - 2 * MIN - rnd() * 60000, source: provider.split("@")[0], usage, ...more });

const reports = [
  report("codex", { primary: limit(24, 300, 3.1 * HOUR), secondary: limit(41, 10080, 4.4 * DAY), identity: { email: "ada@example.com", loginMethod: "Pro" } },
    { costs: costs([["gpt-6.3-astra", 6], ["gpt-6.3-sol", 2.4], ["gpt-6-luna", 0.7]], 1.2), activity: activity() }),
  report("claude", { primary: limit(62, 300, 1.7 * HOUR), secondary: limit(31, 10080, 3.8 * DAY), tertiary: limit(12, 10080, 3.8 * DAY), identity: { email: "ada@example.com", loginMethod: "Max 20x" } },
    { costs: costs([["claude-opus-5-6", 7], ["claude-sonnet-5-6", 1.8], ["claude-haiku-5-5", 0.3]], 1.1), activity: activity() }),
  report("claude@Work", { primary: limit(8, 300, 4.2 * HOUR), secondary: limit(55, 10080, 1.2 * DAY), identity: { email: "ada@work.example", loginMethod: "Team" } }),
  report("factory", {
    primary: limit(43, 300, 2.3 * HOUR), secondary: limit(16, 10080, 5.1 * DAY), tertiary: { usedPercent: 33, resetsAt: now + 11 * DAY },
    extraWindows: [{ id: "factory-computers", title: "Droid Computers", window: { usedPercent: 28, resetsAt: now + 3.4 * DAY, resetDescription: "4.2 of 15 hours of runtime" }, usageKnown: true }],
    details: [{ title: "Droid Computers", rows: [{ label: "build-box", value: "Active" }, { label: "night-shift", value: "Paused" }] }, { title: "Plan", rows: [{ label: "When a limit is used up", value: "Droid Core" }] }],
    subscriptionRenewsAt: now + 11 * DAY, identity: { email: "ada@example.com", loginMethod: "Max $200" },
  }),
  report("factory@Work", { primary: limit(91, 300, 0.6 * HOUR), secondary: limit(74, 10080, 2.2 * DAY), tertiary: { usedPercent: 52, resetsAt: now + 6 * DAY }, cost: { used: 142.1, limit: 200, currency: "USD", period: "Your spending limit" }, identity: { organization: "Example Corp", loginMethod: "Enterprise" } }),
  report("cursor", { primary: { usedPercent: 37, resetsAt: now + 9 * DAY }, cost: { used: 12.4, limit: 50, currency: "USD", period: "On-demand" }, identity: { email: "ada@example.com", loginMethod: "Ultra" } }),
  report("litellm", { cost: { used: 1284.31, limit: 0, currency: "USD", period: "Personal spend" }, costUsage: costs([["claude-opus-5-6", 21], ["gemini-4-neon", 11], ["gpt-6.3-astra", 8], ["claude-sonnet-5-6", 4], ["gemini-helium", 2], ["gemma-4-26b", 0.4]], 1), identity: { email: "ada@work.example", loginMethod: "api" } }),
  report("cloudflare", {
    cost: { used: 64.2, limit: 0, currency: "USD", period: "Credits", balance: 64.2 }, costUsage: costs([["claude-opus-5-6", 5], ["gpt-6.3-astra", 3.2], ["gemini-4-neon", 1.4], ["kimi-k3", 0.5]], 1),
    extraWindows: [{ id: "cap-1", title: "Daily team cap", window: { usedPercent: 46, windowMinutes: 1440, resetsAt: Math.ceil(now / DAY) * DAY, resetDescription: "$9.20 of $20.00" }, usageKnown: true }], identity: { loginMethod: "All gateways" },
  }),
];
// As account_mark in src/app/history.blood.
const mark = (who) => [...createHash("sha256").update(who).digest().subarray(0, 6)].map((b) => b + 100).join("");
const track = (provider, label, minutes, used, left) => {
  const span = minutes * MIN, reset = now + left, start = reset - span, points = 40;
  let level = 0;
  const steps = Array.from({ length: points }, () => rnd() + 0.2), all = steps.reduce((a, b) => a + b);
  return {
    provider, account: mark("ada@example.com"), label, minutes, reset,
    samples: steps.map((s, i) => ({ at: start + ((now - start) * (i + 1)) / points, used: (level += (s / all) * used) })),
    past: Array.from({ length: 16 }, (_, i) => ({ at: start - (15 - i) * span, used: Math.min(100, 18 + rnd() * 80) })),
  };
};
const history = [track("claude", "Session", 300, 62, 1.7 * HOUR), track("claude", "Weekly", 10080, 31, 3.8 * DAY)];
const accounts = ["claude@Work", "factory@Work"];
writeFileSync(`${folder}/config.json`, JSON.stringify({ providers: reports.map((r) => r.provider), accounts, values: { "claude@Work/SIGN_IN_FOLDER": "~/.claude-work" } }, null, 2));
writeFileSync(`${folder}/reports.json`, JSON.stringify(reports));
writeFileSync(`${folder}/history.json`, JSON.stringify(history));
