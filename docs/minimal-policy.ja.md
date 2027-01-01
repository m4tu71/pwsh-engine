# Minimal の動作保証

[English](minimal-policy.md)

[policy/minimal.json](../policy/minimal.json) は、Minimal で単一の PowerShell
スクリプトを実行する際の保証目標を定義する。文書、テスト、対応状況の表示で
共用するデータであり、実行可能なプローブは含まない。

## バージョン 1 の読み方

- コマンド名は大文字小文字を区別せずに照合する。保証範囲は `scope` に記す。
  両 Tier とも必須（27 件と 11 件）。操作ごとの条件は `limitations` の
  コマンド名と操作名で照合する。例えば `Write-Host` の文字列と変数の表示は
  JS で取得できることが必須。色、区切り文字、改行抑制は保証外。
- `commands[].provider` から `providers[].id` を参照する。`implementation` は
  実装元、`bundled` は同梱状態、`enabled` は想定する実行時の有効状態を表す。
  SDK は標準登録、Web と Archive は任意の互換実装を指す。Web を同梱しなくても
  SDK の HTTP コマンドは登録されるが、動作は非対応。
- コマンド以外の保証には分野を接頭辞にした `operations[].id` を使う。
  例えば `dotnet.memoryStream` は読み書き、`dotnet.streams` は高度な操作を指す。
- `required` は必須、`best-effort` は保証外、`unsupported` は呼び出せる場合も
  あるが非対応、`excluded` はプロファイル対象外。未記載は `unknown` とする。
  この表による実行制限は行わない。

実測結果はプロファイル、ビルド、実行方式、コマンド名または操作 ID と該当する
制約をキーに別管理する。`measurementStatuses` を使い、未測定は `untested` とする。
PowerShell のエラーと Wasm のクラッシュは区別し、いずれも保証区分を変更しない。
既定ビルドの[実測結果](probe-results.json) は Minimal の測定値には使わない。

`npm test` で定義の整合性を確認する。各必須項目の実際の動作は別途検証する。
