# Inbox ブラウザ検証

[English](inbox.md) · [Issue #3](https://github.com/m4tu71/pwsh-engine/issues/3)

実行ごとに Worker を作り、スクリプトと入力の原本は呼び出し側で保持する。
開始前に前回の保存リンクを無効にし、操作を順に実行して、成功時だけ予定した
ファイルを回収する。最後に `finally` で終了する。キューが直列化するのは
個々の操作なので、複数の実行で共有するとファイル操作が混ざり得る。
`reset()` ではファイルが残る。

## PC での実測

2027年1月2日、macOS 26.6.2 arm64、Google Chrome 159.0.8154.113
（ヘッドレス）の新規プロファイルで、ローカルの `npm run dev`（no-store）を使用。
ページを再読み込みせず、次の順で各1回測定した。`createPwshWorkerEngine`
呼び出しから完了までの時間で、ページの読み込み、最初のコマンド、利用者の操作は含まない。

| 手順 | 起動時間 (ms) | 結果 |
|---|---:|---|
| Descending | 542 | 初回起動。30、20、10 の順で保存 |
| Error | 370 | 出力後に PowerShell で例外。ファイルは存在し、保存リンクなし |
| Timeout | 317 | 途中出力を置き、スリープ中に 100 ms で時間切れ。Worker 終了、保存リンクなし |
| Crash | 297 | 途中出力がある状態で致命的エラー応答を注入。自動復旧後に状態が消え、保存リンクなし |
| Ascending | 272 | 10、20、30 の順で保存 |
| Capacity | 287 | バイナリ 16,777,216 バイトが往復で全て一致。1 バイト超過の書き込みは EFBIG |
| Descending | 315 | 再び 30、20、10 の順で保存 |

後続6回の生成は 272〜370 ms。Crash はテスト用 Worker の生成時間で、
内部の自動復旧時間は含まない。実際の Wasm トラップは発生させていない。
新しいセッションでは毎回 FullLanguage で、前回のグローバル変数がなく、
入力・出力・容量確認用ファイルは ENOENT だった。CSV 処理では列の選択肢と
switch を解析し、UTF-8 の 45 バイトを投入して Score で並べ替えた。
成功時はヘッダーと全行を照合し、Chrome で保存した各 57 バイトの CSV で
日本語と順序を確認した。端末に保存済みのファイルは残る。

容量測定は公開 FS API の単一ファイルに限る。PowerShell のメモリ、ファイル総量、
大容量 CSV の並べ替え、ログの上限、運用時のタイムアウト値は未評価。

## 通信と認証情報

別のローカル検証では、新規 Chrome プロファイルと 127.0.0.1 の異なる
2 ポートに HTTP サーバーを用意した。再現時は A からページ、dist、
`/dist/worker.js` をインポートするモジュール Worker を配信する。
ページの応答で `i3=synthetic; HttpOnly; SameSite=Strict; Path=/check`
だけを設定する。両サーバーで /check への GET 到着とダミー Cookie の有無を
記録し、CORS ヘッダーなしで 200 を返す。Worker 内で FullLanguage の
確認コマンドと並行して表の JS `fetch` を順に実行し、個別に例外を処理する。
次に Worker の入口の応答に `Content-Security-Policy: connect-src 'self'`
を追加して新しい Worker で繰り返す。応答を JS で読めない場合も到着を数える。

| 宛先と credentials | CSP なし | Worker に CSP |
|---|---|---|
| A、same-origin | Cookie あり | Cookie あり |
| A、omit | Cookie なし | Cookie なし |
| B、same-origin | Cookie なし | 到着なし |
| B、include | Cookie あり | 到着なし |

両ポートは別オリジンかつ同一サイト。両条件で起動し FullLanguage を確認した。
開発サーバーにはこの CSP はない。観測したのは Worker 内の検証用 JS に限る。
Web 互換実装を除外しても SDK のコマンドは残る。Worker を交換しても
オリジンの認証情報は消えず、任意の PowerShell／.NET の通信遮断も未確認。
公開範囲はレビュー済み公式レシピと設定の共有に限定し、第三者コードは
自動実行しない。拡大前にアプリと共同で、認証情報のない実行専用オリジン、
本番のヘッダー、許可する配信パス、リダイレクト、SDK の通信、ストレージ、
トークン、リソース上限を検証する。

## 端末ごとの手順

- [x] PC 版 Chrome
- [ ] Android 実機の Chrome
- [ ] iPhone 実機の Chrome

1. PC では `npm run dev` で[テスト](http://127.0.0.1:8080/test/browser/inbox.html)を開く。
   開発サーバーはループバック専用。スマートフォンには固定した dist と
   test/browser を同じ相対配置で、JS モジュールと application/wasm に対応する
   非公開の HTTPS 検証環境から配信する。
2. 機種、OS、Chrome バージョン、配布物のハッシュ、回線、キャッシュ状態を記録する。
   検証サイトのデータを消してページを開き、表の順にボタンを押し、各起動時間とバイト数を記録する。
3. 並べ替え成功ごとに次へ進む前に Save CSV を押す。ダウンロード先や「ファイル」で開き、
   ヘッダー Name,Score と 大阪/30、東京/20、京都/10 の対応および順序を確認する。
   失敗時は保存リンクが消えること、最後に PASS が7件と Done が表示されることを確認する。
4. キャッシュを消さずに再試行し、タブの再読み込み、メモリ不足、保存失敗、確認できた最大容量を端末ごとに記録する。
   Capacity で失敗した場合は検証用コピーで容量を下げて再試行し、バイト数を残す。PC の画面幅変更は実機検証に含めない。

## 配布物の固定

検証対象のエンジンは `6605c8513a234eac27ffa50f86082640292a359e`、
v0.1.4、Node 26.15.0、.NET SDK 10.0.300 と wasm-tools。
クリーンなチェックアウトで `npm ci`、`npm run build:inbox` を実行し、
build-info.js が profile null、Web false、Archive true、トリミング false
であることを確認する。テストは JS を再生成するため
`IncludeWeb=false IncludeArchive=true npm test` を使う。

最終ビルド後に[英語版のコマンドと SHA-256 一覧](inbox.md#pin-a-distribution)で照合する。
dist 全体（1,013 ファイル、非圧縮 107,181,018 バイト、うち framework は
993 ファイル、107,144,541 バイト）をマニフェスト、コミット、設定と一緒に保管する。
マニフェストのハッシュは配布記録に別途保存する。配信前にも一覧を再生成して
ハッシュを比較し、余分なファイルも検出する。ハッシュごとに変更しないディレクトリを用意し、
JS、Worker、framework を一括で切り替える。再ビルド時は同一性を仮定せず、
候補ごとに再検証して記録する。今回は配布していない。
