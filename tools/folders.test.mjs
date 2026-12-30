// A script that gets no temporary folder must not take the project for one and delete it when it ends. Copies of the scripts run here in a
// folder made for that, because a script with this fault deletes everything around it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const checkout = realpathSync(join(here, ".."));
const VERSION = "0.0.0";

/** Runs a copy of tools/NAME. The programs in `stand` come first in its PATH. Returns what is left of the copy's project. */
function run(name, stand, args = []) {
  const around = realpathSync(mkdtempSync(join(tmpdir(), "bloodbar-folders-")));
  try {
    const project = join(around, "project");
    const program = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, `#!/bin/sh\n${text}\n`); chmodSync(path, 0o700); };
    mkdirSync(join(project, "tools"), { recursive: true });
    mkdirSync(join(project, "precious"));
    writeFileSync(join(project, "precious/work"), "not committed");
    writeFileSync(join(project, "package.blood"), `Package {\n    toolchain: "${VERSION}"\n}\n`);
    writeFileSync(join(project, "tools/memory.sh"), "");
    copyFileSync(join(here, name), join(project, "tools", name));
    // Does nothing, for the compiler and for BloodBar.
    program(join(around, "home/.blood/toolchains", `v${VERSION}`, "blood"), "exit 1");
    for (const [x, text] of Object.entries(stand)) program(join(around, "bin", x), text.replaceAll("AROUND", around));
    const script = realpathSync(join(project, "tools", name));
    assert.match(around, /\/bloodbar-folders-[^/]+$/);
    assert.equal(script, join(around, "project/tools", name));
    assert.ok(relative(checkout, around).startsWith("..") && relative(around, checkout).startsWith(".."), "the copy is not apart from this project");
    const r = spawnSync(script, args.map((x) => x.replaceAll("AROUND", around)), {
      cwd: around, encoding: "utf8", timeout: 60000, env: { PATH: `${around}/bin:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: join(around, "home"), TMPDIR: around },
    });
    return { code: r.status, said: r.stdout + r.stderr, kept: existsSync(join(project, "precious/work")), first: existsSync(join(around, "first")), asked: existsSync(join(around, "asked")) };
  } finally {
    rmSync(around, { recursive: true, force: true });
  }
}

const mac = { skip: process.platform !== "darwin" && "these scripts are for macOS" };
const NONE = {
  "mktemp fails": "touch AROUND/asked; exit 1",
  "mktemp names no folder": "touch AROUND/asked",
  "mktemp fails the second time": "touch AROUND/asked; mkdir AROUND/first 2>/dev/null && echo AROUND/first",
};

for (const [name, args, ways] of [["test.sh", [], Object.keys(NONE)], ["check-logins.sh", [`AROUND/home/.blood/toolchains/v${VERSION}/blood`], Object.keys(NONE).slice(0, 2)]]) {
  for (const way of ways) {
    test(`tools/${name} deletes nothing when ${way}`, mac, () => {
      const r = run(name, { mktemp: NONE[way] }, args);
      assert.ok(r.asked, `never asked for a folder: ${r.said}`);
      assert.ok(r.kept, `the project is gone: ${r.said}`);
      assert.notEqual(r.code, 0);
      assert.ok(!r.first, "its first folder is left behind");
    });
  }
}

test("tools/package.sh replaces only an app", mac, () => {
  const r = run("package.sh", { node: "echo 1", git: "echo 1", blood: "exit 1" }, ["AROUND/project/precious", "arm64"]);
  assert.ok(r.kept, `the folder is gone: ${r.said}`);
  assert.notEqual(r.code, 0);
});

/** The lines that go on when mktemp fails. Only `name=$(mktemp …)` of its own, after `set -e`, ends the script. */
function careless(text) {
  let stops = false;
  return text.split("\n").filter((line) => {
    if (/^set -[a-z]*e/.test(line)) stops = true;
    return /\bmktemp\b/.test(line.replace(/^\s*#.*/, "")) && !(stops && /^\s*\w+=\$\(mktemp\b[^()|;&]*\)(?: \|\| exit 1)?$/.test(line));
  });
}

test("every script ends when it gets no temporary folder", () => {
  const scripts = ["tools", "linux"].flatMap((d) => readdirSync(join(checkout, d), { recursive: true }).filter((f) => f.endsWith(".sh")).map((f) => join(d, f)));
  assert.ok(scripts.includes("tools/test.sh") && scripts.includes("tools/ci/check.sh"));
  assert.deepEqual(scripts.flatMap((f) => careless(readFileSync(join(checkout, f), "utf8")).map((line) => `${f}: ${line}`)), []);
  for (const line of ['t=$(real "$(mktemp -d)")', 't=$(cd "$(mktemp -d)" && pwd -P)', "local t=$(mktemp -d)", "t=$(mktemp -d) || true", 'cd "$(mktemp -d)"']) assert.deepEqual(careless(`set -eu\n${line}`), [line]);
  for (const line of ["t=$(mktemp -d)", "t=$(mktemp -d) || exit 1", 't=$(mktemp -d "${RUNNER_TEMP:?}/x.XXXX")', "# mktemp"]) assert.deepEqual(careless(`set -euo pipefail\n${line}`), []);
  assert.deepEqual(careless("t=$(mktemp -d)"), ["t=$(mktemp -d)"]);
});
