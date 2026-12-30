// A test that starts a program installed on the computer uses the real sign-in of whoever runs the tests. This finds the few direct ways
// to one that it knows, line by line. It is no proof: a call through another function, or written differently, goes unnoticed. The
// protection is tools/test.sh, which not everyone uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Functions that search the usual folders and the installed apps, or start what they find there. Others can do so too.
const REAL = /\bTool\.Mac\b|\b(?:find_tool|program_folders|app_folders|run_login_tool|run_sign_tool|claude_code)\s*\(|\b(?:look_for|run_tool)\s*\(.*"\/Applications/;

/** The lines of a source file in which a test takes one of these ways. */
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

test("no test takes a known direct way to an installed program", () => {
  const files = readdirSync(source, { recursive: true }).filter((f) => f.endsWith(".blood"));
  assert.ok(files.some((f) => f.endsWith("codex_tests.blood")));
  assert.deepEqual(files.flatMap((f) => reaches(f, readFileSync(join(source, f), "utf8"))), []);
});

test("the rule finds the direct ways it knows, and allows a test's own folders", () => {
  const inTest = (line) => 'test "x" {\n    ' + line + "\n}\n";
  for (const line of ['provide { Tool.Mac(place, .Daily) } { run() }', 'find_tool(at, "codex", .No)', "run_login_tool(at, s, id)", "claude_code(at)", 'look_for(at, "codex", [], ["/Applications"], .No)', 'run_tool(at, "agy", [], ["/Applications"], .No, [], 1, 1)']) {
    assert.deepEqual(reaches("a_tests.blood", inTest(line)), ["a_tests.blood:2"]);
    assert.deepEqual(reaches("a_tests.blood", "priv fn helper() {\n    " + line + "\n}\n"), ["a_tests.blood:2"]);
    assert.deepEqual(reaches("a.blood", "pub fn f() {\n    " + line + "\n}\n" + inTest(line)), ["a.blood:5"]);
  }
  const still = "layer Tool.Still(at: Place): Tool needs { Machine } {\n    provide { Tool.Mac(at, .No) } {}\n}\n";
  assert.deepEqual(reaches("a_tests.blood", still), []);
  assert.deepEqual(reaches("a_tests.blood", still + inTest("provide { Tool.Mac(at, .No) } {}")), ["a_tests.blood:5"]);
  for (const line of ['look_for(at, "codex", ["$f/bin"], ["$f/apps"], .Daily)', "provide { Tool.Still(at) } {}", 'claude_code_in(["$f/bin"])', "// Tool.Mac(at)"]) assert.deepEqual(reaches("a_tests.blood", inTest(line)), []);
});

// BloodBar replaces email addresses before a snapshot leaves the program, but it does not recognize half of one. So a provider cuts what
// a service says with `first_safe`. These few places cut something that is no such text, or replace the addresses first.
const PLAIN = /\bfirst_chars\((?!stamp, 10\)|day, 9\)|email, 254\)|tail\[0\.\.end\], 4000\)|r\.body, 400\)\) \{ continue \}|r\.body, 65536\)\.lower\(\)\.contains\(|id, 8\)|redact_emails\(|s, 200\)\.len\(\))|groups\(r"\^\.\{/;

test("providers cut a service's words with first_safe", () => {
  for (const line of ["fail api(first_chars(r.body, 500))", 'let g = groups(r"^.{200}", s)']) assert.ok(PLAIN.test(line));
  const folder = join(source, "providers");
  const found = readdirSync(folder).flatMap((f) => readFileSync(join(folder, f), "utf8").split("\n").flatMap((line, i) => (PLAIN.test(line) ? [f + ":" + (i + 1)] : [])));
  assert.deepEqual(found, []);
});
