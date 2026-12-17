import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { copyTree, removeTree } from "../scripts/fs-utils.mjs";

test("copyTree copies nested files and removeTree deletes them", () => {
  const base = mkdtempSync(join(tmpdir(), "pwsh-fs-utils-"));
  const source = join(base, "source");
  mkdirSync(join(source, "nested", "deep"), { recursive: true });
  writeFileSync(join(source, "a.txt"), "a");
  writeFileSync(join(source, "nested", "b.txt"), "b");
  writeFileSync(join(source, "nested", "deep", "c.txt"), "c");

  const destination = join(base, "destination");
  assert.equal(copyTree(source, destination), 3);
  assert.equal(readFileSync(join(destination, "a.txt"), "utf8"), "a");
  assert.equal(readFileSync(join(destination, "nested", "deep", "c.txt"), "utf8"), "c");

  removeTree(destination);
  assert.equal(existsSync(destination), false);
  // Removing a missing tree is a no-op.
  removeTree(destination);

  removeTree(base);
});

test("removeTree removes a single file", () => {
  const base = mkdtempSync(join(tmpdir(), "pwsh-fs-utils-"));
  const file = join(base, "file.txt");
  writeFileSync(file, "x");
  removeTree(file);
  assert.equal(existsSync(file), false);
  removeTree(base);
});
