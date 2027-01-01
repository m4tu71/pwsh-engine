export async function checkParameters(engine) {
  function check(ok, data) {
    if (!ok) throw new Error(JSON.stringify(data));
  }

  async function output(code, parameters, expected) {
    const result = await engine.execute(code, { parameters });
    check(!result.hadErrors && result.output.trim() === expected, result);
  }

  await output("$global:marker4 = 0; 42", undefined, "42");
  const analysis = await engine.analyze(`param(
    [Parameter(Mandatory)][ValidateSet('a','猫')][string]$Name,
    [ValidateRange(-1,5)][int]$Count = 2,
    [switch]$Flag = $false,
    [string[]]$List = @('x','y'),
    $Other = $null,
    [ValidateScript({$global:marker4 = 1})]$Expr = $($global:marker4 = 2)
  )
  $global:marker4 = 3
  function Inner { param($Hidden) }`);
  const [name, count, flag, list, other, expr] = analysis.parameters;
  check(!analysis.diagnostics.length && analysis.parameters.length === 6 &&
    name.name === "Name" && name.mandatory && name.typeName === "string" &&
    name.validation.values.join() === "a,猫" &&
    count.validation.min === -1 && count.validation.max === 5 && count.defaultValue === 2 &&
    flag.typeName === "switch" && flag.defaultValue === false &&
    list.typeName === "string[]" && list.defaultValue.join() === "x,y" &&
    other.defaultValue === null && expr.defaultExpression === "$($global:marker4 = 2)", analysis);
  await output("$global:marker4", undefined, "0");

  const syntax = await engine.analyze("param()\n  )");
  check(syntax.diagnostics.some(d => d.severity === "error" && d.line === 2 && d.column === 3), syntax);
  const unsupported = await engine.analyze("param([Parameter(ParameterSetName='a')]$X) dynamicparam {}");
  check(unsupported.diagnostics.filter(d => d.severity === "warning").length === 2, unsupported);

  const code = "param($Value = (6 * 7)) $PSBoundParameters.ContainsKey('Value'); $null -eq $Value; \"<$Value>\"";
  await output(code, {}, "False\nFalse\n<42>");
  await output(code, { Value: null }, "True\nTrue\n<>");
  await output(code, { Value: "" }, "True\nFalse\n<>");
  const literal = "日本語'\"; $(throw 'injected')";
  await output(code, { Value: literal }, "True\nFalse\n<" + literal + ">");
  await output("param([switch]$Flag = $true, [bool]$Enabled) $Flag.IsPresent; $Enabled",
    { Flag: false, Enabled: false }, "False\nFalse");
  await output("param([string[]]$A,[int[]]$B,$C) $A -join ','; $B -join ','; $C.Length",
    { A: ["a", "猫"], B: [1, 2], C: [] }, "a,猫\n1,2\n0");

  await output("param([switch]$Flag, [double]$Factor) $Flag.IsPresent; $Factor * 2",
    { Flag: true, Factor: 1.5 }, "True\n3");

  const malformed = await engine.execute("param($x, )", { parameters: {} });
  check(malformed.hadErrors && !malformed.crashed &&
    malformed.errorDetails[0]?.category === "ParserError", malformed);
  const invalidChoice = await engine.execute("param([ValidateSet('a','b')]$Choice) $Choice",
    { parameters: { Choice: "c" } });
  check(invalidChoice.hadErrors && !invalidChoice.crashed &&
    invalidChoice.errorDetails[0]?.category === "InvalidData", invalidChoice);

  const required = "param([Parameter(Mandatory=$true)][ValidateRange(1,3)][int]$N) $N";
  for (const [parameters, id] of [
    [{}, "MissingMandatoryParameter"],
    [{ N: 4 }, "ParameterArgumentValidationError"],
  ]) {
    const result = await engine.execute(required, { parameters, timeoutMs: 5000 });
    check(result.hadErrors && !result.crashed && !result.output &&
      result.errorDetails[0]?.fullyQualifiedErrorId === id, result);
  }
  await output(required, { n: 3 }, "3");
  await output("$global:marker4", undefined, "0");
}
