// Full package build: C# engine publish + TypeScript control layer.
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

execFileSync("node", [join(root, "scripts", "build-engine.mjs")], {
  stdio: "inherit",
});
execFileSync("npx", ["tsc", "-p", join(root, "tsconfig.json")], {
  stdio: "inherit",
  cwd: root,
});
console.log("pwsh-engine build complete");
