// The words of the Omarchy panel, with invented figures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

const F = createRequire(import.meta.url)("./Figures.js");
const quota = (label, used, more = {}) => ({ label, used, percent: 100 - used, figure: `${100 - used}% left`, reset: "3h", warn: false, forecast: "", ...more });
const row = (name, quotas, more = {}) => ({ id: name.toLowerCase(), name, icon: name.toLowerCase(), summary: "–", note: "", at: 1, quotas, ...more });
const answer = (providers, more = {}) => ({ version: 1, busy: false, failed: false, text: "", spending: null, providers, ...more });
const some = answer([row("Codex", [quota("Session", 24), quota("Weekly", 95, { warn: true })]), row("Exa", [], { summary: "$7.00" }), row("Droid", [quota("Standard", 35)])]);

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

test("the manifest names files that exist and its own namespace", () => {
  const m = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));
  assert.equal(m.schemaVersion, 1);
  assert.match(m.id, /^edlsh\./);
  assert.ok(existsSync(new URL(`./${m.entryPoints.barWidget}`, import.meta.url)));
  assert.ok(readFileSync(new URL("./Panel.qml", import.meta.url), "utf8").includes(`moduleName: "${m.id}"`));
});
