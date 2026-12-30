// Publishes the C# engine and copies _framework/ into dist/framework/.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyTree, removeTree } from "./fs-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const includeArchive = process.env.IncludeArchive ?? "true";
if (!["true", "false"].includes(includeArchive)) {
  throw new Error("Expected IncludeArchive=true or false");
}
const variant = includeArchive === "true" ? "with-archive" : "without-archive";
const artifacts = join(root, "engine", "obj", variant);
const publishDir = join(root, "engine", "publish", variant);
const distFramework = join(root, "dist", "framework");

function step(message) {
  console.log(`[build-engine] ${message}`);
}

step("dotnet publish...");
try {
  execFileSync(
    "dotnet",
    [
      "publish",
      join(root, "engine", "PwshEngine.csproj"),
      "-c",
      "Release",
      "-o",
      publishDir,
      "--artifacts-path",
      artifacts,
      `-p:IncludeArchive=${includeArchive}`,
      "-p:PublishTrimmed=false",
    ],
    { stdio: "inherit" },
  );
} catch (error) {
  console.error(
    `[build-engine] dotnet publish failed: status=${error.status} signal=${error.signal}`,
  );
  throw error;
}
step("dotnet publish done");

step(`removing ${distFramework}...`);
removeTree(distFramework);
mkdirSync(distFramework, { recursive: true });

step("copying _framework into dist/framework...");
const copiedFiles = copyTree(
  join(publishDir, "wwwroot", "_framework"),
  join(distFramework, "_framework"),
);
step(`copied ${copiedFiles} files`);

// The publish output fingerprints the loader as dotnet.<hash>.js, but the
// control layer (src/index.ts) imports the stable name _framework/dotnet.js.
// Ship a copy under the stable name; the loader's embedded config already
// references the fingerprinted native/runtime/wasm assets, so no other
// renaming is needed. Fail the build if the loader cannot be identified
// unambiguously, instead of shipping a package that 404s at runtime.
const frameworkDir = join(distFramework, "_framework");

// The publish output contains every asset twice: once under its plain
// name and once fingerprinted (Name.<hash>.wasm, plus .gz/.br for both).
// The loader config references only the plain names, so the
// fingerprinted copies are dead weight (about half the package).
// Prune them; keep the plain assets and their precompressed variants.
{
  let pruned = 0;
  let prunedBytes = 0;
  for (const name of readdirSync(frameworkDir)) {
    if (/\.[a-z0-9]{10}\.(wasm|js|dat)(\.(gz|br))?$/.test(name)) {
      const path = join(frameworkDir, name);
      prunedBytes += statSync(path).size;
      rmSync(path);
      pruned++;
    }
  }
  step(
    `pruned ${pruned} fingerprinted duplicate assets (${(prunedBytes / 1048576).toFixed(1)} MB)`,
  );
}
if (!existsSync(join(frameworkDir, "dotnet.js"))) {
  const loaders = readdirSync(frameworkDir).filter((name) =>
    /^dotnet\.[a-z0-9]+\.js$/.test(name),
  );
  if (loaders.length !== 1) {
    throw new Error(
      `expected exactly one fingerprinted dotnet loader, found: ${loaders.join(", ") || "(none)"}`,
    );
  }
  copyFileSync(join(frameworkDir, loaders[0]), join(frameworkDir, "dotnet.js"));
  console.log(`loader alias: ${loaders[0]} -> dotnet.js`);
}
console.log(`engine framework copied to ${distFramework}`);
