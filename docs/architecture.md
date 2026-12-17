# Architecture

pwsh-engine runs the real PowerShell 7.6 engine
(`Microsoft.PowerShell.SDK`) on .NET browser-wasm, with a small
TypeScript control layer. There is no server-side execution: user code
runs in the visitor's own browser.

## Why it does not work out of the box

The PowerShell SDK assumes a desktop/server runtime. The workarounds in
`engine/Program.cs` and `engine/PwshEngine.csproj`, in the order they
were hit:

1. The SDK's `contentFiles` (reference assemblies) duplicate types and
   break the wasm publish. Excluded via `ExcludeAssets`.
2. The PowerShell assemblies only ship under `runtimes/unix|win`, so the
   browser-wasm publish silently drops them. They are force-included by
   explicit references to the unix builds.
3. `InitialSessionState.CreateDefault()` fails because
   `Assembly.Location` is empty in browser-wasm
   (`applicationBase is null`). An empty session state is built instead
   and core cmdlets are registered explicitly by type.
4. Assembly scanning (`GetTypes()`, `ReflectionTypeLoadException.Types`)
   is not usable in the browser runtime profile, hence the curated
   cmdlet list.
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
8. The FileSystem provider must be registered explicitly, and the
   session starts in `/work` inside the in-memory file system.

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

## Scope

- Supported: core language, pipelines, session state across executions,
  ~60 core cmdlets, in-memory file system.
- Not supported: OS-specific cmdlets (`Get-Process` etc.), network
  cmdlets (`Invoke-RestMethod` etc.), external processes, threading.
