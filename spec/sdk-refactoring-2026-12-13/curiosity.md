# CU　Curiosity の既存計画と合流する

[分担](sessions.md) ／ [既存の接続設計](../curiosity-integration-2026-12-13.md) ／ [配布元の初版計画](../../../eumenes_curiosity/spec/implementation-plan.md)

**別セッションとの境界**　Curiosity には独自の開発計画がある。SDK 移行の担当者が同じ処理を作り直さない。調査基準 `6ff5e3eb` の後に作業ツリーで `api/application/agency/curiosity-*.ts`、`api/domains/dialogue/test/curiosity-receipts.fixture.ts`、`spec/curiosity-implementation-plan-2026-12-13.md` を確認した。これらは既存担当が所有する。実装開始時に引渡し状況とコミットを再確認する。

## 接続の順番

| 既存の作業票 | 提供側と受け手 | SDK 計画の担当が確認すること |
| --- | --- | --- |
| 配布元 C1〜C7 | `eumenes_curiosity` → CU | [契約](../../../eumenes_curiosity/spec/plan/contracts.md)と[受入例](../../../eumenes_curiosity/spec/plan/acceptance.md)。証拠から問いを作り、答えで次の問いを再計算できる。外部の取得や発話は行わない |
| 本体 CU0・CU1 | CU → H | 配布物、公開型、空の consumer、対象の既存版を固定。H は他の配布更新と別の検証単位として受け入れる |
| 本体 CU2〜CU5 | CU と AG | 全会話の前景操作、約束、登録目標の処理、権限、予算、操作キー、受付照合、再開と失効。本人が戻った後の遅延結果を採用しない |
| 本体 CU6 | CU → H | 合成データでの通し試験、無効時の既存回帰、切り戻し。初回は Agency・WorldModel・SkillSmith を据え置く |

新しい処理が必要な場合、CU が専用ファイル、AG が既存の手番処理、DL が既存の会話処理、H が配布の切替を受け持つ。既存担当の作業中は変更を渡すだけにする。同時に開発する SDK 群の候補版で CU 初回の固定条件を更新しない。

## 受け入れる証拠

合成トレースで読み上げ確定900 ms、再生開始1,900 ms を固定し、ホスト到着が1,100 ms なら200／800 ms、1,750 ms なら850／150 ms に分かれる。前者ではブラウザー受信、後者では TTS 要求送信が次の問いになる。それぞれの照合は1回、次の問いの実行0回。訂正だけなら再取得0回。中断、取消、再開、忘却後の二重採用・二重報告は0件。

開発元の梱包試験 → 本体の専用試験をファイル指定 → `bun run verify -- --domain goals --domain dialogue --domain world` の順に照合する。合成応答だけで実配布物の受入を宣言しない。未受領なら比較例と実装中の対象を記録する。

**初回の本体撤去は0件。** 実測接続、WorldModel への観測追加、通常運用、本人への発話は後続の設計判断。差があれば初回の受入対象から外し、無効時の動作に戻す。
