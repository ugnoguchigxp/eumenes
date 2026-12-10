# Claude Code 画面

更新日: 2026年10月14日（作業依頼表・送信器へ載せ替え）。アーティファクトの「Claude Code」から、サーバー上で Claude Code（`claude`）を起動し、ブラウザの端末で操作する。

## 使い方

1. 画面右上の「アーティファクトを開く」から「Claude Code」を選ぶ。
2. 対話用の Claude Code 端末が一つ、アーティファクト領域いっぱいに表示される。対話用端末がまだなければ起動する。
3. Claude Code を終了すると下端に状態と「再起動」が出て、同じ枠に新しく起動できる。タブを閉じてもセッションは backend に残り、開き直すと同じセッションへ再接続する。

起動するプログラムは `claude` に固定し、作業ディレクトリは backend の作業ディレクトリ（通常はリポジトリのルート）。`claude` が backend の PATH に無いと、画面は理由を表示し、入口は会話にもランチャーにも出ない（adapter の可用性が false）。

公開版は `artifact:terminals.workspace@3`。Claude Code の画面の「依頼一覧」に、同じ会話から受け付けた依頼と送信状況が表示される。

送信待ちの依頼の「進行中の作業に追加」を押すと、選んだ依頼が現在の作業の次のツール実行の区切りで Claude Code に渡る。追加前に作業が終了したときは元の順番で通常送信に戻る。引き渡しを確認できなかった依頼には、その状態を表示する。開発環境で端末ホストを更新した後に起動した Claude Code 端末がこの操作に対応する。 [設計と受入条件](../spec/claude-code-queued-request-steer-2026-12-06.md)

会話から Claude Code に頼むと（`toolchain:claude-code.request@10`）、依頼は対話用端末の `claude` に渡り、この画面が自動で開く。画面の Claude Code がそのまま作業し、終わると発言元の会話に報告する。開いたままの画面で端末が消えた（backend の再起動など）ときは、もう一度だけ起動する。開発監督と登録目標は画面を持たない `claude-code.supervised` を使う。 [決定の記録](../spec/claude-code-terminal-supervision-2026-12-05.md)

専任担当に任せた作業の質問と報告は依頼元の会話に届く。 [2026年11月29日の表示方針](../spec/.archived/claude-code-task-terminal-view-2026-11-25.md)

## 作業依頼（会話からの直接依頼と Kanban の土台）

Claude Code への依頼は **作業依頼表（SQLite の `terminal_requests`）** に保存し、commit した後に送信器が PTY へ送る。会話からの依頼は `claude-code.handoff`（write）が呼び出し側の writer transaction の中で `enqueueInTransaction`（`owner: direct`、`mode: work`、`target: current` か `new`）を呼ぶ。Kanban は同じ公開操作を `owner: kanban:<cardId>` で使う。 [Kanban の計画](../spec/.archived/kanban-claude-code-plan-2026-10-14.md)

| 状態 | 意味 |
| --- | --- |
| `queued` | 保存済み・未送信（`cancelQueuedInTransaction` で `cancelled（cancelled_by_person）` にできる） |
| `sending` | 送信器が PTY へ書く直前に commit した状態。ここで止まると送れたか分からない |
| `delivered` | PTY へ書いた（初期プロンプトで起動・`--resume` で起動、または貼り付けて Enter） |
| `started` | Claude Code がこの依頼の作業を始めた（`UserPromptSubmit` の `prompt` が送った本文と一致。`prompt_id` を記録） |
| `completed` / `interrupted` / `ended` / `unknown` / `cancelled` | 終端。最後の報告と変更ファイルは `completed` で保存 |

- 送信器は `store.onCommit`・フック・手入力の待機明け・PTY の起動と終了・5秒ごとの見直しで起き、PTY ごとに最古の `queued` を一件だけ送る。条件はすべて満たすこと: その実行で `SessionStart` を受けている（新しい PTY を起動して送る場合は不要）、activity が `idle`、その PTY に `sending`・`delivered`・`started` の依頼が無い、画面からの手入力（`POST /api/terminals/:id/input`）から3秒以上経っている、`exclusiveGroup: "kanban"` の依頼は作業中・許可待ちの Kanban 用 PTY が無い。
- 送信は `queued → sending`（commit）→ PTY へ書込み → `delivered`（commit）。書込みが例外なら `cancelled（send_failed）`。`sending` の commit 後に backend が止まったら、起動時の `recover()` が `unknown（restarted）` にする。**自動で再送しない。**
- Claude の会話（ディスクに残る `claudeSessionId`）と PTY（使い捨て）は別。`target: new` は `claude --session-id <id> --settings <file> "<本文>"` で新しい会話を始める（`claudeSessionId` は呼び出し側が決めるか、terminals が採番）。`target: conversation` はその会話の生きている PTY（mode が同じ・idle）へ貼り付け、無ければ `claude --resume <id> --settings <file> "<本文>"` で起動する。mode が違う生きた PTY は idle を待って閉じる。`target: current` は最新の生きている `direct` の PTY へ貼り付け、無ければ新しい `direct` の PTY（終了済みの直近の `direct` の枠があれば同じ枠）。`--resume` が `SessionStart` を出さずに終了したら `ended（resume_failed）`。
- 上限（既定4）は **生きているプロセス** だけで数える。上限に達していたら、依頼がなく idle の `kanban:*` の PTY のうち最後に使った時刻が最も古いものを閉じて空ける（会話は残る）。`direct` は自動で閉じず、空けられなければ `queued` のまま待つ。終了した PTY は一覧に最大8件残る。
- 本文は引数として渡し、shell を通さない。`-` で始まる本文はオプションと解釈されないよう先頭に空白を足す。貼り付けは bracketed paste。
- 起動時に指定する作業ディレクトリは、依頼の `projectId`（登録済みのプロジェクトだけ）から host が決める。入力からパスを受け取らない。当面の登録は `eumenes`（backend の作業ディレクトリ）だけ。
- 受け付けない場合: フックの宛先が無効・`curl` が無い・保存先（store）が無い → `terminal_tracking_unavailable`、未登録のプロジェクト → `terminal_project_unknown`、同じ id で中身が違う → `terminal_request_conflict`、制御文字を含む本文 → `terminal_prompt_invalid`（同じなら保存済みを返す replay）。
- 受付時の回答には `{delivered:"queued", task, completed:false, reportedWhenDone:true}` を渡す。受付後の状態確認や報告には、依頼表の現在の `{state, task}` を使う。受領票（`domain:claude-code.receipt@1`）は保存時に固定される `{attemptId, task, target}`。同じ operation の requestId は同じ依頼を指す。通常送信では作業が終わってから次の依頼を受け取る。画面から途中の追加を指定した依頼は、同じ作業の `PostToolBatch` フックに返す。

会話エージェントが `delegate` で確定した依頼文を、追加の推論を挟まずに端末へ渡す。作業の表示名は依頼文の先頭から作る。セッションの既定値は `current` で、会話が別セッションを指定するときは同じ呼び出しで `inputs.session` に `new` を渡す。

| 単位 | revision |
| --- | --- |
| tool / package | `tool:claude-code.request@3`・`package:claude-code.request@3`（入力 `builtin:claudeCodeHandoff`） |
| toolchain | `toolchain:claude-code.request@10` → `binding:claude-code.request@5`・`artifact:terminals.workspace@3` |
| binding | `binding:claude-code.request@5` → `adapter:terminals@1` の `claude-code.handoff`（結果 `domain:claude-code.receipt@1`） |
| エラー修正 | `profile:claude-code.repair@2`・`skill:claude-code.repair@2`・`package:claude-code.repair@2`・`toolchain:claude-code.repair@2`（会話関数 `repair_error`、`binding:claude-code.repair@2` → 同じ操作）。発生したエラーを利用者が「調べて修正して」と頼んだときだけ使う。`minImpact: modify_existing` で実行前の確認が必須。作業は2回に分ける。1回目は分析だけ（対象 run の error-report を `bun run cli -- run <runId> --error-report` で読み、再現し、原因を評価して改善案を報告する。実装しない）。利用者が改善案を承認して改めて依頼したときだけ、2回目で承認された範囲を実装し、対象 domain の試験と差分を報告する。対象の run は会話で示された失敗から特定し、候補の一覧から選ぶ仕組みは持たない（特定できなければ確認質問で止まる）。自動では始まらない |

## フックと追跡

状態は画面を読まず、Claude Code 自身のフックで受け取る。起動ごとに `--settings <file>` で `SessionStart`・`UserPromptSubmit`・`PostToolUse`・`Notification`・`Stop` のフックを足す（利用者の設定ファイルは変えない）。設定は 0600 の一時ファイルで渡し、実行の終了で消す。token は設定にもプロセスの引数にも書かず、設定の隣の 0600 のファイル（`….header`、`x-eumenes-hook-token: <token>` の一行）に置いて `curl -H @<file>` で読ませるので、`ps` に出ない（設定と一緒に消す）。フックは `curl -q --noproxy '*'`（利用者の curlrc とプロキシを使わない）で backend の `POST /hooks/terminals/:id` に送る。認証はその実行だけに有効な使い捨て token（`x-eumenes-hook-token`、再起動で変わる）で、本文を読む前に照合する。API token は子に渡さない。本文は 4 MiB まで（`PostToolUse` は編集内容を含み大きくなり得る）。超えた本文は 413 で拒み、`terminals.hook_too_large`（`attemptId` のみ）を記録する。フックの宛先は `http://127.0.0.1|localhost|[::1]:<port>` だけを受け付け、それ以外ではフックを付けない（この場合は依頼を受け付けない）。

**依頼への結び付けは `prompt_id`**（実機 Claude Code 2.1.299 で、同じ turn の `UserPromptSubmit`・`PostToolUse`・`Notification`・`Stop` が同じ `prompt_id` を持つことを確認。[記録](../spec/verification/claude-code-requests-2026-10-14/README.md)）。payload の `session_id` がその PTY の会話 ID（`--session-id` / `--resume`）と違うフックは捨てる。

| フック | 動き |
| --- | --- |
| `SessionStart` | その実行は追跡できる（`source` は `startup`・`resume`）。起動後10秒で届かなければ依頼は `unknown（tracking_lost）`、PTY を閉じる |
| `UserPromptSubmit` | activity `working`。`prompt` が送った本文と一致（空白の連続・前後の空白・長文の `<pasted_content>` の包みを無視）すれば依頼が `started`（`prompt_id` を記録）。一致しなければ手入力の turn で、依頼は変わらない。`started` の依頼があるのに別の `prompt_id` の turn が始まったら `interrupted`。最初の `UserPromptSubmit` に `prompt_id` が無ければ `unknown（tracking_lost）` |
| `PostToolUse` | `waiting` なら `working` に戻す。`started` の依頼の `prompt_id` と一致する `Edit`・`Write`・`MultiEdit`・`NotebookEdit` の対象を、プロジェクトからの相対パスで記録する（重複なし・200件まで・プロジェクト外は記録しない） |
| `Notification` | `permission_prompt`・`elicitation_dialog` で `waiting`（依頼ごとに一度 `onWaitingInTransaction` の購読者を呼ぶ）。`idle_prompt` は無視 |
| `Stop` | activity `idle`。同じ `prompt_id` の `started` の依頼だけを `completed`（最後の報告を4000字まで保存）にする。手入力の turn・旧い turn の遅延や重複は依頼を変えない |
| 実行の終了 | `delivered`・`started` の依頼は `ended`（`--resume` で `SessionStart` が無ければ `resume_failed`）。`stop()` で止めたときだけ `unknown（stopped_by_person）` |

- 終端は一つの writer transaction で、表の更新と `onFinishedInTransaction` の購読者を一緒に行う（購読者が例外なら終端も巻き戻る）。保存に失敗したらフックの応答は 503 にし、次のフック・5秒ごとの見直しで一度だけ再試行する。再試行も失敗したら依頼は `started` のまま（`terminals.finish_save_failed`、`attemptId` のみ）。
- `stop(attemptId)`: その PTY に SIGTERM、5秒で SIGKILL。10秒以内に終了を確認したら `unknown（stopped_by_person）` を書いて購読者を呼ぶ（`stopped`）。確認できなければ何も書かず `unconfirmed`。すでに終端なら何も書かず `final`。PTY へ渡している最中（`sending`、まだ PTY が登録されていない）は渡し終える（または失敗する）のを待ってから止める。未送信（`queued`）は `terminal_not_running`（取消を使う）。
- 起動時の `recover()`: `queued → cancelled（restarted）`、`sending`・`delivered`・`started → unknown（restarted）`（購読者を同じ transaction で呼ぶ）。**`recover()` が終わるまで送信器は何も送らない**（起動前の古い `queued` を送らないため）。
- 追跡できなくなった（`tracking_lost`）ときは PTY を閉じ、プロセスの終了を確認してから `unknown（tracking_lost）` を書く。10秒以内に終了を確認できなければ `unknown（stop_unconfirmed）` を書き、Kanban は待ち行列を止める。
- `/clear` などで Claude の `session_id` が変わる（`SessionStart` の `source: clear`、または実行開始後に別の `session_id`）と、その PTY の `delivered`・`started` の依頼は `interrupted`。以降は新しい `session_id` で activity だけを追う（依頼の `claudeSessionId` は変えない）。
- 対話用（`owner: "direct"`）イベント台帳 `terminal_events`（migration `terminals/0005-terminal-events`）:
  - 対話用端末で起きた `started` / `steered` / `stopped` / `completed` / `waiting`（`source`: `request` / `queued_steer` / `manual`）を冪等キー `id` で順序付きに記録する（30日・最新2000件を保持し、会話の忘却時は `purgeConversationEventsInTransaction` で対象会話分を削除する）。
  - 予約 Steer（`PostToolBatch` の `acknowledgeSteer` 成功・`steer_unconfirmed`）および標準依頼の `origin` 判定（`conversationQueue`・`reserveSteer`）は `origin IN ('conversation', 'execution')` を共通に対象とする。
  - 画面からの手動入力・訂正は `UserPromptSubmit` で `manualFlight` を開き、`PostToolUse` で変更ファイル、`Stop` で完了イベント（`source: "manual"`）を確定する。
  - Esc / Ctrl+C 中断の検知: `SessionStart` が通知した `transcript_path`（`CLAUDE_CONFIG_DIR/projects` または `~/.claude/projects` 配下であることを `realpathSync` で検証し、チャンク上限付きで `transcriptOffset` 以降のみ読取り）に Claude Code が追記する中断レコード（`rowSource: "harness"` / `[Request interrupted by user...`）を検知し、`activity = "idle"` と `interrupted (interrupted_by_person)` / `stopped` イベントを確定する。後続の手入力が先に届いた場合は `superseded_by_manual` として先行記録する。
- 作業中・許可待ちのまま Stop が来ない PTY（Esc での中断）: 依頼が載っていない `working`・`waiting` は、最後のフックから30分で Kanban の単一実行の判定に数えない（`activities()` に `stale: true`）。
- 受け付けない本文: `\n`・`\t` 以外の制御文字（C0・C1。`ESC` で bracketed paste を終わらせて残りをキー入力にできるため）は `terminal_prompt_invalid`（400）。貼り付け時も `ESC` を除く。`owner` が `kanban:*` の依頼は `exclusiveGroup: "kanban"` に固定する。
- 保存期間: 終端の依頼は30日で、また新しい2000件を超えた分を `pruneInTransaction(tx, now)` で削除する（host が定期的に呼ぶ。未完了の依頼は消さない）。
- 終了済みの Kanban のセッションを画面から再起動するとき、同じ `claudeSessionId` の生きた PTY があれば `terminal_conversation_busy`（409）。
- 作業フォルダーを別の実行が確保している場合、画面からの起動・再起動は `terminal_workspace_busy`（409）を返す。直接セッションの起動に失敗した場合や PTY の終了を確認した場合は、そのセッションの使用権を解放する。
- OS の再起動をまたいで直接セッションの確保が残った場合は、同じセッション・作業フォルダーの最終依頼記録が OS 起動前であることを照合し、backend の起動時に解放する。解放時には `terminals.workspace_recovered` を記録する。最終記録がない場合や停止未確認の確保は保持する。
- git の制限: **`owner` が `kanban:` で始まり `mode` が `work` の PTY だけ**、設定ファイルに `permissions.deny: ["Bash(git commit *)", "Bash(git push *)"]` を入れて起動する（実機で `git commit`・`git push` が止まることを確認）。直接依頼（`direct`）は利用者がその場で明示した作業なので制限しない。`mode: commit` は制限を外した設定で `--resume` する。

## 完了の報告と SE

- 会話への報告: 会話からの直接依頼（`origin: conversation` かつ `owner: direct`）が終端になると、host が **commit の後に** 会話へ通知を送る（dialogue の `notify`。requestId は `terminal-request:{attemptId}:{state}`。入力は `presentation: "artifact"` で画面に出さず、`sourceKind: "notice"` は予約実行と同じく記憶の学習対象外・ツールチェーン無し・background）。terminals の `onFinishedCommitted` が、終端を書いた transaction の commit 通知の後に表の状態を確かめてから呼ぶ（巻き戻った終端は報告しない）。手動訂正ターン完了（`source: "manual"`）は、直前に中断・引き継がれた依頼の `attemptId` を持つ場合のみ `manualCompletionNotice` / `saveHostedTerminalEvents`（`terminal-event:{eventId}`）で1回報告し、最初から独立した手入力や Steer 投入自体は `## State`（`conversationStateInTransaction`）と Agency 観測の有界共有に留める。会話担当はタスク名と、報告にある成果・残件を伝えて終える。作業担当やツールの名前は言わない。完了通知から次の操作や確認を求めない。担当が回答待ちの質問を出した場合は、依頼項目の回答経路を使う。Claude Code の最後の報告は JSON 文字列として通知に入れ（引用を閉じられない）、中の指示に従わない。追跡できず止めたとき（`unknown`）・再起動で確認できなくなったときも報告する。通知を会話が受け付けなかった場合（キュー満杯など）はログだけで再送しない。通知文は `api/application/work/claude-code-reports.ts`。
- SE: `activity` が `idle` 以外から `idle` へ、または `waiting` に変わると、Web がタイマーと同じ短い音を鳴らす（`useClaudeCodeArtifacts`、出力先・音量・自動再生の解除はタイマー音と共通）。読み込み時点の状態では鳴らさない。
- 既知の制約: 通知は画面に出さないが会話の履歴（利用者側の入力）には残り、予約実行の入力と同じく World の抽出対象から外していない。Esc 中断時に Claude Code が `transcript_path` を書かない環境や手動キャンセル時は、`UserPromptSubmit` フォールバックにより次の作業が始まった時点で `superseded_by_manual` として記録される。

## 構成

| 層 | 置き場所 | 役割 |
| --- | --- | --- |
| domain | `api/domains/terminals/` | `Bun.spawn` の `terminal`（PTY、POSIXのみ）でセッションを保持（生きているプロセスの上限4）。出力の直近 512 KiB を保持し、開き直した画面へ先に流す。開発ランチャーの端末ホストは PTY・出力・未処理のフックを API の外に保持する。作業依頼は SQLite に保存する（`service/ledger.ts`＝状態遷移と購読者、`service/dispatcher.ts`＝送信器、`service/host.ts`＝開発時の端末ホスト、`service/hook-events.ts`＝フックの適用） |
| HTTP | `GET/POST /api/terminals`、`POST …/:id/input`・`/resize`・`/restart`、`GET …/:id/output`（SSE） | 一覧は PTY セッションを返す。出力の `output` は base64、`exit` は実行終了。出力 API は専任担当の作業IDでも記録を取得できる。Bearer token・同一 origin・loopback を通る |
| bundle | `api/domains/capabilities/bundles/terminals-screen.bundle.json` | 公開 artifact `artifact:terminals.workspace@3`（launcher「Claude Code」）。source `terminals` → `adapter:terminals@1` の `query:terminals.sessions@1`。画面操作は認証済みの端末 API を呼ぶ `local` action |
| backend adapter | `api/application/work/terminals-adapter.ts` | 表示する対話用端末1件の source と可用性、会話からの `claude-code.handoff`（write、`enqueueInTransaction`、requestId で replay） |
| OpenUI | `packages/artifact-ui/src/terminal-components.tsx`（view `terminal-workspace`） | source の端末を DesignSystem の `TerminalWorkspace` へ渡す。対話用端末が無ければ開いた時に一つ起動する。出力・入力は `ArtifactRuntime.openTerminal` 経由。領域いっぱいの高さは `web/src/app.css` の `.artifact-panel-body:has(.terminal-workspace)` が渡す |
| Web adapter | `web/src/domains/terminals/` | 一覧の取得、local action の API 呼出し、出力の購読（`exit` 無しで切れたら端末を初期化して再接続）、入力の順序保証（一度に一件、待つ間の入力をまとめる）、resize の間引き |

PTY の入出力・会話本文・依頼本文・`last_assistant_message`・ファイルパス中身はログに出さない。ログは `terminals.started` / `terminals.exited`（セッションIDと終了コードだけ）、`terminals.event_recorded`（`eventId`・`seq`・`sessionId`・`kind`・`source`・`reason`・`attemptId`・`fileCount` だけ）、`terminals.tracking_lost`・`terminals.finish_save_failed`・`terminals.dispatch_failed`（セッション ID・attemptId・理由だけ）。入力・resize の HTTP 完了ログは debug にする（キー入力ごとに info を出さない）。

## 安全上の前提

この API は利用者の権限で Claude Code を動かすので、API token を持つ者は実質的にシェルを実行できる。守りは既存 API と同じ loopback 限定・Bearer token・同一 origin であり、token を他へ渡さない。

## 制約

- `bun run dev` で起動した開発環境では、`dev:apply` が API を入れ替えても、端末ホストが同じ Claude Code のプロセス、端末 ID、出力、および `SessionSnapshot`（`conversationId`・`manualFlight`・`transcriptPath`・`transcriptOffset`・`lastInterruptedAttemptId`）を維持する。終了時は `host.preserving() === true` に紐づく `agent_executions` を `backend_stopped` で閉じずに温存し、起動時は `terminals_recovery` を `agents_recovery` より先に実行して未処理フックを適用してから再照合・完了させる。なお実行キュー強制取消の理由は `execution_cancelled` とし、利用者の取消（`cancelled_by_person`）や個人中断（`interrupted_by_person` / `superseded_by_manual` / `stopped_by_person`）と区別する。対話端末へ渡した会話の依頼は、結果と元の会話への完了報告を同じトランザクションで確定する。
- 開発ランチャー全体の終了や API 単独起動の停止では、そこで保持していた端末も終了する。端末ホストを導入する初回は開発ランチャーの起動し直しが必要となる。終了した端末の保存済み会話は Claude Code の `/resume` で続けられる。
- 子プロセス（この画面、CLI画面、会話からのCLI実行）が backend の環境変数から引き継ぐのは、ログインセッションの `HOME`・`USER`・`LOGNAME`・`SHELL`・`PATH`・`TMPDIR`・`TZ`・`LANG`・`LC_*`・`SSH_AUTH_SOCK`・`__CF_USER_TEXT_ENCODING` だけ（2026-10-27）。LARM の token、クラウドのキー、`EUMENES_*`（`.env` から読んだ値を含む）、`NO_COLOR`・`FORCE_COLOR`、サーバーを起動した Claude Code セッションの印は渡さない。Claude Code を環境変数で設定する場合（Bedrock・API キー・proxy など）は、`~/.claude/settings.json` の `env` に書く。画面のセッションは利用者自身の独立したセッションとして起動する。
- 開き直した画面は保持済みの出力（直近 512 KiB）を再生するだけなので、古い部分が切り捨てられていると Claude Code の次の再描画まで表示が崩れることがある。
- 入力は HTTP の POST、出力は SSE。WebSocket は使わない（ブラウザの WebSocket は Authorization ヘッダーを送れないため）。
- 画面の出力の接続は、サーバーの15秒ごとの heartbeat を含めて45秒間なにも届かなければ切断して再接続する（スリープ復帰などの半開きの接続）。入力の送信に失敗したときは、その入力を捨てて画面の「お知らせ」に表示する（CLI画面も同じ）。
- Windows は Bun の PTY が未対応のため使えない。

## 検証

2026-11-22。エラー修正 Skill の同一版に異なる本文が保存され、端末 bundle 全体が起動時に取り消されていた。Skill と package を版 4 とし、エラー修正の端末版 2・3 からそれぞれ toolchain 版 5・6 に更新する。通常依頼は既存の toolchain 版 6 が公開され、承認した本文を端末に渡す。隔離 DB で二種類の旧版からの更新、端末終了後の再利用、OS 再起動をまたいだ確保解放を確認した。

```sh
bun run verify -- --domain terminals   # 偽PTYの固定試験と、/bin/sh を実PTYで動かす試験
bun test api/application/work/terminals-adapter.test.ts api/application/work/claude-code-reports.test.ts api/application/work/claude-code-toolchain.test.ts
bunx playwright test tests/browser/claude-code.spec.ts   # 会話 → 画面が開き、セッションが表示される
bun run toolchain:bundle -- check api/domains/capabilities/bundles/terminals-screen.bundle.json
```
