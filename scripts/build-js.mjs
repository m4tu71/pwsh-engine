import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOptions } from "./build-options.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const { profile, includeWeb, includeArchive, publishTrimmed } = buildOptions();
execFileSync(
  process.execPath,
  [
    join(root, "node_modules", "typescript", "bin", "tsc"),
    "-p",
    join(root, "tsconfig.json"),
  ],
  {
    stdio: "inherit",
    cwd: root,
  },
);

// Generate the service table for both direct and Worker startup. Remove
// TypeScript outputs even when switching from a Web build in place.
const dist = join(root, "dist");
if (!includeWeb) {
  for (const file of ["web.js", "web.d.ts"]) rmSync(join(dist, file), { force: true });
}
writeFileSync(join(dist, "services.js"), includeWeb
  ? 'import { installHttpSync } from "./web.js";\nexport const services = new Map([["httpSync", installHttpSync]]);\n'
  : "export const services = new Map();\n");

const buildInfo = { profile, includeWeb, includeArchive, publishTrimmed };
writeFileSync(join(dist, "build-info.js"), `export const buildInfo = ${JSON.stringify(buildInfo)};\n`);
