import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const policy = JSON.parse(readFileSync(new URL("../policy/minimal.json", import.meta.url), "utf8"));

// Independent acceptance lists from #21. Counts alone would miss substitutions.
const tiers = [
  `ForEach-Object Where-Object Select-Object Get-Member Add-Member New-Object
   Sort-Object Measure-Object Group-Object Compare-Object Get-Unique Get-Variable
   Set-Variable New-Variable Remove-Variable Clear-Variable Set-StrictMode
   Invoke-Expression Invoke-Command Get-Command Get-Alias Write-Output Write-Host
   Write-Error Write-Warning Out-String Out-Null`,
  `Select-String Join-String ConvertTo-Json ConvertFrom-Json ConvertTo-Csv
   ConvertFrom-Csv Get-Random Get-Date New-TimeSpan Measure-Command Start-Sleep`,
];

function fields(row, names) {
  assert.deepEqual(Object.keys(row).sort(), names.split(" ").sort(), JSON.stringify(row));
}

function index(rows, key) {
  const map = new Map();
  for (const row of rows) {
    const id = key(row);
    assert.equal(typeof id, "string");
    assert.match(id, /^\S+$/);
    assert(!map.has(id.toLowerCase()), `Duplicate: ${id}`);
    map.set(id.toLowerCase(), row);
  }
  return map;
}

function validate(p) {
  fields(p, "schemaVersion profile supportLevels measurementStatuses defaultSupport defaultMeasurement implementations providers commands limitations operations");
  assert.equal(p.schemaVersion, 1);
  assert.equal(p.profile, "minimal");
  assert.deepEqual(p.supportLevels, ["required", "best-effort", "unsupported", "excluded", "unknown"]);
  assert.deepEqual(p.measurementStatuses, ["verified", "error", "crash", "not-supported", "untested"]);
  assert.equal(p.defaultSupport, "unknown");
  assert.equal(p.defaultMeasurement, "untested");
  assert.deepEqual(p.implementations, ["sdk", "compatibility", "extension"]);

  const providers = index(p.providers, row => row.id);
  for (const row of p.providers) {
    fields(row, "id implementation bundled enabled");
    assert(p.implementations.includes(row.implementation));
    assert(!(row.enabled && !row.bundled), `Enabled but absent: ${row.id}`);
    const sdk = row.id === "SDK";
    assert.equal(row.bundled, sdk, row.id);
    assert.equal(row.enabled, sdk, row.id);
    assert.equal(row.implementation, sdk ? "sdk" : "compatibility");
  }
  assert.deepEqual([...providers.keys()].sort(), ["archive", "sdk", "web"]);

  const commands = index(p.commands, row => row.name);
  const operations = index(p.operations, row => row.id);
  for (const row of [...p.commands, ...p.operations]) {
    assert(p.supportLevels.includes(row.support), `Invalid support: ${row.support}`);
    assert.equal(typeof row.scope, "string");
    assert.match(row.scope, /\S/);
  }
  for (const row of p.commands) {
    const provider = providers.get(row.provider.toLowerCase());
    assert(provider && provider.id === row.provider, `Unknown provider: ${row.provider}`);
    assert.equal(row.support === "excluded", !provider.bundled, row.name);
    if (row.support === "required") {
      fields(row, "name provider tier support scope");
      assert(provider.enabled && [1, 2].includes(row.tier), row.name);
    } else {
      fields(row, "name provider support scope");
    }
  }
  for (const [i, names] of tiers.entries()) {
    const actual = p.commands.filter(row => row.tier === i + 1).map(row => row.name);
    assert.deepEqual(actual.sort(), names.split(/\s+/).sort(), `Tier ${i + 1}`);
  }

  for (const name of ["Read-Host", "Invoke-WebRequest", "Invoke-RestMethod"]) {
    assert.equal(commands.get(name.toLowerCase())?.support, "unsupported", name);
  }
  for (const name of ["Compress-Archive", "Expand-Archive"]) {
    assert.equal(commands.get(name.toLowerCase())?.provider, "Archive", name);
  }

  const limits = index(p.limitations, row => row.command + "/" + row.operation);
  for (const row of p.limitations) {
    fields(row, "command operation support");
    const cmd = commands.get(row.command.toLowerCase());
    assert(cmd && cmd.support === "required", `Invalid command: ${row.command}`);
    assert(["best-effort", "unsupported"].includes(row.support), row.operation);
  }
  for (const flag of ["separator", "nonewline", "foregroundcolor", "backgroundcolor"]) {
    assert.equal(limits.get("write-host/-" + flag)?.support, "best-effort", flag);
  }
  for (const key of ["foreach-object/-parallel", "invoke-command/remoting"]) {
    assert.equal(limits.get(key)?.support, "unsupported", key);
  }

  for (const row of p.operations) {
    fields(row, "id support scope");
    assert.match(row.id, /^(language|dotnet|runtime|io|fs|modules)\.[a-z][a-zA-Z0-9]*$/);
  }
  // Pin the guarantees independently of measurements, including currently
  // untested operations. A failing probe must not silently lower the policy.
  const expected = {
    required: {
      language: `variables operators strings control arrays hashtables objects properties methods
        functions parameters blocks classes enum pipeline streams exceptions strict dynamic`,
      dotnet: `primitives math decimal bigInteger object array type convert string stringBuilder
        encoding regex dateTime dateTimeOffset timeSpan guid random version arrayList hashtable
        orderedDictionary list dictionary hashSet queue stack memoryStream`,
      runtime: "direct worker session reset cancel timeout errors",
      io: "text host",
      fs: "memory",
      modules: "sdk",
    },
    "best-effort": {
      dotnet: "reflection linq json xml filesystem streams compression cryptography",
      io: "streamOrder",
      fs: "multipleFiles",
      modules: "external",
    },
    unsupported: { io: "stdin interactive" },
    excluded: { io: "objects", fs: "javascript persistence", modules: "dynamicDll" },
  };
  for (const [support, domains] of Object.entries(expected)) {
    for (const [domain, names] of Object.entries(domains)) {
      for (const name of names.split(/\s+/)) {
        const id = domain + "." + name;
        assert.equal(operations.get(id.toLowerCase())?.support, support, id);
      }
    }
  }
}

test("Minimal policy matches the two required tiers and operation constraints", () => {
  validate(policy);
});

for (const [name, change, error] of [
  ["case-insensitive duplicate command", p => p.commands.push({ ...p.commands[0], name: "FOREACH-OBJECT" }), /Duplicate/],
  ["duplicate operation", p => p.operations.push(p.operations[0]), /Duplicate/],
  ["duplicate limitation", p => p.limitations.push(p.limitations[0]), /Duplicate/],
  ["unknown provider", p => { p.commands[0].provider = "missing"; }, /Unknown provider/],
  ["dangling command", p => { p.limitations[0].command = "Missing"; }, /Invalid command/],
  ["enabled unbundled feature", p => { p.providers.find(x => x.id === "Web").enabled = true; }, /Enabled but absent/],
  ["measurement as guarantee", p => { p.operations[0].support = "verified"; }, /Invalid support/],
  ["downgraded basic host output", p => {
    p.operations.find(x => x.id === "io.host").support = "best-effort";
  }, /io.host/],
  ["missing Write-Host", p => { p.commands = p.commands.filter(x => x.name !== "Write-Host"); }, /Tier 1/],
  ["excluded SDK command", p => { p.commands[0].support = "excluded"; }, /ForEach-Object/],
]) {
  test("Minimal policy rejects " + name, () => {
    const invalid = structuredClone(policy);
    change(invalid);
    assert.throws(() => validate(invalid), error);
  });
}
