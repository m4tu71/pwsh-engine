// Backward-compatible entry point. The probe definitions and runner now
// live in probe-definitions.mjs / probe-support-matrix.mjs, which cover
// all registered commands plus language, .NET, and environment probes.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const r = spawnSync(
  process.execPath,
  [join(root, "scripts", "probe-support-matrix.mjs"), ...process.argv.slice(2)],
  { stdio: "inherit", cwd: root },
);
process.exit(r.status ?? 1);
