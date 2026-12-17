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
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPwshEngine } from "../dist/index.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Node has no XMLHttpRequest; provide the engine's synchronous HTTP
// bridge via curl so the web cmdlet probes can run. In the browser
// the bridge is a synchronous XMLHttpRequest (see src/core.ts).
if (typeof globalThis.__pwshHttpSync !== "function") {
  globalThis.__pwshHttpSync = (requestJson) => {
    const req = JSON.parse(requestJson);
    const args = ["-sS", "-i", "-L", "-X", req.method];
    for (const [k, v] of Object.entries(req.headers)) {
      args.push("-H", `${k}: ${v}`);
    }
    if (req.bodyBase64) args.push("--data-binary", "@-");
    args.push(req.uri);
    const r = spawnSync("curl", args, {
      input: req.bodyBase64
        ? Buffer.from(req.bodyBase64, "base64")
        : undefined,
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.error) return JSON.stringify({ error: String(r.error) });
    let out = r.stdout;
    let head = "";
    let body = out;
    for (;;) {
      const text = out.toString("latin1");
      const m = text.match(/\r?\n\r?\n/);
      if (!m || !text.startsWith("HTTP/")) break;
      head = text.slice(0, m.index);
      body = out.subarray(m.index + m[0].length);
      const code = parseInt(head.split(" ")[1], 10);
      if (head.includes("Connection Established") || (code >= 300 && code < 400)) {
        out = body;
        continue;
      }
      break;
    }
    const lines = head.split(/\r?\n/);
    const headers = {};
    for (const line of lines.slice(1)) {
      const i = line.indexOf(":");
      if (i > 0) {
        headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
      }
    }
    return JSON.stringify({
      status: parseInt(lines[0].split(" ")[1], 10),
      statusText: lines[0].split(" ").slice(2).join(" "),
      headers,
      bodyBase64: body.toString("base64"),
    });
  };
}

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
  ["Write-Host", "Write-Host 'hello-host'", "hello-host"],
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
  ["Remove-Item", "$null = New-Item -ItemType File -Path /work/probe-remove.txt -Force; Remove-Item /work/probe-remove.txt; Test-Path /work/probe-remove.txt", "False"],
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
  ["Out-File", "'file-value' | Out-File /work/probe-out.txt; Get-Content /work/probe-out.txt", "file-value"],
  ["Export-Csv", "[pscustomobject]@{ A = 1 } | Export-Csv /work/out.csv -NoTypeInformation; Get-Content /work/out.csv", '"A"'],
  ["Import-Csv", "[pscustomobject]@{ A = 1 } | Export-Csv /work/in.csv -NoTypeInformation; (Import-Csv /work/in.csv).A", "1"],
  ["Export-Clixml", "@{ a = 1 } | Export-Clixml /work/out.xml; Test-Path /work/out.xml", "True"],
  ["Import-Clixml", "@{ a = 1 } | Export-Clixml /work/in.xml; (Import-Clixml /work/in.xml).a", "1"],
  ["ConvertTo-CliXml", "(@{ a = 1 } | ConvertTo-CliXml) -match 'Objs'", "True"],
  ["ConvertFrom-CliXml", "((@{ a = 1 } | ConvertTo-CliXml) | ConvertFrom-CliXml).a", "1"],
  ["Import-PowerShellDataFile", "Set-Content /work/data.psd1 '@{ a = 1 }'; (Import-PowerShellDataFile /work/data.psd1).a", "1"],
  ["Get-PSProvider", "(Get-PSProvider FileSystem).Name", "FileSystem"],
  ["New-PSDrive", "$null = New-PSDrive -Name probe -PSProvider FileSystem -Root /work; Set-Content probe:drive.txt 'drive-value'; Get-Content probe:drive.txt", "drive-value"],
  ["Remove-PSDrive", "Remove-PSDrive probe; @(Get-PSDrive | Where-Object Name -eq 'probe').Count", "0"],
  ["Copy-Item", "Set-Content /work/copy-src.txt 'x'; Copy-Item /work/copy-src.txt /work/copy-dst.txt; Test-Path /work/copy-dst.txt", "True"],
  ["Write-Information", "Write-Information 'info-value' -InformationAction Continue", "info-value"],
  ["Get-Help", "(Get-Help Get-ChildItem).Name", "Get-ChildItem", "Syntax help only; no help content files are shipped."],
  ["Get-Module", "@(Get-Module).Count -ge 0", "True"],
  ["Import-Module", "Set-Content /work/probe-mod.psm1 'function Get-ProbeValue { 42 }'; Import-Module /work/probe-mod.psm1; Get-ProbeValue", "42"],
  ["New-Guid", "(New-Guid).ToString().Length", "36"],
  ["Join-String", "1..3 | Join-String -Separator ','", "1,2,3"],
  ["ConvertTo-Xml", "([pscustomobject]@{ A = 1 } | ConvertTo-Xml -As String) -match 'Property'", "True"],
  ["Export-Alias", "Export-Alias /work/aliases.txt; Test-Path /work/aliases.txt", "True"],
  ["Get-Error", "Get-Error -Newest 1 | Out-String", null],
  ["Test-Json", "'{\"a\":1}' | Test-Json", "True"],
  ["Format-Hex", "('AB' | Format-Hex | Out-String) -match '41 42'", "True"],
  ["Format-Wide", "1..3 | Format-Wide | Out-String", "1"],
  ["Format-Custom", "[pscustomobject]@{ A = 1 } | Format-Custom | Out-String", "A"],
  ["Clear-Variable", "$probeClear = 1; Clear-Variable probeClear; $null -eq $probeClear", "True"],
  ["New-Variable", "New-Variable probeNew 5; $probeNew", "5"],
  ["Remove-Variable", "$probeRemove = 1; Remove-Variable probeRemove; Test-Path Variable:probeRemove", "False"],
  ["Get-UICulture", "(Get-UICulture).Name -is [string]", "True"],
  ["New-TimeSpan", "(New-TimeSpan -Minutes 90).TotalHours", "1.5"],
  ["Convert-Path", "Convert-Path /work", "/work"],
  ["Get-ItemPropertyValue", "(Get-ItemPropertyValue /work -Name Name)", "work"],
  ["Get-ExecutionPolicy", "(Get-ExecutionPolicy).ToString().Length -gt 0", "True"],
  ["ConvertTo-SecureString", "('secret' | ConvertTo-SecureString -AsPlainText -Force).Length", "6"],
  ["Get-SecureRandom", "Get-SecureRandom -Minimum 1 -Maximum 2", "1"],
  ["Start-Transcript", "Start-Transcript /work/transcript.txt | Out-Null; 'started'", "started"],
  ["Stop-Transcript", "Stop-Transcript | Out-Null; Test-Path /work/transcript.txt", "True"],
  ["Get-History", "@(Get-History).Count -ge 0", "True"],
  ["Get-PSCallStack", "@(Get-PSCallStack).Count -ge 1", "True"],
  ["Invoke-Command", "Invoke-Command -ScriptBlock { 1 + 1 }", "2", "Local script blocks only; remoting is unavailable."],
  ["Get-Runspace", "@(Get-Runspace).Count -ge 1", "True"],
  ["New-TemporaryFile", "(New-TemporaryFile).Name.Length -gt 0", "True"],
  ["Select-Xml", "('<root><a>1</a></root>' | Select-Xml -XPath '/root/a').Node.InnerText", "1"],
  ["Import-LocalizedData", "New-Item -ItemType Directory -Path /work/en-US -Force | Out-Null; Set-Content /work/en-US/probe.psd1 '@{ msg = \"hello\" }'; (Import-LocalizedData -BaseDirectory /work -FileName probe.psd1 -UICulture en-US).msg", "hello"],
  ["Compress-Archive", "Set-Content /work/arc-probe.txt 'arc-value'; Compress-Archive -Path /work/arc-probe.txt -DestinationPath /work/arc-probe.zip -Force; (Get-Item /work/arc-probe.zip).Length -gt 0", "True", "Engine implementation (Microsoft.PowerShell.Archive is not in the SDK)."],
  ["Expand-Archive", "Expand-Archive -Path /work/arc-probe.zip -DestinationPath /work/arc-extracted -Force; Get-Content /work/arc-extracted/arc-probe.txt", "arc-value", "Engine implementation (Microsoft.PowerShell.Archive is not in the SDK)."],
  ["Invoke-RestMethod", "(Invoke-RestMethod https://example.com) -match 'Example Domain'", "True", "Engine replacement via synchronous XMLHttpRequest; subject to CORS in the browser. Probe requires network access."],
  ["Invoke-WebRequest", "(Invoke-WebRequest https://example.com).StatusCode", "200", "Engine replacement via synchronous XMLHttpRequest; subject to CORS in the browser. Probe requires network access."],
];

// Notable cmdlets that are intentionally not registered.
const UNSUPPORTED = [
  "Get-Service",
  "Get-CimInstance",
  "Get-WinEvent",
  "Get-NetAdapter",
  "Resolve-DnsName",
  "Get-ComputerInfo",
  "Get-ScheduledTask",
  "New-SelfSignedCertificate",
];

const engine = await createPwshEngine();
const psVersion = engine
  .execute("$PSVersionTable.PSVersion.ToString()")
  .output.trim();
const registeredList = engine
  .execute(
    "Get-Command | ForEach-Object { $_.Name + '|' + $_.ModuleName }",
  )
  .output.split(/\s+/)
  .filter(Boolean)
  .map((line) => {
    const [name, module] = line.split("|");
    return { name, module: module ?? "" };
  });
const registered = new Set(registeredList.map((c) => c.name));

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

const probedNames = new Set(rows.map((r) => r.name));
for (const { name, module } of registeredList) {
  if (!probedNames.has(name)) {
    rows.push({ name, status: "registered", code: "—", note: module });
  }
}
rows.sort((a, b) => a.name.localeCompare(b.name));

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
    `${verified} verified by probe, ${rows.filter((r) => r.status === "registered").length} registered without a probe, ${rows.filter((r) => r.status === "failed").length} known broken, ${rows.filter((r) => r.status === "not probed").length} not probed, out of ${rows.length} registered cmdlets.`,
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
    "Cmdlets from modules that are not part of the PowerShell SDK",
    "assemblies (Archive, CimCmdlets, NetAdapter, ScheduledTasks, ...)",
    "are not included. External processes, threading/jobs, remoting,",
    "and OS-specific operations remain unavailable in the browser even",
    "when the cmdlet is registered; see [architecture.md](architecture.md). Language",
    "features (pipelines, classes, `try`/`catch`, string interpolation,",
    "etc.) come from the PowerShell engine itself and are not listed here.",
    "",
  ];
  writeFileSync(join(root, "docs", "cmdlets.md"), lines.join("\n"));
  console.log("wrote docs/cmdlets.md");
}

// The browser-wasm runtime keeps the Node process alive; exit explicitly.
process.exit(0);
