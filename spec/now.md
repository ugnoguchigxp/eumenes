# 今すぐやる

## 次の実装

- [ ] [通常会話と登録目標の自発行動](conversation-search-and-goal-initiative-implementation-plan-2026-12-24.md)　2026年12月24日、[方針](conversation-search-and-goal-initiative-2026-12-24.md)に沿って会話と目標の処理を実装し、開発環境に反映。[検証記録](verification/conversation-search-and-goal-initiative-2026-12-24.md)に短文の速度、登録目標の再開、音声の自動送信と再生を記載。実機器での音声3往復は未確認。

## 2026年12月9日の再評価

2026年12月9日の再評価で実装差が残った3件を記録する。外部依存と受入は [旧残件目録にある GitHub Issues](.archived/README.md#待ち条件と保留案) で追う。 [実装 Todo の再評価](../reports/spec-implementation-todo-review-2026-12-09.md) · [全体課題一覧（2026-12-19）](project-issues-2026-12-19.md) · [プロジェクト全体改善計画](project-improvement-plan-2026-12-19.md)

- [x] Agenda・Curiosity の背景制御で、推論結果の採用を実際の判断と同じ SQLite トランザクションに移す。`registered-goals.ts`（`goal-adoption.ts`）に加え、2026-12-19 に `background-adoption.ts` を追加し、`curiosity-server.ts` / `curiosity-drive.ts` と `assembly.ts` / `always-on-scope.ts` / `always-on-cycle.ts` / `always-on-checkpoint.ts` / `always-on-flow.ts` の採用・取消を既存トランザクション内へ統合した。 [Agenda・Curiosity 背景推論の SQLite 採用設計](agency-background-sqlite-adoption-design-2026-12-19.md) · [採用と取消の設計](.archived/inference-adoption-sqlite-design-2026-12-04.md) · [現在の背景制御](../api/application/agency/llm-port.ts)
- [x] 利用者が話し始めたら、実行中のクラウドの目標思考を止める。発話が届いた後に推論結果が返っても採用せず、前景が静まってから再試行する。通常音声と Live の発話通知、および遅延応答を捨てる条件を固定試験で確認した。 [目標思考の設計](.archived/goal-idle-deliberation-redesign-2026-11-26.md)
- [x] Forma CAD の下書き表示と保存を、画面を開いた会話の専門担当セッションに結び付ける。固定試験で二つの会話の表示を区別し、別セッションの下書きの保存を拒否し、片方を閉じてももう片方が残ることを確認した。 [Forma の設計](.archived/forma-parametric3d-toolchain-design-2026-12-06.md)（[2026-12-19 廃止](retire-web-blender-person-model-pipeline-collaboration-2026-12-19.md)）

2026年12月9日、実装分を開発環境の API と Web に反映した。固定試験はバックエンド612件、Web 110件、DesignSystem 7件が合格した。検証中に作業ツリーが更新されたため、`verify` 全体の結果は失効した。実クラウド・実機の受入と SQLite の書き込み量の比較は未実施。
