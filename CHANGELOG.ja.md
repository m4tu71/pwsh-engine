# 変更履歴 — pwsh-engine

[English](CHANGELOG.md)

## 未リリース

- `Native_OpenLog` を PowerShell 側の宣言と同じ2引数に修正し、Wasm の
  トラップ18件を解消。外部プロセス用スタブで欠けていた `creationFlags`
  引数も追加した。外部プロセスの起動は引き続き非対応。

- ドキュメントを必要な範囲で日英化。アーキテクチャ文書と生成対応表
  （導入部・凡例・見出しを日本語化し、表の行は日英共通）の日本語版と、
  ドキュメント索引（`docs/README.md` / `docs/README.ja.md`）を追加。
  プレビュー手順は英語のみのまま。生成表は
  `npm run probe:support -- --render-only` で
  `docs/probe-results.json` から再描画できる。

- 対応表を実測で全面更新。登録済み237コマンド全件と、言語／.NET／
  provider・環境／境界条件のプローブ127件を隔離プロセスで実行し、
  verified／error／crash／not-supported に分類して
  `docs/cmdlets.md` と `docs/support-matrix.md` にまとめた
  （コマンドは177件verified、50件error、6件crash、4件not-supported。
  再生成は `npm run probe:support -- --write`）。新たに実測した
  クラッシュ: リモーティングのセッション系コマンドレット、
  `Set-ExecutionPolicy`、`System.Text.Json.JsonDocument`、
  `MemoryStream.WriteByte`、`GZipStream`、リフレクションの
  メソッド列挙。

## 0.1.4 (2026-12-18)

- エンジン自体のクラッシュ（`PSObject.Properties` 列挙などで起きる、
  PowerShellのエラー処理では捕捉できないwasmトラップ）でセッションが
  無言で死なないようにした。直接APIは `crashed: true` のエラー結果を
  返し、Worker APIはクラッシュした操作を `PwshEngineCrashError` で
  rejectしてセッションを失うが、新しいWorkerを自動起動するので
  次の操作から使える。

- エラーを詳細に返すようにした。`errors` はpwshコンソール風の
  テキスト（メッセージ＋位置）になり、新しい `errorDetails` 配列に
  エラーごとの構造化フィールド（message、category、
  fullyQualifiedErrorId、exceptionType、target、command、line/column、
  positionMessage、scriptStackTrace）が入る。パースエラーも生の
  例外ダンプではなく、問題ごとに位置付きで返す。

- パッケージと初回ダウンロードを縮小した。publish出力が通常名と
  並べて出すフィンガープリント付き複製資産（ローダーが参照するのは
  通常名だけ）を除去（714ファイル、87.6MB。distは約208MBから
  約119MBへ）。あわせて、browser-wasmでは動かないAdd-Typeでしか
  使わないRoslynアセンブリ（Microsoft.CodeAnalysis[.CSharp]、
  約9.6MB）を遅延読み込みにした。

## 0.1.3 (2026-12-18)

- 厳選リストではなく、PowerShell SDKのコマンドレット一式
  （225件）を登録するようにした。各snap-in（Core、Utility、
  Management、Security、Host）を合成application baseでimportする。
  これにより、snap-in identityが無くモジュール修飾provider名の
  チェックで弾かれていた `Out-File`、`Export/Import-Csv`、
  `Export/Import-Clixml`、`Import-PowerShellDataFile`、
  リダイレクション、`Select-String -Path` も動くようになった。
  組み込みエイリアス（130件、`ls`/`cat` 等のUnix風含む）、
  プロバイダー（FileSystem、Alias、Env、Function、Variable）、
  変数、関数も登録し、Verbose/Debugストリームも実行出力に含める。

- 対応コマンドレット表（`docs/cmdlets.md`）を追加。
  `npm run probe:cmdlets` が115件のプローブをビルド済みエンジンで
  実行して生成する。114件が動作確認済み、`Read-Host` は未検証、
  残り122件はプローブなしで登録のみ。

- `libpsl-native` スタブ（`engine/native/libpsl-native.c`）をwasm
  モジュールへリンクし、PowerShellのUnix向けP/Invoke（stat系、
  symlink/hardlink、スレッドID）を解決するようにした。
  `Write-Host`、`Write-Information`、`Copy-Item`、`Remove-Item` が
  動く。ソースからビルドする場合はネイティブ再リンクのため
  `wasm-tools` ワークロードのEmscriptenツールチェーンが必要。

- `Compress-Archive` / `Expand-Archive` のエンジン実装を追加
  （Microsoft.PowerShell.ArchiveはSDKに無い）。SDK版Web
  コマンドレットはbrowser-wasmで
  `PlatformNotSupportedException` になるため、
  `Invoke-RestMethod` / `Invoke-WebRequest` は同期XMLHttpRequestを
  使う置き換えにした。ネットワーク要求はCORSの対象。

- ビルドスクリプトで `fs.cpSync` / `fs.rmSync` を使わないようにした
  （Windowsで `fs.cpSync` がNodeをSTATUS_ACCESS_VIOLATIONで落としたため）。
  エンジンビルドに工程ログを追加し、切り分け用に
  `npm run diagnose:windows`、`examples/basic` 確認用の静的サーバー
  `npm run dev` を追加。`tsc` も `npx`（Windowsでは
  spawnSyncで起動できない.cmdシム）ではなく `process.execPath` 経由にした。

- 日本語の変更履歴を `CHANGELOG.ja.md` に分離した。nullable参照型を
  有効化し、CA1416（このプロジェクトはbrowser-wasmでしか動かない）を
  抑制して、ビルド警告を0件にした。

## 0.1.2 (2026-12-18)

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

- 修正: 資産フィンガープリントを無効化し、`_framework/dotnet.js` を
  固定名で出荷する。0.1.0 はフィンガープリント付き名のみで、
  利用側から読み込めなかった。

## 0.1.0 (2026-12-16)

- 初版。スパイクで成立した方式Cエンジンをパッケージ化した。
  空の InitialSessionState＋コアコマンドレット明示登録、
  FileSystem プロバイダ、MshLog 無効化、UseCurrentThread。

- TypeScript 制御レイヤー: `createPwshEngine()`、`execute()`、
  `reset()`。初期化時に Runspace を先行生成する。
