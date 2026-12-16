// Publishes the C# engine and copies _framework/ into dist/framework/.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const publishDir = join(root, "engine", "publish");
const distFramework = join(root, "dist", "framework");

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

rmSync(distFramework, { recursive: true, force: true });
mkdirSync(distFramework, { recursive: true });
cpSync(join(publishDir, "wwwroot", "_framework"), join(distFramework, "_framework"), {
  recursive: true,
});
console.log(`engine framework copied to ${distFramework}`);
