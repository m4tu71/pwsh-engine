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

## Web Worker実行

`createPwshWorkerEngine()` は直接実行エンジンを専用のmodule worker
（`dist/worker.js`）内で動かし、非同期クライアントを公開する。
操作はキューに入って1件ずつ実行され、呼び出し間でRunspaceの
セッションが保持される。

PowerShellの実行自体はWorker内でも同期処理のまま。任意の
ユーザーコードへの協調的な割り込みは無いため、実行中操作の
AbortやタイムアウトはWorker全体を終了させる。クライアントは
保留中の操作をrejectし、セッション状態は失われ、再利用には
`restart()` で新しいWorkerを作る必要がある。キュー待ち操作の
Abortは、その操作をキューから取り除くだけ。

低レベルな `createPwshEngine()` APIは独自ホスティング用に残してある。
`execute()` を呼んだスレッドをブロックする。

## Archive の同梱切り替え

ブラウザの起動アセンブリ（`PwshEngine`）は JS エクスポート、Web、機能選択を担当し、
Runspace の初期化と実行を `PwshEngine.Host` に委ねる。`PwshEngine.Archive` は
Host の登録 API に依存する。Host はどちらの機能の実装も参照しない。

内部検証では、同じ作業ツリーで次の順に実行する（POSIX シェルの場合）。
ビルドごとに `dist/framework` が置き換わるので、切り替え前にブラウザで確認する。

1. `IncludeArchive=false npm run build` と `npm run dev` を実行し、
   `/test/browser/features.html?defaults=Web` を開く。開発者ツールのネットワーク欄で
   `PwshEngine.Archive.wasm` の要求がないことを確認する。
2. `npm run build` で既定構成に戻す。同じページを
   `?defaults=Web&defaults=Archive` で開いて ZIP の圧縮・展開を確認し、
   `?feature=Web` で同梱したまま登録だけを無効にする。
3. `node test/archive-build.mjs` で `engine/obj/{with-archive,without-archive}`
   内の変換前の Host DLL の SHA-256 を比較し、起動アセンブリの参照と
   `engine/publish` 内の配布用 Webcil を確認する。ローダーと起動アセンブリは構成により異なる。

`IncludeArchive` がプロジェクト参照と起動コードの `INCLUDE_ARCHIVE` を制御する。
Host では中間出力先を共通のデバッグ用パスに対応付け、DLL 内の PDB 参照を揃えている。

## コマンドレットの登録

`engine/Program.cs` の `Bundled` に同梱する機能の登録処理と JS の依存先を定義する。
既定では Archive（JS 依存なし）と Web（`httpSync` に依存）の両方を有効にする。
直接実行と Worker はともに `src/features.ts` で指定された ID を検証し、
実行先で必要な JS 実装を初期化してから、有効な ID を C# に渡す。
Worker のクライアントは再起動用に最初の指定を保持する。機能の選択は内部検証用に限る。
ホストは SDK の snap-in を読み込んだ後、Runspace を開く前に、選択した
各 `CmdletFeature` を新しいセッション状態に登録する。リセット後も
機能の選択は維持され、次の実行時に再登録される。

機能を追加するには、一意の ID と登録処理を定義し、JS の依存先とともに
`Bundled` に加える。新しい名前には `Add` を使う。`Replace` は
同名のコマンドが1件で、コマンドレットの実装型と snap-in が想定どおりの場合に使える。
競合があれば初期化に失敗する。Archive を外すとアーカイブ用の2コマンドは
追加されない。Web を外すと SDK 標準の2コマンドが残り、ブラウザでの通信には
引き続き制約がある。

`dotnet run --project test/registration` で、HTTP 通信を行わずに
全4構成の登録状態と登録エラーを確認できる。

`npm run build` と `npm run dev` の後、`/test/browser/features.html` を
クエリなし、`?feature=Web`、`?feature=Archive`、`?feature=Web&feature=Archive`
の各条件で開く。同じビルドで両 API、リセット、Worker 再起動を検証する。
成功すると選択した ID が表示され、`#result` の `data-status` が `passed` になる。

## 対応範囲

- 対応: 言語コア、パイプライン、実行をまたいだセッション状態、
  PowerShell SDKコマンドレット一式（225件、組み込み関数含め
  237コマンド。プローブ実測で177件verified、50件error、6件crash、
  4件not-supported。[cmdlets.ja.md](cmdlets.ja.md) と
  [support-matrix.ja.md](support-matrix.ja.md) を参照）、
  組み込みエイリアスとprovider、メモリ内ファイルシステム、
  ファイルシステムから読み込むスクリプトモジュール（`Import-Module`）。
- `Compress-Archive` / `Expand-Archive` はエンジン側
  （`engine/Archive/ArchiveCmdlets.cs`）で `System.IO.Compression` の上に
  実装している。Microsoft.PowerShell.Archiveはpwsh配布物の
  スクリプトモジュールで、SDKには含まれないため。
- `Invoke-RestMethod` / `Invoke-WebRequest` は
  `engine/WebCmdlets.cs` で置き換える。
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

  `src/runtime.ts` は `dotnet.create()` の直前に毎回 `src/web.ts` の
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
