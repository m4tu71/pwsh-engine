# Changelog — pwsh-engine

## 0.1.0 (2026-12-16)

- 初版。スパイク（spikes/pwsh-wasm v13）で成立した方式Cエンジンを
  パッケージ化した。
- C# エンジン: 空の InitialSessionState＋コアコマンドレット明示登録、
  FileSystem プロバイダ、MshLog 無効化、UseCurrentThread。
- JS/TS 制御レイヤー: `createPwshEngine()`、`execute()`、`reset()`。
  初期化時に Runspace を先行生成する `Initialize()` を追加。
