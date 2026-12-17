// Diagnoses the Windows build crash (Node exits with
// STATUS_ACCESS_VIOLATION, 3221225477) during `npm run build`.
//
// Each suspect operation runs in its own child process, so a crash is
// isolated and reported instead of killing the diagnosis. Run with:
//
//   node scripts/diagnose-windows-build.mjs
//
// Add --actual to also remove the real dist/framework directory
// (a rebuild is needed afterwards).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { removeTree } from "./fs-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const publishFramework = join(root, "engine", "publish", "wwwroot", "_framework");
const diagDir = join(root, "_diag");
const tmpDiagDir = join(tmpdir(), "pwsh-engine-diag");
const fsUtilsUrl = pathToFileURL(join(root, "scripts", "fs-utils.mjs")).href;

console.log(`node ${process.version} / ${process.platform} ${process.arch}`);
console.log(`repo: ${root}`);
console.log(`publish output: ${publishFramework} (exists: ${existsSync(publishFramework)})`);
console.log("");

const results = [];

function runStep(name, command, args) {
  const startedAt = Date.now();
  const child = spawnSync(command, args, { stdio: "inherit" });
  const elapsedMs = Date.now() - startedAt;
  const status = child.status ?? `signal ${child.signal}`;
  results.push({ name, status, elapsedMs });
  console.log(`[diag] ${name}: status=${status} (${elapsedMs} ms)\n`);
  return child.status === 0;
}

function runNodeStep(name, code) {
  return runStep(name, process.execPath, ["--input-type=module", "-e", code]);
}

// 1. dotnet publish on its own: does the publish process itself crash
//    on exit, after printing success?
runStep("dotnet publish", "dotnet", [
  "publish",
  join(root, "engine", "PwshEngine.csproj"),
  "-c",
  "Release",
  "-o",
  join(root, "engine", "publish"),
  "-p:PublishTrimmed=false",
]);

if (!existsSync(publishFramework)) {
  console.error("publish output missing; cannot continue diagnosis");
  process.exit(1);
}

const src = JSON.stringify(publishFramework);

// 2-3. fs.cpSync into the repo (OneDrive) and fs.rmSync of the copy.
runNodeStep(
  "cpSync publish -> repo/_diag",
  `import { cpSync, mkdirSync } from "node:fs";
   mkdirSync(${JSON.stringify(diagDir)}, { recursive: true });
   cpSync(${src}, ${JSON.stringify(join(diagDir, "cpsync"))}, { recursive: true });
   console.log("cpSync done");`,
);
runNodeStep(
  "rmSync repo/_diag/cpsync",
  `import { rmSync } from "node:fs";
   rmSync(${JSON.stringify(join(diagDir, "cpsync"))}, { recursive: true, force: true });
   console.log("rmSync done");`,
);

// 4-5. Manual copy/remove helpers used by the build now.
runNodeStep(
  "manual copyTree publish -> repo/_diag",
  `import { copyTree } from ${JSON.stringify(fsUtilsUrl)};
   const files = copyTree(${src}, ${JSON.stringify(join(diagDir, "manual"))});
   console.log("copyTree done:", files, "files");`,
);
runNodeStep(
  "manual removeTree repo/_diag/manual",
  `import { removeTree } from ${JSON.stringify(fsUtilsUrl)};
   removeTree(${JSON.stringify(join(diagDir, "manual"))});
   console.log("removeTree done");`,
);

// 6-7. Same cpSync/rmSync pair outside the repo (system temp dir),
//      to separate OneDrive/path effects from the APIs themselves.
runNodeStep(
  "cpSync publish -> tmpdir",
  `import { cpSync } from "node:fs";
   cpSync(${src}, ${JSON.stringify(tmpDiagDir)}, { recursive: true });
   console.log("cpSync done");`,
);
runNodeStep(
  "rmSync tmpdir copy",
  `import { rmSync } from "node:fs";
   rmSync(${JSON.stringify(tmpDiagDir)}, { recursive: true, force: true });
   console.log("rmSync done");`,
);

// 8. Optional: the exact removal the build performs.
if (process.argv.includes("--actual")) {
  runNodeStep(
    "rmSync dist/framework (actual)",
    `import { rmSync } from "node:fs";
     rmSync(${JSON.stringify(join(root, "dist", "framework"))}, { recursive: true, force: true });
     console.log("rmSync done");`,
  );
}

removeTree(diagDir);

console.log("=== diagnosis summary ===");
for (const { name, status, elapsedMs } of results) {
  console.log(`${status === 0 ? "OK  " : "FAIL"} ${name}: status=${status} (${elapsedMs} ms)`);
}
