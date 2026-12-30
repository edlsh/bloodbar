// No test and no hidden preview may reach the clipboard or the preferences of whoever runs them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { reaching, sources } from "./clipboard.mjs";

const here = dirname(fileURLToPath(import.meta.url));

test("no test and no preview can reach the user's clipboard or preferences", () => {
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

// The previews run outside of the sandbox, so nothing else keeps them from saving where a window was.
test("the rule finds each way to save a preference", () => {
  const more = { "app/desk.blood": `namespace bloodbar
pub extern service Kit {
    @objc("setFrameAutosaveName:") fn remember(w: Obj, name: Obj) -> bool
    @objc("setAutosaveName:") fn name_status(status: Obj, name: Obj)
    @objc_class("NSUserDefaults") fn defaults_class() -> Obj
    fn keep(key: Obj, value: Obj, app: Obj) = "CFPreferencesSetAppValue"
}
priv fn run_desk(v: Obj) needs { Kit } { let _ = Kit.remember(v, ns("Window")) }
pub fn open_desk(v: Obj) needs { Kit } { run_desk(v) }
` };
  for (const line of ['let _ = Kit.remember(w, ns("X"))', 'Kit.name_status(s, ns("X"))', "let all = Kit.defaults(Kit.defaults_class())", "Kit.keep(a, b, c)", "bloodbar.open_desk(v)",
    'let c = std.sys.command("/usr/bin/defaults")', 'cmd.args = ["-c", "defaults write x y z"]', '@objc("setFrameAutosaveName:") fn mine(w: Obj, name: Obj) -> bool'])
    assert.deepEqual(refused(line, more), ["app/a_tests.blood:3"], line);
  for (const line of ['let defaults = "the defaults"', "show_desk(v)"]) assert.deepEqual(refused(line, more), [], line);
});

test("the rule finds every preview, a picture of the screen, and a call with a block", () => {
  for (const [file, space] of [["widget_preview/main.blood", "widget_preview"], ["app/spending_preview.blood", "bloodbar"], ["pictures/main.blood", "pictures"]])
    assert.deepEqual(refused("", { [file]: `namespace ${space}\npriv fn click(v: bloodbar.Obj) {\n    bloodbar.click_at(v, 1.0)\n}\npub fn main() -> u8 { 0 }\n` }), [`${file}:3`], file);
  assert.deepEqual(refused('cmd.args = ["/usr/sbin/screencapture", "-c"]'), ["app/a_tests.blood:3"]);
  const more = { "app/menu.blood": "namespace bloodbar\npub fn with_board(f: |Obj| -> ()) needs { Canvas } { f(Canvas.clipboard(Canvas.board_class())) }\n" };
  for (const line of ["with_board { b => use(b) }", "bloodbar.with_board { b => use(b) }", "with_board({ b => use(b) })"]) assert.deepEqual(refused(line, more), ["app/a_tests.blood:3"], line);
  for (const line of ["other_board { b => use(b) }", "for x in with_board {", "if with_board {", "while a && with_board {"]) assert.deepEqual(refused(line, more), [], line);
});

// tools/test.sh refuses and tries the services of one list, so one that is missing there would go unnoticed.
test("tools/test.sh refuses every service that saves something outside of the sandbox", () => {
  const list = readFileSync(join(here, "test.sh"), "utf8").match(/^services=\(([^)]*)\)/m)[1].split(/\s+/);
  assert.deepEqual(list.sort(), ["appkit.restoration_storage", "backgroundtaskmanagement", "cfprefsd.", "coreservices.sharedfilelistd.", "distributed_notifications",
    "lsd.modifydb", "nsurlsessiond", "securityd.xpc", "usernoted.", "usernotifications.", "window_proxies", "xpc.smd"]);
});

test("tools/test.sh runs no test when one could reach it, and protects the real home folder also with another HOME", { skip: process.platform !== "darwin" && "only macOS has this sandbox" }, () => {
  const folder = mkdtempSync(join(tmpdir(), "bloodbar-clipboard-")), home = mkdtempSync(join(tmpdir(), "bloodbar-home-"));
  try {
    mkdirSync(join(folder, "tools"));
    mkdirSync(join(folder, "src"));
    for (const name of ["test.sh", "clipboard.mjs"]) copyFileSync(join(here, name), join(folder, "tools", name));
    const toolchain = readFileSync(join(here, "../package.blood"), "utf8").match(/toolchain: "(.*)"/)[1];
    writeFileSync(join(folder, "package.blood"), `Package {\n    name: "clipboard"\n    toolchain: "${toolchain}"\n}\n`);
    // Harmless: only the word is there, and the test would do nothing.
    const run = (line, env = process.env) => {
      writeFileSync(join(folder, "src/a_tests.blood"), `namespace clipboard\ntest "x" {\n    ${line}\n    assert true\n}\n`);
      const r = spawnSync(join(folder, "tools/test.sh"), [], { encoding: "utf8", timeout: 120000, env });
      return { code: r.status, said: r.stdout + r.stderr };
    };
    const bad = run('let _ = "generalPasteboard"');
    assert.equal(bad.code, 1, bad.said);
    assert.ok(bad.said.includes("No test ran.") && bad.said.includes("src/a_tests.blood:3") && !bad.said.includes("passed="), bad.said);
    const good = run('let _ = "pasteboardWithUniqueName"');
    assert.ok(good.code === 0 && good.said.includes("passed=1"), good.said);
    // The compiler that the script would take, alone in a folder, because Node can be next to it.
    const pinned = join(process.env.HOME, ".blood/toolchains", `v${toolchain}`, "blood");
    const compiler = existsSync(pinned) ? pinned : realpathSync(spawnSync("/bin/sh", ["-c", "command -v blood"], { encoding: "utf8" }).stdout.trim());
    mkdirSync(join(home, "bin"));
    symlinkSync(compiler, join(home, "bin/blood"));
    const without = run("", { ...process.env, PATH: `${home}/bin:/usr/bin:/bin:/usr/sbin:/sbin` });
    assert.ok(without.code === 1 && without.said.includes("Node is not installed") && !without.said.includes("passed="), without.said);
    // Another HOME must not open the account's real home folder.
    const cache = process.env.BLOOD_CACHE_DIR ?? join(process.env.XDG_CACHE_HOME ?? join(process.env.HOME, ".cache"), "blood");
    const moved = run("", { ...process.env, HOME: home, BLOOD_CACHE_DIR: cache, PATH: `${home}/bin:${process.env.PATH}` });
    assert.ok(moved.code === 0 && moved.said.includes("passed=1"), moved.said);
  } finally {
    for (const x of [folder, home]) rmSync(x, { recursive: true, force: true });
  }
});
