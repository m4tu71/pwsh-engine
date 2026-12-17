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

```ts
import { createPwshEngine } from "./pwsh-engine/dist/index.js";

const engine = await createPwshEngine({
  // URL where dist/framework/ contents are served from
  frameworkUrl: "/pwsh-engine/framework/",
});

console.log(engine.version);
const result = engine.execute("$PSVersionTable");
console.log(result.output, result.hadErrors);
engine.reset();
```

- Variables and the current location persist between `execute()` calls
  until `reset()`.
- Execution is synchronous and blocks the calling thread. Run it inside
  a Web Worker if the UI must stay responsive.
- Supported: core language, pipelines, ~40 core cmdlets, in-memory
  file system starting at `/work`.
- Not supported: OS-specific and network cmdlets, external processes,
  threading.

## Development

Prerequisites: .NET SDK 10 with the `wasm-tools` workload, Node.js 20+.

```sh
npm install
npm run build
```

A public GitHub Pages preview of `examples/basic` is used for real-browser
verification of test builds. See [docs/preview.md](docs/preview.md) for the
deployment and verification procedure.

## Layout

- `engine/` — C# engine (browser-wasm + PowerShell SDK)
- `src/index.ts` — TypeScript control layer
- `scripts/` — build scripts
- `docs/architecture.md` — why the workarounds exist, and the supported scope
- `.github/workflows/release.yml` — tag-triggered Release tarball

## License

MIT. See [LICENSE](LICENSE).
