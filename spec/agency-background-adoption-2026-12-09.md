# Agenda・登録目標の背景推論を SQLite で採用する設計案

2026年12月9日、第1稿、合意待ち。Agenda は会話ごとのチェックポイントや発話の保存、登録目標は進捗を更新するジョブの確定処理で採用を決める。モデル応答を受け取った時点では形式と実行権限を確認し、推論要求 ID・試行 ID・接続 ID をバックエンド内で保持する。保存する判断に対応するレシートだけを、既存の Writer で照合する。 [現行の背景制御](../api/application/agency/llm-port.ts#L244) · [採用と取消の共通設計](.archived/inference-adoption-sqlite-design-2026-12-04.md)

## Agenda

| 推論結果の使い道 | 採用を確定する保存操作 |
| --- | --- |
| 計画の更新や見送り、調査内容の確定 | `saveScopeInTransaction` が使う `state.saveInTransaction`。対象の会話のチェックポイントに判断と採用根拠を保存する。調査の絞り込みは、検索する内容と参照元を `pendingAdmission` に残す既存の着手前チェックポイントで確定する。 [Agenda の保存](../api/application/agency/always-on-checkpoint.ts#L268) · [調査の着手前保存](../api/application/agency/always-on-flow.ts#L325) |
| 自発発話の文面 | `deliverSpeak` の Writer 内で `persistSpeech` が会話メッセージを追加するか、Live の発話提案を保存するとき。採用根拠を同じトランザクションの発話受付更新に記録し、`messageId` で照会する。先読みの文面はメモリ内で待機し、発話までに失効すれば破棄する。 [発話の受付](../api/application/agency/always-on-flow.ts#L476) · [会話と Live の保存](../api/application/agency/speech.ts#L24) |

調査の着手は引き続き `state.startInTransaction` で確定する。受け付ける時点の会話の世代、参照元、ツールチェーンの版、期限を確認する。受付の成否が不明な再送や再起動では、既存の `rootId` で仕事を照会する。チェックポイントに採用根拠付きの準備が残っていて、まだ仕事が受け付けられていない場合は、同じ内容を現在の権限で照合してから受付へ進める。採用前の候補が失われた場合は、利用者の依頼を残して準備をやり直す。 [仕事の受付](../api/application/agency/always-on-flow.ts#L392) · [調査の復旧](../api/application/agency/always-on-recovery.ts#L12)

発話に使う計画の採用が済んでいなければ、発話の Writer にその会話のチェックポイントも含める。先に保存された判断は同じ採用記録を参照する。雑談などの候補は従来どおりメモリで保持し、仕事や発話に使うときに根拠を照合する。採用前に期限が切れた候補は現行の入力で作り直す。 [現在のステップと発話条件](../api/application/agency/always-on-cycle.ts#L175)

複数の呼び出しが並行し、先読みは次のステップにも持ち越される。そこで `eumenes-agency` の公開インターフェースに、変更・調査・発話が実際に使った呼び出しを示すホスト内の参照を通す。チェックポイントには採用を照合した変更を取り込み、SQLite のコミット後に通常の会話から使える状態にする。保存が巻き戻ったときは待機中の候補を保てるようにし、その間に届いた利用者の発言や訂正も保持する。 [保存対象の形式](../api/domains/dialogue/contracts/agency-always-on.ts#L132)

## 登録目標

採用点は `agency.goal.advance` の `settleInTransaction` に置く。同じ目標版・進捗版・ジョブの試行と世代を確認し、同じ Writer で進捗、必要な作業予約、キューの確定を保存する。ジョブ ID を進捗から外す前に照合する。 [ジョブの確定](../api/application/agency/goal-advance-handler.ts#L261) · [キューの確定](../api/domains/queue/service/runner.ts#L171)

| 推論結果の使い道 | 採用を確定する保存操作 |
| --- | --- |
| 次の一手、質問、待機 | 通常の判断は `applyDecisionInTransaction`。実行枠待ちは `pending`、確認待ちは着手予定と質問を `transitionProgressInTransaction` で保存した時点で採用する。後日の着手は保存済みの判断を読み、許可と対象の版を再確認する。 [判断の適用](../api/application/agency/goal-advance-handler.ts#L457) |
| 設計書と達成条件 | `adoptGoalCriteriaInTransaction` と設計書の `saveDesign` を同じ Writer で確定する。モデルの回答が有効で、設計不可の理由を次の判断に使う場合は、`continueAfterDesignFailure` がその理由を進捗に保存するときに採用する。 [設計書の適用](../api/application/agency/goal-advance-handler.ts#L393) |
| 検査結果と完了 | `recordGoalChecksInTransaction` で、根拠の版を照合した検査結果を保存する。全条件を満たす場合は `completeInTransaction` の完了と報告まで同じコミットに含める。候補の検査は既存の許可と作業場所で実行し、その選択や判定に使った推論の根拠を検査結果とともに記録する。 [検査と完了の適用](../api/application/agency/goal-advance-handler.ts#L414) |

思考台帳に保存される段ごとの出力は、採用前でも経緯を調べるために使える。次の判断に使うのは、進捗に採用済みとして記録した `runId` とラウンドの組に限る。その後の未採用ラウンドが台帳に残り、最新のラウンドと一致しない場合は、現在の目標状態から思考を始め直す。採用した実行枠待ちや確認待ちは、保存された判断を再利用する。 [ラウンドの読取り](../api/application/agency/goal-deliberation.ts#L568) · [保存済みの判断を再開する経路](../api/application/agency/goal-deliberation.ts#L513)

## 採用根拠の保存と取消

既存行に、採用根拠と適用先を示す小さな項目を足す。Agenda は `dialogue_agency_state` のチェックポイントと発話受付、登録目標は `goal_progress` の進捗を使う。GoalStore の公開保存操作には、進捗と一緒に採用根拠を渡せる受け口を設ける。採用根拠だけの追加コミットを避け、旧形式の保存済み仕事や発話は既存の受付記録で復旧する。 [会話ごとの保存行](../api/domains/dialogue/repository/agency.ts#L370) · [GoalStore の進捗更新](../api/application/agency/goal-progress.ts#L249)

採用前に、処理の世代、取消と期限、設定と接続、実際に使った参照元や権限の現行性を確認する。利用者の発話で中断された目標の思考は破棄し、既に受け付けた仕事は現行の停止手順で扱う。保存点や外側のトランザクションを巻き戻した場合は、根拠も結果も採用待ちに戻る。条件が有効なら同じレシートで再試行し、採用済みの再送は保存済みの判断や受付を照会する。推論側の試行はコミット後の読み直しで消費済みにする。 [採用根拠の確認とコミット後の反映](../api/domains/inference/service/answer-adoption.ts#L25) · [要求の期限・設定・親参照](../api/domains/inference/service/request-validity.ts#L27)

## 受入条件

- Agenda では、調査のチェックポイント保存後に再起動しても同じ仕事の受付は1回。発話直前の訂正、忘却、設定変更では古い発話の会話への追加と Live 提案がともに0件。先読み中、通常画面への保存後、Live 提案の受付後をそれぞれ固定試験で確認する。
- 登録目標では、推論の完了直後に目標改訂・取消・発話による中断があっても、古い判断、設計書、検査結果を適用しない。実行枠待ちからの再開、条件を満たしたときの完了と報告、保存点の巻き戻しの後で件数を確認する。
- 既存の固定負荷で Writer の投入回数、更新を含むコミット回数、WAL 増分を移行前後で比較する。試験の合格と実接続での受入を分けて記録する。 [計測条件](.archived/inference-adoption-sqlite-design-2026-12-04.md#書き込み負荷の測定)
