#!/usr/bin/env node
// Writes src/app/wiring_data.blood and src/providers/registry.blood from tools/wiring/*.json, and src/app/check_names.blood from the source.
//   catalog.json   names, window labels and pages of all providers, printed by tools/compare/oracle/Catalog.swift
//   wiring.json    what each provider needs: settings, environment names, browser sites, sources
//   plans.json     how each ported function signs its requests
// With --all it fails while a provider of the catalog is not ported.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const load = (name) => JSON.parse(readFileSync(join(here, "wiring", name), "utf8"));
const catalog = load("catalog.json");
const wiring = load("wiring.json");
const plans = load("plans.json");
const problems = [];
const waiting = [];

const text = (s) => '"' + String(s).replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", " ").replaceAll("$", "$$$$") + '"';
const list = (a) => "[" + (a ?? []).map(text).join(", ") + "]";
const list_of = (parts) => (parts.length ? "[" + parts.join(", ") + "]" : undefined);
const functionName = (id) => id.replaceAll("-", "_");
const make = (type, parts) => type + " { " + Object.entries(parts).filter(([, v]) => v !== undefined && v !== "" && v !== false && v !== "[]").map(([k, v]) => k + ": " + v).join(", ") + " }";
const some = (s) => (s ? text(s) : undefined);
// How the name of a server ends where the source has it without "https://".
const HOST_ENDS = /\.(ai|app|cn|co|com|dev|io|net|org)$/;
const RULES = { https: "https", "https-or-loopback-http": "loopback", "https-or-private-http": "private", fixed: "fixed" };

// The app works these out from another program's files, a pasted capture, or a second setting; nobody types them.
const computed = (id, f) => (f.from === "file" && !f.env?.length) || id + "." + f.name === "lumo.UID";
// Functions that use only the first browser session. CodexBar runs them again with the next profile.
const single = new Set(["hyper", "replicate", "t3chat", "typesafe", "commandcode", "zed", "qwencloud", "notion", "alibaba", "alibabatokenplan"]);
// One header holds the cookies of all domains.
const joined = new Set(["factory", "mistral", "notion"]);
// What "when" and "then" of the routes in wiring.json mean.
const routeRules = {
  sakana: { needs: "SAKANA_COOKIE" },
  mimo: { needs: "MIMO_API_KEY" },
  groq: { needs: "GROQ_API_KEY", next: true },
  "vercel-budget": { needs: "VERCEL_ACCESS_TOKEN" },
  "qwencloud-team": { next: true },
};
// Settings that only BloodBar has.
const extra = {
  helmcode: [{ name: "PASTED_SITE", label: "Site of the pasted header", choices: [{ value: "cloud-api.helmcode.com" }, { value: "cloud-api.nan.builders" }], default: "cloud-api.helmcode.com" }],
};

function field(id, f) {
  const settable = !["mode", "home", "constant", "app_version", "chrome_version", "optional_usage"].includes(f.from) && !computed(id, f);
  if (settable && !f.label && f.from !== "file") problems.push(id + ": " + f.name + " needs a label");
  if (f.allow && !RULES[f.allow]) problems.push(id + ": " + f.name + " has an unknown address rule");
  // Otherwise a variable could send a saved key to any server. The Kimi host only says that the CLI's sign-in is for elsewhere.
  if (settable && !f.secret && f.env?.length && !f.allow && /(URL|HOST|ENDPOINT)$/.test(f.name) && f.name !== "KIMI_CODE_OAUTH_HOST") problems.push(id + ": " + f.name + " needs an address rule");
  const choices = f.values ? [f.values.on, f.values.off] : (f.choices ?? []).map((c) => c.value);
  if (id === "zoommate" && f.name === "HOST") choices.push("ai.zoom.us", "zoommate.zoom.us");
  if (f.allow === "fixed" && !choices.length) problems.push(id + ": " + f.name + " needs its choices");
  return make("Field", {
    name: text(f.name), label: settable ? some(f.label) : undefined, env: list(f.env), env_first: f.env_first, secret: f.secret,
    default: some(f.default), from: some(f.from), allow: some(RULES[f.allow]), bare_host: f.bare_host, choices: list(choices),
  });
}
function site(id, c) {
  return ".Some(" + make("Site", {
    pages: list(c.sites.map((s) => s.domain)), names: list(c.names), required: list(c.required), any_of: list(c.any_of),
    joined: joined.has(id) ? list(c.domains) : undefined, env: list(c.env), browsers: list(c.browsers), off: c.source === "off", single: single.has(id),
  }) + ")";
}

// The pages for a region, workspace or tenant. "if" has settings with their value, or with "@" what the last report says of the
// account; the last page that fits counts. "{NAME}" in an address stands for a setting, and the page needs it.
function link(id, d, fields, usual) {
  if (d.skip) return undefined;
  if (!d.if && !usual) problems.push(id + ": " + d.url + ' needs an "if", or a "skip" with the reason');
  const when = Object.entries(d.if ?? {});
  for (const [name, value] of when) {
    if (name === "@organization" || name === "@loginMethod") continue;
    const f = fields.find((x) => x.name === name);
    if (!f?.choices?.some((c) => c.value === value)) problems.push(id + ": " + name + " cannot be " + value);
  }
  for (const [, name] of d.url.matchAll(/\{(\w+)\}/g)) if (!fields.some((f) => f.name === name)) problems.push(id + ": " + name + " is not a setting");
  return make("Link", { url: text(d.url), when: "[" + when.map(([k, v]) => "(" + text(k) + ", " + text(v) + ")").join(", ") + "]" });
}

const arms = [];
for (const c of catalog) {
  const w = wiring[c.id];
  if (!w) {
    problems.push(c.id + ": no wiring");
    continue;
  }
  const routes = (w.routes ?? []).filter((r) => r.id in plans || (waiting.push(r.id), false));
  if (!(w.routes ? routes.length : c.id in plans)) {
    if (!w.routes) waiting.push(c.id);
    continue;
  }
  if (!w.settings) problems.push(c.id + ": ported, but its settings are missing");
  const fields = [...(w.settings ?? []), ...(extra[c.id] ?? [])];
  const cookies = w.cookies?.sites?.length ? w.cookies : undefined;
  if (cookies?.paste) fields.push({ name: "COOKIE_HEADER", label: cookies.paste, secret: true });
  const modes = w.routes ? ["auto", ...new Set(routes.flatMap((r) => r.modes).filter((m) => m !== "auto"))] : (w.modes ?? []);
  const lines = fields.map((f) => field(c.id, f));
  const rules = routes.map((r) => make("Route", {
    id: text(r.id), modes: list(r.modes.filter((m) => m !== "auto" || r.auto)), needs: some(routeRules[r.id]?.needs), next: routeRules[r.id]?.next,
  }));
  arms.push("        " + text(c.id) + " => .Some(" + make("Wiring", {
    id: text(c.id), name: text(c.name), labels: list(c.labels), dashboard: some(w.dashboard || c.dashboard),
    links: list_of((w.dashboards ?? []).map((d) => link(c.id, d, fields)).filter(Boolean)), sign_in: some(w.sign_in),
    key_pages: list_of((w.key_pages ?? []).map((d, i) => link(c.id, d, fields, i === 0))), key_label: some(w.key_label), pages: list_of(Object.entries(w.pages ?? {}).map(([name, url]) => "(" + text(name) + ", " + text(url) + ")")), charges: some(w.charges),
    fields: lines.length ? "[\n            " + lines.join("\n            ") + "\n        ]" : undefined,
    site: cookies && site(c.id, cookies), modes: modes.length > 1 ? list(modes) : undefined, routes: rules.length ? "[" + rules.join(", ") + "]" : undefined,
  }) + ")");
}
for (const id of Object.keys(wiring)) if (!catalog.some((c) => c.id === id)) problems.push(id + ": not in the catalog");

writeFileSync(
  join(here, "../src/app/wiring_data.blood"),
  "namespace bloodbar\n\n// Generated by tools/generate.mjs from tools/wiring. Do not edit. Names and labels are CodexBar's; see THIRD_PARTY.md.\n\n" +
    "pub fn provider_ids() -> Vec<str> { " + list(catalog.filter((c) => !waiting.includes(c.id) || wiring[c.id]?.routes?.some((r) => r.id in plans)).map((c) => c.id)) + " }\n" +
    "/// A provider without its added accounts; see accounts.blood.\npub fn base_wiring(id: str) -> Option<Wiring> {\n    match id {\n" + arms.join("\n") + "\n        _ => .None\n    }\n}\n",
);

const path = join(here, "../src/providers/registry.blood");
let registry = readFileSync(path, "utf8");
const between = (from, to, body) => {
  const a = registry.indexOf(from) + from.length;
  const b = registry.indexOf(to, a);
  if (a < from.length || b < 0) throw new Error("registry.blood lost its marker " + from);
  registry = registry.slice(0, a) + body + registry.slice(b);
};
const looks = load("looks.json");
writeFileSync(join(here, "../src/app/looks_data.blood"), "namespace bloodbar\n\n// Generated by tools/generate.mjs from tools/wiring/looks.json. Do not edit. Colours and icon names are CodexBar's; see THIRD_PARTY.md.\n\n" +
  "pub fn look(id: str) -> Look {\n    match kind_of(id) {\n" + Object.entries(looks).map(([id, l]) => "        " + text(id) + " => Look { color: " + l.color + ", icon: " + text(l.icon) + (l.label ? ", label: true" : "") + (l.short ? ", short: " + text(l.short) : "") + (l.status || l.link ? ", status: " + text(l.status || l.link) : "") + " }\n").join("") + "        _ => Look { color: 0x888888, icon: \"\" }\n    }\n}\n");
// The page with the licences. A paragraph of the file is one text; a link becomes its words, with the address if it works from anywhere.
const licences = readFileSync(join(here, "../THIRD_PARTY.md"), "utf8").trim().split(/\n\s*\n/)
  .map((p) => p.replaceAll(/\[([^\]]+)\]\(([^)]+)\)/g, (_, words, to) => (to.startsWith("https://") ? words + " (" + to + ")" : words)).replaceAll(/`([^`]+)`/g, "“$1”"));
writeFileSync(join(here, "../src/app/licences_data.blood"), "namespace bloodbar\n\n// Generated by tools/generate.mjs from THIRD_PARTY.md. Do not edit.\n\n" +
  "pub fn licence_texts() -> Vec<str> {\n    [\n" + licences.map((p) => "        " + text(p) + "\n").join("") + "    ]\n}\n");
const ids = Object.keys(plans).sort();
between("-> Option<Plan> {\n    match id {\n", "        _ => .None", ids.map((id) => "        " + text(id) + " => .Some(" + ("Plan { " + plans[id] + " }").replace("{  }", "{}") + ")\n").join(""));
between("let s = match id {\n", "        _ => fail missing", ids.map((id) => "        " + text(id) + " => " + functionName(id) + "(ctx)?\n").join(""));
writeFileSync(path, registry);

// The record of a check can show only these names, so that nothing private gets into it. Any other one shows as "another".
const PROGRAMS = ["codex", "claude", "agy", "grok", "aws", "gcloud", "kiro-cli", "coderabbit", "bl", "arkcli", "auggie", "amp", "hermes", "cswap", "tcr", "cline", "higgsfield", "lumo", "hf", "gemini", "opencode", "Kimi", "Devin"];
const FOLDERS = ["~/.local/bin", "~/.bun/bin", "/opt/homebrew/bin", "/usr/local/bin", "~/.cargo/bin", "~/.npm-global/bin", "~/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin", "~/.grok/bin", "~/.claude/local", "~/.claude/bin", "/Applications", "~/Applications", "your own folder", "a folder from your PATH"];
const src = (name) => readFileSync(join(here, "../src", name), "utf8");
const asking = readdirSync(join(here, "../src/providers")).filter((n) => n.endsWith(".blood") && !n.endsWith("_tests.blood")).map((n) => "providers/" + n);
const servers = [...asking, "app/wiring_data.blood", "app/sign_ins.blood", "app/report.blood", "app/links.blood"].flatMap((n) =>
  [...src(n).matchAll(/(?:https:\/\/|")([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.[a-z]{2,})(?=[/"?:$])/g)].filter((m) => m[0].startsWith("https") || HOST_ENDS.test(m[1])).map((m) => m[1]));
const browsers = [...src("app/cookies.blood").matchAll(/(?:cookie_chromium\(|CookieBrowser \{ name: )"([^"]+)"/g)].map((m) => m[1]);
if (!servers.length || !browsers.length) throw new Error("the source no longer names its servers or browsers in the way that this looks for");
const names = [...new Set(["another", ...ids, ...browsers, ...PROGRAMS, ...FOLDERS, ...servers.sort()])];
const rows = [""];
for (const n of names) {
  if (rows.at(-1).length + n.length > 128) rows.push("");
  rows.push(rows.pop() + " " + text(n) + ",");
}
writeFileSync(join(here, "../src/app/check_names.blood"), "namespace bloodbar\n\n// Generated by tools/generate.mjs from the source of the providers. Do not edit.\n// The only names that the record of a check can show: ways to the figures, browsers, programs, folders and servers.\n\n" +
  "pub const LISTED_NAMES: [str; " + names.length + "] = [\n" + rows.map((r) => "   " + r).join("\n") + "\n]\n");

if (process.argv.includes("--all") && waiting.length) problems.push("not ported: " + waiting.join(", "));
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(arms.length + " providers, " + ids.length + " ported functions" + (waiting.length ? "; still to come: " + waiting.join(", ") : ""));
