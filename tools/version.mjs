// The version seen by the running app is also the bundle version, release name and tag.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const source = "src/host/http.blood";
const semver = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
export function version(text) {
  const declarations = [...text.matchAll(/^pub const VERSION: str = "([^"]+)"$/gm)];
  if (declarations.length !== 1 || !semver.test(declarations[0][1])) {
    throw new Error("Expected a single stable MAJOR.MINOR.PATCH in " + source);
  }
  return declarations[0][1];
}

export function shouldPublish(current, previous, requested) {
  if (requested !== undefined) {
    if (current !== requested) throw new Error("Requested version is not on main");
    return true;
  }
  if (current === previous) return false;
  const old = previous.split(".").map(Number);
  const part = current.split(".").map(Number).findIndex((n, i) => n !== old[i]);
  if (Number(current.split(".")[part]) <= old[part]) throw new Error("Version must increase");
  return true;
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const current = version(readFileSync(source, "utf8"));
  if (!process.argv.includes("--plan")) {
    console.log(current);
  } else {
    let previous;
    const { BASE_SHA, GITHUB_EVENT_NAME, REQUESTED_VERSION } = process.env;
    if (GITHUB_EVENT_NAME !== "workflow_dispatch") {
      if (!/^[a-f0-9]{40}$/.test(BASE_SHA ?? "")) throw new Error("Missing base SHA");
      previous = version(execFileSync("git", ["show", BASE_SHA + ":" + source], { encoding: "utf8" }));
    }
    const release = shouldPublish(current, previous, previous ? undefined : REQUESTED_VERSION || "");
    if (release) {
      const last = execFileSync("git", ["tag", "--sort=-version:refname", "--list", "v*"], { encoding: "utf8" })
        .split("\n").map(t => t.slice(1)).find(t => semver.test(t));
      if (last && last !== current) shouldPublish(current, last);
      if (last === current) {
        const tagged = execFileSync("git", ["rev-list", "-1", "v" + current], { encoding: "utf8" }).trim();
        if (tagged !== process.env.GITHUB_SHA) throw new Error("That tag already names another commit");
      }
    }
    console.log("version=" + current);
    console.log("publish=" + release);
  }
}
