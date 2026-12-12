# TP　ThoughtPlan の思考セッションと再開

[分担](sessions.md) ／ [AG の採用](agency.md) ／ [配布](release.md)

`eumenes_thought_plan` は各段の実行、セッション、ラウンド、台帳を所有する。Eumenes は、どの目標のどの判断を再開してよいかを決める。導入版 0.3.1 の [生成記録](../../vendor/thought-plan/manifest.json) と公開型を先に確定する。

## TP1　同じラウンドを再現する

開発元の `src/run.ts`、`src/llm.ts`、`src/ledger.ts` と [goal-deliberation.ts](../../api/application/agency/goal-deliberation.ts#L573) を照合する。`runPlan`、`continuePlan`、`loadRunState` の既存機能を使い、前段の出力、継承した turn、独立段、キャッシュ指定、最終ラウンドと失敗段を合成入力で比較する。

診断用に残った未採用の実行と、進捗に採用された run・round の参照を同時に用意する。復旧では後者の対応が一致した場合だけ続ける。受入処理と検査は AG が所有する。

## TP2　共通の組立てを提供する

[goal-thought-port.ts](../../api/application/agency/goal-thought-port.ts) の `sessionMessages` が扱う「前の指示・入力とその出力を順に並べ、今回の入力を末尾に置く」変換を候補とする。開発元のアダプターに同じ機能があれば再利用する。製品の記法と `SESSION_SYSTEM` はホストが渡し、開発元はセッションの順序と型を保証する。型の強制変換を外しても同じリクエストになることを確かめる。

Eumenes には前景による中断の扱い、`goal-thought-budget.ts` の回数計上、目標の版・質問・許可・検査、進捗と採用の保存を残す。別の思考台帳や自動再試行は増やさない。配布元への追加が不要なら、現行 API で接続を整理した結果を渡す。

## TP3　引き渡し

- 開発元　`bun test ./test/run.test.ts ./test/sessions.test.ts ./test/stepwise.test.ts`、`bun run verify`、配布物からの再開試験。
- Eumenes　`bun test ./api/application/agency/goal-deliberation.test.ts ./api/application/agency/goal-recovery.test.ts ./api/application/agency/goal-adoption.test.ts` → `bun run verify -- --domain goals --domain inference --domain queue`。AG が該当の統合試験を更新する。
- 完了条件　同一入力のメッセージ列、消費回数、処理段、採用された参照が一致し、中断後の重複実行0。既存の保存済みラウンドを旧版でも再開できる場合に限り、重複した整形処理を除く。再開できない場合は台帳を保持して配布物とアダプターを戻す。
