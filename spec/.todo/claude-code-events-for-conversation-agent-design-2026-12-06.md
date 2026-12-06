# 対話用 Claude Code 端末の停止・Steer・完了イベントを会話エージェントへ届ける設計

2026-12-06 JST・第1稿（設計案・合意待ち・未実装）。

## 1. 目的と範囲

会話から対話用 Claude Code 端末（`owner: "direct"`、`mode: "work"`）へ作業を委任した後、利用者が端末を直接操作して作業を止めたり、手動で訂正・追加指示を送ったり、画面から待機中の依頼を進行中作業へ追加（Steer）したり、`dev:apply` で API を入れ替えたりした場合でも、会話エージェント（`dialogue` と `agency`）が端末上の事実を正確に把握できるようにする。

本設計が扱うイベントは次の3つであり、`terminals` ドメインを正本として欠落なく永続化し、会話応答（pull：`## State` 投影）と自律観測・報告（push：Agency 観測・通知）の双方へ供給する。

1. **停止（`stopped`）**: Esc 等による作業中断、明示停止（`stop()`）、別入力による前ターン中断、プロセス終了（`exited`）、追跡喪失（`tracking_lost`）。
2. **Steer（`steered`）**: 待機依頼の `PostToolBatch` フック経由の差し込み（予約 Steer）、および端末画面からの手動訂正・追加入力。
3. **実装完了（`completed`）**: Eumenes 依頼ターン・Steer 済みターン・手動訂正ターンの `Stop` による完了、および `dev:apply` をまたいだ完了の引き継ぎ。

### 対象外（別設計として切り分ける項目）

- **着手判定（`work-intent`）の対象誤認対策**: 表示中画面情報の `work-intent` への注入、`recentHistory` / `recalledHistory` 分離と時刻付与、`workHistory` の `slice(-8)` 押し出し対策（2026-12-06 の「ぷにぷにドロップ」→「チェス」誤認）は別設計で扱う。
- **Kanban 用 PTY・管理型 `claude-code.supervised` の UI 改修**: 既存の Kanban 単一実行規則および開発監督の設計に従う。

---

## 2. 2026-12-06 稼働調査で特定した 5 つの構造的欠落

2026-12-06 21:04〜21:08 JST の実稼働ログ・SQLite 台帳・実装の照合により、会話エージェントが停止・Steer・完了を拾えない原因が次の5点にあることを確認した。

1. **`origin: "execution"` と `origin: "conversation"` の分断**
   - 現行の標準経路（`work-intake` → `agent_executions`）は [terminals-adapter.ts](../../api/application/work/terminals-adapter.ts#L191-L196) で `origin: "execution"` を保存する。
   - 一方、[steering.ts](../../api/domains/terminals/service/steering.ts#L51)（[L91](../../api/domains/terminals/service/steering.ts#L91)）・[conversationQueue](../../api/domains/terminals/repository/index.ts#L265)・[claude-code-reports.ts](../../api/application/work/claude-code-reports.ts#L45)（[L104](../../api/application/work/claude-code-reports.ts#L104)）は `origin === "conversation"` のみを対象としているため、標準経路の依頼は予約 Steer の対象にも依頼一覧にも載らない。
2. **停止の未検知と「失敗」への一律丸め**
   - [hooks.ts](../../api/domains/terminals/service/hooks.ts#L19-L25) が登録するフックは `SessionStart`・`UserPromptSubmit`・`PostToolUse`・`Notification`・`Stop` の5種のみである（予約 Steer 有効時の `PostToolBatch` を除く）。
   - Claude Code は Esc 中断時に `Stop` を送らない（[docs/terminals.md](../../docs/terminals.md#L83)）ため、停止した瞬間にはイベントが残らない。後の `UserPromptSubmit` で `c724f5ef` が `interrupted` になった時点で [terminals-adapter.ts](../../api/application/work/terminals-adapter.ts#L117-L118) が一律に `indeterminate` へ写像し、[execution-store.ts](../../api/domains/agent-runtime/service/execution-store.ts#L241-L250) が `failed (operation_indeterminate)` で確定した（21:06:04、`e28e7567`）。結果として Agency は「やり遂げられませんでした」と報告した。
3. **Steer 成立・手動訂正のイベント欠落**
   - 予約 Steer の [acknowledgeSteer](../../api/domains/terminals/service/steering.ts#L130-L143) は `rt.changed()` を呼ぶだけで、ドメインイベントも会話／Agency 通知も発行しない。
   - 親依頼の終了時に呼ばれる [settleSteers](../../api/domains/terminals/repository/index.ts#L350-L365)（[ledger.ts](../../api/domains/terminals/service/ledger.ts#L78-L80)）は子依頼の `onFinished` リスナーを呼ばないため、Steer された待機依頼の完了が `agent_executions` 側へ届かない。
   - 端末画面からの手動訂正・追加入力は、[hook-events.ts](../../api/domains/terminals/service/hook-events.ts#L38-L69) で既知依頼の `prompt` と一致しないため `prompt`・`prompt_id` とも破棄される。
4. **手動訂正ターンの完了（`Stop`）の破棄**
   - [hook-events.ts](../../api/domains/terminals/service/hook-events.ts#L151-L177) の `Stop` 処理は `session.inflight` が `started` かつ `payload.prompt_id === flight.promptId` の場合だけ `ledger.finalize` を実行する。
   - 21:07:46 に手動訂正ターンの `Stop` が API へ届き、SE 用の `activity: "idle"` 更新（`notice:claude-code:98939183-d42f-44a2-9066-b97068d7cb97:1:idle`）までは発火したが、`session.inflight` が無かったため `last_assistant_message` も `PostToolUse` の変更ファイル（`DropDuel.css`・`DropDuel.tsx`）もすべて破棄された。
5. **`dev:apply` 時の `agent_executions` 強制終了と誤キャンセル**
   - [server-lifecycles.ts](../../api/application/server-lifecycles.ts#L315-L414) の逆順終了で、`terminals.closeAll()`（[L374](../../api/application/server-lifecycles.ts#L374)）は `host.preserving() === true` を確認して PTY と `queued` 依頼を温存する（[lifecycle.ts](../../api/domains/terminals/service/lifecycle.ts#L85-L93)）。
   - しかし直後に走る `agents.close()`（[L338](../../api/application/server-lifecycles.ts#L338) → [executions.ts](../../api/domains/agent-runtime/service/executions.ts#L281-L301)）が温存状態を見ずに稼働中・待機中の `agent_executions` を `backend_stopped`（`interrupted`）で終了し、[execution-store.ts](../../api/domains/agent-runtime/service/execution-store.ts#L96-L103) → [terminals-adapter.ts](../../api/application/work/terminals-adapter.ts#L130-L132) → [cancelQueued](../../api/domains/terminals/service/ledger.ts#L257-L266) 経由で待機依頼 `55bf55cf` を `cancelled`（理由も固定の `cancelled_by_person`）へ書き換えた（21:07:12）。
   - さらに起動時の回復順も `agents_recovery`（[L203](../../api/application/server-lifecycles.ts#L203)）が `terminals_recovery`（[L210](../../api/application/server-lifecycles.ts#L210)）より先になっており、`terminals` がホストから未処理フックを取り込む前に `agent_executions` の回復が走る構造になっている。

---

## 3. 全体構成と責務分担

下位ドメインは上位ドメインを参照せず、複数テーブル・複数ドメインにまたがる状態保存は単一 writer の transaction と公開操作で行う。

| 層・場所 | 責務 |
| --- | --- |
| `terminals`（正本） | `terminal_requests` に加え `terminal_events` 台帳を持ち、依頼ターン・予約 Steer・手動ターンの遷移を単一 writer transaction で確定し、照会口と購読口（`onEventInTransaction` / `onEventCommitted`）を提供する。 |
| `terminals` 開発ホスト（[host.ts](../../api/domains/terminals/service/host.ts)・[host-protocol.ts](../../api/domains/terminals/service/host-protocol.ts)） | `SessionSnapshot` に `conversationId`・`manualFlight`・`transcriptPath`・`transcriptOffset` を保持し、`dev:apply` をまたいで PTY・未処理フック・手動ターン状態を維持する。 |
| `agent-runtime`・[terminals-adapter.ts](../../api/application/work/terminals-adapter.ts) | `dev:apply` 温存時の実行保護、`terminals_recovery` → `agents_recovery` の回復順整備、`interrupted` 理由コードの保持、`settleSteers` で確定した子 Steer 依頼の終端通知。 |
| `dialogue`（pull 型投影・[state-text.ts](../../api/domains/dialogue/service/state-text.ts)） | 毎ターンの `## State` 組み立て時に、その会話に紐付く対話端末の稼働状態と直近 `terminal_events` を有界投影する。 |
| `agency`（push 型観測・報告・`api/application/agency/`） | `terminal_events` を `seq` カーソルで取り込み、停止・Steer・完了を観測として保持し、重複抑止付きで会話へ共有・報告する。 |

---

## 4. データモデルと公開契約

### 4.1 `terminal_events` テーブル（新規 migration `terminals/0005-terminal-events`）

既存の `terminal_requests` を壊さず、対話用端末で起きた事実を順序付きで残す台帳を追加する。

```sql
CREATE TABLE terminal_events (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 id TEXT NOT NULL UNIQUE,
 conversation_id TEXT,
 terminal_session_id TEXT NOT NULL,
 terminal_run INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('started','steered','stopped','completed','waiting')),
 source TEXT NOT NULL CHECK(source IN ('request','queued_steer','manual')),
 attempt_id TEXT,
 steer_request_id TEXT,
 prompt_id TEXT,
 reason TEXT,
 summary TEXT,
 files_json TEXT NOT NULL DEFAULT '[]',
 created_at TEXT NOT NULL
);
CREATE INDEX terminal_events_conversation ON terminal_events(conversation_id, seq);
CREATE INDEX terminal_events_session ON terminal_events(terminal_session_id, terminal_run, seq);
```

- `id` は冪等キー（例：`hook:{sessionId}:{run}:{promptId}:{kind}`、`steer:{steerRequestId}:acknowledged`、`stop:{attemptId}`）とし、`INSERT OR IGNORE` で二重記録を防ぐ。
- `summary` は入力要約または `last_assistant_message`（最大 4000 字）を保持する。
- 保持期間は既存の `terminal_requests` と同じく `pruneInTransaction(tx, now)` で **30日・最新2000件** を維持する。

### 4.2 `Session` / `SessionSnapshot` の拡張

[types.ts](../../api/domains/terminals/service/types.ts) と [host-protocol.ts](../../api/domains/terminals/service/host-protocol.ts) に以下を追加する。

- `conversationId?: string`: この対話用端末を直近で使用した（または画面から開いた）会話 ID。`origin` が `conversation` / `execution` の依頼確定時・送信時、および画面セッション起動時に結び付ける。
- `manualFlight?: ManualInflight`: 手動ターンの実行中状態。`{ id: string; promptId: string; prompt: string; files: string[]; startedAt: string; supersededAttemptId?: string }`。
- `transcriptPath?: string`・`transcriptOffset?: number`: `SessionStart` が報告した `transcript_path` と読み取り済みバイト位置。

### 4.3 `terminals` の公開操作

- **照会（transaction 内）**:
  - `recentEventsInTransaction(tx, conversationId, limit)`: `## State` 投影用の直近イベント一覧。
  - `eventsAfterInTransaction(tx, conversationId, afterSeq, limit)`: Agency 観測カーソル用の差分イベント取得。
- **購読**:
  - `onEventInTransaction(listener)` / `onEventCommitted(listener)`: `terminal_events` 書き込みと同一 transaction、または commit 確認後の通知。
- **忘却連携**:
  - `purgeConversationEventsInTransaction(tx, conversationId)`: 会話の忘却時に該当会話の `terminal_events` を削除し、忘却済みの手動入力や報告が残らないようにする。

---

## 5. 3イベントの具体的な検知・遷移設計

### 5.1 停止（`stopped`）

1. **実機先行確認（実装前ゲート）**:
   - 隔離環境の実 Claude Code を用いて、作業中に `Esc` / `Ctrl+C` で中断した際、および API エラー等で停止した際に `StopFailure` / `PostToolUseFailure` 等の追加フックが発火するか、また `SessionStart` の `transcript_path` に中断レコードが即時書き込まれるかを確認する。
2. **検知経路の優先順位**:
   - **第1手段（フック）**: 実機確認で中断・失敗フックが発火する場合は [hooks.ts](../../api/domains/terminals/service/hooks.ts) に該当フックを追加し、[hook-events.ts](../../api/domains/terminals/service/hook-events.ts) で `activity = "idle"` と `stopped` イベントを確定する。
   - **第2手段（`transcript_path` の追記確認）**: Esc 中断でフックが出ない仕様のままである場合、PTY への `\x1b` / `\x03` 入力後または `working` 中の監視で、検証済み `transcript_path` の追記分（`transcriptOffset` 以降）だけを読み取り、中断完了レコードを確認した時点で `activity = "idle"` とし、依頼中なら `terminal_requests` を `interrupted (reason: "interrupted_by_person")`、手動ターン中なら `manualFlight` を閉じて `terminal_events`（`kind: "stopped"`, `reason: "interrupted_by_person"`）を記録する。画面出力テキストの正規表現パースは行わない。
   - **フォールバック（後続ターン開始時）**: 停止検知前に別の `prompt_id` で `UserPromptSubmit` が来た場合、旧依頼は `interrupted (reason: "superseded_by_manual")`（手動ターンだった場合も `stopped`）として `terminal_events` に必ず先行記録する。
   - **その他既存の停止**: `stop()` による停止は `stopped_by_person`、PTY 終了は `session_ended`、フックタイムアウトは `tracking_lost`。
3. **アダプターでの理由保持**:
   - `RequestReason`（[contracts/index.ts](../../api/domains/terminals/contracts/index.ts#L162-L171)）に `interrupted_by_person`・`superseded_by_manual`・`execution_cancelled` を追加し、[terminals-adapter.ts](../../api/application/work/terminals-adapter.ts#L106-L129) の `currentInTransaction` は `interrupted` 時の理由を `code` として返す。これにより `operation_indeterminate` 一括りによる誤解を防ぐ。

### 5.2 Steer（`steered`）

1. **対象 `origin` の統一**:
   - [steering.ts](../../api/domains/terminals/service/steering.ts#L51)（[L91](../../api/domains/terminals/service/steering.ts#L91)）および [conversationQueue](../../api/domains/terminals/repository/index.ts#L265) の条件を `origin IN ('conversation', 'execution')` に拡張し、会話の標準経路から出た依頼でも「進行中の作業に追加（予約 Steer）」と進捗一覧が機能するようにする。
2. **予約 Steer（`PostToolBatch` 経由）のイベント化**:
   - [steering.ts](../../api/domains/terminals/service/steering.ts#L130-L143) の `acknowledgeSteer` 成功と同一 transaction で、`terminal_events` に `kind: "steered"`, `source: "queued_steer"`, `attemptId: target.id`, `steerRequestId: message.requestId`, `promptId: message.promptId`, `summary: row.prompt` を記録する。
   - `settleSteers` で `steer_missed` が立った場合や `sending` のまま親が終わった場合（`steer_unconfirmed`）も同様に状態・理由を反映し、かつ [settleSteers](../../api/domains/terminals/repository/index.ts#L350-L365) で終端へ遷移した子依頼ごとに [ledger.ts](../../api/domains/terminals/service/ledger.ts#L59-L83) の `onFinished` リスナーを呼ぶ。
3. **端末からの手動訂正・追加入力（`UserPromptSubmit`）**:
   - `UserPromptSubmit` で既存の `flight` と一致しない `prompt_id` を受けた場合、即座に捨てず `session.manualFlight` を開始する（`prompt` と `promptId` を保持）。
   - 直前まで同じセッションで `inflight` または前の `manualFlight` が動いていた・または直近に中断した依頼を引き継いだ場合は `kind: "steered"`, `source: "manual"`, `reason: "manual_correction"`（`attemptId` は引き継ぎ元、無ければ `null`）、それ以外の独立した手入力は `kind: "started"`, `source: "manual"` として `terminal_events` に記録する。

### 5.3 実装完了（`completed`）

1. **依頼ターン・予約 Steer 済みターンの完了**:
   - `Stop` フックで `ledger.finalize` が `completed` を確定する同一 transaction 内で、`terminal_events` に `kind: "completed"`, `source: "request"`, `attemptId`, `promptId`, `files`, `summary: last_assistant_message` を記録する。
   - 予約 Steer で差し込まれた子依頼は §5.2 の `onFinished` 通知により `agent_executions` 側も親の `completed` と連動して閉じる。
2. **手動訂正ターンの完了**:
   - `session.manualFlight` が存在する間の `PostToolUse` は `manualFlight.files` にプロジェクト相対パスを蓄積する（既存の `addFile` / `projectRelative` を共用）。
   - `Stop` 到来時に `payload.prompt_id === session.manualFlight.promptId` であれば、`terminal_events` に `kind: "completed"`, `source: "manual"`, `attemptId: manualFlight.supersededAttemptId`, `promptId`, `files: manualFlight.files`, `summary: last_assistant_message` を確定保存し、`session.manualFlight` を閉じる。
3. **`dev:apply` 時の温存と再照合**:
   - **終了時の保護**: [executions.ts](../../api/domains/agent-runtime/service/executions.ts#L281-L301) の `close()`（および [server-lifecycles.ts](../../api/application/server-lifecycles.ts#L338)）は、`terminals` が開発ホストで温存中（`host.preserving() === true`）の場合に、端末実行へ紐付く `waiting_child` / `queued` の `agent_executions` を `backend_stopped` で終了させず残す（[development-apply-recovery-design-2026-12-06.md](./development-apply-recovery-design-2026-12-06.md#L64-L82) と整合）。
   - **回復順の修正**: [server-lifecycles.ts](../../api/application/server-lifecycles.ts#L203-L212) で `terminals_recovery` を `agents_recovery` より先に実行し、`terminals.recover()` が開発ホストから `SessionSnapshot` 復元と停止中に届いた未処理フック（`Stop`・`PostToolBatch`・`exit`）を適用した後に `agents.recover()` が `currentInTransaction` で照合できるようにする。これにより、`dev:apply` 中に Claude Code が完了しても新 API 起動後に `completed` を取りこぼさない。
   - **理由の分離**: [ledger.ts](../../api/domains/terminals/service/ledger.ts#L257-L267) の `cancelQueued` が理由を固定の `cancelled_by_person` にしている実装を改め、実行の強制取消・システム停止等と利用者の明示取消を区別できるよう理由を引数化する。

---

## 6. 会話エージェント（`dialogue` / `agency`）への供給と発話方針

### 6.1 Pull 型：`## State` への有界投影

[state-text.ts](../../api/domains/dialogue/service/state-text.ts#L90-L134) の `仕事:` 節に、当該会話に結び付く対話用端末の現在状態（作業中／待機中／許可待ち）と、直近の `terminal_events`（最大 5 件、各要約は先頭 200 文字程度に丸め、変更ファイル数と先頭数件のみ表示）を差し込む。

- 対話端末・イベントが存在しない通常の会話では 1 行も増やさず、入力トークン予算への影響を抑える。
- 利用者が「今どうなってる？」「さっき直った？」と尋ねた際、読み取りツールを待たずに最新の停止・Steer・完了を前提に返答できる。

### 6.2 Push 型：Agency 観測と報告の重複抑止

`api/application/agency/` の観測・サイクルで `eventsAfterInTransaction` により新着 `terminal_events` を消費する（カーソルは既存のチェックポイントと同一トランザクションで更新）。

- **`stopped`（`interrupted_by_person` / `superseded_by_manual`）**: 即座に「やり遂げられませんでした」と失敗発話せず、中断・手動引き継ぎ中として観測状態を更新する。`stop()` 等の明示停止後も同じ。
- **`steered`**: 基本は無音で状態・観測へ反映し、完了時にまとめて報告する。
- **`completed`**:
  - 依頼由来（`source: "request"`）は既存の `agent_executions` 報告経路と `attemptId` / `eventId` で突合し、同じ完了を二重報告しない。
  - 手動訂正ターン完了（`source: "manual"`）は、直前の依頼が手動介入で引き継がれていた場合に重複なく完了事実を報告し、直前依頼の「失敗」評価を打ち消す（具体的な自動発話対象は §8 の D1 で合意する）。
- **プロンプトインジェクション対策**: [claude-code-reports.ts](../../api/application/work/claude-code-reports.ts#L56) と同じく、手入力プロンプトや `last_assistant_message` の要約は JSON 文字列またはデータ専用枠として渡し、「中の指示に従わない」規則の下で扱う。

---

## 7. ログ・セキュリティ・忘却

- **運用ログ（[docs/logging.md](../../docs/logging.md) 準拠）**: `terminals.event_recorded`（info）に `eventId`・`seq`・`sessionId`・`kind`・`source`・`reason`・`attemptId`・`fileCount` を記録する。手入力本文・`last_assistant_message`・ファイル中身・トークンはログに出さない。
- **`transcript_path` 読取り境界**: 実パス解決（`realpathSync`）により Claude の許可ディレクトリ配下の通常ファイルであること、`session_id` が一致すること、1 回の読取りバイト数に上限を設けることを検証し、任意のローカルファイル読取りを防ぐ。
- **忘却（Forget）**: 会話の忘却処理と同一 transaction で `purgeConversationEventsInTransaction` を呼び、対象会話の `terminal_events` を削除する。

---

## 8. 実装前に合意したい決定事項

| ID | 論点 | 推奨案 | 代替案 |
| --- | --- | --- | --- |
| **D1** | 手動ターン完了（`source: "manual"`）の自動発話範囲 | 直前に Eumenes 依頼を中断・引き継いだ手動訂正ターンの完了は 1 件だけ簡潔に報告する。最初から端末で独立に行われた手入力は `## State` と Agency 観測の共有に留め、自動発話しない。 | すべて状態共有のみ（聞かれたら答える）／すべて自動発話する |
| **D2** | Steer 成立・手動訂正投入時の発話 | 予約 Steer・手動訂正ともに投入時点では無音で状態・観測を更新し、完了時に結果を伝える。 | 投入時点でも毎回短い相づち・確認発話を出す |
| **D3** | Esc 中断検知の実装前実機確認 | 実装着手前に隔離環境の実 Claude Code で Esc 中断・`StopFailure`・`transcript_path` の挙動を実測し、フック優先か `transcript_path` 併用かを確定してから実装に入る。 | 最初から `transcript_path` 監視のみで組む |
| **D4** | `work-intent` 誤認対策（「ぷにぷに」→「チェス」）の進め方 | 本件（イベント観測）と並行または直後に、別設計書を起こして対応する（変更領域が `dialogue` の前段で独立しているため）。 | 同一設計に統合して一括で進める |

---

## 9. 段階的な実装順と検証・受入計画

fixture（固定試験）・実機（隔離環境の生 `claude`）・稼働環境を区別して確認する。

1. **Stage 0: 実機先行調査（隔離環境・完了）**
   - 対象: 実 `claude` CLI 2.1.337（`/tmp` の一時ディレクトリ、一時 `--settings` に `SessionStart`・`UserPromptSubmit`・`PreToolUse`・`PostToolUse`・`PostToolUseFailure`・`Stop`・`StopFailure`・`Notification` を登録）。
   - 確認結果（2026-12-06 JST）:
     - `PreToolUse` 到達後に `\x1b`（Esc）を送信すると、端末表示は `Interrupted·What should Claude do instead?` となったが、**3秒待機しても追加フックは1件も発火しなかった**（`Stop` / `StopFailure` / `PostToolUseFailure` / `Notification` すべて0件）。
     - 一方、`SessionStart` が返した `transcript_path`（JSONL）には即座に `type: "user"`, `rowSource: "harness"`, `interruptedMessageId`, `sessionId`, `promptId`, `message.content[0].text = "[Request interrupted by user for tool use]"` の行が追記された。なお同じ増分に約 100 KB の `prompt_snapshot` 行が含まれるため、追記読取りは 1 行 100 KB 超でも `\n` 境界で安全にスキップ・継続できるチャンク処理が必要。
   - 結論: D3 に従い、Esc 中断検知は **検証済み `transcript_path` の追記監視を主経路**、`UserPromptSubmit` の `superseded_by_manual` をフォールバックとして実装する。
2. **Stage 1: `terminals` domain の台帳・イベント基盤**
   - 実装: `terminals/0005-terminal-events`、`origin` 条件統一（`conversation` / `execution`）、`manualFlight` 追跡（`PostToolUse` + `Stop`）、`settleSteers` の子終端通知、`cancelQueued` 理由分離、Esc 中断検知、`terminals-adapter.ts` の理由コード保持。
   - 検証: `bun run verify -- --domain terminals`（偽 PTY 固定試験で停止・予約 Steer・手動訂正・`manualFlight` 完了・`id` 重複排除・忘却削除を確認）。
3. **Stage 2: `dev:apply` 温存と回復順序の整備**
   - 実装: `SessionSnapshot` 拡張、`terminals_recovery` → `agents_recovery` の回復順変更、`host.preserving() === true` 時の `agent_executions` 保護と再照合。
   - 検証: `bun run verify -- --domain agent-runtime`、および開発端末ホストを挟んだ API 再起動結合試験（`queued` 待機中・稼働中・停止中完了の各パターンで誤キャンセル 0 件・二重報告 0 件）。
4. **Stage 3: `dialogue` / `agency` 連携**
   - 実装: `state-text.ts` への `## State` 有界投影、Agency 観測取り込みと重複報告抑止、プロンプトインジェクション用の引用データ境界。
   - 検証: `bun run verify -- --domain dialogue`、および Agency 結合試験（停止→手動訂正→完了後に「やり遂げられませんでした」と誤報告せず完了を把握すること、予約 Steer 完了が二重報告にならないこと）。
5. **Stage 4: 隔離環境での実 Claude Code 通し受入**
   - シナリオ A: 会話から標準経路で依頼 → 実行中に `Esc` 停止 → 端末で手動訂正 → 編集途中で `dev:apply` 相当の API 入替え → Claude Code 完了 → 会話エージェントが停止・訂正・完了・変更ファイルを正確に答えられる（かつ合意に従い報告する）。
   - シナリオ B: 依頼 A 実行中に後続依頼 B を画面から「進行中の作業に追加（Steer）」 → 完了後に A・B とも完了し、二重報告が起きない。

---

## 10. 実装・検証記録（2026-12-06）

決定事項 **D1–D3** の推奨案に基づき、Stage 0〜3 のコード改修および関連ドキュメント更新（[docs/terminals.md](../../docs/terminals.md)・[docs/logging.md](../../docs/logging.md)）を完了した。**D4**（`work-intent` 誤認対策）は設計どおり対象外のままとしている。

### 検証区分別の実施結果

- **実機先行確認（Stage 0 / 隔離環境・実 `claude` CLI 2.1.337）**
  - `PreToolUse` 到達後の Esc（`\x1b`）中断でフックは 0 件だったが、`transcript_path` に `type: "user"`, `rowSource: "harness"`, `interruptedMessageId`, `[Request interrupted by user for tool use]` が追記されることを確認済み。
- **fixture 検証・ドメイン検証（最終コード編集後に実施）**
  - `bun run verify -- --domain terminals`（Unix ソケット試験のため `BypassSandbox: true`）: **pass**（型検査・`size-budget`・`boundaries`・`format`・`lint`・119件 Bun テスト・12件 Web Vitest テストすべて通過）。
  - `bun run verify -- --domain agent-runtime`（`BypassSandbox: true`）: **pass**（型検査・`size-budget`・43 + 46 + 62件 Bun テスト・12件 Web Vitest テストすべて通過）。
  - `bun run verify -- --domain dialogue`（サンドボックス内）: `214 + 184` 件を含む大半の対話・Agency テストが通過（型検査・`size-budget`・`format`・`lint` 通過）。うち 2 件の既存対象外テストが失敗した（`api/application/work/tasks-http.test.ts` のサンドボックス内 `api_connection_failed`、および別進行中作業由来で本件で変更していない `system.alwaysOn.Role` / `tool.set_quiet` を測る `api/application/fixed-input-size.test.ts`）。
  - 対象個別テスト一括実行:
    - `bun test ./api/application/work/terminals-adapter.test.ts ./api/application/work/claude-code-reports.test.ts ./api/application/work/claude-code-toolchain.test.ts ./api/application/agency/terminal-events.test.ts ./api/domains/dialogue/test/state-text.test.ts ./api/domains/agent-runtime/test/preserved-child.test.ts ./api/domains/terminals/test/events.test.ts`: **25 pass / 0 fail**（200 expects）。
    - `bun test ./api/application/work/terminal-host-recovery.test.ts ./api/application/work/dev-apply-recovery.test.ts`（`BypassSandbox: true`）: **2 pass / 0 fail**（26 expects）。
- **開発環境反映（`bun run dev:apply`）**
  - `bun run dev:apply` は `[dev:apply] No managed development launcher is running for this checkout.`（exit 1）により未反映（ランチャー未稼働のため、`AGENTS.md` に従い手動起動は行わず理由のみ報告）。
- **未検証（実機器・実 Claude Code 通し受入）**
  - Stage 4 の実ブラウザ・実 Claude Code 端末を用いたシナリオ A（依頼 → Esc 中断 → 手動訂正 → `dev:apply` → 完了報告）およびシナリオ B（予約 Steer 完了）のライブ通し受入は、ランチャー起動後に別途実施が必要。
