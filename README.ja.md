# pwsh-engine

PowerShell 7.6 をブラウザ内で実行するエンジン。.NET WebAssembly 上で
本物の `Microsoft.PowerShell.SDK` を動かし、小さな TypeScript
制御レイヤーを付けたもの。

ユーザーコードは訪問者自身のブラウザで実行される。サーバー側実行はない。

[English README](README.md)

## 使い方

[GitHub Releases](https://github.com/m4tu71/pwsh-engine/releases) から
tarball を取得して展開し、`dist/` を静的資産として配信する。

```ts
import { createPwshEngine } from "./pwsh-engine/dist/index.js";

const engine = await createPwshEngine({
  // dist/framework/ の中身を配信している URL
  frameworkUrl: "/pwsh-engine/framework/",
});

console.log(engine.version);
const result = engine.execute("$PSVersionTable");
console.log(result.output, result.hadErrors);
engine.reset();
```

- 変数とカレントディレクトリは `reset()` まで実行をまたいで保持される。
- 実行は同期処理で、呼び出しスレッドをブロックする。UI を止めたくない
  場合は Web Worker 内で使うこと。
- 対応: 言語コア、パイプライン、コアコマンドレット約40個、
  メモリ内ファイルシステム（開始位置 `/work`）。
- 非対応: OS 依存・ネットワーク系コマンドレット、外部プロセス、
  スレッド。詳細は [docs/architecture.md](docs/architecture.md)。

## 開発

前提: .NET SDK 10（`wasm-tools` ワークロード）、Node.js 20+。

```sh
npm install
npm run build
```

リポジトリルートを配信して（例: `python -m http.server`）、
`examples/basic/` を開く。

## 構成

- `engine/` — C# エンジン（browser-wasm + PowerShell SDK）
- `src/index.ts` — TypeScript 制御レイヤー
- `scripts/` — ビルドスクリプト
- `examples/basic/` — 最小のブラウザ例
- `docs/architecture.md` — 回避策の理由と対応範囲

## ライセンス

MIT。[LICENSE](LICENSE) を参照。
