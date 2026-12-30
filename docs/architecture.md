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

## Web Worker execution

`createPwshWorkerEngine()` runs the direct engine inside a dedicated
module worker (`dist/worker.js`) and exposes an asynchronous client.
Operations are queued and executed one at a time, preserving the
runspace session between calls.

PowerShell execution itself is still synchronous inside the worker.
There is no cooperative interrupt for arbitrary user code, so aborting
or timing out the active operation terminates the whole worker. The
client rejects pending operations, loses session state, and requires
`restart()` to create a fresh worker. Aborting a queued operation only
removes that operation from the queue.

The direct `createPwshEngine()` API remains available for custom
hosting. It blocks whichever thread calls `execute()`.

## Archive packaging

The browser entry assembly (`PwshEngine`) owns JS exports, Web and feature
selection. It references `PwshEngine.Host` for runspace setup and execution.
`PwshEngine.Archive` depends on the host registration contract. The host has
no reference to either feature implementation.

For internal verification, run these commands from one checkout (POSIX shell).
Each build replaces `dist/framework`. Check the browser before switching builds.

1. Run `IncludeArchive=false npm run build` and `npm run dev`. Open
   `/test/browser/features.html?defaults=Web`. Check that the Network panel
   shows no request for `PwshEngine.Archive.wasm`.
2. Restore the default with `npm run build`. Open the same page with
   `?defaults=Web&defaults=Archive` to test a ZIP round trip, then
   `?feature=Web` to disable registration while keeping the assembly.
3. Run `node test/archive-build.mjs`. It compares SHA-256 of the original
   Host DLLs under `engine/obj/{with-archive,without-archive}` and checks
   entry assembly references and published Webcil assets under
   `engine/publish`. The loader and entry assembly vary by design.

`IncludeArchive` controls both the project reference and the
`INCLUDE_ARCHIVE` startup code. The Host project maps the intermediate
directory to a common debug path so its PDB reference stays identical.

## Cmdlet registration

`Bundled` in `engine/Program.cs` lists the available registrations and their
JS dependencies. By default both Archive (no JS dependency) and Web
(`httpSync`) are enabled. Direct and Worker startup use `src/features.ts`
to check the requested IDs and install services in the executing realm
before passing the enabled IDs to C#. The Worker client retains the
original request for restarts. Selection is internal to the package.
After the SDK snap-ins load and before the runspace opens, the host applies
each `CmdletFeature` to the new session state. Reset keeps the selection
and rebuilds the registrations on the next execution.

To add a feature, give it a unique ID and a registration callback, then
list it with its JS dependency in `Bundled`. Use `Add` for a new name or
`Replace` for a single cmdlet with the expected type and snap-in.
A conflict fails initialization. Omitting Archive leaves both archive
commands absent. Omitting Web keeps the SDK commands registered, with
their browser networking limitations.

Run `dotnet run --project test/registration` to check all four combinations
and registration errors without making network requests.

After `npm run build` and `npm run dev`, open `/test/browser/features.html`
with no query, `?feature=Web`, `?feature=Archive` and
`?feature=Web&feature=Archive`. Each page checks both APIs, reset and
Worker restart using the same build. A successful page displays the
selected IDs and sets `#result[data-status="passed"]`.

## Scope

- Supported: core language, pipelines, session state across executions,
  the full PowerShell SDK cmdlet set (225 cmdlets, 237 commands with
  built-in functions; 177 verified, 50 error, 6 crash,
  4 not-supported by probe, see [cmdlets.md](cmdlets.md) and
  [support-matrix.md](support-matrix.md)), built-in aliases and
  providers, in-memory file system, script modules loaded from the
  file system (`Import-Module`).
- `Compress-Archive` / `Expand-Archive` are implemented in the
  engine (`engine/Archive/ArchiveCmdlets.cs`) on `System.IO.Compression`,
  since Microsoft.PowerShell.Archive is a script module in the pwsh
  distribution, not part of the SDK.
- `Invoke-RestMethod` / `Invoke-WebRequest` are replaced by
  `engine/WebCmdlets.cs`.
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

  Before each `dotnet.create()`, `src/runtime.ts` calls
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
