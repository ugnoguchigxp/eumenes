# PL　Pipeline の計画検証を一元化する

[分担](sessions.md) ／ [実行側 AR](agent-runtime.md) ／ [配布](release.md)

**対象**　`eumenes_pipeline` の計画・カタログ検証。Eumenes は [定義の入口](../../api/domains/pipelines/service/definition.ts) と `agent-runtime` 内の Pipeline 専用2ファイルを使う。引き続き作業の意味と部品の選択は LLM が担う。

## PL1　導入版との差を分ける

導入済み 0.1.0 と開発元 0.1.2 の `src/index.ts`、`catalog.ts`、`check.ts`、`contracts/` を比較する。保存してある計画、原依頼の結合、厳格な JSON 解析、`p0-3` の入出力を合成例で再生する。同じ契約番号でもエラーや許容範囲が異なる場合は差を明示する。

## PL2　残っている二つの検査を移す

| 移管元 | 公開操作に渡すもの | 期待結果 |
| --- | --- | --- |
| [routedStepsAvailable](../../api/domains/agent-runtime/service/execution-pipeline.ts#L25) | 有効なカタログの写しと、順番・entry・revisionId・after を持つ指定 | 件数、過去の手順への依存、実行可能な版を検証。無効・未接続・除外済みを拒否 |
| [matchesRoutedSteps](../../api/domains/agent-runtime/service/execution-compose.ts#L43) | 解決済みの計画と指定された順序・依存 | 件数、同じ位置の entry と版、指定された各先行手順が from に含まれることを検証 |

既存の `createCatalogView`、`isRunnable`、`checkDefinition` が満たす部分を再利用する。指定にない追加の依存を禁止するなど、既存より厳しい条件を混ぜない。開発元に製品の `RoutedPipelineStep` を import せず、必要な値の構造を公開する。旧版と同じ可否、失敗位置、元依頼の保持を確認する。

## PL3　実行との境界

H の受入後に `domains/pipelines` の公開口で新しい検査を提供し、上記2関数は同値を確認してから除く。`pipeline-contract.ts`、bundle の指示、親の状態、カタログ取得、実行直前の版の再照合、子の受付・結果、既存の保存形式を本体に残す。`agent-runtime/service/execution-plan.ts` の通常の担当計画は [AR](agent-runtime.md) が所有する。新しい再計画方式は別の設計対象。

### 検証と引き渡し

開発元は `bun run check:all`、`bun run pack:check`。製品では `bun test ./api/domains/agent-runtime/test/pipeline-execution.test.ts ./api/application/pipelines/pipeline-execution.test.ts ./api/application/pipelines/vendor.test.ts ./api/application/collaboration/collaboration-pipeline.test.ts` → `bun run verify -- --domain pipelines --domain agent-runtime --domain tool-runtime --domain collaboration`。

先行作業の失敗で後続0、順番と版の不一致で受付0、完了済みの子の再発行0を確認する。保存済み計画を読めない場合は切替を保留し、現行配布物と検査関数を維持する。
