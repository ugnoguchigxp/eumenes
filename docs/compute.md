# 計算履歴

メニューの「計算履歴」から、以前の Python 計算を選んで開けます。実行時のコード、結果、標準出力・エラー、保存済みのグラフとファイルを確認できます。過去の会話にある `eumenes://compute.result/<jobId>` でも同じ結果が開きます。履歴一覧は直近50件で、一覧にない結果は元のリンクから参照できます。

## 成果物と取得 API

取得済みの PNG は画面に表示し、PNG・SVG・CSV・JSON はダウンロードできます。SVG はファイルとして提供します。一部を取得できなかった計算も、保存済みのファイルと取得エラーを確認できます。履歴は Eumenes の保存データを読み取り、計算サービスへの接続を必要としません。

| 取得内容 | 認証付き API |
| --- | --- |
| 一覧 | `GET /api/compute/jobs` |
| 個別結果 | `GET /api/compute/jobs/:id` |
| 成果物 | `GET /api/compute/jobs/:id/artifacts/:artifactId` |

会話・Pipeline・直接 API からの新規 Python 計算と、ジョブへの書き込み操作は廃止しました。切替前の実行履歴と、計算時に取得済みのファイルを保全しています。[廃止の設計と移行手順](../spec/.archived/compute-toolchain-retirement-2026-12-06.md) · [旧計算の検証記録](../spec/verification/compute-cpu-2026-10-21/README.md)
