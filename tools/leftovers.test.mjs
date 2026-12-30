// tools/test.sh must stop what a test left running, say so, and fail. A small project of its own leaves something behind on purpose.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const toolchain = readFileSync(join(here, "../package.blood"), "utf8").match(/toolchain: "(.*)"/)[1];

// `script` runs detached, in a session of its own, and writes down its number. `then` is the rest of the test.
const source = (folder, script, then) => `namespace leftovers
test "leaves something behind" {
    provide { std.sys.Host } {
        let cmd = std.sys.command("/bin/sh")
        cmd.args = ["-c", "echo $$$$ > pid; ${script}"]
        cmd.cwd = std.sys.Env.var("TMPDIR") ?? "/"
        let c = std.sys.spawn_io(cmd, std.sys.SpawnOptions { stdin: .Null, stdout: .Null, stderr: .Null, own_group: true, reset_sigpipe: true, detached: true })?
        let pid = c.pid()
        match std.sys.IoChild.detach(move c) {
            .Ok(_) => ()
            .Err(e) => { let std.sys.IoDetachError { child, .. } = move e; let _ = try std.sys.IoChild.wait(move child) }
        }
        std.sys.Stdio.eprintln("started $pid.")
        let until = std.sys.Clock.now() + 5000000000
        while !(std.sys.Fs.exists("\${std.sys.Env.var("TMPDIR") ?? "/"}/pid") ?? false) && std.sys.Clock.now() < until {}
        ${then}
    }
}
`;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
// Longer than anything here takes, also on a very busy computer. Whatever works ends long before.
const LONG = 240;
/** The number of the program with `mark` in its command, once it runs. */
async function started(mark) {
  for (const until = Date.now() + LONG * 1000; Date.now() < until;) {
    const pid = Number(spawnSync("/usr/bin/pgrep", ["-f", mark], { encoding: "utf8" }).stdout.split("\n")[0]);
    if (pid) return pid;
    await new Promise((next) => setTimeout(next, 50));
  }
  return 0;
}

// The rest of a test that goes on until `release` says so.
const HELD = `while !(std.sys.Fs.exists("FOLDER/go") ?? false) && std.sys.Clock.now() < until + ${LONG}000000000 {}`;

async function run(script, then, { interrupt = "", limit = LONG * 1000, began = () => {} } = {}) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "bloodbar-leftovers-")));
  try {
    mkdirSync(join(folder, "tools"));
    mkdirSync(join(folder, "src"));
    for (const name of ["test.sh", "clipboard.mjs"]) copyFileSync(join(here, name), join(folder, "tools", name));
    writeFileSync(join(folder, "package.blood"), `Package {\n    name: "leftovers"\n    toolchain: "${toolchain}"\n}\n`);
    writeFileSync(join(folder, "src/leftovers_tests.blood"), source(folder, script, then.replace("FOLDER", folder)));
    // In a group of its own, as a command in a terminal is, so that Ctrl-C reaches all of it and nothing else.
    const child = spawn(join(folder, "tools/test.sh"), ["--show-output"], { detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, BLOOD_TEST_TIMEOUT_MS: `${limit}` } });
    began(() => writeFileSync(join(folder, "go"), ""));
    let said = "";
    const hear = (part) => { said += part; };
    child.stdout.on("data", hear);
    child.stderr.on("data", hear);
    const ended = new Promise((done) => child.on("close", done));
    // What a test prints comes only after its end, so the running program itself has to be found.
    const pid = interrupt ? await started(interrupt) : 0;
    const since = Date.now();
    if (interrupt) process.kill(-child.pid, "SIGINT");
    const code = await ended;
    return { code, said, pid: pid || Number(said.match(/started (\d+)\./)?.[1]), took: Date.now() - since };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// Side by side, because each spends most of its time waiting.
describe("programs that tests leave behind", { concurrency: true }, () => {
  const mac = { skip: process.platform !== "darwin" && "only macOS has this sandbox" };
  const STOPPED = "Still running after the tests, and stopped now:";

  test("a program that a passed test left running is stopped and named, and the run fails", mac, async () => {
    for (const script of [`exec /bin/sleep ${LONG}`, `trap '' TERM; n=0; while [ $$n -lt ${LONG} ]; do /bin/sleep 1; n=$$((n + 1)); done`]) {
      const r = await run(script, "assert true");
      assert.match(r.said, /passed=1 failed=0/);
      assert.equal(r.code, 1, r.said);
      assert.ok(r.said.includes(STOPPED) && r.said.split(STOPPED)[1].includes(`  ${r.pid} `), r.said);
      assert.ok(r.pid > 0 && !alive(r.pid));
    }
  });

  test("after a failed test, and after Ctrl-C, nothing goes on either", mac, async () => {
    const failed = await run(`exec /bin/sleep ${LONG}`, "assert false");
    assert.match(failed.said, /passed=0 failed=1/);
    assert.ok(failed.code !== 0 && failed.said.includes(STOPPED) && failed.pid > 0 && !alive(failed.pid), failed.said);
    const mark = `bloodbar-left-${process.pid}`;
    const stopped = await run(`/bin/sleep ${LONG}; : ${mark}`, HELD, { interrupt: mark });
    assert.equal(stopped.code, 130, stopped.said);
    assert.ok(stopped.pid > 0 && !alive(stopped.pid) && stopped.took < LONG * 500, `${stopped.took} ms\n${stopped.said}`);
    assert.ok(stopped.said.includes(STOPPED) && !stopped.said.includes("must end by itself"), stopped.said);
  });

  test("of two runs at once, each stops only its own programs", mac, async () => {
    const mark = `bloodbar-first-${process.pid}`;
    let over = false;
    let release;
    const first = run(`/bin/sleep ${LONG}; : ${mark}`, HELD, { began: (go) => { release = go; } }).finally(() => { over = true; });
    const pid = await started(mark);
    const second = await run(`exec /bin/sleep ${LONG}`, "assert true");
    const lasted = pid > 0 && alive(pid) && !over;
    release();
    if (!lasted) assert.fail(`the first run did not last long enough: ${(await first).said}`);
    assert.ok(second.code === 1 && second.said.includes(`  ${second.pid} `) && !alive(second.pid) && !second.said.includes(mark), second.said);
    const r = await first;
    assert.ok(r.code === 1 && r.said.includes(mark) && !r.said.includes(`  ${second.pid} `) && !alive(pid), r.said);
  });

  test("the time limit for one test can be set from outside", mac, async () => {
    const long = "while std.sys.Clock.now() < until {}";
    const short = await run("exit 0", long, { limit: 1500 });
    assert.ok(short.code !== 0 && !/passed=1/.test(short.said), short.said);
    const enough = await run("exit 0", long);
    assert.equal(enough.code, 0, enough.said);
  });

  test("a program that ends by itself is no reason to fail, and another program is left alone", mac, async () => {
    // Its command has a line that looks like a process number. 0 would mean the group of whoever sends the signal.
    const mine = spawn(process.execPath, ["-e", `setTimeout(() => {}, ${LONG}000);\n0 ;`], { stdio: "ignore" });
    try {
      const r = await run("exec /bin/sleep .3", "assert true");
      assert.equal(r.code, 0, r.said);
      assert.ok(!r.said.includes(STOPPED) && alive(mine.pid));
    } finally {
      mine.kill();
    }
  });
});
