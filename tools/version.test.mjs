import { test } from "node:test";
import assert from "node:assert/strict";
import { version, shouldPublish } from "./version.mjs";

test("only a stable, unambiguous app version can become a release tag", () => {
  const declaration = v => 'pub const VERSION: str = "' + v + '"';
  assert.equal(version(declaration("1.2.3")), "1.2.3");
  for (const v of ["", "v1.0.0", "1.2", "1.2.3-beta", "01.2.3", "1.2.3/other"]) {
    assert.throws(() => version(declaration(v)));
  }
  assert.throws(() => version([declaration("1.2.3"), declaration("2.0.0")].join("\n")));
});

test("a push publishes only an increase; manual recovery must name this exact version", () => {
  assert.equal(shouldPublish("0.4.1", "0.4.1"), false);
  assert.equal(shouldPublish("1.10.0", "1.9.9"), true);
  assert.equal(shouldPublish("2.0.0", "1.9.9"), true);
  assert.throws(() => shouldPublish("1.9.9", "1.10.0"));
  assert.equal(shouldPublish("1.10.0", undefined, "1.10.0"), true);
  assert.throws(() => shouldPublish("1.10.0", undefined, "1.10.1"));
});
