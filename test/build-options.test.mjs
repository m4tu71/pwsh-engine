import assert from "node:assert/strict";
import test from "node:test";
import { buildOptions } from "../scripts/build-options.mjs";

test("the default build retains both features without trimming", () => {
  assert.deepEqual(buildOptions({}), {
    profile: "default", includeWeb: true, includeArchive: true, publishTrimmed: false,
    variant: "with-web-with-archive",
  });
});

test("Minimal shares the feature-free build artifacts but has its own identity", () => {
  const flags = { IncludeWeb: "false", IncludeArchive: "false", PublishTrimmed: "false" };
  const minimal = buildOptions({}, "minimal");
  assert.deepEqual(minimal, {
    profile: "minimal", includeWeb: false, includeArchive: false, publishTrimmed: false,
    variant: "without-web-without-archive",
  });
  assert.deepEqual(buildOptions({ ...flags, PwshBuildProfile: "minimal" }), minimal);
  assert.deepEqual(buildOptions(flags), { ...minimal, profile: null });
});

test("reject inconsistent profiles, trimming and malformed flags before publishing", () => {
  for (const name of ["IncludeWeb", "IncludeArchive"]) {
    assert.throws(() => buildOptions({ [name]: "true" }, "minimal"), /Minimal requires/);
  }
  for (const name of ["IncludeWeb", "IncludeArchive", "PublishTrimmed"]) {
    assert.throws(() => buildOptions({ [name]: "0" }), /true or false/);
  }
  assert.throws(() => buildOptions({ PublishTrimmed: "true" }), /PublishTrimmed/);
  assert.throws(() => buildOptions({ PublishTrimmed: "true" }, "minimal"), /PublishTrimmed/);
  assert.throws(() => buildOptions({}, "standard"), /Unknown build profile/);
  assert.throws(() => buildOptions({ PwshBuildProfile: "other" }, "minimal"), /Conflicting/);
});
