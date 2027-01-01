import { test } from "node:test";
import assert from "node:assert/strict";
import { version, nextPatch, setVersion, shouldPublish, planRelease } from "./version.mjs";

const declaration = v => 'pub const VERSION: str = "' + v + '"';

test("only a stable, unambiguous app version can become a release tag", () => {
  assert.equal(version(declaration("1.2.3")), "1.2.3");
  for (const v of ["", "v1.0.0", "1.2", "1.2.3-beta", "01.2.3", "1.2.3/other"]) {
    assert.throws(() => version(declaration(v)));
  }
  assert.throws(() => version([declaration("1.2.3"), declaration("2.0.0")].join("\n")));
});

test("setVersion rewrites only the single VERSION constant", () => {
  const src = 'namespace bloodbar\n\npub const VERSION: str = "0.12.0"\n\npub fn ok() {}\n';
  const out = setVersion(src, "0.12.1");
  assert.equal(version(out), "0.12.1");
  assert.equal(out, 'namespace bloodbar\n\npub const VERSION: str = "0.12.1"\n\npub fn ok() {}\n');
  assert.throws(() => setVersion(src, "v0.12.1"));
});

test("a push publishes only an increase; manual recovery must name this exact version", () => {
  assert.equal(shouldPublish("0.4.1", "0.4.1"), false);
  assert.equal(shouldPublish("1.10.0", "1.9.9"), true);
  assert.equal(shouldPublish("2.0.0", "1.9.9"), true);
  assert.throws(() => shouldPublish("1.9.9", "1.10.0"));
  assert.equal(shouldPublish("1.10.0", undefined, "1.10.0"), true);
  assert.throws(() => shouldPublish("1.10.0", undefined, "1.10.1"));
});

test("push to main auto-bumps patch from latest tag or honors an explicit higher version", () => {
  assert.equal(nextPatch("0.12.0"), "0.12.1");
  assert.deepEqual(
    planRelease({ event: "push", current: "0.12.0", previous: "0.12.0", lastTag: "0.12.0" }),
    { version: "0.12.1", publish: true },
  );
  assert.deepEqual(
    planRelease({ event: "push", current: "0.12.0", previous: "0.12.0", lastTag: "0.12.3" }),
    { version: "0.12.4", publish: true },
  );
  assert.deepEqual(
    planRelease({ event: "push", current: "0.13.0", previous: "0.12.0", lastTag: "0.12.3" }),
    { version: "0.13.0", publish: true },
  );
  assert.deepEqual(
    planRelease({ event: "push", current: "0.12.0", previous: "0.12.0", lastTag: "0.12.1", headTag: "0.12.1" }),
    { version: "0.12.1", publish: true },
  );
  assert.deepEqual(
    planRelease({ event: "push", current: "0.1.0", previous: "0.1.0" }),
    { version: "0.1.0", publish: true },
  );
  assert.throws(() => planRelease({ event: "push", current: "0.11.0", previous: "0.12.0", lastTag: "0.12.0" }));
});

test("pull requests validate version bumps without publishing", () => {
  assert.deepEqual(
    planRelease({ event: "pull_request", current: "0.12.0", previous: "0.12.0", lastTag: "0.12.3" }),
    { version: "0.12.0", publish: false },
  );
  assert.deepEqual(
    planRelease({ event: "pull_request", current: "0.13.0", previous: "0.12.0", lastTag: "0.12.3" }),
    { version: "0.13.0", publish: false },
  );
  assert.throws(() => planRelease({ event: "pull_request", current: "0.12.2", previous: "0.12.0", lastTag: "0.12.3" }));
  assert.throws(() => planRelease({ event: "pull_request", current: "0.11.9", previous: "0.12.0", lastTag: "0.12.3" }));
});

test("workflow_dispatch supports blank auto-bump, explicit overrides, and same-commit retries", () => {
  assert.deepEqual(
    planRelease({ event: "workflow_dispatch", current: "0.12.0", lastTag: "0.12.1" }),
    { version: "0.12.2", publish: true },
  );
  assert.deepEqual(
    planRelease({ event: "workflow_dispatch", current: "0.12.0", lastTag: "0.12.1", requested: "0.13.0" }),
    { version: "0.13.0", publish: true },
  );
  assert.deepEqual(
    planRelease({ event: "workflow_dispatch", current: "0.12.0", lastTag: "0.12.1", headTag: "0.12.1", requested: "0.12.1" }),
    { version: "0.12.1", publish: true },
  );
  assert.throws(() => planRelease({ event: "workflow_dispatch", current: "0.12.0", lastTag: "0.12.1", requested: "0.12.1" }));
  assert.throws(() => planRelease({ event: "workflow_dispatch", current: "0.12.0", lastTag: "0.12.1", headTag: "0.12.1", requested: "0.12.2" }));
});
