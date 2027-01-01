# Minimal support policy

[日本語](minimal-policy.ja.md)

[policy/minimal.json](../policy/minimal.json) defines the target for a single
PowerShell script in Minimal. It is shared data for documentation, tests and
capability reporting. It contains no executable probes.

## Reading version 1

- Look up a command by case-insensitive name. Its guarantee covers the
  stated `scope`. Both tiers are required (27 + 11). Match `limitations` by
  command and operation for more specific rules. For example, basic
  `Write-Host` strings and variable values must reach JavaScript. Colors,
  separators and newline suppression are best effort.
- Join `commands[].provider` to `providers[].id`. `implementation` identifies
  the source. `bundled` describes package contents and `enabled` describes
  the expected runtime selection. SDK denotes the base registration.
  Web and Archive identify optional compatibility implementations.
  Without Web, the SDK HTTP commands remain registered but unsupported.
- Use `operations[].id` for non-command guarantees. The prefix identifies
  the domain. For example, `dotnet.memoryStream` covers reading and writing
  while `dotnet.streams` covers advanced uses.
- `required` must pass. `best-effort` offers no guarantee. `unsupported`
  can still be callable. `excluded` lies outside the profile. Missing
  entries default to `unknown`. The policy does not block execution.

Keep observations separate, keyed by profile, build, execution mode and
command or operation ID (including any limitation). Use `measurementStatuses`
and default to `untested`. A PowerShell error and a Wasm crash have distinct
outcomes. Neither changes the guarantee. The default build's
[probe results](probe-results.json) do not measure Minimal.

Run `npm test` to check consistency. This validates the contract only.
Runtime tests must check each required scope independently.
