// Run from the repository root. Build the default package last.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { buildOptions } from "../scripts/build-options.mjs";

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function inspect(env) {
  const { variant, includeWeb, includeArchive } = buildOptions(env);
  const bin = join("engine", "obj", variant, "bin", "PwshEngine", "release");
  const framework = join("dist", "framework", "_framework");
  const host = readFileSync(join(bin, "PwshEngine.Host.dll"));
  const webcil = readFileSync(join(framework, "PwshEngine.Host.wasm"));
  const assets = readdirSync(framework);
  for (const [name, included] of [["Web", includeWeb], ["Archive", includeArchive]]) {
    const assembly = "PwshEngine." + name;
    for (const bytes of [host, webcil]) assert.ok(!bytes.includes(assembly), assembly);
    assert.equal(readdirSync(bin).includes(assembly + ".dll"), included, assembly);
    // Assembly names occur in the metadata string heap and the loader's asset list.
    for (const file of [
      join(bin, "PwshEngine.dll"),
      join(framework, "PwshEngine.wasm"),
      join(framework, "dotnet.js"),
    ]) {
      assert.equal(readFileSync(file).includes(assembly), included, file);
    }
    if (included) assert.ok(assets.includes(assembly + ".wasm"));
    else assert.deepEqual(assets.filter((file) => file.startsWith(assembly + ".")), []);
  }

  const files = readdirSync("dist");
  for (const file of ["web.js", "web.d.ts"]) assert.equal(files.includes(file), includeWeb, file);
  const scripts = files.filter((file) => file.endsWith(".js") || file.endsWith(".ts"))
    .map((file) => readFileSync(join("dist", file), "utf8")).join("\n");
  for (const marker of ["./web.js", "__pwshHttpSync", "XMLHttpRequest", "httpSync"]) {
    assert.equal(scripts.includes(marker), includeWeb, marker);
  }
  const hashes = { dll: sha256(host), webcil: sha256(webcil) };
  console.log(variant, hashes);
  return hashes;
}

let baseline;
for (const [IncludeWeb, IncludeArchive] of [
  ["true", "false"], ["false", "true"], ["false", "false"], ["true", "true"],
]) {
  const env = { ...process.env, IncludeWeb, IncludeArchive };
  execFileSync(process.execPath, ["scripts/build.mjs"], { env, stdio: "inherit" });
  const hashes = inspect(env);
  baseline ??= hashes;
  assert.deepEqual(hashes, baseline);
}
