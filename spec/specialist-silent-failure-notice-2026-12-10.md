# 専門担当のターンが返答なしで失敗したときの知らせ

2026-12-10・第1稿・提案。同日、利用者が §9 を推奨どおり決め、時間切れも失敗と同じ文で知らせると決めた（§4.3 の時間切れの文は使わない）。実装済み・固定試験済み（§10）。実会話の確認はしていない。

前提: [専門担当の残り課題の扱い](specialist-remaining-issues-2026-12-10.md) §2.1・§3.3・§6・§7（「返答なしで失敗したターンを利用者へどう伝えるかを、別の提案として起こす」）、[専用エージェントの共通基盤と3D担当](.archived/dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md) §4.5、`docs/dialogue.md`「専門担当の発言と記憶の共有」、`docs/logging.md`「エラーレポート」。対象のコードは commit `917082ad` と作業ツリー（空の出力を直しの推論へ回す変更が未コミットで入っている）。

## 1. 目的と対象外

目的: 専門担当（session 型のツールチェーン）のターンが返事を作れずに終わったとき、利用者の Web 画面で固定の一言が読み上げられ、会話に残り、同じ発言をもう一度言えば続けられる状態にする。

対象外:

- 失敗そのものを減らすこと（前提の提案 §3.2〜§3.4 が扱う）。
- 謝るための推論の追加。発言の語句で文面を選ぶ処理。モデル・profile 名の記述。
- agency の自発の発話を減らす・止める変更。
- backend・CLI から音を出す経路。読み上げは既存どおり Web 画面だけ。
- 会話エージェントの失敗の扱いの変更（既に固定文がある。§2.2）。
- 担当の session・権限がもう有効でない失敗（§4.2 の「対象外」）。

区分: 「調整」は既存設計の範囲内。「設計変更」は利用者の合意が要る。

## 2. 事実（コードで確かめたこと）

### 2.1 担当のターンの失敗は今どう終わるか

| 事柄 | 場所 |
| --- | --- |
| `runTurn` は、2回続けての拒否で `specialist_invalid_contract`、推論の回数切れで `specialist_turn_limit` を投げる。操作が成功済み（`applied`）なら投げずに「{作業名}を更新しました。」（`updatedReply`）を返す | `api/domains/dialogue/service/specialist-turn.ts` `runTurn` |
| 提供元の例外（`cloud_agent_output_limit` など）は `executeControl` からそのまま投げられる。空の出力だけは作業ツリーで直しの推論へ回る（`emptyOutput`）。2回続けば `specialist_invalid_contract` | 同上 |
| ターンの時間切れは `execute` の catch で `specialist_turn_timeout` になる | 同 `createSpecialistTurnHandler` `execute` |
| handler は `classify: () => "fail"`。失敗は `settleSpecialistTurn` の `outcome.type !== "success"` の枝で `endRun(…, "failed", code)` になるだけで、発言は保存しない | `specialist-settle.ts` |
| run が終わると作業はターンから離れ、session は active のまま、後ろの発言が次のターンを取る。担当の run は steward へ知らせない | `specialist-turn-end.ts` `releaseSpecialistTurn`、`run-end.ts` `runEndedInTransaction` |
| queue は、`execute` が成功を返しても job の期限を過ぎていれば `expired` にする | `api/domains/queue/service/settle.ts` `pick` |

### 2.2 既存の「失敗を知らせる経路」

| 経路 | 何が起きるか | 声 | 会話に残る | 場所 |
| --- | --- | --- | --- | --- |
| 失敗した run の吹き出し | `failed`・`interrupted` の run に「回答を取得できませんでした」と要約、「エラーの詳細」。担当の run も同じ | 出ない（終わりが失敗の run は読まない） | 残らない（表示だけ） | `web/src/workspace/RunDetails.tsx` `RunFailure`、`ErrorReportDialog.tsx`、`web/src/domains/voice-dialogue/hooks/automatic.ts` |
| 会話エージェントの固定文 | 自分の推論の失敗（`callFailed`）で、まだ何も言っていなければ host が「うまく答えられませんでした。もう一度言ってもらえますか。」を返事にする。run は `completed`。warn `dialogue.turn_failed` | 出る（通常の返事と同じ） | 残る（assistant の発言） | `routed-turn.ts` `SAID_FAILED`・`CALL_FAILURES`・`callFailed`、`contexts/local/turn-failed.context.toml` |
| 会話エージェントの時間切れ | 上と同じ固定文で `completed`、run の `error` に `local_timeout` を残す。返事の下に「エラーの詳細」が出て、エラーレポートが読める | 出る | 残る | `contracts/index.ts` `isCompletedAnswerTimeout`、`generation-settle.ts`（`replyError`）、`error-report.ts` `errorReportKind`、`ConversationHistory.tsx` |
| 担当の host の返事 | 操作の拒否が続いたとき「反映できませんでした。」、返事だけ欠けたとき「{作業名}を更新しました。」。host の返事を run の答えとして受理する | 出る | 残る（担当の返事として） | `specialist-turn.ts` `REFUSED_REPLY`・`KEPT_REPLY`・`updatedReply`、`run-end.ts` `acceptRunAnswer` |

読み上げは `completed` の run の答えだけに付く（`automatic.ts`。担当の run は session が active のときだけ読む）。`failed` の run は読まれない。

結論: 声と保存の両方を持つ既存の経路は「host の固定文を返事にして run を `completed` で終える」形で、会話エージェントにも担当にも既にある。担当のターンの失敗3種（§2.1）だけがこの形に乗っていない。

## 3. 決めたこと（提案）

| 問い | 提案 | 理由 |
| --- | --- | --- |
| 固定の host の文か、run のエラーの知らせか | 固定の host の文。run は `completed` で終え、`error` に失敗の符号を残す | 声が出るのは `completed` の答えだけ。会話エージェントの時間切れ（`local_timeout`）と同じ形 |
| 会話の発言として保存するか | 保存する。担当の返事（`dialogue_session_messages` の `answer`、event `said`・`by: "specialist"`）として | 読み上げ・履歴・CLI が既存のまま働く。保存しないと音声の採用の経路が無い |
| 記憶に入れるか | 入れない。event に `memory: "history_only"` を付ける | 固定の詫びの文で、学ぶ内容が無い。履歴と直近の会話には残る |
| 画面に結び付いた session | 何も変えない。session は active、宛先は担当のまま、後ろに並んだ発言が次のターンを取る | `releaseSpecialistTurn` の今の動作。「もう一度言う」がそのまま担当へ届く |
| 推論の追加 | しない | 既存の固定文の経路で足りる |
| 診断 | warn `dialogue.specialist_turn_failed`（`reason`・`toolchainId`・`status`）。返事の下に「エラーの詳細」。エラーレポートは `completed` のまま読める | 失敗が `completed` に隠れないようにする |

## 4. 規則

### 4.1 構成

| 段 | 今 | 変更後 |
| --- | --- | --- |
| `execute`（`runTurn` を含む） | 対象の失敗は例外 | 対象の失敗は host の返事（`TurnOutput`）にして返す。`failure` に符号を持たせる |
| queue | `failed` の outcome | `success` の outcome（期限を過ぎていれば今と同じ `expired`） |
| `settleSpecialistTurn` | `endRun(failed)` | 通常の返事と同じ検査（session・権限・読んだ出所）を通り、`settleReply` が発言を保存して `endRun(completed, failure)` |
| Web | 失敗の吹き出し（無音） | 担当の返事の吹き出し＋「エラーの詳細」。読み上げは既存の自動読み上げ |

### 4.2 対象と対象外の符号

| 失敗 | 符号 | 扱い |
| --- | --- | --- |
| 2回続けての拒否（空の出力2回を含む） | `specialist_invalid_contract` | 対象 |
| 推論の回数切れ | `specialist_turn_limit` | 対象 |
| 提供元・接続の失敗 | `routed-turn.ts` の `callFailed` が真になる符号（`cloud_agent_*`・`cloud_http_*`・`larm_inference_*`・`larm_control_*`、`CALL_FAILURES` の集合） | 対象。判定は同じ関数を使う |
| ターンの時間切れ | `specialist_turn_timeout` | 対象。ただし job の期限も過ぎていれば queue が `expired` にし、今と同じ失敗になる（§8） |
| 利用者の取消 | `cancel_requested`（呼び出し元の中断） | 対象外。利用者が止めた |
| 古くなったターン | `StaleTurn`（`permission_revoked`・`specialist_session_changed` など）、`turnRefusal` の符号 | 対象外。取消後の結果を採用しない |
| 準備の段の失敗 | `control_unavailable`・`toolchain_unavailable`・`version_invalidated`・`work_missing`・`run_input_missing`・`deadline_exceeded` | 対象外。担当の返事を採用できる状態でない。画面の吹き出しのまま |
| 採用の段の失敗 | `permission_revoked`・`memory_stale`・`specialist_context_stale`・`specialist_work_revoked`・`specialist_event_*` | 対象外。同上 |
| 中断（再起動） | `interrupted` | 対象外 |
| host の観測で始まったターン | `run.sourceKind === "notice"`（`input.observation`・`input.observedExcerpt`） | 対象外。利用者の発言への返事ではない |
| 上のどれでもない例外 | — | 対象外。今のまま失敗 |

§2.1（前提の提案）の9件は、空の出力4件と2回続けての拒否4件が `specialist_invalid_contract`、受信量の上限1件が `cloud_agent_output_limit` で、すべて対象に入る。

### 4.3 文面

符号の種類と、そのターンで操作が成功したかだけで選ぶ。発言の内容は見ない。

| 条件 | 文面 |
| --- | --- |
| 操作が成功済み | `{作業名}を更新しました。`（既存の `updatedReply`。変えない） |
| 操作なし、時間切れ以外 | `うまく進められませんでした。作業は変えていません。もう一度言ってもらえますか。` |
| 操作なし、時間切れ | 上と同じ文（利用者の決定。失敗として知らせる） |

「作業は変えていません」は、操作が1つも成功していないときだけ言う。提供元の例外と時間切れでも成否が分かるよう、`applied` と `receipts` を `runTurn` の外から見える形にする（§5）。

## 5. 契約（作業どうしで共有する形）

```ts
// api/domains/dialogue/service/specialist-turn.ts
export type TurnOutput = {
	// 既存の項目
	/** The turn failed and the host's fixed words are its reply: the code kept on the completed run. */
	failure?: string;
};
/** What a turn has done so far, readable when it throws. */
type TurnProgress = { applied: boolean; receipts: Receipt[] };
async function runTurn(deps, input, signal, progress: TurnProgress): Promise<TurnOutput>;

// api/domains/dialogue/service/call-failures.ts（routed-turn.ts から移す。中身は変えない）
export const CALL_FAILURES: Set<string>;
export const callFailed: (code: string) => boolean;

// api/domains/dialogue/contracts/index.ts
/** A specialist's turn failed and the host saved its fixed words as the answer. */
export function isCompletedSpecialistFailure(
	run: Pick<Run, "status" | "error" | "specialistSessionId">,
): boolean; // status === "completed" && !!error && !!specialistSessionId

// api/domains/dialogue/service/error-report.ts
type ErrorReportKind = /* 既存 */ | "specialist_failed";
```

ログ: `log.warn("dialogue.specialist_turn_failed", { reason: <符号>, toolchainId, status: "notice" | "updated" })`。項目は logger の許可リストに既にあるものだけ。本文は渡さない。

## 6. 作業の分け方

backend は1つの作業（分けない）。Web は契約 `isCompletedSpecialistFailure` が入った後に独立して進められる。

### 6.1 backend: 失敗を host の返事にする（分けない）

書いてよい範囲: `api/domains/dialogue/service/specialist-turn.ts`、`specialist-settle.ts`、`run-end.ts`、`routed-turn.ts`（`callFailed` の移動だけ）、新規 `call-failures.ts`、`error-report.ts`、`api/domains/dialogue/contracts/index.ts`、下の試験ファイル。

| 場所 | 変更 | 区分 |
| --- | --- | --- |
| `routed-turn.ts` → `call-failures.ts` | `CALL_FAILURES`・`callFailed` を移して両方から import。旧定義は消す | 調整 |
| `specialist-turn.ts` `runTurn` | 局所の `applied`・`receipts` を引数 `progress` に置き換える。ほかは変えない | 調整 |
| `specialist-turn.ts` `execute` の catch | `timeout.aborted && !caller.aborted` は今の warn の後、符号 `specialist_turn_timeout`。それ以外で `!caller.aborted`、`StaleTurn` でなく、`input.observation`・`observedExcerpt` が無く、符号が `specialist_invalid_contract`・`specialist_turn_limit`・`callFailed` のどれか、のとき対象。対象なら warn を出し、`progress.applied ? updatedTurn(…, progress.receipts) : { receipts: progress.receipts, action: { kind: "reply", text: <§4.3> }, failure: 符号 }` を返す（`updated` のときも `failure` を付ける）。対象外は今のまま投げる | 設計変更 |
| `specialist-turn.ts` | §4.3 の2文を `REFUSED_REPLY` と同じ並びの定数にする | 設計変更 |
| `specialist-settle.ts` `settleReply`・`appendSpecialistAnswer` | `outcome.result.failure` を受け、`endRun(…, "completed", failure, messageId, adoption, …)`。event `said` に `memory: "history_only"`。`traceOutcome` の代わりに `traceFailure(deps, tx, run.id, "failed", failure)`（選択の成績を成功に数えない） | 設計変更 |
| `specialist-settle.ts` `settleSpecialistTurn` | `failure` があるとき `markSpecialistAsked` と `saveRunArtifactOpen` を行わない | 設計変更 |
| `run-end.ts` `endRun`・`runEndedInTransaction` | 担当の枝の `guidance.finishTurn` の最後の引数を `state === "completed" && error === null` にする（失敗の知らせで終えたターンを、知識の準備の成功に数えない）。`endRun` から `error` を渡す | 設計変更 |
| `contracts/index.ts` | `isCompletedSpecialistFailure` | 設計変更 |
| `error-report.ts` `errorReportKind`・結果の行 | `isCompletedSpecialistFailure(run)` を `specialist_failed` にする。結果の行は `completed / 担当の失敗の固定返答 / {符号}`。引数の `Pick` に `specialistSessionId` を足す | 設計変更 |

受け入れ: 下の固定試験が通る。`bun run verify -- --domain dialogue`。

固定試験:

- `api/domains/dialogue/test/specialist-turn.test.ts`
  - 既存「a malformed output is repaired once …; a second one fails the run」を改める: 2回続けての拒否で run は `completed`、`error` は `specialist_invalid_contract`、assistant の発言が §4.3 の文、session は active で `activeRunId` は null。
  - 推論の回数切れ（操作なし）で同じ文、`error` は `specialist_turn_limit`。
  - `executeControl` が `cloud_agent_output_limit` を投げると同じ文。操作の成功後に投げると「{作業名}を更新しました。」で、`error` は同じ符号。
  - ターンの時間切れで時間切れの文（job の期限内）。
  - 呼び出し元の中断、`StaleTurn`、`sourceKind: "notice"` の run は今のまま（発言なし、`failed`・`cancelled`）。
  - warn `dialogue.specialist_turn_failed` に `reason` と `toolchainId` があり、本文が無い。
  - 失敗の後の次の発言が同じ session のターンになり、返事が届く。
  - 既存「the specialist turn never calls the conversation model, and a failed turn does not either」が通る（推論を足していない）。
- `api/domains/dialogue/test/specialist-memory.test.ts`: 失敗の知らせの event が `history_only` で、`dialogue_session_messages` に `answer` として残る。
- `api/domains/dialogue/test/specialist-screen-bound.test.ts`: 画面に結び付いた session で失敗の後、同じ画面からの次の発言の宛先が担当のまま。
- `api/domains/dialogue/test/error-report.test.ts`: `completed`＋担当の `error` の run でレポートが返り、結果の行が上の形。担当でない `completed` の run は今のまま 409。
- `api/application/toolchain/specialist-voice.test.ts`: 音声の発言で始まった担当のターンが失敗の知らせで終わるとき、答えの要求が受理され、発話が `permission_revoked` にならない。

### 6.2 Web: 返事の下の「エラーの詳細」

依存: §5 の `isCompletedSpecialistFailure`。書いてよい範囲: `web/src/workspace/ConversationHistory.tsx` とその試験。

| 場所 | 変更 | 区分 |
| --- | --- | --- |
| `ConversationHistory.tsx`（`isCompletedAnswerTimeout` の隣） | `answerRun && isCompletedSpecialistFailure(answerRun)` のとき `ErrorReportButton`（`heading={RUN_FAILURE_HEADING}`、`summary="担当が返事を作れませんでした"`） | 設計変更 |

読み上げ（`automatic.ts`）と失敗の吹き出し（`RunDetails.tsx`）は変えない。`completed` なので吹き出しは出ず、担当の返事として読まれる。

固定試験: `ConversationHistory` の試験に、`completed`・`error` あり・`specialistSessionId` ありの run の返事にボタンが出て、`error` なしでは出ないこと。試験ファイルの有無は未確認（無ければ `web/src/workspace/ErrorReportDialog.test.tsx` の形に合わせて足す）。

### 6.3 呼び出し側が最後に触る共有ファイル

| ファイル | 内容 |
| --- | --- |
| `spec/README.md` | この提案の行 |
| `docs/dialogue.md`「専門担当のターン」 | 失敗の知らせの1項（対象の符号、文面、`history_only`、session は active のまま） |
| `docs/logging.md`「エラーレポート」 | 対象に「担当の失敗の固定返答で完了した run」、warn `dialogue.specialist_turn_failed` |
| `spec/specialist-remaining-issues-2026-12-10.md` §6 | 「未確認: 返答なしで失敗したターンが音声でどう伝わるか」からこの提案への参照 |

## 7. 実会話での確かめ方（利用者の指示があってから。ここでは記述だけ）

- 失敗は狙って起こせない。前提の提案 §5.2 と同じ発言の組を `chat --json --conversation <検証用ID>` で送り、JSONL の `runId` ごとに、warn `dialogue.specialist_turn_failed` が出た run に assistant の発言が1件あり、文面が §4.3 のどれかであることを数える。合格の目安は「返答なしで失敗」が0。
- 同じ会話で次の発言が担当へ届き、作業が進むこと（session が active のまま）。
- 声は Web 画面で確かめる: 担当の画面を開いた状態で、知らせが1度だけ読まれること。CLI では確かめられない。
- 返事の下の「エラーの詳細」から、符号と経過が読めること。
- 固定試験・実会話・実機器の結果は分けて記録する。

## 8. リスクと未確認

| 項目 | 内容 |
| --- | --- |
| 時間切れの知らせが届かない場合 | ターンの残り時間は `turnMs`・run の期限・session の期限の最小。job の期限と同時に切れると queue が `expired` にし、今と同じ無音の失敗になる。job の期限とターンの時間の関係は未確認。固定試験で確かめ、届かない場合の扱いは別に決める |
| 答えの要求の期限 | 提供元の失敗の後でも `acceptRunAnswer`（または保存済みの答えの採用）が通るかは未確認。通らなければ `permission_revoked` で今と同じ失敗（悪化はしない）。`specialist-voice.test.ts` で確かめる |
| 途中の receipt | 失敗したターンの receipt を、通常の返事と同じく採用の検査へ回す。`progress.receipts` で引き継ぐが、失敗した推論の要求（receipt の無い control）が採用を妨げないかは未確認（前提の提案 §3.3 の未確認と同じ） |
| 観測つきのターン（`observedTurn`） | 知らせは `proposal` なしの返事として `canReplyInTransaction` を通る。stamp が古ければ今の「1回やり直し→`specialist_context_stale`」になる。やり直しで再び失敗の知らせになる動きは未確認 |
| `completed` に数えられる | run の状態を数える集計では成功に見える。`error` の有無と warn で区別する。`steward_unit` などの成績への影響は未確認（担当の run は steward へ知らせていない） |
| 同じ文の連続 | 提供元の障害の間は、言い直すたびに同じ文が読まれる。回数で黙らせる処理は入れない（無音に戻るため） |
| 外部への出力 | `deps.externalOutput?.offer` が発言を受け取る経路では、知らせもそちらへ出る。今の担当の返事と同じ |
| CLI の表示 | `completed` の run の `error` を CLI がどう表示するかは未確認（`docs/cli-chat.md`） |

## 9. 利用者に決めてほしいこと

| 決めること | 推奨 |
| --- | --- |
| 担当のターンの失敗を、host の固定文の返事（run は `completed`、`error` に符号）にしてよいか | よい（会話エージェントの時間切れと同じ形） |
| 文面は §4.3 の2文でよいか | よい |
| 時間切れ（`specialist_turn_timeout`）も対象に入れるか | 入れる |
| 知らせの発言を記憶に入れない（`history_only`）でよいか | よい |
| 準備・採用の段の失敗と古くなったターンは、今の画面の吹き出しだけのままでよいか | よい（9件に該当なし。取消後の結果を採用しない規則に沿う） |
| host の観測で始まったターン（依頼した作業の結果の報告など）の失敗は対象外でよいか | よい（利用者の発言への返事ではない） |
| 返事の下に「エラーの詳細」を出し、エラーレポートの対象に加えてよいか | よい |

## 10. 実装の記録（2026-12-10）

| 場所 | 変えたこと |
| --- | --- |
| `api/domains/dialogue/service/call-failures.ts`（新規） | `CALL_FAILURES`・`callFailed` を `routed-turn.ts` から移した（中身は同じ） |
| `api/domains/dialogue/service/specialist-failure.ts`（新規） | `TurnProgress`、固定文 `FAILED_REPLY`、対象の判定と warn `dialogue.specialist_turn_failed` の `failureNotice` |
| `specialist-turn.ts` | `runTurn` の `applied`・`receipts` を `progress` にした。`execute` の catch で、呼び出し元の中断でなければ `failureNotice` を返す。`TurnOutput.failure` |
| `specialist-settle.ts` | `failure` のある返事は `endRun(completed, failure)`、event に `memory: "history_only"`、選択の成績は `traceFailure`。`markSpecialistAsked`・画面を開く記録はしない |
| `run-end.ts` | `error` のある完了は知識の準備の成功に数えない |
| `specialist-memory.ts` | 担当の経過（course）で、完了した run の `error` も出す（知らせで終えたターンを担当が失敗と読める） |
| `contracts/index.ts`・`error-report.ts` | `isCompletedSpecialistFailure`、レポートの種類 `specialist_failed` と結果の行 |
| `web/src/workspace/ConversationHistory.tsx` | 返事の下の「エラーの詳細」（「担当が返事を作れませんでした」） |

固定試験: 新規 `specialist-failure-notice.test.ts`（2回の拒否・回数切れ・提供元の失敗・操作の成功後の失敗・時間切れ・対象外の符号）、`error-report.test.ts`（担当の知らせの run は報告され、担当でない run は 409 のまま）、`ErrorReportDialog.test.tsx`（判定）、`specialist-voice.test.ts`（音声）。失敗を前提にしていた既存試験（`specialist-turn`・`specialist-ask`・`specialist-memory`・`specialist-output-repair`・`collaboration-state`）は、run が `completed`＋符号になる形へ改めた。`collaboration-state` の「推論中の作業の変化」は、状態が採用されないことは変わらず、run が知らせで終わる。版や権限の変化（`specialist_session_changed`・`permission_revoked`）は今までどおり失敗。

§8 の未確認のうち、時間切れは job の期限内で知らせが届くこと（固定試験）、音声の発言で始まった担当のターンが知らせで終わっても答えの要求が受理されて知らせが読まれ、次の発言が同じ担当へ届くこと（`specialist-voice.test.ts` に1件追加）を確かめた。実会話・実際の Web 画面での読み上げは未確認。

独立レビューを受けて足したこと:

| 変えた点 | 理由 |
| --- | --- |
| 観測つきのターン（`observedTurn`。人物モデルの面談など）で知らせを返すときは、観測側へ返事として知らせず、stamp の検査とやり直しもしない | 知らせの文が面談の返事として記録され、採録が走り、面談の回数に数えられていた（`person-model-toolchain.test.ts` に試験を足し、外すと落ちることを確かめた） |
| 時間切れと `StaleTurn` が重なったときは `StaleTurn` のまま失敗にする | 古くなったターンの結果を採用しない規則を保つ |
| `larm_control_4xx`（control の失効）は知らせの対象外 | 取消と同じ扱い。試験に1件足した |

