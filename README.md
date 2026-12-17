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

The recommended API runs the engine in a dedicated Web Worker, so long
or non-terminating PowerShell code does not block the page:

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
console.log(result.output, result.hadErrors);
await engine.reset();
```

- Worker `execute()` calls are queued and run one at a time. Variables
  and the current location persist until `reset()`.
- Aborting the active operation, timing out, or calling `terminate()`
  terminates the worker because synchronous PowerShell execution cannot
  be interrupted cooperatively. Session state is lost; call
  `await engine.restart()` before using the engine again.
- `workerUrl` can override the default `dist/worker.js` location when a
  bundler or static host serves the worker entry elsewhere.
- The lower-level `createPwshEngine()` API remains available for running
  the engine directly on the calling thread or inside a custom worker.
  Its `execute()` is synchronous and blocks that thread.
- Supported: core language, pipelines, ~40 core cmdlets, in-memory
  file system starting at `/work`.
- Not supported: OS-specific and network cmdlets, external processes,
  threading.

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
- `src/core.ts` — direct TypeScript control layer
- `src/worker-client.ts` — asynchronous Web Worker client
- `src/worker.ts` — Web Worker entry point
- `scripts/` — build scripts
- `docs/architecture.md` — why the workarounds exist, and the supported scope
- `.github/workflows/release.yml` — tag-triggered Release tarball

## License

MIT. See [LICENSE](LICENSE).
