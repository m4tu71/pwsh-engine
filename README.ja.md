# pwsh-engine

PowerShell 7.6 をブラウザ内で実行するエンジン。.NET WebAssembly 上で
本物の `Microsoft.PowerShell.SDK` を動かし、小さな TypeScript
制御レイヤーを付けたもの。

ユーザーコードは訪問者自身のブラウザで実行される。サーバー側実行はない。

[English README](README.md)

## 使い方

[GitHub Releases](https://github.com/m4tu71/pwsh-engine/releases) から
tarball を取得して展開し、`dist/` を静的資産として配信する。

推奨APIは `createPwshWorkerEngine()`。

```ts
import { createPwshWorkerEngine } from "./pwsh-engine/dist/index.js";

const engine = await createPwshWorkerEngine({
  // dist/framework/ の中身を配信している URL
  frameworkUrl: "/pwsh-engine/framework/",
});

console.log(engine.version);
const result = await engine.execute("$PSVersionTable", {
  timeoutMs: 10_000,
});
console.log(result.output, result.hadErrors, result.errorDetails);
await engine.reset();
```

- エンジンは専用Web Worker内で実行されるため、長い処理や
  終了しないPowerShellコードでもページは固まらない。
- Workerの `execute()` はキューに入り、1件ずつ実行される。変数と
  カレントディレクトリは `reset()` まで保持される。
- エンジン自体がクラッシュした場合（wasmトラップ等、PowerShellの
  エラー処理では捕捉できないもの）は、その操作が
  `PwshEngineCrashError` でrejectされ、セッションは失われるが、
  新しいWorkerが自動で起動して次の操作から使える。ページが無言で
  死ぬことはない。
- 実行中操作のAbort、タイムアウト、`terminate()` はWorker自体を
  終了させる。同期実行中のPowerShellは協調的に中断できないためで、
  セッションは失われる。再利用前に `await engine.restart()` が必要。
- バンドラーや静的ホストがWorkerエントリを別の場所へ配置する場合は、
  `workerUrl` で既定の `dist/worker.js` を上書きできる。
- 低レベルな `createPwshEngine()` も残してある。呼び出しスレッドや
  独自Worker内で直接実行するためのAPIで、`execute()` は同期処理。
- 対応: 言語コア、パイプライン、PowerShell SDKアセンブリの
  コマンドレット一式（225件登録、組み込み関数含め237コマンド。
  Export/Import-Csv・Clixml含む）、
  組み込みエイリアスとプロバイダー（FileSystem、Alias、Env、
  Function、Variable）、メモリ内ファイルシステム（開始位置 `/work`）。
  実測対応表は [docs/cmdlets.ja.md](docs/cmdlets.ja.md)、言語／.NET／環境の対応表は
  [docs/support-matrix.ja.md](docs/support-matrix.ja.md)（237コマンド中177件verified、
  56件error、0件crash、4件not-supported。2026-12-31実測）。
- `Compress-Archive` / `Expand-Archive` はエンジン実装
  （ArchiveモジュールはSDKに無い）。`Invoke-RestMethod` /
  `Invoke-WebRequest` は同期XMLHttpRequestを使うエンジン側の
  置き換えで、CORSの範囲で動く。SDK版はbrowser-wasmで
  `PlatformNotSupportedException` になる。
  応答をバイト単位で保持するには `createPwshWorkerEngine()` で
  `-OutFile` を使う。メインスレッドの既定のブリッジではテキスト、
  JSON、XML を読み取れるが、`-OutFile` は書き込み前にエラーになる。
- 非対応: 外部プロセス、スレッド／ジョブ、リモーティング、
  OS依存操作（コマンドレットは登録されているが実行時に
  失敗する）。詳細は
  [docs/architecture.ja.md](docs/architecture.ja.md)。

### 仮想ファイル

全ビルドの直接 API と Worker API で非同期の `engine.fs` を使えます。
PowerShell と同じファイルを参照し、Worker ではコマンドと同じキューで処理します。

```ts
await engine.fs.mkdir("/work/in");
await engine.fs.writeFile("/work/in/data.csv", inputBytes);
const result = await engine.execute(
  "Import-Csv /work/in/data.csv | Sort-Object Name | Export-Csv /work/out.csv -NoTypeInformation"
);
if (result.hadErrors || result.crashed) throw new Error(result.errors);
const output = await engine.fs.readFile("/work/out.csv");
```

- `/work` 以下の絶対パスを指定します。連続するスラッシュと `.` は正規化し、
  `..`、バックスラッシュ、制御文字、シンボリックリンクは拒否します。
  UTF-8 で各名前は 255 バイト、パス全体は 4095 バイトまでです。
  この検査は PowerShell 内のファイル操作を制限しません。
- `mkdir` は親も作成します。`writeFile` は既存の親を必要とし、ファイルを上書きします。
  `remove` はファイルとルート以外の空ディレクトリを削除します。
  対象が存在しない場合は `error.name` が `ENOENT` になります。
- `stat(path)` は名前、絶対パス、バイト数（ディレクトリは 0）、種別
  （`file` または `directory`）を持つ `FileEntry` を返します。
  `list(path)` は直下の項目を名前の序数順に返します。
- 読み書きの上限は 1 ファイル 16 MiB です。`error.name` で `EFBIG`（上限超過）、
  `ENOSPC`（空き容量不足）、`EINVAL`（不正パス）、`EISDIR`、`ENOTDIR`、
  `EIO`（その他の入出力エラー）を判別できます。多数のファイル、待機中の要求、
  スクリプトによるメモリ消費は制限しません。
- 入力の `Uint8Array` は呼び出し元が保持します。Worker は書き込み要求時に
  ビューの範囲だけを 1 回コピーして転送し、読み出し時は戻り値のバッファを転送します。
  直接 API ではキュー用のコピーはありません。JS 側では Wasm メモリへの
  書き込みと読み出しで各 1 回コピーします。.NET 内部とファイル操作のコピーは含みません。
- `reset()` ではファイルが残り、Worker の再生成で消えます。以前の出力を避けるには
  新しい Worker または実行ごとに異なる出力パスを使います。

Inbox または Default を静的サーバーで配信し、[スマートフォン用サンプル](examples/filesystem/)
で空ファイル、日本語 CSV、ZIP、任意の手元のファイルを確認できます。

## 開発

前提: .NET SDK 10（`wasm-tools` ワークロード）、Node.js 20+。

```sh
npm install
npm run build
npm run dev   # http://localhost:8080/examples/basic/
```

`npm run dev` はリポジトリルートを配信する静的サーバーで、
`examples/basic/` をブラウザで確認できる。

実ブラウザ確認用のGitHub Pagesプレビューのデプロイと確認手順は
[docs/preview.md](docs/preview.md)（英語のみ）。

## 構成

- `engine/` — C# エンジン（browser-wasm + PowerShell SDK）
- `src/core.ts` — 公開型と直接実行用API
- `src/runtime.ts` — 直接実行とWorkerで共通の.NET起動・実行処理
- `src/web.ts` — Web コマンドレット用の同期 HTTP ブリッジ
- `src/worker-client.ts` — 非同期Web Workerクライアント
- `src/worker.ts` — Web Workerエントリ
- `scripts/` — ビルドスクリプト
- `examples/basic/` — 最小のブラウザ例
- `docs/README.ja.md` — ドキュメント索引（日英管理の範囲と生成物の区別）
- `docs/architecture.ja.md` — 回避策の理由と対応範囲（[English](docs/architecture.md)）
- `docs/cmdlets.ja.md` — 対応コマンドレット表（実測プローブで生成、[English](docs/cmdlets.md)）
- `docs/support-matrix.ja.md` — 言語／.NET／環境の対応表（`npm run probe:support -- --write`、[English](docs/support-matrix.md)）
- `CHANGELOG.ja.md` — 変更履歴（[English](CHANGELOG.md)）

## ライセンス

MIT。[LICENSE](LICENSE) を参照。
