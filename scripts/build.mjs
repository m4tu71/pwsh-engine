// Full package build: C# engine publish + TypeScript control layer.
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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
