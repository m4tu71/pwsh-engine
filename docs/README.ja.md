# ドキュメント

[English](README.md)

日英で管理するのは、読む人が必要な文書だけ。生成表は行データを
日英で共通にし、導入部・凡例・見出しだけを日本語化する。
開発者向け手順は英語のみ。

| 文書 | 言語 | 正本 |
|---|---|---|
| [Inbox ブラウザ検証](inbox.ja.md) / [English](inbox.md) | 日本語、英語 | PC 実測と実機検証手順 |
| [アーキテクチャ](architecture.ja.md) / [English](architecture.md) | 日本語、英語 | 手書き。英語版が正本で、日本語版は同じ変更で更新する |
| [Minimal の動作保証](minimal-policy.ja.md) / [English](minimal-policy.md) | 英語、日本語 | [保証データ](../policy/minimal.json) |
| [対応コマンドレット](cmdlets.ja.md) / [English](cmdlets.md) | 日本語、英語 | `npm run probe:support -- --write` で生成。手書き編集しない |
| [対応表](support-matrix.ja.md) / [English](support-matrix.md) | 日本語、英語 | `npm run probe:support -- --write` で生成。手書き編集しない |
| [GitHub Pagesプレビュー](preview.md) | 英語のみ | 手書きの開発者向け手順 |
| `probe-results.json` | — | 機械可読なプローブ生結果。生成物 |

生成表は再プローブなしで `probe-results.json` から再描画できる:
`npm run probe:support -- --render-only`。表の行（プローブコード、
状態、備考／実測結果）は日英共通で、備考は英語のまま。

リポジトリルートのREADMEとCHANGELOGも同じ方針:
[README.ja.md](../README.ja.md) / [English](../README.md)、
[CHANGELOG.ja.md](../CHANGELOG.ja.md) /
[English](../CHANGELOG.md)（正本）。
