// The version seen by the running app is also the bundle version, release name and tag.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const source = "src/host/http.blood";
const semver = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
const declaration = /^pub const VERSION: str = "([^"]+)"$/gm;

export function version(text) {
  const declarations = [...text.matchAll(declaration)];
  if (declarations.length !== 1 || !semver.test(declarations[0][1])) {
    throw new Error("Expected a single stable MAJOR.MINOR.PATCH in " + source);
  }
  return declarations[0][1];
}

export function compare(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export function nextPatch(v) {
  if (!semver.test(v)) throw new Error("Expected stable MAJOR.MINOR.PATCH, got " + v);
  const [major, minor, patch] = v.split(".").map(Number);
  const next = `${major}.${minor}.${patch + 1}`;
  if (!semver.test(next)) throw new Error("Next patch version out of range: " + next);
  return next;
}

export function setVersion(text, next) {
  if (!semver.test(next)) throw new Error("Expected stable MAJOR.MINOR.PATCH, got " + next);
  version(text);
  return text.replace(/^pub const VERSION: str = "[^"]+"$/m, `pub const VERSION: str = "${next}"`);
}

export function shouldPublish(current, previous, requested) {
  if (requested !== undefined) {
    if (current !== requested) throw new Error("Requested version is not on main");
    return true;
  }
  if (current === previous) return false;
  if (compare(current, previous) <= 0) throw new Error("Version must increase");
  return true;
}

export function planRelease({ event, current, previous, lastTag, headTag, requested }) {
  if (!semver.test(current)) throw new Error("Expected stable MAJOR.MINOR.PATCH in " + source);
  if (event === "pull_request") {
    if (previous !== undefined && current !== previous) {
      if (compare(current, previous) <= 0) throw new Error("Version must increase");
      if (lastTag && compare(current, lastTag) <= 0) {
        throw new Error("Version must exceed latest tag v" + lastTag);
      }
    }
    return { version: current, publish: false };
  }
  if (event === "workflow_dispatch" && requested) {
    if (!semver.test(requested)) throw new Error("Requested version must be MAJOR.MINOR.PATCH");
    if (headTag && headTag !== requested) {
      throw new Error("This commit is already tagged v" + headTag);
    }
    if (lastTag && requested !== headTag && compare(requested, lastTag) <= 0) {
      throw new Error("Version must exceed latest tag v" + lastTag);
    }
    return { version: requested, publish: true };
  }
  if (headTag) {
    return { version: headTag, publish: true };
  }
  if (previous !== undefined && current !== previous && compare(current, previous) <= 0) {
    throw new Error("Version must increase");
  }
  if (lastTag) {
    const next = compare(current, lastTag) > 0 ? current : nextPatch(lastTag);
    return { version: next, publish: true };
  }
  return { version: current, publish: true };
}

function semverTags(args) {
  return execFileSync("git", args, { encoding: "utf8" })
    .split("\n")
    .map(t => t.trim())
    .filter(t => t.startsWith("v") && semver.test(t.slice(1)))
    .map(t => t.slice(1));
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === "--set") {
    const next = args[1] ?? "";
    const updated = setVersion(readFileSync(source, "utf8"), next);
    writeFileSync(source, updated);
    console.log(version(readFileSync(source, "utf8")));
  } else if (args.includes("--plan")) {
    const current = version(readFileSync(source, "utf8"));
    const { BASE_SHA, GITHUB_EVENT_NAME, GITHUB_SHA, REQUESTED_VERSION } = process.env;
    const event = GITHUB_EVENT_NAME || "push";
    let previous;
    if (event !== "workflow_dispatch") {
      if (!/^[a-f0-9]{40}$/.test(BASE_SHA ?? "")) throw new Error("Missing base SHA");
      if (!/^0+$/.test(BASE_SHA)) {
        previous = version(execFileSync("git", ["show", BASE_SHA + ":" + source], { encoding: "utf8" }));
      }
    }
    const lastTag = semverTags(["tag", "--sort=-version:refname", "--list", "v*"])[0];
    const headTag = semverTags(["tag", "--points-at", "HEAD", "--sort=-version:refname", "--list", "v*"])[0];
    const plan = planRelease({
      event,
      current,
      previous,
      lastTag,
      headTag,
      requested: (REQUESTED_VERSION || "").trim() || undefined,
    });
    if (plan.publish) {
      const existing = execFileSync("git", ["tag", "--list", "v" + plan.version], { encoding: "utf8" }).trim();
      if (existing) {
        const tagged = execFileSync("git", ["rev-list", "-1", "v" + plan.version], { encoding: "utf8" }).trim();
        if (GITHUB_SHA && tagged !== GITHUB_SHA) {
          throw new Error("That tag already names another commit");
        }
      }
    }
    console.log("version=" + plan.version);
    console.log("publish=" + plan.publish);
  } else {
    console.log(version(readFileSync(source, "utf8")));
  }
}
