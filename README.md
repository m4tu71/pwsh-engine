# pwsh-engine

PowerShell 7.6 running entirely in the browser, via .NET WebAssembly
and the real `Microsoft.PowerShell.SDK`, with a small TypeScript
control layer.

User code executes in the visitor's own browser. There is no
server-side execution.

[日本語 README](README.ja.md)

## Usage

Download the tarball from [GitHub Releases](https://github.com/m4tu71/pwsh-engine/releases),
extract it, and serve its `dist/` directory as static assets.

The recommended API is `createPwshWorkerEngine()`:

```ts
import { createPwshWorkerEngine } from "./pwsh-engine/dist/index.js";

const engine = await createPwshWorkerEngine({
  // URL where dist/framework/ contents are served from
  frameworkUrl: "/pwsh-engine/framework/",
});

console.log(engine.version);
const result = await engine.execute("$PSVersionTable", {
  timeoutMs: 10_000,
});
console.log(result.output, result.hadErrors, result.errorDetails);
await engine.reset();
```

- The engine runs in a dedicated Web Worker, so long or
  non-terminating PowerShell code does not block the page.
- Worker `execute()` calls are queued and run one at a time. Variables
  and the current location persist until `reset()`.
- If the engine itself crashes (a wasm trap PowerShell error handling
  cannot catch), that operation rejects with `PwshEngineCrashError`,
  the session is lost, and a fresh worker starts automatically so the
  next operation works. The page never dies silently.
- Aborting the active operation, timing out, or calling `terminate()`
  terminates the worker because synchronous PowerShell execution cannot
  be interrupted cooperatively. Session state is lost; call
  `await engine.restart()` before using the engine again.
- `workerUrl` can override the default `dist/worker.js` location when a
  bundler or static host serves the worker entry elsewhere.
- The lower-level `createPwshEngine()` API remains available for running
  the engine directly on the calling thread or inside a custom worker.
  Its `execute()` is synchronous and blocks that thread.
- Supported: core language, pipelines, the full cmdlet set from the
  PowerShell SDK assemblies (225 cmdlets registered, 237 commands
  including built-in functions, including
  Export/Import-Csv and Clixml), built-in aliases and providers
  (FileSystem, Alias, Env, Function, Variable), in-memory file system
  starting at `/work`. See [docs/cmdlets.md](docs/cmdlets.md) for the
  probed per-command table and [docs/support-matrix.md](docs/support-matrix.md)
  for language/.NET/environment coverage (177 of 237 commands verified,
  56 error, 0 crash, 4 not-supported, measured 2026-12-31).
- `Compress-Archive` / `Expand-Archive` are engine implementations
  (the Archive module is not in the SDK). `Invoke-RestMethod` /
  `Invoke-WebRequest` are engine replacements backed by a synchronous
  XMLHttpRequest, so they work subject to CORS; the SDK versions
  throw `PlatformNotSupportedException` in browser-wasm.
  Use `createPwshWorkerEngine()` for `-OutFile` to preserve response bytes.
  The default bridge on the main thread supports text, JSON and XML but
  rejects `-OutFile` before writing.
- Not supported: external processes, threading/jobs, remoting, and
  OS-specific operations (the cmdlets are registered but fail at
  runtime).

### Virtual files

Both engines expose the asynchronous `engine.fs` API in every build.
PowerShell sees the same files. Worker operations share the command queue.

```ts
await engine.fs.mkdir("/work/in");
await engine.fs.writeFile("/work/in/data.csv", inputBytes);
const result = await engine.execute(
  "Import-Csv /work/in/data.csv | Sort-Object Name | Export-Csv /work/out.csv -NoTypeInformation"
);
if (result.hadErrors || result.crashed) throw new Error(result.errors);
const output = await engine.fs.readFile("/work/out.csv");
```

- Use absolute paths under `/work`. Repeated slashes and `.` are normalized.
  Paths containing `..`, backslashes, control characters or symbolic links
  are rejected. The UTF-8 limits are 255 bytes per name and 4095 per path.
  These checks do not restrict PowerShell scripts.
- `mkdir` creates missing parents. `writeFile` requires an existing parent
  and replaces the file. `remove` deletes a file or empty directory except
  the root. Missing entries reject with `error.name === "ENOENT"`.
- `stat(path)` returns a `FileEntry` with name, absolute path, byte size
  (zero for directories) and type (`file` or `directory`). `list(path)`
  returns immediate entries in ordinal name order.
- Each read or write is limited to 16 MiB. Check `error.name` for `EFBIG`
  (limit), `ENOSPC` (storage full), `EINVAL` (invalid path), `EISDIR`,
  `ENOTDIR` or `EIO` (other I/O errors). This is a per-file transfer limit.
  Many files, queued requests or scripts can still exhaust memory.
- The caller retains its `Uint8Array`. Worker writes copy the selected view
  once at enqueue time, then transfer that copy. Reads transfer the returned
  buffer. The direct API skips the queue copy. The JavaScript bridge makes
  one copy into Wasm memory on write and one out on read. These counts
  exclude internal .NET and filesystem copies.
- `reset()` preserves files. Replacing the Worker discards them. Use a fresh
  Worker or unique output paths to avoid reading previous results.

With Inbox or Default, open [the mobile sample](examples/filesystem/) on
a static server to check empty, Japanese CSV, ZIP and optional local files.

## Development

Prerequisites: .NET SDK 10 with the `wasm-tools` workload, Node.js 20+.

```sh
npm install
npm run build
npm run dev   # http://localhost:8080/examples/basic/
```

A public GitHub Pages preview of `examples/basic` is used for real-browser
verification of test builds. See [docs/preview.md](docs/preview.md) for the
deployment and verification procedure.

## Layout

- `engine/` — C# engine (browser-wasm + PowerShell SDK)
- `src/core.ts` — public types and direct execution API
- `src/runtime.ts` — .NET startup and execution shared by the direct API and Worker
- `src/web.ts` — synchronous HTTP bridge for the Web cmdlets
- `src/worker-client.ts` — asynchronous Web Worker client
- `src/worker.ts` — Web Worker entry point
- `scripts/` — build scripts
- `docs/README.md` — documentation index (which documents are bilingual, which are generated)
- `docs/architecture.md` — why the workarounds exist, and the supported scope ([日本語](docs/architecture.ja.md))
- `docs/cmdlets.md` — supported-cmdlet table, generated by probing the built engine ([日本語](docs/cmdlets.ja.md))
- `docs/support-matrix.md` — language/.NET/environment support matrix (`npm run probe:support -- --write`) ([日本語](docs/support-matrix.ja.md))
- `CHANGELOG.md` — changelog ([日本語](CHANGELOG.ja.md))
- `.github/workflows/release.yml` — tag-triggered Release tarball

## License

MIT. See [LICENSE](LICENSE).
