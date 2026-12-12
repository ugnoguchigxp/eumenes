# AR　Agent Runtime の実行規則を分離する

[分担](sessions.md) ／ [PL の計画検証](pipeline.md) ／ [推論の公開型](inference.md) ／ [受入](release.md)

初版は `api/domains/agent-runtime` 内で完結する。再利用の対象は、担当が考えた作業計画を現在の実行状態に照らして検査する部分。実際に仕事を始める権限と保存は本体が持つ。

## AR1　計画と実行の境界を固定

[execution-plan.ts](../../api/domains/agent-runtime/service/execution-plan.ts) の `completedStepRefs`、`planReady`、`planFinished`、`runnablePlanItems`、`canPlan`、`acceptExecutionPlan` を調べる。`ParentState` のうち計算に読む値だけを列挙する。PL が扱う固定の Pipeline 定義と、実行中の通常担当が更新する作業計画を混同しない。

| 状態 | 期待する結果 |
| --- | --- |
| 作業中・選択中・新たな観測なし | 現行と同じ条件で再計画を拒否。拒否理由と優先順を維持 |
| 先行項目が失敗 | 依存先は実行不可。完了扱いで後続を開かない |
| 依頼改訂、途中まで実行済み | 起動済みの事実と確定した参照を維持。古い未着手項目を勝手に起動しない |
| 子の残枠不足、未来の番号、未完了の参照 | 現行のエラーで拒否し、実行状態を変更しない |
| 参照元の失効、World 照会不能 | 古い報告と確定的な「該当なし」の採用0件 |

## AR2　状態からの計算を切り出す

純粋な検査と状態の変更案を切り出し、既存の公開関数で呼ぶ。番号の払い出し、版・epoch・ordinal の照合、実行済み子の所有、DB 更新、受付と取消はホストに残す。UUID 発行が必要な箇所は従来の検査後にホストが発行し、計算に値を渡す。入力 schema と LLM への指示は変えない。

[子の実行](../../api/domains/agent-runtime/service/execution-children.ts)、[要件の採用](../../api/domains/agent-runtime/service/requirement-verification.ts)、[報告](../../api/domains/agent-runtime/service/search-report.ts)は本体で照合する。IF3 後に実際に使う操作へ依存型を狭める。`execution-compose.ts` と `execution-pipeline.ts` の編集は PL に渡す。

## AR3　削除と独立判定

`bun test ./api/domains/agent-runtime/test/task-execution-plan.test.ts ./api/domains/agent-runtime/test/preserved-child.test.ts ./api/domains/agent-runtime/test/requirement-adoption.test.ts` → `bun run verify -- --domain agent-runtime --domain tool-runtime --domain pipelines --domain queue --domain dialogue`。PL と先行失敗・部分成功・中断再開を通し、観測順と起動回数を比較する。WO と `./api/application/world/world-unavailable-report.test.ts` を確認する。

一致した計算だけ旧箇所から除く。Eumenes の型や DB を持ち込まず単独試験でき、別の実行環境でも同じ契約を使える見通しを示した時点で独立配布を提案する。満たさなければ内部 SDK のまま維持。差が出たときは元の検査経路に戻し、保存した子を初期化しない。
