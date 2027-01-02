# Architecture

[日本語版](architecture.ja.md)

pwsh-engine runs the real PowerShell 7.6 engine
(`Microsoft.PowerShell.SDK`) on .NET browser-wasm, with a small
TypeScript control layer. There is no server-side execution: user code
runs in the visitor's own browser.

## Why it does not work out of the box

The PowerShell SDK assumes a desktop/server runtime. The workarounds in
`engine/Host/WasmBootstrap.cs`, `engine/Host/PowerShellBootstrap.cs`,
`engine/Host/RunspaceSession.cs` and `engine/PwshEngine.csproj`, in the order they
were hit:

1. The SDK's `contentFiles` (reference assemblies) duplicate types and
   break the wasm publish. Excluded via `ExcludeAssets`.
2. The PowerShell assemblies only ship under `runtimes/unix|win`, so the
   browser-wasm publish silently drops them. They are force-included by
   explicit references to the unix builds.
3. `InitialSessionState.CreateDefault2()` fails because
   `Assembly.Location` is empty in browser-wasm
   (`applicationBase is null` when building `PSSnapInInfo`). Instead,
   `PSSnapInInfo` is constructed with a synthetic application base and
   each snap-in (Core, Utility, Management, Security, Host) is
   imported through the same internal `ImportPSSnapIn` path
   `CreateDefault2` uses, registering the full cmdlet and provider
   set (225 cmdlets). Built-in variables, functions, and aliases are
   added from the internal `BuiltIn*` entries, plus Unix-style
   aliases (`ls`, `cat`, ...) that the Unix build omits to avoid
   shadowing native commands.
4. The snap-in identity is load-bearing, not cosmetic: cmdlets check
   module-qualified provider names (`PathUtils.ResolveFilePath`
   requires `Microsoft.PowerShell.Core\FileSystem`), so entries
   registered by hand without a snap-in break `Out-File`,
   `Export/Import-Csv`, `Export/Import-Clixml`, redirection, and
   `Select-String -Path`.
5. Opening a runspace lazily creates a syslog log provider that
   P/Invokes into `libpsl-native`. The provider cache is pre-populated
   with empty collections so no provider is ever created, and an
   unmanaged-dll resolver is registered before PowerShell's own.
6. `Microsoft.Management.Infrastructure` (CIM) must be present or
   `PSObject` type initialization fails, even though CIM cmdlets are
   not supported.
7. Pipelines must run on the current thread
   (`PSThreadOptions.UseCurrentThread`); browser-wasm is
   single-threaded.
8. The session starts in `/work` inside the in-memory file system.
9. `libpsl-native` P/Invokes have no native library to bind to, so
   `engine/native/libpsl-native.c` implements the entry points
   (stat family, symlink/hardlink, thread id, syslog and process
   stubs) and is linked into the wasm module with
   `NativeFileReference` + `WasmBuildNative`. This makes
   `Write-Host`, `Write-Information`, `Copy-Item`, and `Remove-Item`
   work. `ManagedToNativeGenerator` crashes scanning
   `Microsoft.Management.Infrastructure` delegate types, so the
   project hides that assembly from the P/Invoke scan and restores
   it afterwards; the assembly is still required at runtime.

## Script parameters

All builds expose `analyze(code)` and `execute(code, { parameters })`.
The direct API is synchronous. The Worker queues both methods and accepts
`signal` and `timeoutMs` on either call.

```js
const code = "param([ValidateRange(1,5)][int]$Count = 2, [switch]$Quiet) $Count"
const { parameters, diagnostics } = await engine.analyze(code)
if (!diagnostics.some(d => d.severity === "error")) {
  const result = await engine.execute(code, { parameters: { Quiet: false } })
  console.log(result.output)
}
```

`Parser.ParseInput` reads the top-level `param()` block without running
attributes, defaults or the body. Metadata includes the declared type,
mandatory flag, literal sets and numeric ranges. Literal defaults appear in
`defaultValue` (including null). Other defaults appear as source text in
`defaultExpression`. Diagnostics use 1-based lines and columns. Parameter
sets and dynamic parameters produce warnings. Analysis cannot certify that
a script is safe to run.

Use declared names without the dollar sign. Omit a key to let PowerShell
evaluate the default. Values may be strings, finite numbers, booleans,
null, string arrays or numeric arrays. Invalid input shapes raise a
`TypeError`. The host checks unconditional mandatory names before invocation
and passes values through `AddParameter`. PowerShell converts and validates
them. Binding failures appear in `errorDetails` and leave the session usable.

## Web Worker execution

`createPwshWorkerEngine()` runs the direct engine inside a dedicated
module worker (`dist/worker.js`) and exposes an asynchronous client.
Operations are queued and executed one at a time, preserving the
runspace session between calls. The client matches replies by request ID
and expected response type. A mismatched type or a failed message copy
rejects only that operation. After a fatal engine error, queued calls run
in a fresh worker and the failed call is never replayed.

PowerShell execution itself is still synchronous inside the worker.
There is no cooperative interrupt for arbitrary user code, so aborting
or timing out the active operation terminates the whole worker. The
client rejects pending operations, loses session state, and requires
`restart()` to create a fresh worker. Aborting a queued operation only
removes that operation from the queue.

The direct `createPwshEngine()` API remains available for custom
hosting. It blocks whichever thread calls `execute()`.

## Web and Archive packaging

The entry assembly (`PwshEngine`) owns JS exports and feature selection.
`PwshEngine.Web` and `PwshEngine.Archive` depend on the registration contract
in `PwshEngine.Host`. The host handles runspace setup and execution without
referencing either implementation. At build time, `IncludeWeb` and
`IncludeArchive` control project references and entries in the `Bundled`
list in `Program.cs`, which determines the features available at startup.
`IncludeWeb` also controls the service table generated by
`scripts/build-js.mjs`. When the build excludes Web, the
table has no imports and the package omits `web.js` and `web.d.ts`.

`npm run build` bundles Web and Archive by default. `npm run build:minimal`
omits both compatibility implementations. `npm run build:inbox` sets
`IncludeWeb=false` and `IncludeArchive=true` for both the engine and JS.
Leave `PwshBuildProfile` unset. Conflicting switches fail before publishing.
Excluding the Web bridge does not enforce network isolation.
All three builds keep the PowerShell
SDK intact and disable trimming. Enabling either feature in Minimal or
setting `PublishTrimmed=true` in any build fails before publishing.
Use the same settings when rebuilding JS separately, for example
`PwshBuildProfile=minimal npm test`.

The internal `dist/build-info.js` module records the profile, both feature
flags and the trimming setting. The profile is `default` for the default
build, `minimal` for Minimal and `null` when legacy flags alone exclude
one or both features, including the Inbox shortcut. For Inbox, run
`IncludeWeb=false IncludeArchive=true npm test` to preserve the JS settings.

Run `node test/feature-build.mjs` to check all four feature combinations
and switch from default to Inbox to Minimal and back in the same `dist`. It checks
the entry assembly, loader, packaged assets, JS imports and build metadata,
and compares DLL and Webcil SHA-256 hashes for the Host,
Microsoft.PowerShell.SDK and System.Management.Automation.
Keep the same commit throughout because the DLL records the Git revision.
The Host project maps intermediate paths to a common PDB path. The test
leaves the default package in `dist`.

For browser checks, run `npm run dev` in another terminal. After each build
(POSIX shell), open the page with the query below. Check the Network panel
for requests to excluded assemblies or `web.js`. The `defaults` query describes
the expected bundle and leaves startup selection at its default. The page checks both
APIs, reset and restart. It checks ZIP operations when Archive is enabled
and HTTP operations including a custom Worker bridge when Web is enabled.

| Build | `/test/browser/features.html` |
| --- | --- |
| `npm run build:minimal` | `?defaults=` |
| `IncludeWeb=false IncludeArchive=false npm run build` | `?defaults=` |
| `npm run build:inbox` | `?defaults=Archive` |
| `IncludeWeb=false npm run build` | `?defaults=Archive` |
| `IncludeArchive=false npm run build` | `?defaults=Web` |
| `npm run build` | `?defaults=Web&defaults=Archive` |

## Startup and cmdlet registration

1. `src/runtime.ts` starts .NET on the calling thread or inside the dedicated
   Worker. It waits for `IsStarted()` after `Program.cs` runs `WasmBootstrap.Configure()`.
2. `GetFeatures()` returns IDs and required JS services from `Bundled`.
   At startup, `src/features.ts` enables all bundled features when the
   internal `startup.enabled` setting is `null` (the default). An array
   enables only the listed IDs. An empty array disables both features.
   Startup prepares `httpSync` in the executing realm only if Web is enabled.
   Archive needs no JS service. An unbundled ID or missing service fails
   startup.
   Worker restarts reuse the original selection.
3. `Initialize` stores the selection in a `RunspaceSession`. On first execution
   the Host registers built-ins, SDK snap-ins and selected features in that
   order, then opens the runspace. Reset disposes the runspace. The next
   execution recreates it with the same selection.

Inspect `(Get-Command Invoke-WebRequest).ImplementingType.FullName`.
For both this command and `Invoke-RestMethod`, the namespace is `ExtraCmdlets`
when Web is enabled and `Microsoft.PowerShell.Commands` when disabled.
Both implementations report `Microsoft.PowerShell.Utility` as their module.
The SDK versions retain their browser networking limitations.
Enabling Archive adds `Compress-Archive` and `Expand-Archive` from
`ExtraCmdlets` under `Microsoft.PowerShell.Archive`. Even if both features
are bundled, disabling both at startup leaves the SDK Web commands in
place and both Archive commands absent.

### Adding or excluding a feature for internal testing

1. Create a separate project under `engine/` referencing Host. Keep feature
   dependencies there. Host and Archive reference `System.Management.Automation`.
   Web references `Microsoft.PowerShell.Commands.Utility` for the types it replaces.
2. Define a `CmdletFeature` with a unique ID and a registration callback.
   Use `Add` for a new name or `Replace` for exactly one cmdlet with the
   expected type and snap-in. Conflicts fail registration.
3. In `engine/PwshEngine.csproj`, exclude the directory from default compilation.
   Add a conditional project reference and compiler symbol. Guard the entry
   in the `Bundled` list in `Program.cs` with that symbol and specify the
   service name or `null`.
4. Wire the flag and variant output path in `scripts/build-options.mjs` to
   the MSBuild arguments in `build-engine.mjs`. For JS dependencies, generate
   the service table in `build-js.mjs` and remove imports, emitted JS and
   declarations when excluded.
5. Extend registration, packaging and browser tests for both states. Use the
   build flags above to exclude features. Startup selection alone leaves
   the package intact. These switches are internal checks, outside the public API.

Run `dotnet run --project test/registration` to check all four combinations
and registration errors without making network requests.

After `npm run build` and `npm run dev`, open `/test/browser/features.html`
with no query, `?feature=Web`, `?feature=Archive` and
`?feature=Web&feature=Archive`. On this test page these select neither feature,
Web only, Archive only and both, respectively. Each checks both APIs, reset and
Worker restart using the same build. A successful page displays the
selected IDs and sets `#result[data-status="passed"]`.

## Regression checks for [#6](https://github.com/m4tu71/pwsh-engine/issues/6)

Compared [6bd6e88](https://github.com/m4tu71/pwsh-engine/commit/6bd6e886016e08778bf85e04c335d0f4f56d5522)
(0.1.4 in source) with the [0e7e501 baseline](compatibility-baseline.md)
on 2026-12-31. This run used macOS 26.6.2 arm64, Node 26.15.0 (en-US),
npm 11.21.3, TypeScript 5.9.3, .NET SDK 10.0.300 and wasm-tools
10.0.108/10.0.100. **Windows hardware verification is pending.**

### Default package and Node

Repeat the baseline procedure in a clean checkout. The full probe rewrites
generated tables, so compare all captured files before discarding the checkout.

- `npm run build` and `npm pack --dry-run --json` retained all 1,001 paths.
  The 1,017 paths now include seven internal files (JS and declarations for
  `features`, `runtime` and `web`, plus `services.js`) and nine framework files
  (`PwshEngine.{Host,Web,Archive}.wasm` and their Brotli and gzip copies).
  Package exports, main, types, index and the public direct and Worker
  declarations matched. The internal Worker init message gained `features`.
- `npm test` passed 19/19. `node test/compatibility-cmdlets.mjs` passed
  with fixed HTTP responses and a ZIP round trip.
- We repeated the build, tests and full probes on Node 22.23.4 (ja-JP,
  npm 10.9.10) and Node 26. The command inventory (237), modules, alias
  count (130), unsupported list and all 364 classifications matched.
  Commands had 177 verified, 50 errors, 6 crashes and 4 explicit skips.
  Extra probes had 93 verified, 22 errors and 12 crashes.
- On Node 22 only `Trace-Command` timestamps changed. On Node 26
  `Save-Help` also reported en-US instead of ja-JP, and all 18 known
  traps reported `function signature mismatch` instead of
  `null function or function signature mismatch`. No other captured
  output or error changed. Crashes remain failures.

### Browser

Headless Google Chrome 159.0.8154.113 (en-US) passed all eight basic example
smoke tests and matched `test/browser/expected.json`. Direct and Worker
execution preserved variables, reported the throw at line 2 column 3,
cleared state and restored registrations on reset, and passed redirection
and CSV checks. Cancelling a queued request preserved 42. Active abort and
timeout rejected the queue and lost 42 after manual restart. The known
`PSObject.Properties` trap triggered automatic recovery and the queued read
found a fresh session. In the basic example, pressing Stop during
`Start-Sleep` also cleared the marker and the next `6*7` returned 42.

[PR #8](https://github.com/m4tu71/pwsh-engine/pull/8) intentionally changed
the default HTTP bridge since the baseline. Local fixtures confirmed Worker
binary saves and text decoding, direct main-thread `-OutFile` rejection and
a custom Worker bridge. Cross-origin behavior was outside this run.

### Four builds and SDK provenance

The four builds above passed the packaging checks and the .NET registration
test. In Chrome both APIs passed before and after reset and the Worker
passed after restart. No excluded asset was requested. ZIP round trips ran
when Archive was enabled and HTTP checks ran when Web was enabled.
The default build also passed all four startup selections.

| Bundled (all enabled at default startup) | Files under `dist` | Web command pair | Archive command pair |
| --- | ---: | --- | --- |
| Neither | 1,005 | SDK | Absent |
| Archive | 1,008 | SDK | Added |
| Web | 1,010 | Replaced | Absent |
| Both | 1,013 | Replaced | Added |

Each feature adds its three Webcil files including compression variants.
Web also adds the two bridge files. The entry assembly, loader, native
Wasm, feature assemblies and service table can vary by build. Within one
checkout the SHA-256 of each Host artifact matched across all four builds.
A separate checkout produced different hashes. Compare variants in one directory, without
requiring identical entry assemblies or entire packages.

- `PwshEngine.Host.dll` — `b8c4b916c614fc953601aadcc912620e8b116c4a7028c09beaf17256aac774bb`
- `PwshEngine.Host.wasm` — `c71563a454819cf4c6c7ee657b026c1d6e575c8f5a524a0d2aa5022cff28e4b4`

`scripts/build-engine.mjs` passes `PublishTrimmed=false`. To repeat the DLL
check, resolve each `HintPath` in `engine/PwshEngine.csproj` using the NuGet
package folder in `engine/obj/<variant>/obj/PwshEngine/project.assets.json`.
Check the source in each package's `.nupkg.metadata` and compare the Unix
DLL inside the cached `.nupkg`, the extracted file and the copy under
`engine/obj/<variant>/bin/PwshEngine/release/` byte for byte.

All seven matched in every build. The packages recorded nuget.org as the
source. PowerShell 7.6.11 supplied System.Management.Automation and
Microsoft.PowerShell.{SDK, Commands.Management, Commands.Utility, Security,
ConsoleHost}. The separate CIM dependency was Microsoft.Management.Infrastructure
3.0.0. The seven corresponding Webcil assets also matched across builds.
The DLL comparison ends before Webcil conversion.
It does not authenticate the NuGet cache independently or establish
equivalence between the original DLLs and the converted SDK assets.

## Native signature regression (#15)

PowerShell 7.6.11 calls `Native_OpenLog(ident, facility)`. Adding the C
syslog option parameter caused a Wasm indirect call trap even though the
stub does nothing. Compare the 21 imports in the generated `pinvoke-table.h`
with `engine/native/libpsl-native.c` when upgrading the SDK. The other
arity mismatch was `ForkAndExecProcess`, which takes `creationFlags`
before the child PID pointer. It still returns failure with `ENOSYS`.
The SDK and .NET runtime are unchanged.

Of the 18 crashes recorded above, 11 probes now pass, including a gzip
round trip that keeps the underlying stream open after compression.
Seven return PowerShell errors without losing the session: Add-Type,
Set-ExecutionPolicy, TarWriter and four remoting probes. Import-PSSession
and Export-PSSession stop at New-PSSession before reaching the target.
The browser tests check variable retention after PSObject enumeration and
MemoryStream use. A separate Worker fixture simulates a fatal reply to
check that queued work resumes in a new session.

## Scope

The following describes the default build with both Web and Archive
bundled and enabled at startup.

- Supported: core language, pipelines, session state across executions,
  227 registered cmdlets (225 from the snap-in set including two Web
  replacements, plus two Archive additions, 237 commands with
  built-in functions; 177 verified, 56 error, 0 crash,
  4 not-supported by probe, see [cmdlets.md](cmdlets.md) and
  [support-matrix.md](support-matrix.md)), built-in aliases and
  providers, in-memory file system, script modules loaded from the
  file system (`Import-Module`).
- `Compress-Archive` / `Expand-Archive` are implemented in the
  engine (`engine/Archive/ArchiveCmdlets.cs`) on `System.IO.Compression`,
  since Microsoft.PowerShell.Archive is a script module in the pwsh
  distribution, not part of the SDK.
- `Invoke-RestMethod` / `Invoke-WebRequest` are replaced by
  `engine/Web/WebCmdlets.cs`.
  The SDK versions configure an `HttpClient` with options that throw
  `PlatformNotSupportedException` in browser-wasm. The replacements
  call synchronous XMLHttpRequest via `globalThis.__pwshHttpSync`.
  Browser requests are subject to CORS. In a Worker, the default bridge
  requests an `arraybuffer` and Base64-encodes the response bytes directly.
  Both cmdlets write those bytes with `-OutFile`, including ZIPs and images.
  For text, the Worker checks the UTF-8 or UTF-16 BOM first, then the
  HTTP `charset` (including Shift_JIS), then the XML encoding declaration
  for XML media types. The fallback is UTF-8. When decoding requires a
  different encoding or BOM removal, the bridge also returns an optional
  `decodedText` string. Both cmdlets use it for text and JSON/XML parsing.
  Host bridges that only return `bodyBase64` keep their existing UTF-8
  behavior. With `-OutFile -PassThru`, the saved bytes and
  `RawContentLength` still include any BOM.

  On the main thread, synchronous XHR forbids setting `responseType`.
  With direct execution (`createPwshEngine()`), the default bridge encodes
  `responseText` as UTF-8 and marks the JSON response with `textOnly: true`.
  The request still runs, but both cmdlets reject `-OutFile` before creating
  or overwriting a file, even for text. Use a Worker or a host bridge that
  supplies the original bytes in `bodyBase64`. The flag is optional and
  existing host responses without it retain byte semantics.

  When Web is enabled, startup calls
  `installHttpSync()` from `src/web.ts`. It keeps any existing function.
  Hosts can set a synchronous JSON-string-to-JSON-string function before
  engine creation in the same global scope. A page override does not
  cross into a Worker. Use a custom Worker entry for that scope.
  Reset only disposes the runspace. Direct execution has no teardown
  hook to remove the global, even if startup fails. Terminating a Worker
  discards its global scope and restarting runs installation again.
- Not supported: external processes, threading/jobs, remoting, and
  OS-specific operations. Those cmdlets are registered but fail at
  runtime (`Get-Process`, `Start-Job`, ...). Modules outside the SDK
  assemblies (CimCmdlets, NetAdapter, ScheduledTasks, ...) are not
  included.
