// The words of the Omarchy panel, with invented figures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

const F = createRequire(import.meta.url)("./Figures.js");
const quota = (label, used, more = {}) => ({ label, used, percent: 100 - used, figure: `${100 - used}% left`, reset: "3h", warn: false, forecast: "", ...more });
const row = (name, quotas, more = {}) => ({ id: name.toLowerCase(), name, icon: name.toLowerCase(), figure: quotas.length ? quotas[0].figure : "–", summary: "–", note: "", at: 1, seen: 0, old: false, kept: false, quotas, ...more });
const answer = (providers, more = {}) => ({ version: 1, busy: false, failed: false, text: "", spending: null, providers, ...more });
const some = answer([row("Codex", [quota("Session", 24), quota("Weekly", 95, { warn: true })]), row("Exa", [], { figure: "$7.00", summary: "$7.00" }), row("Droid", [quota("Standard", 35)])]);

test("only an answer of the running window counts", () => {
  assert.deepEqual(F.read(JSON.stringify(some), 0), some);
  for (const [text, code] of [["", 1], [JSON.stringify(some), 1], ["{ broken", 0], ["null", 0], ['{"version":2,"providers":[]}', 0], ['{"version":1}', 0]]) assert.equal(F.read(text, code), null);
  assert.equal(F.label(null, 2), "BloodBar —");
  assert.equal(F.state(null), "BloodBar is not running.");
});

test("the bar shows the first providers, counts the others and marks what runs low", () => {
  assert.deepEqual(F.segments(some, 2).map((x) => [x.name, x.text, x.warn]), [["Codex", "76%", true], ["Exa", "$7.00", false]]);
  assert.equal(F.label(some, 2), "Codex 76% · Exa $7.00 +1");
  assert.equal(F.label(some, 0), "Codex 76% · Exa $7.00 · Droid 65%");
  // A setting that is no number counts as the usual one.
  for (const bad of [-1, "x", undefined]) assert.equal(F.segments(some, bad).length, 2);
  assert.equal(F.label(answer([]), 2), "BloodBar");
  assert.equal(F.label({ ...some, failed: true }, 1), "! Codex 76% +2");
});

test("the panel says what the window is doing, and when a quota starts again", () => {
  assert.deepEqual([some, { ...some, busy: true }, { ...some, failed: true }, answer([])].map(F.state),
    ["", "Refreshing…", "The last check failed. These figures are older.", "Turn on a provider in Settings."]);
  assert.deepEqual([quota("a", 1), quota("a", 1, { reset: "due" }), quota("a", 1, { reset: "" })].map(F.line), ["99% left · resets in 3h", "99% left · reset due", "99% left"]);
  assert.deepEqual([{ percent: 130 }, { percent: -4 }, {}, { percent: 40 }].map(F.percent), [100, 0, 0, 40]);
});

test("old figures are a dash in the bar, and have their age and the reason in the panel", () => {
  const seen = new Date(2026, 11, 28, 9, 5).getTime();
  const old = row("Codex", [quota("Session", 95, { warn: true })], { old: true, at: seen, note: "Not reachable" });
  assert.deepEqual(F.segments(answer([old]), 2).map((x) => [x.text, x.warn]), [["–", false]]);
  assert.equal(F.label(answer([old]), 2), "Codex –");
  assert.equal(F.standing(old, seen + 7200000), "Not reachable · Figures from 09:05");
  assert.equal(F.standing({ ...old, note: "", at: seen + 60000, seen }, seen + 86400000), "Figures from Dec 28 09:05");
  assert.equal(F.standing({ ...old, old: false }, seen), "Not reachable");
  // Right after a failed check the figure stays in the bar, and the panel already says since when.
  const kept = { ...old, old: false, kept: true };
  assert.deepEqual([F.segments(answer([kept]), 2)[0].text, F.standing(kept, seen)], ["5%", "Not reachable · Figures from 09:05"]);
  // Without quotas the figure stands alone. An exclamation mark is none, when a note says why.
  assert.deepEqual([old, { ...old, quotas: [] }, row("Exa", [], { figure: "!", note: "Sign-in needed" }), row("Exa", [], { figure: "Waiting…" })].map(F.alone), ["", "5% left", "", "Waiting…"]);
});

test("the manifest names files that exist and its own namespace", () => {
  const m = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));
  assert.equal(m.schemaVersion, 1);
  assert.match(m.id, /^edlsh\./);
  assert.ok(existsSync(new URL(`./${m.entryPoints.barWidget}`, import.meta.url)));
  assert.ok(readFileSync(new URL("./Panel.qml", import.meta.url), "utf8").includes(`moduleName: "${m.id}"`));
});
