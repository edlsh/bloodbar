// No test and no hidden preview may reach the clipboard of whoever runs them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { reaching, sources } from "./clipboard.mjs";

const here = dirname(fileURLToPath(import.meta.url));

test("no test and no preview can reach the user's clipboard", () => {
  const files = sources(join(here, "../src"));
  assert.ok(files["app/canvas.blood"] && files["preview/main.blood"] && files["app/desk_tests.blood"]);
  assert.deepEqual(reaching(files).bad, []);
});

const APP = `namespace bloodbar
pub extern service Canvas {
    @objc_class("NSPasteboard") fn board_class() -> Obj
    @objc("generalPasteboard") fn clipboard(cls: Obj) -> Obj
}
pub fn click_at(v: Obj, x: f64) needs { Canvas } { click_with(v, x, .None) }
/// \`board\` stands in for Canvas.clipboard(...).
pub fn click_with(v: Obj, x: f64, board: Option<Obj>) needs { Canvas } {
    if x > 0.0 { copy_text(board ?? Canvas.clipboard(Canvas.board_class()), "x") }
}
pub fn copy_text(board: Obj, text: str) needs { Canvas } { let _ = Canvas.put_string(board, ns(text)) }
pub layer Hands.Mac(home: str): Hands needs { Canvas } {
    fn copy(secret: str) -> bool { copy_text(Canvas.clipboard(Canvas.board_class()), secret); true }
}
pub fn Desk.press(d: Desk) needs { Canvas } { click_at(d.v, 1.0) }
@c_fn("bloodbar_clicked")
pub fn clicked(v: Obj) {
    provide { Canvas } { click_at(v, 1.0) }
}
`;
const refused = (line, more = {}) => reaching({ "app/canvas.blood": APP, "app/a_tests.blood": `namespace bloodbar\ntest "x" {\n    ${line}\n}\n`, ...more }).bad;

test("the rule finds each way to it, and allows a clipboard of the test's own", () => {
  for (const line of ["copy_text(Canvas.clipboard(Canvas.board_class()), text)", "click_at(v, 1.0)", "click_with(v, 1.0, .None)", "click_with(v, 1.0, board)", "clicked(v)", "bloodbar.click_at(v, 1.0)",
    "provide { Hands.Mac(home) } { run() }", "d.press()", "Desk.press(d)", "click_with(v, 1.0, .Some(Canvas.clipboard(Canvas.board_class())))", 'let c = std.sys.command("/usr/bin/pbcopy")', '@objc("generalPasteboard") fn mine(cls: Obj) -> Obj'])
    assert.deepEqual(refused(line), ["app/a_tests.blood:3"], line);
  for (const line of ["click_with(v, 1.0, .Some(board))", "click_with(v, (1.0 + 2.0), .Some(Look.own_board(Canvas.board_class())))", 'copy_text(own, "x")', "// click_at(v, 1.0)", "provide { Hands.Noted(folder) } { run() }", "unclick_at(v)"])
    assert.deepEqual(refused(line), [], line);
});

test("the rule holds for previews, helpers and tests next to the code, but not for the app", () => {
  const use = "namespace preview\npriv fn click(v: bloodbar.Obj) {\n    bloodbar.click_at(v, 1.0)\n}\n";
  assert.deepEqual(refused("", { "preview/main.blood": use, "settings_preview/main.blood": use }), ["preview/main.blood:3", "settings_preview/main.blood:3"]);
  assert.deepEqual(refused("", { "app/b_tests.blood": "namespace bloodbar\npriv fn helper(v: Obj) { click_at(v, 1.0) }\n" }), ["app/b_tests.blood:2"]);
  assert.deepEqual(refused("", { "app/menu.blood": 'namespace bloodbar\npub fn act(v: Obj) { click_at(v, 1.0) }\ntest "y" {\n    act(v)\n}\n' }), ["app/menu.blood:4"]);
  // Whoever hands over a clipboard is still refused when the function has a second way, also one that is found only later.
  const second = APP.replace('"x") }\n}', '"x") }\n    later(v)\n}') + "pub fn later(v: Obj) { latest(v) }\npub fn latest(v: Obj) { clicked(v) }\n";
  assert.deepEqual(refused("click_with(v, 1.0, .Some(board))", { "app/canvas.blood": second }), ["app/a_tests.blood:3"]);
});

test("tools/test.sh runs no test when one could reach it", { skip: process.platform !== "darwin" && "only macOS has this sandbox" }, () => {
  const folder = mkdtempSync(join(tmpdir(), "bloodbar-clipboard-"));
  try {
    mkdirSync(join(folder, "tools"));
    mkdirSync(join(folder, "src"));
    for (const name of ["test.sh", "clipboard.mjs"]) copyFileSync(join(here, name), join(folder, "tools", name));
    const toolchain = readFileSync(join(here, "../package.blood"), "utf8").match(/toolchain: "(.*)"/)[1];
    writeFileSync(join(folder, "package.blood"), `Package {\n    name: "clipboard"\n    toolchain: "${toolchain}"\n}\n`);
    // Harmless: only the word is there, and the test would do nothing.
    const run = (line) => {
      writeFileSync(join(folder, "src/a_tests.blood"), `namespace clipboard\ntest "x" {\n    ${line}\n    assert true\n}\n`);
      const r = spawnSync(join(folder, "tools/test.sh"), [], { encoding: "utf8", timeout: 120000 });
      return { code: r.status, said: r.stdout + r.stderr };
    };
    const bad = run('let _ = "generalPasteboard"');
    assert.equal(bad.code, 1, bad.said);
    assert.ok(bad.said.includes("No test ran.") && bad.said.includes("src/a_tests.blood:3") && !bad.said.includes("passed="), bad.said);
    const good = run('let _ = "pasteboardWithUniqueName"');
    assert.ok(good.code === 0 && good.said.includes("passed=1"), good.said);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
