# Changelog — pwsh-engine

English is the canonical text; Japanese follows each entry.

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
