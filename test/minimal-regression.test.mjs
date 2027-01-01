import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { minimalCases, matches } from "./browser/minimal.mjs";

const policy = JSON.parse(readFileSync(new URL("../policy/minimal.json", import.meta.url), "utf8"));
const cases = minimalCases(policy);

test("Minimal browser cases cover each required language operation and cmdlet", () => {
  for (const { name, code, output } of cases) {
    assert.ok(code?.trim(), name);
    assert.equal(typeof output, "string", name);
  }
  for (const { id, support } of policy.operations) {
    if (id.startsWith("language.") && support === "required") {
      assert.ok(cases.some(probe => probe.operation === id), id);
    }
  }
  for (const { name, tier, support } of policy.commands) {
    if (support !== "required") continue;
    const probe = cases.find(item => item.name === name && item.tier === tier);
    assert.ok(probe?.code.includes(name), name);
  }
});

test("A crash, missing error record or extra output cannot satisfy an expected error", () => {
  const probe = cases.find(item => item.name === "Write-Error");
  const result = {
    output: "continued\n", warnings: "", errors: "minimal-error", hadErrors: true,
    errorDetails: [{ message: "minimal-error" }],
  };
  assert.ok(matches(probe, result));
  assert.ok(!matches(probe, { ...result, crashed: true }));
  assert.ok(!matches(probe, { ...result, errorDetails: [] }));
  assert.ok(!matches(probe, { ...result, output: "continued\nextra" }));
});
