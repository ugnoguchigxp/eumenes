# WO　WorldModel の規則と製品側の根拠確認

[分担](sessions.md) ／ [開発元の実装計画](../../../eumenes_world_model/spec/implementation-plan.md) ／ [製品側の現行構成](../../api/domains/world/README.md)

**目的**　同じ認可済みの根拠と時点から、調査担当と評価環境が同じ主張・条件評価を得られるようにする。WorldModel は現在も意味規則と独自の SQL を持つ。初回は既存の World 調査に限定する。

## WO1　現行の境界を固定する

- [world-query.ts](../../api/domains/world/service/world-query.ts) で `buildProjection`、`evaluateConditions`、`checkDependencies`、`compareScenarios`、`findResearchGaps` などを呼ぶ経路と、[報告側](../../api/application/world/world-research-ports.ts) の根拠再検査を照合する。
- [候補検証](../../api/domains/world/service/curation-validate.ts) と [採用計画](../../api/domains/world/service/curation-adopt.ts) は既存の `validateCandidates`、`planAssertionTransition` が何を保証するかを先に確認する。
- 有効、訂正、撤回、反証、条件不明、観測不足、権限外、期限切れ、照会失敗、忘却の固定例を作る。条件不明と不成立、照会不能と0件をそれぞれ区別する。

## WO2　純粋な判断だけを開発元へ寄せる

候補は `basisOf` で行う条件評価と、根拠・反証・適用時点の組立てのうち、複数の入口で同じ意味を持つ部分。既存の `src/domains/conditions`、`projection`、`reasoning` の公開 API で表現できるなら追加実装は不要。不足があれば開発元で合成例を先に失敗させ、同じ評価結果を返す公開操作を追加する。

入力は認可済みの主張、版、評価時点、適用条件、観測、鮮度の条件。出力は評価値・根拠参照・反証・有効期間。観測を渡していない現在の照会では不明のまま扱う。現在時刻、認証、製品 DB の接続、タスク発行を開発元へ持ち込まない。

## WO3　本体接続と削除

Eumenes は `off / protect / on`、scope 決定、原典の取得、サイズ制限、失効照合、作業と質問の対応、忘却通知と復旧を保持する。表示用の型への変換も残す。公開操作と同じ規則を再計算する箇所だけを除く。`world` から上位の Steward や dialogue を参照しない。報告採用と Steward の差分は AR・ME に渡す。

### 合否を分ける

1. 開発元で `bun run verify`、`bun run test:sqlite`、[配布手順](../../../eumenes_world_model/spec/distribution.md)の consumer 試験。変更なしの場合は現行配布物で足りる理由を提出する。
2. `bun test ./api/domains/world/test/query-condition-basis.test.ts ./api/domains/world/test/lifecycle-forget.test.ts ./api/application/world/world-evidence-integration.test.ts ./api/application/world/world-unavailable-report.test.ts` → `bun run verify -- --domain world --domain memory --domain steward --domain agent-runtime --domain dialogue`。
3. 取得後に出典を訂正・削除してから報告を確定する。古い報告の採用0件、保護モードで再利用0件、忘却再適用後の復活0件。差があれば本体の呼出しと配布物を組で戻す。

[PW4](../verification/agent-reliability/PW4.md)の正式比較と [PW5](../verification/agent-reliability/PW5.md) の新規接続は保留を引き継ぐ。ここで合格しても登録目標・新規仕事・Curiosity への接続を有効にしない。
