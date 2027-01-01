// Full package build: C# engine publish + TypeScript control layer.
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOptions } from "./build-options.mjs";

if (process.argv.length > 3) throw new Error("Expected at most one build profile");
const requested = process.argv[2];
const { profile, includeWeb, includeArchive } = buildOptions(process.env, requested);
if (requested === "inbox") {
  process.env.IncludeWeb = String(includeWeb);
  process.env.IncludeArchive = String(includeArchive);
}
if (profile === "minimal") process.env.PwshBuildProfile = profile;

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Use process.execPath instead of "node"/"npx": on Windows, npx is a
// .cmd shim that spawnSync cannot launch without a shell (ENOENT).
execFileSync(process.execPath, [join(root, "scripts", "build-engine.mjs")], {
  stdio: "inherit",
});
execFileSync(process.execPath, [join(root, "scripts", "build-js.mjs")], {
  stdio: "inherit",
});
console.log("pwsh-engine build complete");
