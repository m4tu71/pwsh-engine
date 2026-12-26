// Use the same scripts and keep the complete ExecuteResult for both public APIs.
const commands = [
  ["Invoke-RestMethod", "Utility"],
  ["Invoke-WebRequest", "Utility"],
  ["Compress-Archive", "Archive"],
  ["Expand-Archive", "Archive"],
];

const registrationScript = commands.map(([name]) =>
  `Get-Command -All -CommandType Cmdlet -Name ${name} | ForEach-Object {
    "$($_.Name) $($_.ModuleName) $($_.ImplementingType.FullName)"
  }`
).join("\n");
const registrationOutput = commands.map(([name, module]) =>
  `${name} Microsoft.PowerShell.${module} ExtraCmdlets.${name.replace("-", "")}Command`
).join("\n");

export async function checkRuntime(engine) {
  const results = {};
  async function check(name, code, expected) {
    const result = await engine.execute(code);
    results[name] = result;
    if (result.crashed || result.hadErrors || result.errorDetails.length ||
        result.errors || result.output.trim() !== expected) {
      throw new Error(`${name}: ${JSON.stringify(result)}`);
    }
  }

  await check("output", "$baselineValue = 40; 'ready'; 6 * 7", "ready\n42");
  await check("retained", "$baselineValue + 2", "42");
  await check("registration", registrationScript, registrationOutput);

  const error = await engine.execute("\n  throw 'baseline-error'");
  results.error = error;
  const [detail] = error.errorDetails;
  if (error.crashed || !error.hadErrors || !error.errors.includes("baseline-error") ||
      error.errorDetails.length !== 1 || detail.message !== "baseline-error" ||
      !detail.category || !detail.fullyQualifiedErrorId || !detail.exceptionType ||
      detail.line !== 2 || detail.column !== 3 || !detail.positionMessage) {
    throw new Error(`error: ${JSON.stringify(error)}`);
  }

  await engine.reset();
  await check("reset", "$null -eq $baselineValue", "True");
  await check("registrationAfterReset", registrationScript, registrationOutput);
  await check("redirection", "'redirected' > /work/baseline.txt; Get-Content /work/baseline.txt", "redirected");
  await check("csv", `
    [pscustomobject]@{ A = 'one,two' } | Export-Csv /work/baseline.csv -NoTypeInformation
    (Import-Csv /work/baseline.csv).A
  `, "one,two");
  return results;
}
