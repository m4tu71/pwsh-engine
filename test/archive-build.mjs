// Run after publishing both variants from the same checkout.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function inspect(variant, bundled) {
  const bin = join("engine", "obj", variant, "bin", "PwshEngine", "release");
  const framework = join("engine", "publish", variant, "wwwroot", "_framework");
  const archive = "PwshEngine.Archive";
  const host = readFileSync(join(bin, "PwshEngine.Host.dll"));
  assert.equal(host.includes(archive), false);
  assert.equal(readdirSync(bin).includes(archive + ".dll"), bundled);
  // Assembly names are stored in the metadata string heap. Check the
  // entry assembly before and after packaging, plus the loader's asset list.
  for (const file of [
    join(bin, "PwshEngine.dll"),
    join(framework, "PwshEngine.wasm"),
    join(framework, "dotnet.js"),
  ]) {
    assert.equal(readFileSync(file).includes(archive), bundled, file);
  }
  const assets = readdirSync(framework).filter((name) => name.startsWith(archive + "."));
  if (bundled) assert.ok(assets.includes(archive + ".wasm"));
  else assert.deepEqual(assets, []);
  assert.ok(readFileSync(join(framework, "PwshEngine.Host.wasm")).includes("PwshEngine.Host"));
  const hash = createHash("sha256").update(host).digest("hex");
  console.log(variant, hash, assets);
  return hash;
}

assert.equal(inspect("with-archive", true), inspect("without-archive", false));
