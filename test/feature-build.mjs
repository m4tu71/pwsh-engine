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

async function inspect(options, run) {
  const { variant, ...info } = options;
  const { includeWeb, includeArchive } = info;
  // Bypass the module cache after rebuilding in the same dist directory.
  const { buildInfo } = await import(`../dist/build-info.js?run=${run}`);
  assert.deepEqual(buildInfo, info);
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
  for (const name of ["Microsoft.PowerShell.SDK", "System.Management.Automation"]) {
    hashes[name + ".dll"] = sha256(readFileSync(join(bin, name + ".dll")));
    hashes[name + ".wasm"] = sha256(readFileSync(join(framework, name + ".wasm")));
  }
  console.log(variant, hashes);
  return hashes;
}

// Keep the four flag combinations and exercise profile transitions without cleaning dist.
const builds = [
  { IncludeWeb: "true", IncludeArchive: "false" },
  { IncludeWeb: "false", IncludeArchive: "true" },
  { IncludeWeb: "false", IncludeArchive: "false" },
  {},
  { command: "inbox" },
  { command: "minimal" },
  {},
];
const baseEnv = { ...process.env };
for (const key of ["IncludeWeb", "IncludeArchive", "PwshBuildProfile", "PublishTrimmed"]) {
  delete baseEnv[key];
}

let baseline;
for (const [run, { command, ...flags }] of builds.entries()) {
  const env = { ...baseEnv, ...flags };
  const args = ["scripts/build.mjs"];
  if (command) args.push(command);
  execFileSync(process.execPath, args, { env, stdio: "inherit" });
  const expected = command === "inbox"
    ? buildOptions({ IncludeWeb: "false", IncludeArchive: "true" })
    : buildOptions(env, command);
  const hashes = await inspect(expected, run);
  baseline ??= hashes;
  assert.deepEqual(hashes, baseline);
}
