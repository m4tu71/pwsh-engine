// Runs every probe in probe-definitions.mjs against the built engine,
// one Node process per probe, and generates the support matrix.
//
//   npm run build
//   npm run probe:support              # print results
//   npm run probe:support -- --write   # also write docs/support-matrix.md,
//                                      # docs/cmdlets.md, docs/probe-results.json
//   npm run probe:support -- --filter SHA256
//
// Statuses:
//   verified      probe succeeded with the expected output
//   error         probe failed with a PowerShell error (engine survived)
//   crash         probe trapped the wasm engine (session lost; the
//                 Worker API recovers automatically)
//   not-supported intentionally unavailable / interactive, not executed
//   untested      registered but no probe (should not happen for cmdlets)
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  EXISTING_CMDLET_PROBES,
  EXTRA_CMDLET_PROBES,
  EXTRA_PROBES,
  UNSUPPORTED,
} from "./probe-definitions.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const childPath = join(root, "scripts", "probe-child.mjs");
const TIMEOUT_MS = 30000;
const CONCURRENCY = 6;

const args = process.argv.slice(2);
const write = args.includes("--write");
const filterIdx = args.indexOf("--filter");
const filter = filterIdx >= 0 ? args[filterIdx + 1] : null;

function normalizeCmdlet([name, code, expected, note, allowErrors, expect]) {
  return {
    category: "cmdlet",
    name,
    code,
    expected: expected ?? null,
    note: note ?? "",
    allowErrors: allowErrors === true,
    expect: expect ?? (code === null ? "not-supported" : "ok"),
  };
}
function normalizeExtra([category, name, code, expected, note, allowErrors, expect]) {
  return {
    category,
    name,
    code,
    expected: expected ?? null,
    note: note ?? "",
    allowErrors: allowErrors === true,
    expect: expect ?? (code === null ? "not-supported" : "ok"),
  };
}

const probes = [
  ...EXISTING_CMDLET_PROBES.map(normalizeCmdlet),
  ...EXTRA_CMDLET_PROBES.map(normalizeCmdlet),
  ...EXTRA_PROBES.map(normalizeExtra),
].filter((p) => !filter || `${p.category}:${p.name}`.includes(filter));

function runProbe(probe) {
  return new Promise((resolve) => {
    if (probe.code === null) {
      resolve({ ...probe, status: "not-supported", output: "", errors: "", ms: 0 });
      return;
    }
    const child = spawn(process.execPath, [childPath, probe.code], {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), TIMEOUT_MS);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (exitCode, signal) => {
      clearTimeout(timer);
      const line = stdout
        .split(/\r?\n/)
        .find((l) => l.startsWith("PROBE_RESULT "));
      if (!line) {
        resolve({
          ...probe,
          status: "crash",
          output: "",
          errors: `child exited code=${exitCode} signal=${signal} ${stderr.slice(0, 500)}`.trim(),
          ms: TIMEOUT_MS,
          timedOut: signal === "SIGKILL",
        });
        return;
      }
      const r = JSON.parse(line.slice("PROBE_RESULT ".length));
      const output = (r.output ?? "").trim();
      const errors = (r.errors ?? "").trim();
      let status;
      if (r.crashed) {
        status = "crash";
      } else if (probe.expect === "error") {
        status =
          output.includes("caught") || r.hadErrors ? "error" : "verified";
      } else if (
        (probe.allowErrors || !r.hadErrors) &&
        (probe.expected === null || output.includes(probe.expected))
      ) {
        status = "verified";
      } else {
        status = "error";
      }
      resolve({
        ...probe,
        status,
        output: output.slice(0, 30000),
        errors: errors.slice(0, 500),
        ms: r.ms,
        version: r.version,
      });
    });
  });
}

async function runAll(list) {
  const results = new Array(list.length);
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const i = next++;
      results[i] = await runProbe(list[i]);
      const r = results[i];
      console.log(
        `${r.status.padEnd(13)} ${r.category}:${r.name}` +
          (r.status === "error" || r.status === "crash"
            ? ` — ${(r.output || r.errors).split("\n")[0].slice(0, 160)}`
            : ""),
      );
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, list.length) }, worker),
  );
  return results;
}

// Registered-command inventory, also isolated.
async function inventory() {
  const code =
    "Get-Command | ForEach-Object { $_.Name + '|' + $_.CommandType + '|' + $_.ModuleName }; '---ALIASES---'; @(Get-Alias).Count; '---VERSION---'; $PSVersionTable.PSVersion.ToString()";
  const r = await runProbe({
    category: "inventory",
    name: "Get-Command",
    code,
    expected: null,
    note: "",
    allowErrors: false,
    expect: "ok",
  });
  const [cmdPart, rest] = r.output.split("---ALIASES---");
  const commands = cmdPart
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [name, type, module] = l.split("|");
      return { name, type, module: module ?? "" };
    });
  const [aliasCount, psVersion] = (rest ?? "")
    .split("---VERSION---")
    .map((s) => s.trim());
  return { commands, aliasCount, psVersion, version: r.version };
}

const inv = await inventory();
const results = await runAll(probes);

const cmdletResults = results.filter((r) => r.category === "cmdlet");
const probedNames = new Set(cmdletResults.map((r) => r.name));
const untested = inv.commands.filter((c) => !probedNames.has(c.name));
const unsupportedRows = UNSUPPORTED.map((name) => ({
  name,
  registered: inv.commands.some((c) => c.name === name),
}));

function count(list, status) {
  return list.filter((r) => r.status === status).length;
}
const summary = {
  engineVersion: inv.version,
  psVersion: inv.psVersion,
  date: new Date().toISOString().slice(0, 10),
  registeredCommands: inv.commands.length,
  aliases: Number(inv.aliasCount),
  cmdlet: {
    total: cmdletResults.length,
    verified: count(cmdletResults, "verified"),
    error: count(cmdletResults, "error"),
    crash: count(cmdletResults, "crash"),
    notSupported: count(cmdletResults, "not-supported"),
    untested: untested.length,
  },
  extra: {
    total: results.length - cmdletResults.length,
    verified: count(results.filter((r) => r.category !== "cmdlet"), "verified"),
    error: count(results.filter((r) => r.category !== "cmdlet"), "error"),
    crash: count(results.filter((r) => r.category !== "cmdlet"), "crash"),
    notSupported: count(results.filter((r) => r.category !== "cmdlet"), "not-supported"),
  },
};
console.log("\nSUMMARY " + JSON.stringify(summary, null, 2));
if (untested.length) {
  console.log("UNTESTED registered:", untested.map((c) => c.name).join(", "));
}

function esc(s) {
  return String(s ?? "").replaceAll("|", "\\|").replaceAll("\n", " ");
}
function row(r) {
  const detail =
    r.status === "verified"
      ? r.note
      : [r.note, (r.output || r.errors).split("\n")[0]].filter(Boolean).join(" — ");
  return `| ${esc(r.name)} | ${r.status} | \`${esc(r.code ?? "—")}\` | ${esc(detail)} |`;
}

if (write) {
  const byCategory = (cat) =>
    results
      .filter((r) => r.category === cat)
      .sort((a, b) => a.name.localeCompare(b.name));
  const titles = {
    language: "PowerShell language",
    dotnet: ".NET types and APIs",
    environment: "Providers, drives, environment",
    boundary: "Error and boundary conditions",
  };
  const matrix = [
    "# Support matrix",
    "",
    `pwsh-engine ${summary.engineVersion} / PowerShell ${summary.psVersion}, measured ${summary.date}`,
    "by running every probe below in the built engine (Node, one process",
    "per probe so crashes and hangs are isolated). Regenerate with",
    "`npm run probe:support -- --write`. Probe definitions live in",
    "`scripts/probe-definitions.mjs`; raw results in `probe-results.json`.",
    "",
    "Statuses: **verified** = probe succeeded with the expected output;",
    "**error** = probe failed with a PowerShell error and the engine",
    "survived; **crash** = probe trapped the wasm engine (session lost,",
    "the Worker API recovers automatically); **not-supported** =",
    "intentionally unavailable or interactive, not executed;",
    "**untested** = registered but no probe.",
    "",
    "Web probes run through a curl-backed HTTP bridge under Node; in the",
    "browser the same cmdlets use synchronous XMLHttpRequest and are",
    "subject to CORS, so browser results can differ for network items.",
    "Interactive behavior (prompts, GUI) cannot be measured this way and",
    "is marked not-supported rather than guessed.",
    "",
    "## Summary",
    "",
    `- Registered commands: ${summary.registeredCommands} (aliases: ${summary.aliases})`,
    `- Cmdlets/functions probed: ${summary.cmdlet.total} — verified ${summary.cmdlet.verified}, error ${summary.cmdlet.error}, crash ${summary.cmdlet.crash}, not-supported ${summary.cmdlet.notSupported}, untested ${summary.cmdlet.untested}`,
    `- Language/.NET/environment/boundary probes: ${summary.extra.total} — verified ${summary.extra.verified}, error ${summary.extra.error}, crash ${summary.extra.crash}, not-supported ${summary.extra.notSupported}`,
    "",
    "## Cmdlets and built-in functions",
    "",
    "See [cmdlets.md](cmdlets.md) for the full per-command table.",
    "",
    ...Object.entries(titles).flatMap(([cat, title]) => [
      `## ${title}`,
      "",
      "| Item | Status | Probe | Notes / observed result |",
      "|---|---|---|---|",
      ...byCategory(cat).map(row),
      "",
    ]),
    "## Not registered",
    "",
    "Checked with `Get-Command`; these are absent:",
    "",
    ...unsupportedRows.map(
      (r) => `- ${r.name}${r.registered ? " — unexpectedly registered" : ""}`,
    ),
    "",
  ];
  writeFileSync(join(root, "docs", "support-matrix.md"), matrix.join("\n"));

  const moduleOf = new Map(inv.commands.map((c) => [c.name, c.module]));
  const cmdletRows = [...cmdletResults].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const cmdlets = [
    "# Supported cmdlets",
    "",
    `pwsh-engine ${summary.engineVersion} / PowerShell ${summary.psVersion}, measured ${summary.date}.`,
    "Generated by `npm run probe:support -- --write`, which runs every",
    "probe below in the built engine, one process per probe. See",
    "[support-matrix.md](support-matrix.md) for status definitions and",
    "the language/.NET/environment tables.",
    "",
    `${summary.cmdlet.verified} verified, ${summary.cmdlet.error} error (engine survives), ${summary.cmdlet.crash} crash (session lost, Worker API recovers), ${summary.cmdlet.notSupported} not-supported, ${summary.cmdlet.untested} untested, out of ${summary.registeredCommands} registered commands.`,
    "",
    "| Cmdlet | Status | Probe | Notes / observed result |",
    "|---|---|---|---|",
    ...cmdletRows.map((r) =>
      row({ ...r, note: [moduleOf.get(r.name), r.note].filter(Boolean).join("; ") }),
    ),
    ...untested.map(
      (c) => `| ${esc(c.name)} | untested | \`—\` | ${esc(c.module)} |`,
    ),
    "",
    "## Not registered",
    "",
    "These cmdlets are not available (checked with `Get-Command`):",
    "",
    ...unsupportedRows.map(
      (r) => `- ${r.name}${r.registered ? " — unexpectedly registered" : ""}`,
    ),
    "",
    "Cmdlets from modules that are not part of the PowerShell SDK",
    "assemblies (CimCmdlets, NetAdapter, ScheduledTasks, PackageManagement,",
    "...) are not included. External processes, threading/jobs, remoting,",
    "and OS-specific operations remain unavailable in the browser even",
    "when the cmdlet is registered; the table above shows what actually",
    "happens when each one is invoked.",
    "",
  ];
  writeFileSync(join(root, "docs", "cmdlets.md"), cmdlets.join("\n"));
  writeFileSync(
    join(root, "docs", "probe-results.json"),
    JSON.stringify({ summary, unsupported: unsupportedRows, results: results.map((r) => ({ ...r, output: r.output.slice(0, 500) })) }, null, 2) + "\n",
  );
  console.log("wrote docs/support-matrix.md, docs/cmdlets.md, docs/probe-results.json");
}
process.exit(0);
