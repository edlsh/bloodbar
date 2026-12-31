import { test } from "node:test";
import assert from "node:assert/strict";
import { addMonths, currency, nextDailyReset } from "../plugins/calc.mjs";
import { safeSvg } from "../plugins/svg.mjs";

const at = (text) => Date.parse(text);
const iso = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");

// Expected moments are from Apple's calendar, which CodexBar uses for the same functions.
test("a daily reset keeps its local hour when the clocks change", () => {
  for (const [zone, now, hour, expected] of [
    ["UTC", "2026-03-08T09:00:00Z", 9, "2026-03-09T09:00:00Z"],
    ["America/New_York", "2026-03-08T06:00:00Z", 9, "2026-03-08T13:00:00Z"],
    ["America/New_York", "2026-11-01T22:00:00Z", 9, "2026-11-02T14:00:00Z"],
    // The hour is skipped, then it occurs twice.
    ["America/New_York", "2026-03-08T06:00:00Z", 2, "2026-03-08T07:00:00Z"],
    ["America/New_York", "2026-11-01T04:30:00Z", 1, "2026-11-01T05:00:00Z"],
    ["America/New_York", "2026-11-01T05:30:00Z", 1, "2026-11-02T06:00:00Z"],
    ["Australia/Lord_Howe", "2026-10-03T14:30:00Z", 2, "2026-10-03T15:30:00Z"],
    // Midnight is skipped, and a whole day is.
    ["America/Sao_Paulo", "2018-11-04T02:30:00Z", 0, "2018-11-04T03:00:00Z"],
    ["Pacific/Apia", "2011-12-30T09:30:00Z", 0, "2011-12-30T10:00:00Z"],
  ]) assert.equal(iso(nextDailyReset(at(now), zone, hour)), expected, `${zone} ${now} ${hour}`);
  for (const [zone, hour] of [["UTC", -1], ["UTC", 24], ["UTC", 1.5], ["UTC", NaN], ["", 9], ["Not/A_Real_Zone", 9]])
    assert.throws(() => nextDailyReset(at("2026-03-08T06:00:00Z"), zone, hour));
});

test("months end on their last day and keep the local time", () => {
  for (const [zone, from, months, expected] of [
    ["UTC", "2026-01-31T12:00:00Z", 1, "2026-02-28T12:00:00Z"],
    ["UTC", "2028-01-31T12:00:00Z", 1, "2028-02-29T12:00:00Z"],
    ["UTC", "2026-01-15T12:00:00Z", -1, "2025-12-15T12:00:00Z"],
    ["America/New_York", "2026-02-15T14:00:00Z", 1, "2026-03-15T13:00:00Z"],
    // An hour that occurs twice: the second one when counting backwards.
    ["Australia/Sydney", "2010-12-03T15:16:12Z", -8, "2010-04-03T16:16:12Z"],
  ]) assert.equal(iso(addMonths(at(from), months, zone)), expected, `${zone} ${from} ${months}`);
  for (const [from, months, zone] of [[NaN, 1, "UTC"], [0, 1.5, "UTC"], [0, 120001, "UTC"], [0, 1, "Not/A_Real_Zone"]])
    assert.throws(() => addMonths(from, months, zone));
});

test("a plugin gets few date and money formatters, and each is made once", async (t) => {
  const made = { DateTimeFormat: 0, NumberFormat: 0 };
  for (const name of Object.keys(made)) {
    const real = Intl[name];
    t.mock.method(Intl, name, function (...given) { made[name]++; return new real(...given); });
  }
  // A copy of its own, because the other tests share what theirs keeps.
  const own = await import("../plugins/calc.mjs?few");
  const tries = (count, one) => Array.from({ length: count }, (_, i) => { try { one(i); return true; } catch { return false; } }).filter(Boolean).length;
  const spelled = (i) => [..."america/new_york"].map((c, n) => (i >> n) & 1 ? c.toUpperCase() : c).join("");
  const letters = (i) => String.fromCharCode(65 + (i % 26), 65 + (Math.floor(i / 26) % 26), 88);
  assert.equal(tries(64, (i) => own.addMonths(at("2026-01-15T12:00:00Z"), 1, spelled(i))), 32);
  assert.equal(tries(100, (i) => own.currency(i, letters(i % 64))), 64);
  assert.deepEqual(made, { DateTimeFormat: 32, NumberFormat: 32 });
});

test("money is rounded and written as in CodexBar", async (t) => {
  for (const [value, code, expected] of [
    [49.585, "USD", "$49.58"], [49.595, "USD", "$49.60"], [-0, "USD", "-$0.00"], [1e-7, "USD", "$0.00"],
    [1234.5, "CNY", "CN¥1,234.50"], [1234.5, "JPY", "¥1,234"], [49.585, "KWD", "KWD\u00a049.585"],
  ]) assert.equal(currency(value, code), expected);
  // Node.js 18 ignores roundingMode.
  const real = Intl.NumberFormat;
  t.mock.method(Intl, "NumberFormat", function (locale, { roundingMode, ...options }) { return new real(locale, options); });
  const old = await import("../plugins/calc.mjs?old");
  assert.deepEqual([49.585, 49.595, -49.585, 0.125].map((x) => old.currency(x, "USD")), ["$49.58", "$49.60", "-$49.58", "$0.12"]);
  assert.throws(() => currency(1, "dollars"));
});

// The cases are those of CodexBar's own tests.
test("an icon keeps plain shapes only", () => {
  const open = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">';
  for (const paint of ["none", "currentColor", "#fff", "#336699cc", "rgb(1, 2, 3)", "rgba(0,0,0,50%)"])
    assert.ok(safeSvg(`${open}<path d="M2 2h12v12H2z" fill="${paint}" stroke="${paint}" transform="rotate(45 8 8)"/></svg>`), paint);
  assert.equal(
    safeSvg("<?xml version='1.0'?><!-- a --><svg width='16px' height='16'><title>Any <g>words</g></title><g><circle r='4'/></g></svg>"),
    '<svg width="16px" height="16" xmlns="http://www.w3.org/2000/svg"><g><circle r="4"/></g></svg>');
  const path = (attributes) => `${open}<path d="M0 0h1v1z" ${attributes}/></svg>`;
  for (const bad of [
    '<svg width="1000000000" height="16"><path d="M0 0h1v1z"/></svg>', '<svg viewBox="0 0 1e100 16"/>', '<svg width="16" viewBox="0 0 16 1e-99"/>', "<svg/>",
    `${open}<script>alert(1)</script></svg>`, `${open}<style>path{fill:red}</style></svg>`, `${open}<foreignObject><div/></foreignObject></svg>`,
    `${open}<image href="https://example.com/x.png"/></svg>`, `${open}<use href="#a"/></svg>`, `${open}<a href="https://example.com"><path d=""/></a></svg>`,
    path('fill="url(#g)"'), path('onload="x()"'), path('fill="u\\72l(https://example.com/p.svg#x)"'), path('fill="&#117;rl(#g)"'), path('fill="red;background:url(x)"'),
    path('fill="/**/red"'), path('fill="image-set(x.png 1x)"'), path('stroke="paint(x)"'), path('fill="var(--x)"'), path('fill="red\0"'), path('style="fill:red"'),
    path('xlink:href="https://example.com/x"'), path('xmlns="https://example.com/other"'), path('fill="red" fill="blue"'),
    '<svg xmlns="https://example.com/other" viewBox="0 0 16 16"/>', '<svg viewBox="0 0 16 16" xml:base="https://example.com/"/>',
    '<!DOCTYPE svg [<!ENTITY x "y">]><svg viewBox="0 0 16 16"/>', '<?xml-stylesheet href="https://example.com/s.css"?><svg viewBox="0 0 16 16"/>',
    '<g><path d="M0 0h1v1z"/></g>', `${open}</svg>${open}</svg>`, `${open}<g></svg></g>`, `${open}<path d=""/>`, `${open}words</svg>`,
    `${open}<path d="${"M0 0h1v1z".repeat(1000)}"/></svg>`, "", null, 4,
  ]) assert.equal(safeSvg(bad), "", String(bad).slice(0, 80));
});
