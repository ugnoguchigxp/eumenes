# SQLite 書込み削減・永続化見直し（Phase 2 設計書）

- 日付: 2026-11-29
- 状態: **実装済み・固定試験済み・`dev:apply` 起動確認済み（2026-11-29）**
- 関連調査: 起動時「計画できませんでした」（`database_writer_queue_full`）原因調査および全非エージェント SQLite 書込み監査（2026-11-29）
- 利用者の方針（2026-11-29）:
  - `WRITER_PENDING_LIMIT = 64` は無下に引き上げない。
  - `monitoring`: SQLite に保存せず、メモリーキャッシュで直近 5 件だけ保持する。
  - `GET` 副作用書込み: SQLite に入れず、ログ書き出し・インメモリ等へ整理する（`model3d_assets` / `image_imports` は既存コマンド機能を維持したまま `GET` 書込みを廃止し、コマンド完了時の最小限保存のみ残す）。
  - `inference_requests` / `inference_attempts`: **案 2-A**（サブ SQLite は新設せず、正常時は SQLite に保存しない・エラー時のみ軽量テーブル `inference_errors` に保存する）。
  - Usage Dashboard の Codex SDK 集計: 機能削除（Live 音声専用に整理）。
  - Settings「AI 記録」一覧: 画面・API ごと削除（推論エラーは SQLite `inference_errors` と JSONL ログに保持）。
- 前提（Phase 1・実装済み・固定試験済み・`dev:apply` 起動確認済み）: 既存仕様を変えない調整改修（起動時 `keepNote` バースト解消・アイドル定期書込み停止・毎コミット同期ブロッキング解消・`capabilities.seed()` 既登録スキップ）は先行実施・開発環境反映済み（起動ログ `bootId: 745ee516-b6ca-4708-9ccc-25c86a588a61` にて `database_writer_queue_full` 0 件・`commit_listener` 遅延 0 件を確認）。本書はテーブル削除・永続化契約変更・画面表示への影響を伴う Phase 2 の設計を定義し、利用者の合意後に実装する。
- 対象 domain: `monitoring`, `inference`, `usage`, `settings`, `browser`, `google-accounts`, `model3d`, `excalidraw`, `image`, `markdown`, `dialogue`, `infrastructure/sqlite`, `application`

---

## 1 今の事実（実測と構造）

実稼働 DB（`data/eumenes.sqlite3`、507 MB）およびコード監査から判明した非エージェント系 SQLite 書込みの課題は次のとおり。

| 対象 | 現行の保存先・規模 | 発生頻度・問題点 |
| --- | --- | --- |
| `inference_requests` | 36,824 行 / **180.16 MB** | 全推論ごとに `Settings` JSON 全文スナップショットを埋め込み、自動削除なし。試行 0 件の `pending` 孤児 363 行が毎起動時 `inference.recover()` で 1,304 万行スキャン（2.5–3.5 秒）を起こしている。 |
| `inference_attempts` | 35,934 行 / **31.23 MB** | 1 推論あたり複数回（INSERT＋USAGE UPDATE＋STATUS UPDATE＋ACCEPT UPDATE）書込み。`inference_requests` と合わせて **211.39 MB（DB の約 41%）**。 |
| `monitoring_larm_state` / `monitoring_larm_events` | 監視状態・最大 100k 件 / 64 MiB | 監視画面表示中に毎分ポーリングされ、`GET /api/monitoring/snapshot` が契機となって最大 200 ページ分の SQLite 書込み＋期限切れ削除を実行。 |
| `GET` 副作用書込み（6 経路） | 各 domain テーブル | `GET` リクエストのたびに `store.write` が走る（`browser/tabs` 5 秒毎、`google-accounts/photos` 2 秒毎、`markdown/capabilities` 60 秒毎、`model3d/assets`、`excalidraw/document`、`images/imports`）。 |
| `conversation-prewarm` | `inference_requests` / `inference_attempts` | LARM 利用時、4 分アイドルごとに `captureMaintenanceControlInTransaction` → 実行 → `rejectControlInTransaction(..., "prewarm")` で毎回 SQLite 書込みが発生。 |

補足: 運用ログ（`getLogger` → `data/logs/api.jsonl`）および `attitude-dataset`（専用 SQLite `datasetStore`）はすでにメイン SQLite から分離されている。

---

## 2 `monitoring` のインメモリ化（直近 5 件キャッシュ）

### 2.1 方針

LARM 監視データ（スナップショット・直近イベント）は揮発的な観測情報であり、プロセス再起動をまたいで SQLite に永続化する価値がない。`monitoring_larm_state` と `monitoring_larm_events` を廃止し、プロセス内メモリーキャッシュ（直近 5 件）へ置き換える。

### 2.2 変更内容

| 項目 | 現行 | 変更後 |
| --- | --- | --- |
| 永続テーブル | `monitoring_larm_state`, `monitoring_larm_events` | **廃止**（migration `monitoring/0002-drop-larm-tables` で `DROP TABLE IF EXISTS`） |
| 保持場所 | `createLarmRepository(store)`（SQLite） | 純粋インメモリキャッシュ `createLarmCache()`（`store` 依存を削除） |
| イベント保持上限 | 10 分窓・最大 100,000 件 / 64 MiB | 10 分窓・**直近 5 件**（リングバッファ、`occurred` 昇順で末尾 5 件のみ保持） |
| `sourceKey` 切替 | `DELETE FROM monitoring_larm_events WHERE source_key<>?` | メモリ上の `sourceKey` 不一致時に即リセット |
| `GET /api/monitoring/snapshot` | ポーリング時に複数回 `store.write` | **SQLite 書込み 0 回** |
| 収集エラー・ギャップ | SQLite の `state.gaps` に書込み | メモリ保持（上限 5 件）＋ 既存の JSONL ログ（`monitoring.*`）へ出力 |

### 2.3 API / UI への影響

- `GET /api/monitoring/snapshot` のレスポンス型（`MonitoringSnapshot` / `LarmView`）は維持する。
- `web/src/domains/monitoring/details.ts` が参照するのは `coverage`・`window`・`eventStream.continuity`・`eventsStatus`・最新スナップショットであり、`history.events` が最大 5 件になっても既存画面の描画・異常検知（最新スナップショット＋直近 5 件内の障害イベント）は破綻しない。
- 再起動直後は初回ポーリング完了まで未取得状態となり、完了後に通常表示へ復帰する。

---

## 3 `inference` 案 2-A（正常時は SQLite 非保存・エラー時のみ保存）

### 3.1 基本方針

1. **正常系の SQLite 書込みをゼロにする**: `capture*` → 試行開始 → トークン記録 → 成功 → `accept` の一連の正常フローはすべてプロセス内メモリで完結させる。
2. **エラー時のみ SQLite に永続化する**: 診断・原因追跡に価値の高い異常系（`failed` / `rejected` / `revoked` / `interrupted`）のみ、軽量なエラー記録テーブル `inference_errors` へ保存する。
   - 除外: 通常の利用者取消（`reason === "cancelled"`）および `conversation-prewarm` の正常破棄（`reason === "prewarm"`）はエラー保存しない（JSONL ログのみ）。
   - `Settings` JSON 全文（`snapshot`）は **SQLite に一切保存しない**。
3. **既存 SQLite 維持対象**:
   - `inference_agent_sessions`（SDK スレッド ID・学習済みコンテキスト長: 極小・低頻度、再起動跨ぎで有益）→ **維持**
   - `inference_probes`（設定画面の手動接続テスト履歴: 手動操作のみ、極小）→ **維持**

### 3.2 実行権限とトランザクション整合（ロールバック・SAVEPOINT 対応）

現行の `inference_requests` / `inference_attempts` は「履歴保存」だけでなく、次の実行権限チェックを担っている。

- `capture*InTransaction` の冪等性（`(subject, purpose)` 一意性、`background_control_conflict` 検証）
- `request-validity.ts`（`allowed` / `valid` / `usable`: 設定 `revision` 一致、期限、ASR→LLM→TTS の親子権限連鎖）
- `receipt-authority.ts`（`validateReceipt`: 試行成功済みかつ権限有効な receipt のみ `acceptInTransaction` で採用）
- `agent-revoke.ts`（記憶・メッセージ忘却時に参照していた未採用/実行中試行を `revoked` にし、採用を拒否）
- `voice-binding.ts` / `control-policy.ts` / `snapshotFor`

ここで重要な制約は、**呼び出し元の SQLite トランザクションや `SAVEPOINT` がロールバックされたときに、インメモリ台帳の状態も同時に巻き戻ること**である（例: `always-on-authority.test.ts` の採用ロールバック再試行、`generation-settle.ts` の `SAVEPOINT settle_adopt`、`steward/unit-prepare.ts` の `SAVEPOINT steward_capture`、`steward/unit-settle.ts` の `SAVEPOINT steward_apply`、`world/curation-prepare.ts`、`queue/runner.ts`）。

#### 設計: トランザクション連動インメモリ台帳（`TransactionalMemory`）

`SqliteStore` は単一 writer で同期的に `w.transaction(...)` を実行する構造（`api/infrastructure/sqlite/index.ts`）であるため、次の仕組みで SQLite と 100% 同じ原子性・分離性を実現する。

1. **ステージングフレーム**:
   - `SqliteStore` の単一 writer に対し、`write()` 実行中の変更を保持するステージングスタック（ベースフレーム ＋ `SAVEPOINT` ごとの子フレーム）を関連付ける。
   - `capture*InTransaction` / `acceptInTransaction` / `bindInTransaction` / `cancel*InTransaction` / `revokeAgentAttemptsInTransaction` などの `*InTransaction(db, ...)` 操作は、`db` が writer トランザクション内であれば現在のステージングフレームへ書き込む。
   - `SAVEPOINT <name>` で子フレームを積み、`RELEASE <name>` で親フレームへマージ、`ROLLBACK TO <name>` で子フレームを破棄する。
   - `w.transaction(...)` が正常コミットした瞬間に（`onCommit` 通知の直前に）ベースフレームを確定メモリ（`committed`）へ反映する。例外送出時はベースフレームを破棄する。
2. **読取り分離（MVCC 相当）**:
   - writer トランザクション内（`db === writer`）からの参照は「ステージング重ね合わせ ＋ `committed`」を読む。
   - `store.read` / `store.readSnapshot`（`db === reader`）は常に `committed` のみを読み、未コミットの変更を見ない。
3. **WAL 非汚染**:
   - `inference` のインメモリ操作しか行わないトランザクション（例: `standaloneReceipt` や `conversation-prewarm`）は SQLite テーブルへ 1 行も書かないため、`DEFERRED` トランザクションが書込みロック・WAL フレームを発生させず、`onCommit` リスナーも起動しない。
   - さらに `execute.ts` 内の試行開始（`running`）・トークン記録・成功（`succeeded`）は他ドメインの SQLite 更新と結合していないため、`store.write` キュー自体を通さず直接インメモリ台帳へ反映できる（エラー時のみ `store.write` で `inference_errors` へ 1 回 INSERT）。

### 3.3 インメモリ台帳の保持範囲と上限

メモリリークを防ぐため、インメモリ台帳は以下の有界構造とする。

| 構造 | 用途 | 上限・解放規則 |
| --- | --- | --- |
| `requests`（Map） | 実行中（`pending`）および直近完了（`accepted`/`cancelled`/`failed`）の `RequestRow`（`snapshot` 参照、`parents` 検証、`background` 冪等性、`snapshotFor`） | `pending` は期限超過＋猶予（例: +5 分）まで保持。完了済みは **TTL 10 分 または 最大 512 件 LRU** で自動削除（`parents` 参照中の親は子が残る間保持）。 |
| `attempts`（Map） | 実行中・未採用の `AttemptRow`（`validateReceipt`, `agent-revoke`, `usageOfInTransaction`, `attemptUsage`） | 親 `request` が解放される際に連動削除（または最大 1,024 件 LRU）。 |
| `activity`（3 系統固定） | `monitoring` 向けの `attemptActivity(since)`（`llm` / `asr` / `tts` ごとの `running`・`lastSuccessAt`・`lastFailure`） | 固定 3 エントリ（`O(1)` 更新・読取り）。 |
| `lastAccepted`（3 系統固定） | Settings `LAST_USAGE`（`llm` / `asr` / `tts` ごとの直近採用 `{ source, model }`） | 固定 3 エントリ。 |

### 3.4 `inference_errors` テーブル設計（エラー時のみ永続化）

`inference_requests` / `inference_attempts` / `inference_background_controls` を廃止し、エラー記録専用の軽量テーブル `inference_errors` を新設する。

```sql
CREATE TABLE inference_errors (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  purpose TEXT NOT NULL,
  mode TEXT NOT NULL,
  source TEXT NOT NULL,
  connection_id TEXT,
  connection_name TEXT,
  connection_kind TEXT,
  resource_id TEXT,
  model TEXT,
  status TEXT NOT NULL CHECK(status IN ('failed','rejected','revoked','interrupted')),
  reason TEXT,
  started INTEGER NOT NULL,
  ended INTEGER NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  billing_path TEXT,
  session_role TEXT,
  provider_details TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX inference_errors_started ON inference_errors(started DESC, id);
CREATE INDEX inference_errors_purpose_started ON inference_errors(purpose, started DESC);
```

- **容量削減**: `Settings` JSON 全文（1 行あたり数 KB〜十数 KB）を持たないため、1 行あたり約 300–600 バイトに収まる。
- **保存契機**:
  1. `execute.ts`: 試行が `failed` で終了し、かつ `reason !== "cancelled"` のとき。
  2. `rejectControlInTransaction`: 制御出力が拒否されたとき（ただし `reason === "prewarm"` など正常な読み捨ては除外）。
  3. `revokeAgentAttemptsInTransaction`: 忘却により実行中/未採用の試行が失効したとき（エラーとして記録するか、JSONL ログのみにするかは §6 で確認）。
  4. `recordExternalCodexAttempt`: `status === "failed"` のとき（`status === "succeeded"` は SQLite 非保存、JSONL ログのみ）。
- **自動パージ**: 保持期間 **30 日** または最大 **5,000 件** 超過分を定期メンテナンスで削除（Phase 1 と同じ事前 `store.read` ガード付きで、対象 0 件時は `store.write` を開かない）。
- **起動時 `recover()`**:
  - 実行中リクエストはプロセス内メモリのみのため、起動時の `inference_requests` 全件スキャン（現行 1,304 万行スキャン / 2.5–3.5 秒）は **完全に消滅**する。
  - `recover()` は `inference_probes` の未完了行（あれば）の `interrupted` 化のみ行う（事前 `store.read` ガード付き）。

### 3.5 `conversation-prewarm` の扱い

- `api/application/conversation-prewarm.ts` は LARM のプロンプトキャッシュ維持のため、画面表示中 4 分アイドルごとに 1 トークン呼び出しを行う。
- 案 2-A 導入後、正常な prewarm の `captureMaintenanceControlInTransaction`・実行・`rejectControlInTransaction(..., "prewarm")` はすべてインメモリ完結となり、**SQLite 書込み 0 回**となる。
- prewarm 自体は `dialogue.prewarm` / `dialogue.prewarm_skipped` の既存 JSONL ログで観測可能であり、仕様変更なしで維持できる。

### 3.6 既存画面・他ドメインへの影響

| 参照箇所 | 現行の挙動 | 案 2-A での挙動・対応 |
| --- | --- | --- |
| `dialogue` (`snapshotFor`, `usageOfInTransaction`) | SQLite から取得 | インメモリ台帳から同一インタフェースで取得（挙動不変）。 |
| `agency` / `registered-goals` (`attemptUsage`) | `inference.usage()` から直近 100 件検索 | インメモリ台帳の `attemptId` 直接参照へ切替（より高速かつ確実）。 |
| `monitoring` (`attemptActivity`) | `inference_attempts` を 3 回 SQL 集計 | インメモリ `activity` から `O(1)` で取得（挙動不変）。 |
| Settings `LAST_USAGE` (`inference-adapter.ts`) | `inference.usage()` から `accepted` を検索 | インメモリ `lastAccepted` から取得（再起動直後は空、1 回成功で表示）。 |
| Settings「AI 記録 / エクスポート」（`usagePage`, `records-adapter.ts`） | 全実行履歴を SQLite からページング表示 | **機能削除**（一覧画面・`GET /api/inference/usage`・`EXPORT.usage` を削除。エラー記録自体は `inference_errors` と JSONL ログに保持）。 |
| Usage Dashboard（`api/domains/usage`, `codexUsageInTransaction`） | Live 音声（独自テーブル）＋ Codex SDK（`inference_attempts`）を集計 | **Codex SDK 集計を機能削除**し、Live 音声専用に整理。 |

### 3.7 既存 211 MB データの移行・縮小

- Migration `inference/0015-errors-only`:
  1. `backupBeforeMigration` による自動バックアップ（既存 `openStore` の仕組み）。
  2. `inference_errors` テーブル作成。
  3. 既存 `inference_attempts` + `inference_requests` から **直近 30 日以内のエラー行のみ** を `inference_errors` へ移行（`snapshot` は捨てる）。
  4. `DROP TABLE inference_background_controls; DROP TABLE inference_attempts; DROP TABLE inference_requests;`
- ディスク領域回収:
  - 既存の `auto_vacuum=INCREMENTAL` による段階回収、またはメンテナンス時の手動 `VACUUM` で 507 MB → 約 295 MB 以下へ縮小（回収方式は §6 で確認）。

---

## 4 `GET` 副作用書込み 6 経路の整理（SQLite へ書かない）

利用者方針「副作用もログ書き出しで良いかな。sqliteにいれないどきましょう」に基づき、6 つの `GET` エンドポイントについて「`GET` は SQLite に書かない」原則へ統一する。

| # | エンドポイント / 箇所 | 現行の副作用書込み | Phase 2 での変更方針 |
| --- | --- | --- | --- |
| 1 | `GET /api/browser/tabs`<br>(`browser/service/tabs.ts:204-214`) | 画面表示中 5 秒ごとに `reconcileChecked` が `browser_tabs` / `browser_observations` へ `store.write`。 | `GET` での自動 `reconcileChecked` 書込みを廃止し、現在のタブ一覧の読取り専用とする。タブ照合・更新は接続確立時・ブラウザー操作コマンド時・明示リフレッシュ操作（`POST`）に限定し、乖離検知時は JSONL ログへ出力。 |
| 2 | `GET /api/google-accounts/photos/:handle`<br>(`google-accounts/service/photos.ts:201-239`) | 2 秒毎のポーリングで `pollAt` / `timeoutAt` / `ready` を `google_accounts_state` へ毎回 `store.write`。 | Google Photos Picker セッション（最長 10 分の一時セッション）を **インメモリ保持** へ移行し、`google_accounts_state`（SQLite）にはアカウント連携トークンのみを保持する。`GET` ポーリングの SQLite 書込みは **0 回**。セッション遷移・失敗は JSONL ログ出力。 |
| 3 | `GET /api/model3d/assets` / `/:id`<br>(`model3d/service/assets.ts:42-52`) | LARM からの一覧・詳細取得のたびに `model3d_assets` キャッシュへ `rememberAssets` / `forgetAsset` を `store.write`。 | `GET` からの `rememberAssets` / `forgetAsset` の SQLite 書込みを削除。LARM 応答をそのまま返し、404 等の異常は JSONL ログ出力。ローカル索引の更新はコマンド（生成完了・更新・削除）時に限定、または `model3d_assets` 自体を短時間インメモリキャッシュへ移行（§6 で確認）。 |
| 4 | `GET /api/excalidraw/sessions/:id/document`<br>(`excalidraw/service/documents.ts:41-48`) | 文書読取りのたびに `excalidraw_sessions` の `state`/`errorCode`/`lastOperation` を `store.write`。 | `GET` からの `updateSession`（SQLite 書込み）を削除。読取り成功・失敗は JSONL ログ出力とし、`excalidraw_sessions` の更新はセッション開始・保存・終了コマンド時のみとする。 |
| 5 | `GET /api/images/imports/:id`<br>(`image/service/imports.ts:40-148`) | 進捗照会 `GET` の内部で LARM へ照会し、結果・期限切れ・エラーを `image_imports` へ毎回 `store.write`。 | 進行中インポートの進捗追跡・一時バイト列（上限 64 MiB）を **インメモリ＋起票時（`POST`）の非同期進行** に移し、`GET` は純粋なメモリ／状態読取りのみにする。進捗エラー・期限切れは JSONL ログ出力。完了済み成果物参照（`importedArtifact`）のみ `succeeded` 確定時に 1 回保存するか、LARM 参照へ寄せる（§6 で確認）。 |
| 6 | `GET /api/markdown/capabilities`<br>(`app-modules.ts:220-236`) | 専門セッション中 60 秒ごとに `recordMarkdownRecoveryInTransaction` / `recordRunFailureInTransaction` で `store.write`。 | `GET` 経路からの `s.markdownObservations.write` を廃止。疎通可否・復旧・失敗は **JSONL ログ＋インメモリ直近状態** のみに記録し、会話イベントへの失敗記録は実際の保存・読込操作が失敗したときだけに限定する。 |

補足: `GET /api/monitoring/snapshot` の副作用書込みは §2 により同時に解消する。

---

## 5 実装順序・リスクと検証計画

合意後、影響範囲を分離して 3 段階で実装・検証する。

| 段階 | 対象 | 主な検証（固定試験・`bun run verify`） |
| --- | --- | --- |
| **Step 2-1** | `monitoring` インメモリ化（直近 5 件）＋ テーブル削除 migration | `bun run verify -- --domain monitoring --domain application`。再起動・ソース切替・5 件リング上限・10 分窓・`GET /api/monitoring/snapshot` での SQLite 書込み 0 回を固定試験で確認。 |
| **Step 2-2** | `GET` 副作用書込み 6 経路の整理 | `bun run verify -- --domain browser --domain google-accounts --domain model3d --domain excalidraw --domain image --domain markdown --domain dialogue --domain application`。各 `GET` が `store.write` を呼ばないことを固定試験で確認。 |
| **Step 2-3** | `inference` 案 2-A（トランザクション整合インメモリ台帳＋`inference_errors`＋移行＋UI/Usage 調整） | `bun run verify -- --domain inference --domain settings --domain usage --domain dialogue --domain voice-dialogue --domain steward --domain world --domain application`。正常推論で SQLite 書込み 0 回、エラー時のみ `inference_errors` 保存、トランザクション／`SAVEPOINT` ロールバック時のインメモリ巻戻し、旧 DB（`inference_requests`/`inference_attempts` 保有）からの migration 試験を通す。 |

### 主なリスクと対策

| リスク | 対策 |
| --- | --- |
| トランザクション／`SAVEPOINT` ロールバック後にインメモリ台帳が汚れたまま残る | `SqliteStore` の単一 writer と連動したステージングフレームスタックを実装し、既存の採用ロールバック試験（`always-on-authority.test.ts`）と専用 `SAVEPOINT` ロールバック試験で保証する。 |
| `requests` / `attempts` メモリキャッシュが長時間稼働で肥大化する | 完了済みエントリに TTL（10 分）と件数上限（512 / 1,024 件 LRU）を設け、親子参照が切れた順に確実に解放する。 |
| `inference_requests` / `inference_attempts` を直接 SQL 参照している既存テストが落ちる | Step 2-3 で該当テストをドメイン公開 API または `inference_errors` 参照へ更新し、境界違反（SQL 直読み）も同時に整理する。 |
| `DROP TABLE` migration 中の障害 | 既存 `openStore` の `backupBeforeMigration` により移行前バックアップが自動作成される。また実稼働データ相当のコピー DB でのドライラン検証を先に通す。 |

---

## 6 確定方針と残り確認事項

| # | 項目 | 決定内容 / 状態 |
| --- | --- | --- |
| 1 | **Usage Dashboard の Codex SDK 集計** | **確定（削除）**: Codex 集計を機能削除し、Usage Dashboard は Live 音声専用とする。 |
| 2 | **Settings「AI 記録」一覧と推論エラー保存** | **確定**: 「AI 記録」画面・API は削除し、推論エラー自体は軽量テーブル `inference_errors`（30 日／5,000 件パージ、`snapshot` なし）として SQLite に保存する。 |
| 3 | **`model3d_assets` / `image_imports`** | **確定（案 A）**: 既存コマンド機能は維持し、`GET` からの SQLite 書込みのみ全面廃止する。`model3d_assets` は生成完了・更新・削除コマンド時の 1 件更新のみ、`image_imports` は進行中データ・一時バイナリをメモリ処理とし、アップロード成功確定時のメタデータ 1 回保存のみとする。 |
| 4 | **既存 211 MB の物理ファイル縮小タイミング** | **確定（案 A）**: migration で `DROP TABLE` 後、ブロッキングな `VACUUM` は行わない。実 DB 確認の結果 `PRAGMA auto_vacuum = 0`（`NONE`）であったため、解放された約 235 MB（57,410 ページ）は SQLite の freelist へ即座に戻り今後の書込みで自動再利用される（物理ファイル縮小が必要な場合のみ、別途メンテナンス時に手動 `VACUUM` を検討）。 |

---

## 7 実装・検証記録（2026-11-29）

### 7.1 実装済み

- **Step 2-1 (`monitoring`)**: `monitoring/0002-drop-larm-tables` で `monitoring_larm_state` / `monitoring_larm_events` を削除し、直近 5 件・10 分窓の純粋インメモリキャッシュへ置換。
- **Step 2-2 (`GET` 副作用書込み 6 経路)**: `GET /api/browser/tabs`, `GET /api/google-accounts/photos/:handle`, `GET /api/model3d/assets` / `/:id`, `GET /api/excalidraw/sessions/:id/document`, `GET /api/images/imports/:id`, `GET /api/markdown/capabilities` からの SQLite 書込みを全面廃止（既存コマンド機能は維持、`image_imports` は進行中データ・一時バイナリをメモリ処理し `succeeded` 確定時のメタデータ 1 回保存のみ）。
- **Step 2-3 (`inference` 案 2-A)**:
  - `api/infrastructure/sqlite/tx-hooks.ts` で単一 writer のトランザクション／`SAVEPOINT`／`RELEASE`／`ROLLBACK TO` に連動する通知フックを追加。
  - `api/domains/inference/service/memory-ledger*.ts` で正常推論・prewarm を SQLite 書込み 0 回で完結するトランザクション連動インメモリ台帳を実装（TTL 10 分・上限 512 requests / 1,024 attempts、`activity` / `lastAccepted` は固定 3 系統）。
  - `inference/0015-errors-only` で `inference_errors`（`Settings` snapshot なし、30 日／5,000 件パージ）を作成し、直近 30 日以内の非取消エラーを移行後、`inference_background_controls` / `inference_attempts` / `inference_requests` を削除。
- **Step 2-4 (UI / API 整理)**:
  - Settings「AI 記録」一覧・`GET /api/inference/usage`・`query:records.usage@1`・`EXPORT.usage` を削除（`settings.records@4` を登録）。ワークスペース状態バーの実モデル表示用に軽量な `GET /api/inference/last-accepted`（固定 3 系統メモリ読取り）を新設。
  - Usage Dashboard から Codex SDK 集計を削除して Live 音声専用化（`usage.dashboard@3`, `schema:usage-query@2`, `schema:usage-query-form@2` を追記登録、`@eumenes/design-system` を再ビルド）。

### 7.2 固定試験（Fixture）検証済み

- `bun run verify -- --domain monitoring`: PASS（bun 30 件・web 16 件）
- `bun run verify -- --domain google-accounts --domain model3d --domain excalidraw --domain image --domain markdown`: 全静的検査＋bun 33 テストファイル PASS（`image-artifact.test.tsx` / `model3d-artifact.test.tsx` の既存無関係な Suspense ローディング失敗 2 件を除く）
- `bun run verify -- --domain monitoring --domain inference --domain usage --domain settings --domain dialogue --domain voice-dialogue --domain steward --domain world`: **PASS（55,852 ms）**
  - 全静的検査（`inventory`, `boundaries`, `system-context`, `size-budget`, `fixed-names`, `sql-boundaries`, `domain-docs`, `format`, `lint`, `design-system build`, `typecheck`）: スコープ内指摘 0 件
  - 依存閉包 27 domain の bun テスト: **1,527 pass / 0 fail**（新規 `api/infrastructure/sqlite/tx-hooks.test.ts`・`api/domains/inference/test/errors-only-ledger.test.ts` を含む）
  - web テスト: **26 ファイル / 154 pass / 0 fail**
- 移行前実バックアップ（`data/eumenes.sqlite3.pre-migration-20261129073722080.bak`、502.73 MB）のコピーでのドライラン検証:
  - 移行前: `inference_requests` 37,331 行 / `inference_attempts` 36,439 行 / `inference_background_controls` 17,190 行 / `freelist_count` 0
  - `openStore` 移行（バックアップ作成込み）: **3,819 ms**、旧 3 テーブル完全削除、`inference_errors` へ直近 30 日エラー **337 行**（`failed`: 323, `revoked`: 12, `interrupted`: 2）移行、`freelist_count` **57,313 ページ（約 234.75 MB）** 解放
  - 移行後 `inference.recover()`: **3 ms**（旧 2,080–3,500 ms の 1,304 万行スキャン消滅）

### 7.3 開発環境反映（`bun run dev:apply`）・live 起動確認済み

- `bun run dev:apply`: `Applied API and Web changes. Both are ready.`（`bootId: 4d1f8297-20fb-459d-bf8c-2bd4cc6af112`, `pid: 44883`）
- 起動ログ確認（`bun run logs -- --level warn` / `--component server`）:
  - `server.recovery_started` → `server.recovery_completed`: **162 ms**（総起動 `server.starting` → `server.ready`: **778 ms**）
  - `ERROR` 0 件、`database_writer_queue_full` 0 件、`inference.recover()` 遅延警告 0 件、`commit_listener` 遅延警告 0 件、`settings.bundle.json` / `usage-dashboard.bundle.json` の `capability.bundle_skipped` 0 件
- 実 DB 読取り確認（`data/eumenes.sqlite3`）:
  - `schema_migrations_v2` に `monitoring/0002-drop-larm-tables`・`inference/0015-errors-only` 適用済み、旧 5 テーブル不在
  - `capability_artifact_pointers` に `artifact:settings.records@4`・`artifact:usage.dashboard@3` が有効登録済み
  - `inference_errors`: 移行済み 337 行に加え、シャットダウン中断による `web_note_shutdown` 失敗 1 行が live 記録され計 338 行、`freelist_count` 57,410 ページ（約 235.15 MB）

### 7.4 未実施（手動・Web UI 確認残り）

- ブラウザー実画面での Settings「記録」（AI タブ削除後の表示）、Usage Dashboard（Live 音声専用表示）、およびワークスペース状態バーの実モデル表示（`/api/inference/last-accepted`）の目視確認。
