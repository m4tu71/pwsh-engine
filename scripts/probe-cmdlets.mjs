// Probes every registered cmdlet in the built engine and generates
// docs/cmdlets.md, the supported-cmdlet table.
//
//   npm run build
//   npm run probe:cmdlets          # print results
//   npm run probe:cmdlets -- --write   # also write docs/cmdlets.md
//
// A cmdlet counts as "verified" only when its probe runs without errors
// and the output contains the expected text. Registration alone (being
// listed by Get-Command) is reported separately.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPwshEngine } from "../dist/index.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// name, probe code, expected substring in output (null = no check)
const PROBES = [
  ["ForEach-Object", "1..3 | ForEach-Object { $_ * 2 }", "6"],
  ["Where-Object", "1..5 | Where-Object { $_ % 2 -eq 0 }", "4"],
  ["Select-Object", "'a','b','c' | Select-Object -First 2", "b"],
  ["Sort-Object", "3,1,2 | Sort-Object", "1"],
  ["Measure-Object", "(1..3 | Measure-Object -Sum).Sum", "6"],
  ["Group-Object", "('a','a','b' | Group-Object | Sort-Object Count -Descending)[0].Count", "2"],
  ["Tee-Object", "$null = 1..2 | Tee-Object -Variable probeTee; $probeTee -join ','", "1,2"],
  ["Compare-Object", "(Compare-Object @(1,2) @(2,3)).Count", "2"],
  ["Add-Member", "$o = [pscustomobject]@{ A = 1 }; $o | Add-Member NoteProperty B 2; $o.B", "2"],
  ["Get-Member", "('x' | Get-Member -Name Length).Name", "Length"],
  ["Get-Command", "(Get-Command Get-ChildItem).Name", "Get-ChildItem"],
  ["Get-Unique", "(1,1,2 | Get-Unique) -join ','", "1,2"],
  ["Out-String", "('probe' | Out-String).Trim()", "probe"],
  ["Format-Table", "[pscustomobject]@{ A = 1 } | Format-Table | Out-String", "A"],
  ["Format-List", "[pscustomobject]@{ A = 1 } | Format-List | Out-String", "A : 1"],
  ["Write-Host", "Write-Host 'hello-host'", "hello-host", "Registered but currently fails with a GetCurrentThreadId error (no custom PSHost yet)."],
  ["Write-Output", "Write-Output 'hello-output'", "hello-output"],
  ["Read-Host", null, null, "Interactive input; not probed. The host has no prompt UI, so treat as unsupported in practice."],
  ["ConvertTo-Json", "@{ a = 1 } | ConvertTo-Json -Compress", '"a":1'],
  ["ConvertFrom-Json", "('{\"a\": 1}' | ConvertFrom-Json).a", "1"],
  ["ConvertTo-Csv", "[pscustomobject]@{ A = 1 } | ConvertTo-Csv -NoTypeInformation", '"A"'],
  ["ConvertFrom-Csv", "(\"A`n1\" | ConvertFrom-Csv).A", "1"],
  ["Get-Date", "Get-Date -Format yyyy", "20"],
  ["Get-Random", "Get-Random -Minimum 1 -Maximum 2", "1"],
  ["New-Object", "(New-Object System.Version '1.2').Major", "1"],
  ["Invoke-Expression", "Invoke-Expression '1 + 1'", "2"],
  ["Get-Variable", "$probeVar = 42; (Get-Variable probeVar).Value", "42"],
  ["Set-Variable", "Set-Variable probeVar2 7; $probeVar2", "7"],
  ["Get-Alias", "Set-Alias probeAlias Get-Date; (Get-Alias probeAlias).Definition", "Get-Date"],
  ["Set-Alias", "Set-Alias probeAlias2 Get-Date; probeAlias2 -Format yyyy", "20"],
  ["Get-Host", "(Get-Host).Name", null],
  ["Get-ChildItem", "@(Get-ChildItem /).Count -ge 1", "True"],
  ["Get-Item", "(Get-Item /work).Name", "work"],
  ["New-Item", "(New-Item -ItemType File -Path /work/probe-new.txt -Force).Name", "probe-new.txt"],
  ["Remove-Item", "$null = New-Item -ItemType File -Path /work/probe-remove.txt -Force; Remove-Item /work/probe-remove.txt; Test-Path /work/probe-remove.txt", "False", "Registered but currently fails with Arg_NullReferenceException and does not delete. [System.IO.File]::Delete works."],
  ["Get-Content", "Set-Content /work/probe-content.txt 'hello-content'; Get-Content /work/probe-content.txt", "hello-content"],
  ["Set-Content", "Set-Content /work/probe-set.txt 'set-value'; Get-Content /work/probe-set.txt", "set-value"],
  ["Test-Path", "Test-Path /work", "True"],
  ["Get-Location", "(Get-Location).Path", "/work"],
  ["Set-Location", "Set-Location /; (Get-Location).Path; Set-Location /work", "/"],
  ["Join-Path", "Join-Path /work 'a.txt'", "/work/a.txt"],
  ["Split-Path", "Split-Path /work/a.txt -Leaf", "a.txt"],
  ["Resolve-Path", "(Resolve-Path /work).Path", "/work"],
  ["Out-Null", "1..3 | Out-Null; 'done'", "done"],
  ["Move-Item", "Set-Content /work/mv-src.txt 'move-value'; Move-Item /work/mv-src.txt /work/mv-dst.txt; (Test-Path /work/mv-src.txt).ToString() + (Get-Content /work/mv-dst.txt)", "Falsemove-value"],
  ["Rename-Item", "Set-Content /work/old.txt 'x'; Rename-Item /work/old.txt new.txt; Test-Path /work/new.txt", "True"],
  ["Add-Content", "Set-Content /work/add.txt 'a'; Add-Content /work/add.txt 'b'; (Get-Content /work/add.txt) -join ','", "a,b"],
  ["Clear-Content", "Set-Content /work/clear.txt 'x'; Clear-Content /work/clear.txt; @(Get-Content /work/clear.txt).Count", "0"],
  ["Select-String", "'hello world' | Select-String 'world' | ForEach-Object { $_.Line }", "hello world", "Pipeline input works; -Path fails (provider cannot open files)."],
  ["Write-Warning", "Write-Warning 'warn-value' -WarningVariable probeWarn; $probeWarn", "warn-value"],
  ["Write-Verbose", "$VerbosePreference = 'Continue'; Write-Verbose 'verbose-value'", "verbose-value"],
  ["Write-Debug", "$DebugPreference = 'Continue'; Write-Debug 'debug-value'", "debug-value"],
  ["Write-Error", "Write-Error 'error-value' -ErrorAction SilentlyContinue -ErrorVariable probeErr; $probeErr[0].Exception.Message", "error-value", "Writes to the error stream, so hadErrors is expected.", true],
  ["Start-Sleep", "Start-Sleep -Milliseconds 1; 'slept'", "slept", "Blocks the executing thread; use the Worker API for long sleeps."],
  ["Get-FileHash", "Set-Content /work/hash.txt 'x' -NoNewline; (Get-FileHash /work/hash.txt).Hash.Length", "64"],
  ["Measure-Command", "(Measure-Command { 1 + 1 }).TotalMilliseconds -ge 0", "True"],
  ["Push-Location", "Push-Location /; (Get-Location).Path", "/"],
  ["Pop-Location", "Pop-Location; (Get-Location).Path", "/work"],
  ["Get-PSDrive", "(Get-PSDrive | Where-Object Name -eq '/').Name", "/"],
  ["Get-Culture", "(Get-Culture).Name -is [string]", "True"],
  ["ConvertTo-Html", "[pscustomobject]@{ A = 1 } | ConvertTo-Html -Fragment", "<table>"],
  ["ConvertFrom-StringData", "(ConvertFrom-StringData 'a=1').a", "1"],
  ["Set-StrictMode", "Set-StrictMode -Version Latest; 'strict'; Set-StrictMode -Off", "strict"],
  ["Get-Verb", "(Get-Verb Get).Verb", "Get"],
  ["Get-TimeZone", "(Get-TimeZone).Id -is [string]", "True"],
  ["Get-ItemProperty", "(Get-ItemProperty /work).PSChildName", "work"],
  ["Set-ItemProperty", "Set-Content /work/prop.txt 'x'; Set-ItemProperty /work/prop.txt -Name IsReadOnly -Value $true; (Get-Item /work/prop.txt).IsReadOnly", "True"],
];

// Notable cmdlets that are intentionally not registered.
const UNSUPPORTED = [
  "Copy-Item",
  "Out-File",
  "Export-Csv",
  "Import-Csv",
  "Write-Information",
  "Get-Process",
  "Start-Process",
  "Invoke-RestMethod",
  "Invoke-WebRequest",
  "Import-Module",
  "Get-Help",
  "Start-Job",
  "Get-Credential",
];

const engine = await createPwshEngine();
const psVersion = engine
  .execute("$PSVersionTable.PSVersion.ToString()")
  .output.trim();
const registered = new Set(
  engine
    .execute("Get-Command | ForEach-Object { $_.Name }")
    .output.split(/\s+/)
    .filter(Boolean),
);

const rows = [];
for (const [name, code, expected, note, allowErrors] of PROBES) {
  if (code === null) {
    rows.push({ name, status: "not probed", code: "—", note: note ?? "" });
    continue;
  }
  const result = engine.execute(code);
  const output = result.output.trim();
  const ok =
    (allowErrors || !result.hadErrors) &&
    (expected === null || output.includes(expected));
  rows.push({
    name,
    status: ok ? "verified" : "failed",
    code,
    note: ok
      ? (note ?? "")
      : note ?? `output: ${output || "(empty)"} errors: ${result.errors.trim() || "(none)"}`,
  });
}

const unsupportedRows = UNSUPPORTED.map((name) => ({
  name,
  registered: registered.has(name),
}));

for (const row of rows) {
  console.log(`${row.status.padEnd(10)} ${row.name}${row.note ? ` — ${row.note}` : ""}`);
}
console.log(
  `registered in session: ${[...registered].sort().join(", ")}`,
);
console.log(
  `unsupported check: ${unsupportedRows.map((r) => `${r.name}=${r.registered ? "REGISTERED?!" : "absent"}`).join(", ")}`,
);

if (process.argv.includes("--write")) {
  const verified = rows.filter((r) => r.status === "verified").length;
  const lines = [
    "# Supported cmdlets",
    "",
    `pwsh-engine ${engine.version} / PowerShell ${psVersion}. Generated by`,
    "`npm run probe:cmdlets -- --write`, which runs every probe below in",
    "the built engine. A cmdlet is **verified** only when its probe runs",
    "without errors and produces the expected output; registration alone",
    "does not count.",
    "",
    `${verified} of ${rows.length} registered cmdlets verified.`,
    "",
    "| Cmdlet | Status | Probe | Notes |",
    "|---|---|---|---|",
    ...rows.map(
      (r) =>
        `| ${r.name} | ${r.status} | \`${r.code.replaceAll("|", "\\|")}\` | ${r.note} |`,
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
    "OS-specific and network cmdlets, external processes, and threading",
    "are out of scope; see [architecture.md](architecture.md). Language",
    "features (pipelines, classes, `try`/`catch`, string interpolation,",
    "etc.) come from the PowerShell engine itself and are not listed here.",
    "",
  ];
  writeFileSync(join(root, "docs", "cmdlets.md"), lines.join("\n"));
  console.log("wrote docs/cmdlets.md");
}

// The browser-wasm runtime keeps the Node process alive; exit explicitly.
process.exit(0);
