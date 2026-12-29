// No test may start a program that is installed on the computer: it would use the real sign-in of whoever runs the tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// These search the usual folders and the installed apps, or start what they find there.
const REAL = /\bTool\.Mac\b|\b(?:find_tool|find_program|program_folders|run_login_tool)\s*\(|\bfind_codex\s*\(.*"\/Applications/;

/** The lines of a source file in which a test could reach an installed program. */
export function reaches(name, text) {
  const found = [];
  const whole = name.endsWith("_tests.blood");
  let inTest = false;
  let inStill = false;
  text.split("\n").forEach((line, i) => {
    if (/^(?:priv |pub )?test "/.test(line)) inTest = true;
    if (/^(?:priv |pub )?layer Tool\.Still\(/.test(line)) inStill = true;
    if ((whole || inTest) && !inStill && REAL.test(line.replace(/^\s*\/\/.*/, ""))) found.push(name + ":" + (i + 1));
    if (line === "}") inTest = inStill = false;
  });
  return found;
}

const source = fileURLToPath(new URL("../src", import.meta.url));

test("no test can start a program that is installed on this computer", () => {
  const files = readdirSync(source, { recursive: true }).filter((f) => f.endsWith(".blood"));
  assert.ok(files.some((f) => f.endsWith("codex_tests.blood")));
  assert.deepEqual(files.flatMap((f) => reaches(f, readFileSync(join(source, f), "utf8"))), []);
});

test("the rule finds each way to an installed program, and allows a test's own folders", () => {
  const inTest = (line) => 'test "x" {\n    ' + line + "\n}\n";
  for (const line of ['provide { Tool.Mac(place) } { run() }', 'find_tool(at, "codex", .No)', "run_login_tool(at, s, id)", 'find_codex(at, [], ["/Applications"], .No)']) {
    assert.deepEqual(reaches("a_tests.blood", inTest(line)), ["a_tests.blood:2"]);
    assert.deepEqual(reaches("a_tests.blood", "priv fn helper() {\n    " + line + "\n}\n"), ["a_tests.blood:2"]);
    assert.deepEqual(reaches("a.blood", "pub fn f() {\n    " + line + "\n}\n" + inTest(line)), ["a.blood:5"]);
  }
  const still = "layer Tool.Still(at: Place): Tool needs { Machine } {\n    provide { Tool.Mac(at) } {}\n}\n";
  assert.deepEqual(reaches("a_tests.blood", still), []);
  assert.deepEqual(reaches("a_tests.blood", still + inTest("provide { Tool.Mac(at) } {}")), ["a_tests.blood:5"]);
  for (const line of ['find_codex(at, ["$f/bin"], ["$f/apps"], .Daily)', "provide { Tool.Still(at) } {}", "// Tool.Mac(at)"]) assert.deepEqual(reaches("a_tests.blood", inTest(line)), []);
});
