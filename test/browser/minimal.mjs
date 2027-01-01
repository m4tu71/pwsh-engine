import { EXISTING_CMDLET_PROBES, EXTRA_CMDLET_PROBES, EXTRA_PROBES } from "../../scripts/probe-definitions.mjs";

const cmdlets = new Map([...EXISTING_CMDLET_PROBES, ...EXTRA_CMDLET_PROBES]
  .map(([name, code, output]) => [name, { code, output }]));

function languageProbe(name) {
  const [, , code, output] = EXTRA_PROBES.find(([group, label]) => group === "language" && label === name);
  return { name, code, output };
}

const language = {
  variables: [{
    code: `New-Variable minimalConstant 40 -Option Constant
      try { $minimalConstant = 0 } catch { $_.FullyQualifiedErrorId }
      $minimalConstant + [int]'2'`,
    output: "VariableNotWritable\n42",
  }],
  operators: [
    languageProbe("operators arithmetic"),
    languageProbe("operators comparison"),
    languageProbe("ternary and null-coalescing"),
    { code: "(2 + 3 * 4 -eq 14) -and -not ($false -or (3 -gt 5))", output: "True" },
  ],
  strings: [
    languageProbe("regex -replace/-split"),
    { code: '$word = "世界"; "こんにちは、$word 🎉"', output: "こんにちは、世界 🎉" },
  ],
  control: [
    languageProbe("switch"),
    languageProbe("foreach/while/do"),
    { code: ":outer for ($i=1; $i -le 3; $i++) { foreach ($j in 1,2) { if ($i -eq 2) { continue outer }; $i } }", output: "1\n1\n3\n3" },
  ],
  arrays: [{
    code: "$matrix = [int[,]]::new(2,3); $matrix[1,2] = 40; $rows = @((1,2),(3,4,5)); $matrix[1,2] + $rows[0][1]; $rows[1][2]",
    output: "42\n5",
  }],
  hashtables: [{ code: "$h = @{ key = 40 }; $h['key'] += 2; $h.key", output: "42" }],
  objects: [{ code: "$item = [pscustomobject]@{ Value = 42 }; $item.Value", output: "42" }],
  properties: [languageProbe("PSObject.Properties enumeration")],
  methods: [languageProbe("PSObject.Methods enumeration")],
  functions: [
    languageProbe("deep recursion (bounded)"),
    { code: "$outer = 40; function Test-Scope { $outer = $outer + 2; $outer }; Test-Scope; $outer", output: "42\n40" },
  ],
  parameters: [{
    code: `function Add-Minimal { [CmdletBinding()] param([Parameter(Mandatory)][int]$Value, [int]$Step=1)
        $Value + $Step
      }
      $params = @{Value='40'; Step=2}; Add-Minimal @params; Add-Minimal -Value 2`,
    output: "42\n3",
  }],
  blocks: [languageProbe("closure")],
  classes: [languageProbe("class definition"), languageProbe("class inheritance")],
  enum: [languageProbe("enum definition")],
  pipeline: [{
    code: `function Test-Pipeline {
        param([Parameter(ValueFromPipeline)][int]$Value)
        begin { 'start'; $sum = 0 }
        process { $sum += $Value; $Value }
        end { "sum=$sum" }
      }
      1..3 | Test-Pipeline`,
    output: "start\n1\n2\n3\nsum=6",
  }],
  streams: [{ code: "(Write-Warning 'redirected' 3>&1).Message", output: "redirected" }],
  exceptions: [{ code: "try { throw 'expected' } catch { $_.Exception.Message } finally { 'done' }", output: "expected\ndone" }],
  strict: [
    languageProbe("strict mode uninitialized variable"),
    { code: "$null -eq $probeUninitializedVar", output: "True" },
  ],
  dynamic: [languageProbe("scriptblock create/invoke")],
};

// The matrix uses substring checks. Require complete output here and avoid
// assuming a particular calendar year, decimal separator or random draw.
const overrides = {
  "ForEach-Object": { output: "2\n4\n6" },
  "Where-Object": { output: "2\n4" },
  "Select-Object": { output: "a\nb" },
  "Sort-Object": { output: "1\n2\n3" },
  "Get-Alias": { code: "(Get-Alias write).Definition", output: "Write-Output" },
  "Clear-Variable": {
    code: "$probeClear = 1; Clear-Variable probeClear; $null -eq (Get-Variable probeClear -ErrorAction Stop).Value",
    output: "True",
  },
  "Remove-Variable": {
    code: "$probeRemove = 1; Remove-Variable probeRemove; @(Get-Variable -Name 'probeRemov*').Name -contains 'probeRemove'",
    output: "False",
  },
  "Write-Error": { code: "Write-Error 'minimal-error'; 'continued'", output: "continued", error: "minimal-error" },
  "Write-Warning": { code: "Write-Warning 'minimal-warning'", output: "", warning: "minimal-warning" },
  "ConvertTo-Json": { output: '{"a":1}' },
  "ConvertTo-Csv": { output: '"A"\n"1"' },
  "Get-Random": { code: "$r = Get-Random -Minimum 5 -Maximum 20; $r -is [int] -and $r -ge 5 -and $r -lt 20", output: "True" },
  "Get-Date": { code: "$d = Get-Date; $d -is [datetime] -and (Get-Date -Date $d -Format o) -eq $d.ToString('o')", output: "True" },
  "New-TimeSpan": { code: "(New-TimeSpan -Minutes 90).TotalMinutes -eq 90", output: "True" },
  "Measure-Command": {
    code: "$measured = 0; $elapsed = Measure-Command { $measured++ }; $measured -eq 1 -and $elapsed -is [timespan] -and $elapsed.Ticks -ge 0",
    output: "True",
  },
  // Allow timer granularity and scheduling delays without accepting a no-op.
  "Start-Sleep": {
    code: "$timer = [Diagnostics.Stopwatch]::StartNew(); Start-Sleep -Milliseconds 30; $timer.ElapsedMilliseconds -ge 15",
    output: "True",
  },
};

export function minimalCases(policy) {
  const cases = [];
  for (const { id, support } of policy.operations) {
    if (!id.startsWith("language.") || support !== "required") continue;
    for (const probe of language[id.slice("language.".length)]) {
      cases.push({ ...probe, operation: id, name: probe.name ?? id });
    }
  }
  cases.push({ name: "seed session", code: "$minimalMarker = 40", output: "" });
  for (const { name, tier, support } of policy.commands) {
    if (support !== "required") continue;
    cases.push({ name, tier, ...cmdlets.get(name), ...overrides[name] });
    if (name === "Write-Host") {
      cases.push({ name: "Write-Host variable", code: "$display = '値42'; Write-Host $display", output: "値42" });
    }
    if (name === "Write-Error") {
      cases.push({ name: "after Write-Error", code: "$minimalMarker + 2", output: "42" });
    }
  }
  cases.push(
    { name: "terminating error", code: "throw 'minimal-throw'", error: "minimal-throw", output: "" },
    { name: "after throw", code: "$minimalMarker + 3", output: "43" },
  );
  return cases;
}

export function matches(probe, result) {
  if (result.crashed || result.output.trim().replaceAll("\r\n", "\n") !== probe.output ||
      result.warnings.trim() !== (probe.warning ?? "")) return false;
  if (!probe.error) return !result.hadErrors && !result.errors && !result.errorDetails.length;
  return result.hadErrors && result.errors.includes(probe.error) &&
    result.errorDetails.length === 1 && result.errorDetails[0].message === probe.error;
}
