// Publishes the C# engine and copies _framework/ into dist/framework/.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyTree, removeTree } from "./fs-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const publishDir = join(root, "engine", "publish");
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
