# アーキテクチャ

[English](architecture.md)（正本。内容に食い違いがある場合は英語版を優先する）

pwsh-engineは、本物のPowerShell 7.6エンジン
（`Microsoft.PowerShell.SDK`）を.NET browser-wasm上で動かし、
小さなTypeScript制御レイヤーを付けたもの。サーバー側実行はなく、
ユーザーコードは訪問者自身のブラウザで実行される。

## そのままでは動かない理由

PowerShell SDKはデスクトップ／サーバーのランタイムを前提にしている。
`engine/Host/WasmBootstrap.cs`、`engine/Host/PowerShellBootstrap.cs`、
`engine/Host/RunspaceSession.cs` と `engine/PwshEngine.csproj` にある回避策を、
当たった順に挙げる。

1. SDKの `contentFiles`（参照アセンブリ）が型を重複させ、
   wasm publishを壊す。`ExcludeAssets` で除外している。
2. PowerShellのアセンブリは `runtimes/unix|win` 配下にしか
   入っていないため、browser-wasm publishでは黙って落ちる。
   unixビルドを明示参照して強制的に含めている。
3. `InitialSessionState.CreateDefault2()` は、browser-wasmでは
   `Assembly.Location` が空のため失敗する（`PSSnapInInfo` 構築時に
   `applicationBase is null`）。代わりに合成したapplication baseで
   `PSSnapInInfo` を作り、各snap-in（Core、Utility、Management、
   Security、Host）を `CreateDefault2` と同じ内部の
   `ImportPSSnapIn` 経路でimportして、コマンドレットとproviderの
   一式（225件）を登録している。組み込み変数・関数・エイリアスは
   内部の `BuiltIn*` エントリから追加し、ネイティブコマンドとの
   衝突を避けるためUnixビルドで除外されているUnix風エイリアス
   （`ls`、`cat` 等）も追加している。
4. snap-in identityは見た目ではなく実質的に効いている。
   コマンドレットはモジュール修飾provider名を検査するため
   （`PathUtils.ResolveFilePath` は
   `Microsoft.PowerShell.Core\FileSystem` を要求する）、snap-inなしで
   手登録したエントリでは `Out-File`、`Export/Import-Csv`、
   `Export/Import-Clixml`、リダイレクション、`Select-String -Path`
   が壊れる。
5. Runspaceを開くと、遅延生成されるsyslogログプロバイダが
   `libpsl-native` へP/Invokeする。プロバイダキャッシュを空の
   コレクションで事前に埋めてプロバイダ自体を作らせず、
   unmanaged DLL解決ハンドラをPowerShell自身のものより先に
   登録している。
6. `Microsoft.Management.Infrastructure`（CIM）は、CIM
   コマンドレットが非対応でも、無いと `PSObject` の型初期化が
   失敗するため必須。
7. パイプラインは現在のスレッドで実行する必要がある
   （`PSThreadOptions.UseCurrentThread`）。browser-wasmは
   シングルスレッドのため。
8. セッションはメモリ内ファイルシステムの `/work` から始まる。
9. `libpsl-native` へのP/Invokeには結び付くネイティブ
   ライブラリが無いため、`engine/native/libpsl-native.c` で
   entry point（stat系、シンボリック／ハードリンク、スレッドID、
   syslogとプロセスのスタブ）を実装し、`NativeFileReference` と
   `WasmBuildNative` でwasmモジュールにリンクしている。これで
   `Write-Host`、`Write-Information`、`Copy-Item`、`Remove-Item`
   が動く。`ManagedToNativeGenerator` は
   `Microsoft.Management.Infrastructure` のdelegate型のスキャンで
   クラッシュするため、プロジェクト側でP/Invokeスキャン中だけ
   そのアセンブリを隠して後で戻している。アセンブリ自体は
   ランタイムに必須。

## スクリプトの引数

全ビルドで `analyze(code)` と `execute(code, { parameters })` を利用できる。
直接APIは同期処理。Workerでは両方をキューに入れ、どちらにも
`signal` と `timeoutMs` を指定できる。

```js
const code = "param([ValidateRange(1,5)][int]$Count = 2, [switch]$Quiet) $Count"
const { parameters, diagnostics } = await engine.analyze(code)
if (!diagnostics.some(d => d.severity === "error")) {
  const result = await engine.execute(code, { parameters: { Quiet: false } })
  console.log(result.output)
}
```

`Parser.ParseInput` でトップレベルの `param()` を読み取る。属性、既定値の式、
本体は実行しない。宣言された型、必須指定、選択肢、数値範囲を返す。
既定値がリテラルなら null も含めて `defaultValue` に格納し、それ以外は
式の原文を `defaultExpression` に格納する。診断の行と列は1から始まる。
パラメーターセットと動的引数には警告を返す。解析だけでは実行の安全性を判断できない。

引数名には宣言名からドル記号を除いたものを使う。キーを省略すると実行時に
PowerShellが既定値を決める。値には文字列、有限の数値、真偽値、null、文字列配列、
数値配列を指定できる。不正な形式は `TypeError` になる。ホストは無条件に必須の
引数名を実行前に確認し、`AddParameter` で値を渡す。PowerShellが変換と検証を行い、
バインドエラーは `errorDetails` に返る。エラー後もセッションを利用できる。

## Web Worker実行

`createPwshWorkerEngine()` は直接実行エンジンを専用のmodule worker
（`dist/worker.js`）内で動かし、非同期クライアントを公開する。
操作はキューに入って1件ずつ実行され、呼び出し間でRunspaceの
セッションが保持される。クライアントは要求 ID と操作ごとの応答型を照合する。
応答型が異なる場合やメッセージのコピーに失敗した場合は、その操作だけを拒否する。
エンジンがクラッシュすると、新しい Worker で待機中の操作を続行する。
失敗した操作は再実行しない。

PowerShellの実行自体はWorker内でも同期処理のまま。任意の
ユーザーコードへの協調的な割り込みは無いため、実行中操作の
AbortやタイムアウトはWorker全体を終了させる。クライアントは
保留中の操作をrejectし、セッション状態は失われ、再利用には
`restart()` で新しいWorkerを作る必要がある。キュー待ち操作の
Abortは、その操作をキューから取り除くだけ。

低レベルな `createPwshEngine()` APIは独自ホスティング用に残してある。
`execute()` を呼んだスレッドをブロックする。

## Web と Archive の同梱切り替え

起動アセンブリ（`PwshEngine`）が JS エクスポートと機能選択を担当する。
`PwshEngine.Web` と `PwshEngine.Archive` は `PwshEngine.Host` の登録 API に依存する。
Host はどちらの実装も参照せず、Runspace の初期化と実行を担当する。
`IncludeWeb` と `IncludeArchive` はビルド時に各プロジェクトの参照と
`Program.cs` の `Bundled` に含める機能を切り替え、起動時に選べる機能を決める。
`IncludeWeb` は `scripts/build-js.mjs` が生成するサービス一覧にも適用する。
Web を除外すると一覧から import が消え、配布物に `web.js` と `web.d.ts` は入らない。

`npm run build` は既定で Web と Archive を同梱する。`npm run build:minimal` は
両方の互換実装を除外する。`npm run build:inbox` はエンジンと JS の両方に
`IncludeWeb=false` と `IncludeArchive=true` を設定する。`PwshBuildProfile` は
未設定にする。設定が競合すると発行前に失敗する。Web 互換実装を除外しても
ネットワーク通信は遮断されない。いずれも PowerShell SDK はそのままで、トリミングは無効。
Minimal でいずれかの機能を有効にする指定や、どの構成でも `PublishTrimmed=true`
を指定するとビルドは失敗する。JS だけを再ビルドする場合も同じ構成を指定する
（例：`PwshBuildProfile=minimal npm test`）。

内部用の `dist/build-info.js` にプロファイル名、両機能の同梱フラグとトリミング設定を出力する。
プロファイル名は既定で `default`、Minimal で `minimal`、従来のフラグ指定だけで
片方または両方を除外した場合（Inbox を含む）は `null` となる。
Inbox の JS 設定を維持するには `IncludeWeb=false IncludeArchive=true npm test` を使う。

`node test/feature-build.mjs` は4構成と既定 → Inbox → Minimal → 既定の切り替えを
同じ `dist` で検証する。起動アセンブリ、ローダー、配布資産、JS の import、
ビルド情報を調べ、Host、Microsoft.PowerShell.SDK、System.Management.Automation の
DLL と Webcil の SHA-256 をそれぞれ比較する。
DLL に Git のリビジョンが記録されるため、検証中はコミットを変えない。
Host の中間出力先は共通のデバッグ用パスに対応付け、PDB 参照を揃えている。
検証後の `dist` は既定構成になる。

実ブラウザでは別の端末で `npm run dev` を起動し、各ビルド後に表のクエリでページを開く
（POSIX シェルの場合）。ネットワーク欄で除外したアセンブリや `web.js` の要求がないことを確認する。
`defaults` は同梱機能の期待値を示し、起動時の選択は既定のままにする。
直接実行と Worker、リセット、再起動を検証する。Archive が有効なら ZIP 操作、
Web が有効なら独自の Worker ブリッジへの差し替えを含む HTTP 処理も検証する。

| ビルド | `/test/browser/features.html` |
| --- | --- |
| `npm run build:minimal` | `?defaults=` |
| `IncludeWeb=false IncludeArchive=false npm run build` | `?defaults=` |
| `npm run build:inbox` | `?defaults=Archive` |
| `IncludeWeb=false npm run build` | `?defaults=Archive` |
| `IncludeArchive=false npm run build` | `?defaults=Web` |
| `npm run build` | `?defaults=Web&defaults=Archive` |

## 初期化とコマンドレットの登録

1. 直接実行では呼び出し元、Worker では専用スレッドで `src/runtime.ts` が
   .NET を起動する。`Program.cs` が `WasmBootstrap.Configure()` を終えて
   `IsStarted()` が真になるまで待つ。
2. `GetFeatures()` は `Bundled` から機能 ID と必要な JS サービスを返す。
   `src/features.ts` は起動時に同梱機能のうち有効にするものを選ぶ。
   内部設定 `startup.enabled` が既定の `null` ならすべて、配列なら指定した ID だけを
   有効にする。`[]` ではどちらも無効になる。Web が有効なときだけ実行先で
   `httpSync` を準備する。Archive に JS 依存はない。未同梱の ID やサービスの
   欠落は起動エラーになる。Worker は再起動時も最初の指定を使う。
3. `Initialize` は選択した機能を `RunspaceSession` に保持する。初回実行時に
   Host が組み込み項目、SDK の snap-in、選択した機能の順に登録してから
   Runspace を開く。リセットは Runspace を破棄し、次の実行時に同じ選択で作り直す。

`(Get-Command Invoke-WebRequest).ImplementingType.FullName` で実装を確認できる。
`Invoke-RestMethod` も同様に、Web が有効なら名前空間は `ExtraCmdlets`、
無効なら SDK 標準の `Microsoft.PowerShell.Commands` になる。どちらもモジュール名は
`Microsoft.PowerShell.Utility` で、SDK 版にはブラウザの通信制約が残る。
Archive が有効なときだけ `Microsoft.PowerShell.Archive` に `ExtraCmdlets` の
`Compress-Archive` と `Expand-Archive` が加わる。同梱していても起動時に選ばなければ、
Web の2コマンドは SDK 標準のままで、Archive の2コマンドは登録されない。

### 内部検証用の機能を追加・除外する

1. `engine/` に Host を参照する別プロジェクトを作り、機能固有の依存をそこに置く。
   Host と Archive は `System.Management.Automation`、Web は置換元の型を含む
   `Microsoft.PowerShell.Commands.Utility` を参照する。
2. 一意の ID と登録処理を持つ `CmdletFeature` を定義する。新規名には `Add`、
   既存の1件の型と snap-in が想定どおりなら `Replace` を使う。競合は登録時に失敗する。
3. `engine/PwshEngine.csproj` で機能のディレクトリを既定のコンパイル対象から外す。
   条件付きプロジェクト参照とコンパイル定数を追加し、同じ条件で
   `Program.cs` の `Bundled` に機能とサービス名（不要なら `null`）を加える。
4. `scripts/build-options.mjs` のフラグと構成別出力先、`build-engine.mjs` の
   MSBuild 引数を揃える。JS が必要なら `build-js.mjs` でサービス表を生成し、
   除外時には import と生成済みの JS・型宣言も取り除く。
5. 登録・配布物・ブラウザのテストに有効時と無効時を追加する。除外には上表の
   ビルド設定を使う。起動時の選択だけでは配布物は変わらない。
   いずれも内部検証用で、公開プロファイルや利用者向け API ではない。

`dotnet run --project test/registration` で、HTTP 通信を行わずに
全4構成の登録状態と登録エラーを確認できる。

`npm run build` と `npm run dev` の後、`/test/browser/features.html` を
クエリなし、`?feature=Web`、`?feature=Archive`、`?feature=Web&feature=Archive`
の各条件で開く。このテストページでは順に、両方無効、Web のみ有効、Archive のみ有効、
両方有効を指定する。同じビルドで両 API、リセット、Worker 再起動を検証する。
成功すると選択した ID が表示され、`#result` の `data-status` が `passed` になる。

## [#6](https://github.com/m4tu71/pwsh-engine/issues/6) の回帰検証

2026-12-31 に [6bd6e88](https://github.com/m4tu71/pwsh-engine/commit/6bd6e886016e08778bf85e04c335d0f4f56d5522)
（ソース上のバージョンは 0.1.4）を [0e7e501 の基準](compatibility-baseline.md) と比較した。
実行環境は macOS 26.6.2 arm64、Node 26.15.0（en-US）、npm 11.21.3、
TypeScript 5.9.3、.NET SDK 10.0.300、wasm-tools 10.0.108/10.0.100。
**Windows 実機での検証は別途実施予定で、今回は未検証。**

### 既定配布物と Node

再検証にはクリーンな作業コピーで基準文書の手順を使う。全面プローブで生成表が
書き換わるため、作業コピーを破棄する前に比較用ファイルをすべて確認する。

- `npm run build` と `npm pack --dry-run --json` で既存の1,001パスをすべて確認した。
  内部用7件（`features`、`runtime`、`web` の JS と型宣言、`services.js`）と
  framework 配下の9件（`PwshEngine.{Host,Web,Archive}.wasm` と各 Brotli・gzip 版）
  が加わり、計1,017件になった。パッケージの exports、main、types、index と
  直接実行・Worker の公開型は一致した。内部の Worker 初期化メッセージには
  `features` が加わった。
- `npm test` は19件すべて成功。`node test/compatibility-cmdlets.mjs` で
  固定 HTTP 応答と ZIP の往復も確認した。
- Node 22.23.4（ja-JP、npm 10.9.10）と Node 26 の両方でビルド、テスト、全面比較を
  実施した。237コマンドの一覧とモジュール、エイリアス数130、非対応一覧、
  全364件の分類が一致した。コマンドは成功177、エラー50、クラッシュ6、明示的な
  スキップ4件。追加プローブは成功93、エラー22、クラッシュ12件。
- Node 22 では `Trace-Command` の時刻のみが変わった。Node 26 ではさらに
  `Save-Help` の言語が ja-JP から en-US に、既知のトラップ18件のエラー文言が
  `null function or function signature mismatch` から `function signature mismatch`
  に変わった。記録された出力とエラーにほかの差分はない。クラッシュは失敗として扱う。

### 実ブラウザ

ヘッドレス Google Chrome 159.0.8154.113（en-US）で basic example の8項目が成功し、
`test/browser/expected.json` とも一致した。直接実行と Worker の両方で変数の保持、
例外位置（2行3列）、リセット後の変数消去と再登録、リダイレクト、CSV を確認した。
待機中の中断では値42を保持した。実行中の中断とタイムアウトでは待機要求も拒否され、
手動再起動後に値は消えた。既知の `PSObject.Properties` トラップでは自動復旧し、
待機中の読み取りは新しいセッションで完了した。basic example で `Start-Sleep` 中に
Stop を押した場合も変数が消え、続く `6*7` は42を返した。

基準以降に [PR #8](https://github.com/m4tu71/pwsh-engine/pull/8) で既定の HTTP
ブリッジの仕様が変わった。ローカルのテストデータで Worker のバイナリ保存と文字列の
デコード、メインスレッドの直接実行での `-OutFile` 拒否、独自 Worker ブリッジを確認した。
クロスオリジン通信は未検証。

### 4構成と SDK の出所

上表の4構成で配布物と .NET の登録テストが成功した。Chrome では両 API の
リセット前後と Worker 再起動後に登録を確認し、除外した資産への要求はなかった。
Archive 有効時は ZIP 往復、Web 有効時は HTTP も成功した。既定ビルドでは
起動時の選択4通りも成功した。

| 同梱機能（既定の起動時にすべて有効） | `dist` 内のファイル数 | Web の2コマンド | Archive の2コマンド |
| --- | ---: | --- | --- |
| なし | 1,005 | SDK 標準 | なし |
| Archive | 1,008 | SDK 標準 | 追加 |
| Web | 1,010 | 互換実装に置換 | なし |
| 両方 | 1,013 | 互換実装に置換 | 追加 |

各機能で圧縮版を含む Webcil 3件、Web ではさらにブリッジ2件が加わる。
起動アセンブリ、ローダー、ネイティブ Wasm、機能別アセンブリ、サービス表の内容は
構成によって変わる。同一の作業コピー内で Host の各成果物の SHA-256 が4構成すべてで一致した。
別の作業コピーでは異なる値になったため、同じディレクトリで構成間を比較する。
起動アセンブリと配布物全体は同一性の判定対象外とする。

- `PwshEngine.Host.dll` — `b8c4b916c614fc953601aadcc912620e8b116c4a7028c09beaf17256aac774bb`
- `PwshEngine.Host.wasm` — `c71563a454819cf4c6c7ee657b026c1d6e575c8f5a524a0d2aa5022cff28e4b4`

`scripts/build-engine.mjs` は `PublishTrimmed=false` を指定する。DLL の再検証には
`engine/obj/<variant>/obj/PwshEngine/project.assets.json` の NuGet パッケージ保存先を
使い、`engine/PwshEngine.csproj` の各 `HintPath` を解決する。各パッケージの
`.nupkg.metadata` で取得元を確認し、キャッシュの `.nupkg` 内の Unix 用 DLL、
展開したファイル、`engine/obj/<variant>/bin/PwshEngine/release/` 内のコピーを
バイト単位で比較する。

取得元はすべて nuget.org で、全4構成で7本すべてが一致した。PowerShell 7.6.11 は
System.Management.Automation と Microsoft.PowerShell.{SDK, Commands.Management,
Commands.Utility, Security, ConsoleHost} の6本、別途参照する CIM は
Microsoft.Management.Infrastructure 3.0.0。対応する Webcil 7件も構成間で一致した。
元の DLL との照合は Webcil 変換前まで。NuGet キャッシュ自体の独立した真正性検証と、変換後の
SDK 資産と元の DLL の同等性検証は行っていない。

## ネイティブ関数の引数不一致（#15）

PowerShell 7.6.11 は `Native_OpenLog(ident, facility)` を呼ぶ。スタブが
何もしなくても、C の syslog 用の option 引数が余分にあると Wasm の間接呼び出しで
トラップが起きる。SDK 更新時は生成された `pinvoke-table.h` の21件の宣言と
`engine/native/libpsl-native.c` を照合する。もう1件の不一致は
`ForkAndExecProcess` で、子プロセス ID のポインターの前に `creationFlags` が
必要だった。引き続き `ENOSYS` で失敗する。SDK と .NET ランタイムは無改変。

上記のクラッシュ18件のうち、圧縮後も基底ストリームを開いたままにして
展開結果を照合する gzip の往復を含む11件が成功した。Add-Type、
Set-ExecutionPolicy、TarWriter、リモート操作4件はセッションを維持したまま
PowerShell エラーになる。Import-PSSession と Export-PSSession は前段の
New-PSSession で失敗する。ブラウザテストでは PSObject の列挙と MemoryStream
操作後に変数の保持を確認する。別の Worker で致命的エラーの応答を模擬し、
待機中の処理が新しいセッションで再開することも確認する。

## 対応範囲

以下は Web と Archive を両方同梱し、起動時に両方を有効にした既定構成での説明。

- 対応: 言語コア、パイプライン、実行をまたいだセッション状態、
  登録コマンドレット227件（snap-in 由来の225件のうち Web の2件を置換し、
  Archive の2件を追加。組み込み関数を含め
  237コマンド。プローブ実測で177件verified、56件error、0件crash、
  4件not-supported。[cmdlets.ja.md](cmdlets.ja.md) と
  [support-matrix.ja.md](support-matrix.ja.md) を参照）、
  組み込みエイリアスとprovider、メモリ内ファイルシステム、
  ファイルシステムから読み込むスクリプトモジュール（`Import-Module`）。
- `Compress-Archive` / `Expand-Archive` はエンジン側
  （`engine/Archive/ArchiveCmdlets.cs`）で `System.IO.Compression` の上に
  実装している。Microsoft.PowerShell.Archiveはpwsh配布物の
  スクリプトモジュールで、SDKには含まれないため。
- `Invoke-RestMethod` / `Invoke-WebRequest` は
  `engine/Web/WebCmdlets.cs` で置き換える。
  SDK版はbrowser-wasmで `PlatformNotSupportedException` になる
  オプションで `HttpClient` を構成する。置き換え版は
  `globalThis.__pwshHttpSync` から同期 XMLHttpRequest を呼ぶ。
  ブラウザのリクエストは CORS 制約を受ける。Worker の既定のブリッジは
  `arraybuffer` で応答を受け取り、バイト列をそのまま Base64 に変換する。
  どちらのコマンドレットも `-OutFile` で ZIP や画像などのバイト列を
  そのまま保存できる。テキストの文字コードは UTF-8 または UTF-16 の BOM、
  HTTP の `charset`（Shift_JIS など）、XML メディア型の場合は XML 宣言の
  順に判定し、既定値は UTF-8 とする。文字コードの変換や BOM の除去が
  必要な場合、ブリッジは任意の文字列フィールド `decodedText` も返す。
  両コマンドレットはこの文字列をテキストの表示や JSON・XML の解析に使う。
  `bodyBase64` だけを返すホスト独自のブリッジは従来どおり UTF-8 として扱う。
  `-OutFile -PassThru` でも保存内容と `RawContentLength` には BOM を含める。

  メインスレッドの同期 XHR では `responseType` を設定できない。
  直接実行（`createPwshEngine()`）の既定のブリッジは `responseText` を
  UTF-8 に再符号化し、応答 JSON に `textOnly: true` を付ける。
  リクエスト自体は実行されるが、どちらのコマンドレットもテキストを含む
  すべての応答で `-OutFile` によるファイル作成・上書きの前にエラーを返す。
  保存には Worker か、元のバイト列を `bodyBase64` で返すホスト独自の
  ブリッジを使う。このフラグは省略可能で、既存のホストがフラグを付けずに
  返す応答は従来どおりバイト列として扱う。

  Web が有効な場合は起動時に `src/web.ts` の
  `installHttpSync()` を呼び、既存の関数があれば維持する。ホストは
  エンジン作成前に同じグローバルスコープで、JSON 文字列を受け取り
  JSON 文字列を同期的に返す関数を設定できる。ページ側の設定は Worker に
  引き継がれないため、Worker 側では独自のエントリで設定する。
  リセットは Runspace のみを破棄する。直接実行では初期化失敗時も含め、
  グローバルの関数を解除する処理はない。Worker 終了時にはスコープごと
  破棄され、再起動時には改めて登録処理が走る。
- 非対応: 外部プロセス、スレッド／ジョブ、リモーティング、
  OS依存操作。これらのコマンドレットは登録されているが実行時に
  失敗する（`Get-Process`、`Start-Job` 等）。SDKアセンブリ外の
  モジュール（CimCmdlets、NetAdapter、ScheduledTasks等）は
  含まれない。
