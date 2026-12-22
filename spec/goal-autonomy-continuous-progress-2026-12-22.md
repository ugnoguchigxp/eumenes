# 登録目標を達成まで継続して思考・リサーチし続ける設計と、音声再生張り付き対策

2026年12月22日　第1稿（実装済み：固定試験・開発環境反映まで）

登録目標が初回思考の90秒後に永続的に停止し、さらに見積り欠落によって作業を着手できない不具合を解消する。あわせて、目標の達成に向けた進展がある限り思考とリサーチを途切れず継続する方針と、音声再生の終了報告欠落で通常会話の Agenda まで停止する問題の対策をまとめる。

---

## 1. 発生していた問題と実測根拠

### 1.1 登録目標の恒久停止

稼働中の環境では、アクティブな登録目標3件（スロット3・4・5）がすべて `phase: "waiting"` / `reason: "goal_cycle_stage_llm_failed"` で停止し、次回見直し時刻（2026年12月22日 21:08:10〜11 JST）になっても必ず即失敗して止まり続ける状態だった。

原因は `settings.agency.initiative.goalInitiative: true` の経路にある次の3点の連鎖である。

1. **初回思考から90秒で二度と思考できなくなる。**
   - [`api/application/agency/goal-budget.ts`](../api/application/agency/goal-budget.ts) の `runKey(row)` が `(principal, ledgerScope, goalId, goalRevision, answeredRefs)` で固定されており、目標の改訂や質問への回答がない限り同じ値になる。
   - [`api/domains/goals/repository/action-budget.ts`](../api/domains/goals/repository/action-budget.ts) の `beginRun()` が初回思考時に `deadline = now + Math.min(90_000, limits.durationMs)` を DB（`goals_action_runs`）へ記録し、`reserveThoughtInTransaction()` が `now >= deadline` または `thoughts >= 4` で `null` を返す。
   - 実DB（`goals_action_runs`）では、以下の時刻で恒久的に期限切れとなっていた。
     - スロット3（`45a038d8-3a14-424f-8e2c-9f625032c797`）: 2026年12月19日 13:08:36 JST 開始 → 13:10:06 JST 期限切れ（`thoughts: 2`）
     - スロット4（`8ad3850f-f611-4cff-99b4-0484967efc64`）: 2026年12月19日 13:10:17 JST 開始 → 13:11:47 JST 期限切れ（`thoughts: 2`）
     - スロット5（`757d1fe9-8686-4f5e-9c7a-1f4e71034ad6`）: 2026年12月20日 16:46:52 JST 開始 → 16:48:22 JST 期限切れ（`thoughts: 3`）
   - 1ラウンドの思考プラン（`recall` → `judge` → `devise`）だけで `thoughts` 上限4のうち3回を消費するため、期限内であっても2ラウンド目が回らない。
2. **予算・期限による保留が LLM 失敗として潰される。**
   - `reserveThoughtInTransaction()` が `null` を返すと `limitedGoalThoughts()` が `Error("goal_action_hold")` を投げる。これが `eumenes-thought-plan` の `runPlan()` で `stage_llm_failed` として捕捉され、[`api/application/agency/goal-deliberation.ts`](../api/application/agency/goal-deliberation.ts) で `goal_cycle_stage_llm_failed` に変換される。
   - その結果、[`api/application/agency/goal-thought-budget.ts`](../api/application/agency/goal-thought-budget.ts) の `thoughtCounted()` に加算され、`parkDelayMs()` による 1時間 → 2時間 → 4時間 → … → 24時間 のバックオフに入って見直しが遠のいていた。
3. **思考に成功しても作業予約で必ず保留される。**
   - スロット5が唯一思考に成功した初回実行（2026年12月20日 16:47:14 JST、`run_id: eeb8f95d-1525-4b6a-a38e-f69343daad68`）で `decision: "act"`（`claude-code:read`）を選んだ直後、`reason: "goal_action_hold_configuration"` で保留された。
   - [`api/application/agency/goal-budget.ts`](../api/application/agency/goal-budget.ts) の `quote()` は、担当側の `quoteInTransaction()` か permit の `scope.limits`（`maxCost`・`durationMs`）がなければ `null` を返す。
   - しかし [`api/application/work/goal-claude.ts`](../api/application/work/goal-claude.ts) と [`api/application/agency/goal-web-note.ts`](../api/application/agency/goal-web-note.ts) のどちらも `quoteInTransaction()` を実装しておらず、permit の `scope` にも `limits` が無いため、`goalInitiative: true` の下では Claude Code も Web.Note も一切着手できない。

### 1.2 達成前の思考・調査の打ち切り

- 現行の [`api/application/agency/goal-thought-budget.ts`](../api/application/agency/goal-thought-budget.ts) の `THOUGHT_LIMIT = 4` は、リサーチや分析で実際に新しい証拠が得られて進展している目標でも、4ラウンドで `goal_thought_limit_reached` により完全停止させる。
- 現行の `settings.agency.actions.dailyLimit`（現在 `3`）が読取り調査にも一律で適用されるため、リサーチを繰り返す目標は1日3件で頭打ちになる。

### 1.3 音声再生張り付きによる通常会話 Agenda の16分間停止

- 2026年12月22日 19:47:39 JST の音声発話（`utteranceId=b811749f-a070-459e-8f5b-41618b46291d` / `runId=3fab2c41-b03e-4e3e-83a7-1d89b8819abc`）は、合成5句（`count: 5`）のうち4句（`playedCount: 4`、`playbackMs: 7612`）を再生した後に最終チャンクの再生報告が届かず、20:03:39 JST のサーバー停止時の `voice.playback_disconnected`（`status: "cancelled"`, `reason: "disconnected"`）まで約16分間閉じなかった。
- [`api/domains/voice-dialogue/service/respond.ts`](../api/domains/voice-dialogue/service/respond.ts) 経由の `voice_turns` には、`"ready"`（合成完了・再生報告待ち）へ進んだ後のタイムアウトが無い（[`run-speech-session.ts`](../api/domains/voice-dialogue/service/run-speech-session.ts) 側には600秒の `speech_timeout` がある）。
- [`web/src/workspace/useScreenSound.ts`](../web/src/workspace/useScreenSound.ts) が `["responding", "synthesizing", "ready"]` を `voiceSpeaking = true` として扱い、[`web/src/workspace/useWorkspace.ts`](../web/src/workspace/useWorkspace.ts) 経由で `playing: true` を送り続けるため、その16分間は Agency の `busy` が解けず通常会話の自発思考・発話も止まった。

---

## 2. 設計 A: 登録目標を達成まで継続して思考・リサーチし続ける仕組み

### 2.1 進展がある限り継続し、停滞でのみ止める

[結論に近づける間は、次の検討にすぐ進む](agency-thinking-progress-2026-12-20.md) と同じ原則を登録目標にも適用する。

- **進展の定義**: `act` または `verify` の完了によって、新しい証拠（`evidence` の追加または版更新）が得られた、または達成条件が `passed` へ前進した場合を進展とする。
- **セッション引継ぎ**: `eumenes-thought-plan` の `goal-pursuit` による1セッション最大4ラウンドの構成は維持する。4ラウンドを消化するまでに進展があった場合は、得られた証拠と達成条件の現在状態を引き継いだ新しいセッション（`runId: null`）を開き、思考・リサーチを継続する。
- **停滞の歯止め**: 新しい証拠や条件変化が無いまま連続して停滞（`wait(recheck-later)`・失敗・進捗なしの再思考）した回数（`stalledRounds`）を `cycle` に記録し、上限（案: 連続4回）に達した場合のみ `goal_thought_limit_reached` で待機して堂々巡りを防ぐ。
- **完了時**: 達成条件がすべて `passed` となり完了した目標は即座に終了し、それ以上思考・調査を行わない。

### 2.2 行動予算（`goals_action_runs`）の期限・思考枠の分離

- Curiosity 側（[`api/application/agency/curiosity-drive.ts`](../api/application/agency/curiosity-drive.ts)）が依存する [`api/domains/goals/repository/action-budget.ts`](../api/domains/goals/repository/action-budget.ts) の1バッチ単位契約と既存試験（[`action-budget.test.ts`](../api/domains/goals/test/action-budget.test.ts)）は破壊しない。
- 登録目標では、**1回の LLM 呼出しタイムアウト（90秒）** と **複数手・長時間（`web.note` 最大15分、`claude-code` 最大10〜30分）にわたる目標の自律実行ライフサイクル** を分離する。
  - 思考ラウンドごとの予算キーや期限が初回思考の90秒固定 `deadline` に縛られず、次ラウンドの思考や作業予約が前回の90秒期限で失効しない構造にする。
  - 費用上限（`dailyCostLimit` / `runCostLimit`）、同時実行数（`maxConcurrent`）、同一方法（`method_key`）の反復禁止は維持する。
- 予算・期限・同時数による保留（`goal_action_hold_*`）は `goal_cycle_stage_llm_failed` へ変換せず、そのまま保留理由として扱い、`thoughtCounted()` にも加算しない。

### 2.3 担当ごとの見積り（`quoteInTransaction`）と読取り・書込みの枠整理

各担当に明示的な見積りを実装し、`goalInitiative: true` でも安全に着手できるようにする。

| 担当・操作 | 区分 | 見積り（`cost` / `durationMs`） | 備考 |
| --- | --- | --- | --- |
| `goal-web-note.ts`（`web-note:research`） | `effect: "read"` | `cost: 0`, `durationMs: 900_000`（15分） | ポリシー許可下での公開 Web 調査 |
| `goal-claude.ts`（`claude-code:read`） | `effect: "read"` | `cost: 0`, `durationMs: 600_000`（10分） | 読取り分析のみ |
| `goal-claude.ts`（`claude-code:edit`） | `effect: "write"` | `cost: 0`, `durationMs: 1_800_000`（30分） | 利用者決定（2026-12-22）: 制限なし・必要なら使ってよい（`goalWorkMode`・作業先許可・日次上限に従う） |
| `goal-supervision.ts` / `goal-workspaces.ts` | 登録作業先 | 実作業時間と整合 | 現行の `limits.durationMs` 上限 `90000`（90秒）を `1_800_000` まで緩和 |

**日次上限（`dailyLimit`）の扱いについての決定（2026-12-22）:**

- **採用（案1改訂）**: 読取り・リサーチ系（`effect: "read"`: `web-note:research`, `claude-code:read`）は `dailyLimit` から分離した別枠とし、**1日10件**まで継続リサーチ可能にする。書込み系（`effect: "write"`）は引き続き設定の `dailyLimit` を適用する。同時実行 `maxConcurrent: 1`、同一 `method_key` 反復禁止、停滞4回歯止め、前景優先の安全弁は維持する。

### 2.4 アイドル中の実行テンポ、バックオフ、既存目標の復旧

- **連続移行**: 前景推論・会話終了後2分（`GOAL_IDLE_AFTER_MS`）で待機中と判定する既存規則は維持する。既に待機中であれば、リサーチや分析の完了後に追加の待ち時間なしで次の思考・リサーチへ進む。
- **一時障害バックオフ**: LLM の一時的な失敗時の再試行待ちを、現行の1時間初回から短縮する（案: 2分 → 5分 → 15分 → 1時間）。
- **既存目標の復旧**: 反映後の起動復旧（`recover`）で、旧90秒バグ由来の期限切れ状態・`goal_cycle_stage_llm_failed`・`goal_action_hold_configuration` で止まっているアクティブ目標（スロット3・4・5）を安全に `ready` へ復旧できるようにする。

---

## 3. 設計 B: 音声再生張り付き（`voice_turns` が `ready` で止まる問題）の対策

### 3.1 バックエンド（`api/domains/voice-dialogue`）

- `voice_turns` が `"ready"`（合成完了・再生報告待ち）にある間、無通信ウォッチドッグタイマーを動かす。
  - 案: 最終合成完了または最後の `played` 報告から **90秒** で無通信タイムアウト、ターン全体の絶対上限は [`run-speech-session.ts`](../api/domains/voice-dialogue/service/run-speech-session.ts) と揃えて **600秒**。
- タイムアウト発火時は既存の `cancelHeard()` を使って `status: "cancelled"`, `reason: "speech_timeout"` として閉じる（既に再生報告済みの句は `partial` として記録）。あわせて `audio.delete(id)` と応答ストリームの終了通知を行う。
- タイムアウト発火は警告ログ（既存の `voice.speech_interrupted` または同等の固定イベント、本文なし）に残す。

### 3.2 フロントエンド（`web/src/domains/voice-dialogue`）

- サーバー側の `speech_timeout` 終端を確実に受け取り、`voiceSpeaking = false` / `playing = false` へ戻して `useAgencyAttention` の `busy` 張り付きを解消する。
- [`chunk-player.ts`](../web/src/domains/voice-dialogue/hooks/chunk-player.ts) および [`playback.ts`](../web/src/domains/voice-dialogue/hooks/playback.ts) を監査・補強し、PCM 未完了・`play()` 例外・`voicePlayed` 送信失敗時に再生キューが永久待機しないようにする。

---

## 4. 維持する不変条件・安全制約

- **前景優先**: 会話・ASR・TTS 中は目標の思考ターンを割り込み中断し、利用者の操作を妨げない。
- **全停止**: `GET/POST /api/initiative/controls` および会話中の `set_quiet` による停止を必ず尊重する。
- **忘却**: `forget` による記憶・目標・証跡の除外と削除を維持し、失効した根拠で再実行しない。
- **採用時照合（R1）**: 判断・作業結果の確定時に版・許可・出典を再照合する。
- **排他・同時実行**: 同時実行数 `1` を維持する。
- **完了目標**: 達成完了した目標は即終了し、再思考・再調査を行わない。
- **モデル名・profile 名の非固定**: コード・設定・手順にモデル名や profile 名を固定しない。
- **Curiosity との互換性**: `curiosity-drive.ts` が使う `action-budget.ts` の1バッチ単位契約を維持する。

---

## 5. 変更対象ファイル一覧（予定）

- `api/domains/goals/repository/action-budget.ts`
- `api/application/agency/goal-budget.ts`
- `api/application/agency/goal-thought-budget.ts`
- `api/application/agency/goal-deliberation.ts`
- `api/application/agency/goal-progress.ts`
- `api/application/agency/goal-advance-handler.ts`
- `api/application/agency/goal-settlement.ts`
- `api/application/agency/goal-recovery.ts`
- `api/application/agency/goal-web-note.ts`
- `api/application/work/goal-claude.ts`
- `api/application/agency/goal-workspaces.ts`
- `api/domains/voice-dialogue/service/index.ts`, `respond.ts`, `playback.ts`
- `web/src/domains/voice-dialogue/hooks/chunk-player.ts`, `playback.ts`
- `docs/agency.md`, `docs/logging.md`（必要に応じて）

---

## 6. 検証計画

1. **固定試験**
   - 90秒経過後の複数手・複数ラウンド継続（初回思考から90秒を過ぎても思考・作業予約が失効しないこと）。
   - 進展がある場合の4ラウンド超えセッション引継ぎ（新証拠を得ながら継続できること）。
   - 進展なしが連続4回続いた場合の停止（`goal_thought_limit_reached` で待機すること）。
   - 読取り調査（`web-note:research`, `claude-code:read`）の見積りと予算動作（合意案どおりに予約・実行できること）。
   - `goal_action_hold_*` が `goal_cycle_stage_llm_failed` に変換されず、`thoughtCounted()` に加算されないこと。
   - `curiosity-drive.ts` 互換の `action-budget.test.ts` が引き続き全件合格すること。
   - `voice_turns` が `"ready"` で再生報告が途絶えた場合、無通信タイムアウトで閉じて `busy` が解除されること。
2. **ドメイン検証**
   - `bun run verify -- --domain goals --domain dialogue --domain voice-dialogue --domain inference --domain queue`
3. **反映後の実環境確認**
   - 開発環境へ `bun run dev:apply` で反映し、スロット5が思考とリサーチを連続して進めることを確認する（fixture 検証・live 確認・実機器受入は分けて記録する）。

---

## 7. 利用者の決定（2026年12月22日）

1. **読取り・リサーチ系の日次上限**: `web-note:research` と `claude-code:read`（`effect: "read"`）を `dailyLimit` から別枠にし、**1日10件**とする。書込み系は設定の `dailyLimit` を維持する。
2. **`claude-code:edit`（書込み改修）の見積り費用**: **制限なし**（`cost: 0` とし、必要なら使ってよい。既存の `goalWorkMode`・作業先許可は維持する）。
3. **しきい値**: 停滞歯止めは **進展なし連続4回**、一時障害バックオフは **2分 → 5分 → 15分 → 1時間**、音声再生の無通信タイムアウトは **90秒**（ターン絶対上限 600秒）とする。

---

## 8. 検証記録（2026年12月22日）

### 8.1 固定試験（fixture）

- `bun run verify -- --domain goals --domain dialogue --domain voice-dialogue --domain inference --domain queue` を実行。
  - `inventory`・`boundaries`・`system-context`・`size-budget`・`fixed-names`・`sql-boundaries`・`domain-docs`・`format`・`lint`・`design-system typecheck`・`design-system build`・`typecheck` は対象範囲内で全項目通過（対象外の `avatar` 関連ファイルに警告あり）。
  - `api/application/agency/goal-deliberation.ts` はサイクル型・補助関数を `goal-thought-budget.ts` へ移動して 718 行に整理。
  - `bun tests`（72ファイル・483件）は、同時並行の別作業（`avatar` 関連試験・描画処理、load average 約 42）および `Source changed during verification` により並列実行で時間超過（1回目 480 pass / 3 fail、2回目 481 pass / 2 fail）が発生したが、時間超過した 4 ファイル（`always-on-initiative.test.ts`・`supervision-conversation-controls.test.ts`・`context-eval/run.test.ts`・`curiosity-conversation.test.ts`）の単独再実行ですべて通過した。
  - 追加した新規試験（`action-budget.test.ts` の読取り日次別枠10件・長時間実行、`goal-budget.test.ts` の90秒超継続・`goal_action_hold` 非変換、`goal-deliberation.test.ts` の2/5/15/60分バックオフ・進展時セッション引継ぎ、`voice.test.ts` の再生無通信タイムアウト）はすべて通過。
  - 未実行だった `dialogue` / `voice-dialogue` の web 試験（vitest 19ファイル・145件）は単独実行で全件通過。

### 8.2 実環境確認（live）

- 開発環境へ `bun run dev:apply` で反映（開始 `2026-12-22T11:48:08Z`、API・Web ともに ready 確認）。
- マイグレーション `goals/0007-action-budget-read-limit` が `2026-12-22T11:48:23.457Z` に適用され、`goals_action_reservations.read_only` 列が追加されたことを確認。
- 停止していたアクティブ目標3件（スロット3・4・5）が `goal_cycle_stage_llm_failed` / `goal_action_hold_configuration` から `state: "ready"` へ復旧し、通常会話 Agenda も `busy: false` で `lastPlan.result: "updated"` を記録したことを確認。
- 起動直後にスロット3（`45a038d8-3a14-424f-8e2c-9f625032c797`、`progressVersion: 434 → 435`）・スロット4（`8ad3850f-f611-4cff-99b4-0484967efc64`、`progressVersion: 87 → 88`）が思考ターンを完了し（`queue.settled` `status: "completed"`）、2分間隔（`goal_wait_recheck`）の見直しに入ったことを確認。
- スロット5（`757d1fe9-8686-4f5e-9c7a-1f4e71034ad6`、`progressVersion: 19 → 20`）は `agency.goal.advance`（job `065138ae-93eb-401f-b270-3163ae53ef6a`）が `goal_cycle_llm_preempted`（前景優先による退避）を1回挟んで再試行に入り、`goal_cycle_stage_llm_failed` や `goal_action_hold_configuration` なしで `state: "ready"` を維持していることを確認。

### 8.3 実機器受入

- 未実施（音声再生の90秒無通信タイムアウトおよび実機器での3往復受入は未確認）。
