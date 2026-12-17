# Changelog — pwsh-engine

English is the canonical text; Japanese follows each entry.

## Unreleased

- Avoid `fs.cpSync` / `fs.rmSync` in build scripts (`fs.cpSync`
  crashed Node with STATUS_ACCESS_VIOLATION on Windows), add step
  logging to the engine build, add `npm run diagnose:windows` to
  isolate the crash, and run `tsc` via `process.execPath` instead of
  `npx` (a `.cmd` shim that spawnSync cannot launch on Windows).

- ビルドスクリプトで `fs.cpSync` / `fs.rmSync` を使わないようにした
  （Windowsで `fs.cpSync` がNodeをSTATUS_ACCESS_VIOLATIONで落としたため）。
  エンジンビルドに工程ログを追加し、切り分け用に
  `npm run diagnose:windows`、`examples/basic` 確認用の静的サーバー
  `npm run dev` を追加。`tsc` も `npx`（Windowsでは
  spawnSyncで起動できない.cmdシム）ではなく `process.execPath` 経由にした。

## 0.1.2 (2026-12-18)

- Add `createPwshWorkerEngine()`, an asynchronous Web Worker API with
  queued execution, abort/timeout termination, and restart. The direct
  synchronous `createPwshEngine()` API remains available.
- Fix: do not warm up the runspace during startup; executing a
  pipeline inside Initialize() froze the page in real browsers.
  createPwshEngine() now waits for Main() startup to complete and
  the first user execution pays the initialization cost.
- Add a GitHub Pages preview of `examples/basic` for real-browser
  verification of test builds, including build metadata and smoke tests.

- 非同期Web Worker API `createPwshWorkerEngine()` を追加。実行キュー、
  Abort／タイムアウトによる強制終了、再起動に対応。直接実行用の
  同期API `createPwshEngine()` も引き続き利用できる。
- 修正: 起動時の Runspace 先行実行をやめた。Initialize() 内で
  パイプラインを実行すると実ブラウザでページが固まるため。
  createPwshEngine() は Main() の起動完了を待ってから返り、
  初期化コストは初回実行時に払う。
- テストビルドを実ブラウザで確認するための GitHub Pages プレビュー
  （`examples/basic`、ビルド情報表示、スモークテスト）を追加。

## 0.1.1 (2026-12-16)

- Fix: disable asset fingerprinting so `_framework/dotnet.js` is
  shipped under its fixed name. 0.1.0 shipped only a fingerprinted
  loader name, which consumers could not import.

- 修正: 資産フィンガープリントを無効化し、`_framework/dotnet.js` を
  固定名で出荷する。0.1.0 はフィンガープリント付き名のみで、
  利用側から読み込めなかった。

## 0.1.0 (2026-12-16)

- Initial release. Packaged the browser-wasm PowerShell engine proven
  in spikes: empty InitialSessionState with explicitly registered core
  cmdlets, FileSystem provider, MshLog disabled, UseCurrentThread.
- TypeScript control layer: `createPwshEngine()`, `execute()`,
  `reset()`, with runspace warm-up on initialize.

- 初版。スパイクで成立した方式Cエンジンをパッケージ化した。
  空の InitialSessionState＋コアコマンドレット明示登録、
  FileSystem プロバイダ、MshLog 無効化、UseCurrentThread。
- TypeScript 制御レイヤー: `createPwshEngine()`、`execute()`、
  `reset()`。初期化時に Runspace を先行生成する。
