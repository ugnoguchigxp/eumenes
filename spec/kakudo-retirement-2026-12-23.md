# Kakudo 連携の廃止

2026年12月23日　利用者の決定・実装済み

会話で使う場面が思い浮かばないため、いったん外す（利用者の決定）。使われたのは導入時の確認をした 2026-12-06 と 2026-12-19 だけで、12月22日夜からのログでは、版の衝突により起動78回のうち77回で bundle が読み飛ばされていた。

## 外したもの

- 計算・推定・テスト計画の9ツールチェーン（`kakudo.bundle.json`）、`api/domains/kakudo`、`api/application/kakudo`、入力の契約、試験、`docs/kakudo.md`。
- Kakudo の MCP 子プロセスの起動・再接続・終了と、設定 `EUMENES_KAKUDO_CONFIG`。環境に値が残っていても読まない。
- Kakudo だけが使っていたログの欄 `toolCount`・`enabledCount` と、会話の受付の指示文にあった Kakudo の計算例。

公開登録・検索・ベクトルは migration `capabilities/0019-retire-kakudo` で既存の DB から外す。

## 残したもの

- `capability_revisions`・`capability_documents` の過去の版と、会話・作業の記録。過去の受付記録が参照する。
- `kakudo_test_plans` の表と、保存済みの計画9件。適用済みの `kakudo/0001-test-plans` は `api/application/retired-migrations.ts` に1文字も変えずに置く。
- 他の担当も使う共通の口（`work-intake` タグ、前回の入力の引き継ぎ、`completionMessage`）。
- 隣接リポジトリの Kakudo 本体。

## 戻すとき

削除前のコードを git から戻し、変更した定義には新しい revision を付ける。登録済みの `kakudo.constraints.check@1` などと同じ番号で中身を変えると、同じ版の衝突で読み飛ばされる。連携の設計は[当時の実装計画](.archived/kakudo-mcp-integration-implementation-plan-2026-12-19.md)にある。
