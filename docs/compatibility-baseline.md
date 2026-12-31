# Compatibility baseline (#18)

Source: [0e7e501b79c136a7e9fc85cf3eee2eb8cae1bfb9](https://github.com/m4tu71/pwsh-engine/commit/0e7e501b79c136a7e9fc85cf3eee2eb8cae1bfb9)
on 2026-12-26, pwsh-engine 0.1.4. Windows x64 10.0.26300, Node
22.23.4 (ja-JP), npm 10.9.10, TypeScript 5.9.3, .NET SDK 10.0.301,
wasm-tools manifest 10.0.111/10.0.100, Microsoft.PowerShell.SDK 7.6.11.
Browser measurements used headless Google Chrome 159.0.8154.113 (en-US).

## Repeat from the repository root

Use a clean checkout with these tools and a fresh dist directory. Keep the
test harness and fixtures from this change when testing the original source.
Run in PowerShell 7.4+ (native redirection preserves JSON bytes).

~~~powershell
npm ci
npm run build
npm test
node test/compatibility-cmdlets.mjs
New-Item -ItemType Directory -Force _diag
npm pack --dry-run --json > _diag/pack.json
npm run probe:support -- --write
node scripts/capture-baseline.mjs
git diff --no-index --ignore-cr-at-eol test/baseline _diag/current
npm run dev
~~~

Check each exit status. The diff returns 1 for differences. Inspect every
changed row, including output and errors when status is unchanged. The probe
command overwrites five generated docs files. Keep them together for review
and use a disposable checkout to discard that run afterwards. The fixtures
under test/baseline preserve this run independently of future table updates.
Only measurement date and elapsed milliseconds are omitted from probe data.
The existing generator limits output to 500 characters. Compare the browser
report separately below.

The separate Web and Archive check was added after the original measurement.
It runs the built engine with a fixed HTTP response and compares the file
contents after a ZIP round trip.

## Node and distribution

- Windows Release build succeeded. files.txt lists all 1,001 npm package
  paths (997 under dist, including 987 framework assets). exports.json
  records package entry points and types.txt captures declaration files
  including the public index re-exports. Review declaration and path changes
  for internal moves separately from public API changes. No binary identity
  check was performed.
- All nine Node tests passed, with no skips. Two cover filesystem helpers.
  Seven use a simulated Worker for serialization, queued and active abort,
  timeout, reset and Worker errors, initialization failure and crash recovery.
- 237 registered commands, 130 aliases, zero untested commands. Of 237
  cmdlet probes, 177 verified, 50 error, 6 crash and 4 explicitly unsupported
  (skipped). Of 127 extra probes, 93 verified, 22 error and 12 crash.
  See probes.jsonl by category and name, commands.jsonl for module identity
  and unsupported.jsonl for registration of excluded commands.
- All classifications and error fields matched the source commit's tables.
  Save-Help output used ja-JP instead of en-US and Trace-Command included
  different timestamps. Check locale, time, network and platform assumptions
  before attributing differences to code. Error includes caught failures.
  Crash means the isolated probe failed at runtime. Neither counts as verified.

## Browser

With the server running, open http://127.0.0.1:8080/examples/basic/ and
click **Run smoke tests**. The example imports createPwshWorkerEngine from
../../dist/index.js with an explicit frameworkUrl relative to import.meta.url,
awaits execute and reset, and calls terminate and restart for Stop. All eight
checks passed (version, session, pipeline, filesystem, error, reset, timeout
and restart).

Open http://127.0.0.1:8080/test/browser/ in a fresh tab. Wait for PASS in
the title. If still running after 90 seconds, record a hang, inspect the
Console and Network panels and close the tab. A failure shows the actual
results or failing step. Compare with
[test/browser/expected.json](../test/browser/expected.json). The original run triggered a real PSObject.Properties trap. Since
[#15](https://github.com/m4tu71/pwsh-engine/issues/15), the page checks
that enumeration and MemoryStream preserve session state. A separate Worker
fixture injects a fatal response to exercise automatic recovery with the
same expected result. The historical measurements below are unchanged.

Both default direct execution and explicit-URL Worker execution passed
output, variable persistence, reset, re-registration of both Web and both
Archive cmdlets, throw at line 2 column 3, redirection and CSV round trip.
The isolated crash Worker also exercises default URL resolution. The explicit
URL points at the default location, so this run cannot detect an ignored override.

| Worker operation | Active or cancelled request | Queue and next session read |
| --- | --- | --- |
| Abort queued | AbortError | Active finishes, marker remains 42 |
| Abort active | AbortError | Queue rejected with PwshWorkerTerminatedError, manual restart loses marker |
| Timeout | PwshWorkerTimeoutError | Same queue rejection, manual restart loses marker |
| Wasm trap | PwshEngineCrashError | Queued read completes automatically in a new session, marker absent |

Other browsers, manual Stop, live HTTP/CORS, browser Archive round trips
and optional build configurations were not tested. Registration alone
does not establish network or archive behavior.
