# Web Blender・人物モデル・手順の共同編集の削除計画

2026年12月19日　合意済み・実装済み（結果は8節）

利用者の決定（2026-12-19）は次の3件です。

| 対象 | 決定と理由 |
| --- | --- |
| Web Blender（`apps/web-blender`） | 廃止する。デスクトップ版 Blender の公式 MCP のほうがよいモデルを作れる。統合元の旧パラメトリック3D（`parametric3d`）も一緒に消す。 |
| 人物モデル（`person-model`） | 廃止する。計画が雑だったため、作り直すときは一から設計する。今のコードと、人物モデルのために足した汎用の口は残さない。 |
| 手順の共同編集（`collaboration.pipeline`） | 廃止する。今困っておらず、複雑な作業は Codex と Claude Code が担う。同じ domain の「ブラウザの共同作業（interact）」と「Braveの共同作業（brave）」は残す。 |

「きれいに削除する」とは、次の5点がそろった状態を指します。

1. **コードと文書**　3機能に属するコード、試験、画面、bundle、文書が残らない。この3機能だけのために作った汎用の口も残さない。
2. **既存 DB**　稼働中の DB で、3機能の公開項目（担当一覧、`find_toolchain` の候補、ベクトル、起動画面の入口、リソース種別）が消える。3機能のテーブルも消える。
3. **新規 DB**　空の DB から起動しても、3機能が登録されない。
4. **起動**　適用済みの migration を消したことによる起動失敗（`migration_unknown_applied`、`migration_checksum_mismatch`）が起きない。
5. **残すもの**　会話ログ（messages/runs）には手を付けない。インスタント3Dモデル（`model3d`）、アバターの GLB 表示、他のアプリ（オセロ、チェス、ぷにぷにドロップ）、パイプラインの実行（`pipeline.execute`）は変えない。

隣接リポジトリの Web Blender 本体（`../web-blender`）は Eumenes の外にあるので、この計画では触りません。

## 1. 稼働中 DB の現状（2026-12-19、読み取り専用で計数）

| 対象 | 件数 | 扱い |
| --- | --- | --- |
| `blender_work`・`blender_requests`・`blender_saved`・`blender_links`・`blender_legacy` | すべて 0 | テーブルを削除 |
| `parametric3d_projects`・`_works`・`_receipts`・`_revisions`・`_versions` | すべて 0 | テーブルを削除 |
| `person_models` ほか `person_model_*` の計11表 | すべて 0 | テーブルを削除 |
| `dialogue_model_drafts`（旧3Dの会話別下書き） | 0 | テーブルを削除 |
| `collaboration_works` の `kind='pipeline'` | 1（`task` 1件は残す） | 行を削除（`collaboration_sources`・`_receipts` は FK の CASCADE で消える） |
| `dialogue_specialist_sessions` の `collaboration.pipeline` | `closing` 1、`ended` 6 | `closing` を `ended`/`revoked` にする。`ended` は履歴として残す |
| 同 `parametric3d.studio` | `ended` 19 | 変更なし |
| 同 `web-blender.studio`・`person-model.workspace` | 0 | migration は該当なしで通る |
| `queue_jobs`（`person-model.*`、`web-blender.operation`、`collaboration.review`） | 0 | 変更なし |
| `dialogue_resources`（`person.model`・`webblender.model`・`parametric3d.model`） | 0 | 変更なし |
| 記憶（`memory_record*`・`memory_change`）で3機能の出典を持つもの | 0 | 変更なし |
| `capability_items` の3機能の項目 | 下の表 | 公開と検索の行を削除し、版は残す |

DB 上で保護すべき利用者データはありません。それでも適用前に `bun run db:backup` で控えを取ります。

## 2. migration の扱い

適用済みの migration は SQL を1文字も変えずにコードへ残します。テーブルは後続の migration で消します。同じやり方の先例は `api/application/retired-migrations.ts` の `research-routes/0002-retired-drop` と `screen/0002-retired-drop` です。

### 2.1 凍結して移す migration（`api/application/retired-migrations.ts` に追記）

| 元の場所 | id | 移した後 |
| --- | --- | --- |
| `apps/web-blender/domain/index.ts` | `web-blender/0001-work`、`web-blender/0002-library` | `retiredWebBlenderMigrations` |
| `api/domains/parametric3d/repository/index.ts` | `parametric3d/0001-init`、`parametric3d/0002-versions` | `retiredParametric3dMigrations` |
| `api/domains/person-model/repository/{index,replays,evaluations,conflicts}.ts` | `person-model/0001-models` 〜 `0004-conflicts` | `retiredPersonModelMigrations` |

組み込み口も直します。`apps/server.ts` の `appMigrations` から `blenderMigrations` を外します。`api/application/migrations.ts` の `parametric3dMigrations` と `personModelMigrations` を、上の3つの凍結リストに差し替えます。

### 2.2 新しく足す migration

番号は実装時点の最新の次を使います。今は `capabilities/0017`、`dialogue/0068`、`collaboration/0005` が最新です。並行する作業が先に番号を取っていたら、繰り下げます。

| id | `after` | 内容 |
| --- | --- | --- |
| `web-blender/0003-retired-drop` | `web-blender/0002-library` | `DROP TABLE IF EXISTS` で `blender_links`・`blender_legacy`・`blender_saved`・`blender_requests`・`blender_work` を削除 |
| `parametric3d/0003-retired-drop` | `parametric3d/0002-versions`、`capabilities/0015-retire-parametric-models` | `parametric3d_versions`・`parametric3d_works`・`parametric3d_receipts`・`parametric3d_revisions`・`parametric3d_projects` を、子の表から先に削除 |
| `person-model/0005-retired-drop` | `person-model/0003-evaluations`、`person-model/0004-conflicts` | `person_model_replay_turns`・`person_model_replays`・`person_model_evaluations`・`person_model_conflicts`・`person_model_corrections`・`person_model_captures`・`person_model_intakes`・`person_model_works`・`person_model_versions`・`person_model_operations`・`person_models` を削除 |
| `dialogue/0069-retire-modeling-person-pipeline` | `dialogue/0068-development-records`、`dialogue/0063-retire-parametric-models` | 担当セッションを終了し、`dialogue_model_drafts` を削除（SQL は下） |
| `collaboration/0006-retire-pipeline` | `collaboration/0005-retire-task-works` | 手順の作業行を削除し、手順専用の列を削除（SQL は下） |
| `capabilities/0018-retire-modeling-person-pipeline` | `capabilities/0017-retire-web-research` | 公開項目、検索、ベクトル、起動画面の入口を削除（SQL は下） |

`dialogue/0069` の SQL です。

```sql
UPDATE dialogue_specialist_sessions
SET state='ended', end_reason='revoked', closing_reason=NULL, close_failures=0,
    close_blocked_reason=NULL, close_blocked_at=NULL, active_run_id=NULL, pending_switch_json=NULL,
    revision=revision+1, epoch=epoch+1, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE toolchain_id IN ('web-blender.studio','person-model.workspace','collaboration.pipeline')
  AND state<>'ended';
DROP TABLE IF EXISTS dialogue_model_drafts;
```

`collaboration/0006` の SQL です。`title` は `workLabel` が読むので残します。

```sql
DELETE FROM collaboration_works WHERE kind='pipeline';
ALTER TABLE collaboration_works DROP COLUMN document_json;
ALTER TABLE collaboration_works DROP COLUMN rejected_json;
ALTER TABLE collaboration_works DROP COLUMN review_json;
```

`capabilities/0018` の SQL です。0016・0017 と同じく一時表で削除するキーを持ちます。`capability_revisions` と `capability_documents` は、過去の受付記録が参照する不変の履歴なので残します。

```sql
DELETE FROM capability_toolchain_vectors WHERE revision_id IN (
 SELECT id FROM capability_revisions WHERE item_key IN (
  'toolchain:web-blender.studio','toolchain:person-model.workspace','toolchain:collaboration.pipeline'));
CREATE TEMP TABLE retired_0018_keys (key TEXT PRIMARY KEY);
INSERT INTO retired_0018_keys VALUES
 ('toolchain:web-blender.studio'),('package:web-blender.studio'),('profile:web-blender.studio'),('skill:web-blender.studio'),
 ('tool:web-blender.read'),('tool:web-blender.propose'),('tool:web-blender.inspect'),('tool:web-blender.cancel'),
 ('resource-kind:resource.webblender.model'),('resource-kind:resource.parametric3d.model'),
 ('toolchain:person-model.workspace'),('package:person-model.workspace'),('profile:person-model.workspace'),
 ('skill:person-model.workspace'),('tool:person-model.status'),('resource-kind:resource.person.model'),
 ('toolchain:collaboration.pipeline'),('package:collaboration.pipeline'),('skill:collaboration.pipeline'),
 ('tool:collaboration.pipeline.start'),('tool:collaboration.pipeline.answer'),('tool:collaboration.pipeline.status'),
 ('tool:collaboration.pipeline.cancel'),('tool:collaboration.pipeline.review'),('tool:collaboration.pipeline.review.cancel'),
 ('skill:review.workflow'),('skill:review.human-factors');
DELETE FROM capability_search WHERE key IN (SELECT key FROM retired_0018_keys);
DELETE FROM capability_items WHERE key IN (SELECT key FROM retired_0018_keys);
DROP TABLE retired_0018_keys;
DELETE FROM capability_artifact_pointers WHERE artifact_id IN ('web-blender.workspace','person-model.workspace');
```

### 2.3 変えない migration

| id | 理由 |
| --- | --- |
| `dialogue/0063-retire-parametric-models`（`previousId` 付き）、`capabilities/0015-retire-parametric-models` | 配布済み。`backup-restore.test.ts` が checksum を固定している |
| `capabilities/0013-retire-collaboration-task`、`dialogue/0043-…`、`collaboration/0001`〜`0005` | 配布済み。`collaboration` domain は残る |
| `queue_jobs` の掃除 | 0件のため不要。残っていても `handler_not_registered` で失敗して終わる |

## 3. 消すコード

### 3.1 Web Blender と旧パラメトリック3D

| 場所 | 扱い |
| --- | --- |
| `apps/web-blender/`（16ファイル、bundle を含む） | ディレクトリごと削除 |
| `api/domains/parametric3d/`、`web/src/domains/parametric3d/`、`packages/design-system/src/components/Parametric3dWorkspace/`、`packages/artifact-ui/src/parametric3d-components.tsx` | 削除 |
| `api/application/media/parametric3d-*.ts`、`reliability-3d.test.ts`、`model-archive.{ts,fixture.ts,test.ts}` | 削除（`model-archive` は旧作の読取り口で、`model3d` とは無関係） |
| `api/domains/capabilities/bundles/parametric3d.bundle.dormant.json`、`capabilities/test/parametric3d-verification.bundle.json`、`capabilities/contracts/parametric3d.ts` | 削除 |
| `scripts/web-blender-fixture-server.ts`、`scripts/parametric3d-fixture-server.ts`、`scripts/context-eval/compare-3d.ts`（`cli.ts` の登録を含む） | 削除 |
| `tests/browser/web-blender{.spec,-library,-measure}.ts`、`tests/browser/parametric3d-screen.spec.ts` | 削除 |
| `apps/server.ts` | `blender*` の import、`legacyModelTarget`、`appResources`、`appRoutes`、`appBackends` の `"web-blender"`、記述・adapter・observed source、`AppHostPorts.models` を外す |
| `apps/contracts.ts` の `ModelArchive`、`apps/schemas.ts` の `blender*` 9件、`apps/views.ts` の `blender-*`、`apps/web.ts` の adapter 読込みと変更根 | 外す |
| `appResources` と `appRoutes` の呼出し側（`resources/wiring.ts`、`server-app-services.ts`、`toolchain.fixture.ts`、`toolchain-resources.fixture.ts`） | 外す。どちらも Web Blender 専用だったので、空の口も残さない |
| `api/application/app-modules.ts` の `registerParametric3d` | 外す |
| `toolchain/{toolchain-host,toolchain,toolchain-adapters,specialist-links,toolchain.fixture,toolchain-harness-options.fixture}.ts` の parametric3d と modelArchive | 外す |
| `server-services.ts` の `PARAMETRIC3D_RESULT_SOURCE` | 外す |
| `capabilities/builtin/resource-kinds.ts` の `webblender.model`・`parametric3d.model`、`contracts/index.ts` の parametric3d validator | 外す。`resource-kinds.test.ts` の件数（15）も直す |
| `dialogue/repository/retired-models.ts` の `retiredModelDraft` とその export、`dialogue/test/retired-models.fixture.ts` | 削除（migration の `retireModeling` は残す） |
| `web/src/domains/toolchain-artifacts/ToolchainArtifactHost.tsx` の `parametric3d-viewer`、`web/src/workspace/toolchain-adapters.ts` の `adapter:parametric3d@1` | 外す。`screen-bound-addressee.test.ts` の例示文字列は別の artifact に替える |
| `packages/artifact-ui/src/{library,contracts,contracts-views,runtime,event-contracts,compiler}` の parametric3d 部分、`design-system/src/index.ts` の export | 外す |
| `package.json` の `forma-3d`、`bunfig.toml` の `minimumReleaseAgeExcludes` の `forma-3d`、`bun.lock` | 外す（`bun remove forma-3d`） |
| `scripts/toolchain-bundle.ts` の `"parametric3d"`、`capability-seed.test.ts` の backend と `web-blender.studio` の検査 | 外す |

### 3.2 人物モデル

| 場所 | 扱い |
| --- | --- |
| `api/domains/person-model/`、`api/application/person-model/`、`web/src/domains/person-model/` | 削除 |
| `packages/design-system/src/components/PersonModelWorkspace/`、`packages/artifact-ui/src/person-model-components.tsx` | 削除 |
| `api/domains/capabilities/bundles/person-model.bundle.json`、`scripts/person-model-pilot.ts`、`tests/browser/person-model.spec.ts` | 削除 |
| `server-services.ts`（`buildPersonModelHost`、`PERSON_MODEL_RESULT_SOURCE`、`personResultVisible`、adapter と resource の受渡し）、`server-wiring.ts`、`toolchain-host.ts`、`toolchain.ts`、`toolchain-adapters.ts`、`resources/wiring.ts` | 外す |
| `capabilities/contracts/index.ts` の `personModelTargetRef`、`scripts/toolchain-bundle.ts` と `capability-seed.test.ts` の `"person-model"` | 外す |
| `toolchain.fixture.ts`（偽 LLM の分岐を含む）、`toolchain-harness-options.fixture.ts` の `personModel` | 外す |
| artifact-ui の `person-model-workspace` view、23個の `person-model-*` イベント、`design-system/src/index.ts` の export、`web/src/workspace/toolchain-adapters.ts` の登録 | 外す |
| 人物モデル専用の汎用の口：`SessionTurnObserver` と `turnObserver`・`sessionReplyProposal`（`tool-runtime/contracts/adapters.ts`）、その消費側（`dialogue/service/specialist-turn-observer.ts`、`specialist-turn{,-prompt,-end}.ts`、`specialist-settle.ts`、`specialist-action.ts` の観察用 schema、`specialist-port.ts`、`dialogue/contracts/specialist.ts`） | 削除。作り直す人物モデルは一から設計するので残さない |
| 記憶の `observedResultVisible` と `ObservedResultVisibility`（`memory/service/observed-result.ts`・`index.ts`）、`buildMemoryAndCuration` の同じ引数 | 削除（使っていたのは人物モデルだけ） |
| `inference` の `SessionDecisionInference` export | 他に使う所がなければ削除 |

### 3.3 手順の共同編集

| 場所 | 扱い |
| --- | --- |
| `collaboration/contracts`：`CollaborationKind` の `"pipeline"`、`RejectedDraft`、`Review*`、`Ports.review`、`notify` の review 型 | 外す。`WorkKind` の `"schedule"` は scheduler が使うので残す |
| `collaboration/service/work-reviews.ts`、`test/reviews.test.ts` | 削除（queue の `collaboration.review` も消える） |
| `collaboration/service/work.ts` の `reviews`・`review`・`cancelReview`・`document`・`commit`・`reject` | 外す |
| `work-context.ts` の pipeline の表示名と `document_json` の判定・`invalidateReview`、`work-children.ts` の pipeline の開始条件 | 外す |
| `collaboration/repository` の `ReviewRow`・`reviewOf`・`writeReview` と、`WorkRow` から消える3列 | 外す |
| `application/collaboration/collaboration-backends.ts` | pipeline 分岐を外す。`check` と `view` は pipeline を「その他」で受けていたので、interact と brave の明示的な分岐に書き直す |
| `collaboration-adapter.ts`（`startInputs.pipeline`、review 操作、`workspace:collaboration.pipeline@1`、`session.document`、`projectWork` の手順と評価の部分）、`collaboration-host.ts` の種類一覧 | 外す |
| `collaboration-wiring.ts` の Evaluator、`application/review/{workflow-review,subagent}.ts`、`agent-runtime/contexts/review/*.context.toml`、`scripts/domains.ts` の `api/application/review` | 削除。TOML を消したら `bun run context:build` を走らせる |
| `review-skills.bundle.json`、`capabilities/contracts/review.ts` の `appReviewInput`（すでに未使用） | 削除 |
| `capabilities/contracts/collaboration.ts` の `collaborationPipelineStart`・`collaborationReviewStart` | 削除 |
| `collaboration.bundle.json` の pipeline 定義（skill 1〜3、tool 6件、package 1〜3、toolchain 1〜5、binding 1〜4、artifact 1） | 削除。interact、brave、`profile:collaboration@1` は残す |
| `agent-runtime/service/execution-pipeline.ts` の作成済み下書きの経路（`definition`・`requestId`、`pipeline_authored_source_required`、`pipeline-authored:`）とその試験 | 削除。保存済みのパイプラインの実行は残す |
| `dialogue/service/specialist-host.ts` の `specialistReviewConditionsInTransaction` | 削除。実装の `specialistReviewConditions` は引継ぎ文脈が使うので残す |
| `web/src/domains/collaboration/toolchain-adapter.tsx` と `web/src/workspace/toolchain-adapters.ts` の pipeline | 外す |
| 試験：`collaboration-{pipeline,review,repair}.test.ts` | 削除 |
| 試験：`collaboration-close.test.ts`、`collaboration-task.test.ts` の下書き退避、`collaboration/test/work.test.ts`、`migrations.test.ts`、`collaboration-artifact.test.tsx` | interact か brave に置き換える。汎用の動作（通知、epoch、忘却、取消、終了）の検証は残す |
| `toolchain-history.test.ts`、`scripts/toolchain-embedding-cases.fixture.ts`、`capability-seed.test.ts` の `collaboration.pipeline` | 外す |

### 3.4 残すもの（誤って消さない）

| 対象 | 理由 |
| --- | --- |
| `model3d` 一式（domain、web、`Model3dWorkspace`、bundle、`model3d.asset`、`docs/model3d.md`） | 別の機能。parametric3d と Web Blender を import していない |
| `web/src/components/domains/glb-scene.ts`、`studioLighting.ts`、`three`、`@gltf-transform/*`、`meshoptimizer` | model3d とアバターが使う |
| `apps/` の土台と othello・chess・drop-duel | 他のアプリが使う |
| `profile:collaboration@1`、`collaboration-brave-operator.bundle.json`、`collaboration.task.bundle.dormant.json` | interact と brave、markdown が使う |
| `eumenes-pipeline`、`pipeline.execute`、pipelines domain | パイプラインの実行に使う |
| 記憶の `observedSources`、`ReviewInference`、`specialistReviewConditions` | 他の機能が使う |

## 4. 文書

| 文書 | 扱い |
| --- | --- |
| `docs/web-blender.md`、`docs/parametric3d.md` | 削除 |
| `README.md` 37行（機能表の行）、80行（アーティファクトの一覧）、161行（用途別リンク） | Web Blender を外す |
| `docs/README.md` 70〜71行、`apps/README.md` の表 | 行を削除 |
| `docs/domains.md` | `bun scripts/domain-docs.ts` で再生成する。`scripts/domains.ts` から web-blender・parametric3d・person-model の項目と所有の登録を外す |
| `docs/memory.md` 321行（parametric3d の出典）、`docs/agency.md` 137行の例、`docs/dialogue.md` 116行（「人物モデルの面談など」） | 削除、または残る機能の例に替える |
| `docs/avatar.md` 121・135・153行 | GLB の作成経緯の記録なので残す |
| `spec/README.md` 74・82・96〜99・114行、`spec/now.md` 7行 | 「2026-12-19 廃止」と書き、本計画へのリンクを付ける |
| `spec/web-blender-*`、`spec/parametric3d-tilt-operation-2026-12-10.md`、`spec/dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md`、`spec/agent-reliability-a-3d-improvement-2026-12-13.md` | `spec/.archived/` へ移す。`spec/verification/*` は履歴なのでそのまま |
| 本計画 | `spec/README.md` に行を追加。実装後は結果を本書に書き、`.archived/` へ移す |

## 5. 古い会話からの見え方

| 場面 | 削除後の振る舞い |
| --- | --- |
| 過去の会話に残る `eumenes://webblender.model/…`・`parametric3d.model/…` | リソース種別が見つからない（`resource_kind_unknown`）。会話の資料一覧から黙って消える。本文の URI は文字列のまま残る。現状 0 件 |
| 担当一覧と `find_toolchain` | 3機能が出なくなる（`capabilities/0018`） |
| 起動画面（ランチャー） | 「Web Blender」と「人物モデル」の入口が消える |
| 終了処理中だった手順の共同編集のセッション 1件 | `ended`/`revoked` になる。会話ログは変えない |

## 6. 作業順と確認

一人で順に進めます。三つの作業は `toolchain.ts`、`server-services.ts`、capabilities の migration を共有しているので、分担しません。`server-services.ts` と `toolchain-host.ts` には他の作業の未コミットの変更があるので、自分の hunk だけをコミットします。

1. `bun run db:backup` で控えを取る。
2. migration を凍結して移し、2.2 の6件を足す。`data/eumenes.sqlite3` の `.backup` の写しを scratchpad に作り、`api/application/migrations.ts` で開く。起動できること、`schema_migrations_v2` の checksum が一致すること、2.2 の結果（テーブルの消失、項目の消失、`kind='pipeline'` 0件）を確認する。
3. 3.1 → 3.2 → 3.3 の順にコードを消す。`bun run toolchain:bundle -- check` で残る bundle を検査し、`bun run context:build` を走らせる。
4. 文書を直し、`docs/domains.md` を再生成する。
5. 確認：`bun run verify -- --domain collaboration --domain dialogue --domain capabilities --domain tool-runtime --domain memory --domain resources --domain agent-runtime --domain pipelines --domain inference --domain scheduler --domain model3d` を実行し、`bunx tsc` 相当の型検査と `bun run build:design-system` も通す。最後に `rg -i "web-blender|webblender|parametric3d|person-model|personModel|collaboration\.pipeline|workflowReviewer|forma-3d"` で、残っているのが凍結した migration、`spec/` の履歴、`docs/avatar.md` の経緯だけであることを確かめる。
6. 一回だけ独立したレビューを受け、指摘をまとめて直す。
7. `bun run dev:apply` で開発環境に反映する。起動後に `bun run logs -- --level warn` を見る。ランチャーと担当一覧に3機能が出ないことを `chat --json` の検証用会話で確かめる。

## 7. 完了条件

| 項目 | 確認方法 |
| --- | --- |
| 既存 DB が起動し、3機能のテーブルがない | 写しの DB で起動し、`sqlite_master` を照会 |
| 3機能が担当一覧・検索・起動画面に出ない | `capability_items`・`capability_search`・`capability_toolchain_vectors`・`capability_artifact_pointers` の照会と、`chat --json` |
| 空の DB でも登録されない | `capability-seed.test.ts` |
| interact と brave、スケジュール、パイプラインの実行、model3d、他のアプリが動く | 上の domain 指定の verify |
| 痕跡が残らない | 手順5の `rg` |

## 8. 実装の結果（2026-12-19）

実装は `02eae2af` に入りました。

### 8.1 計画と違えた点

| 項目 | 計画 | 実装 | 理由 |
| --- | --- | --- | --- |
| `collaboration/0006` の `title` 列 | `workLabel` が読むので残す | `ALTER TABLE collaboration_works DROP COLUMN title;` で落とした | `title` を書いていたのは手順の共同編集の `commit` だけでした。実装の途中で `workLabel` も読まなくなりました。この migration は利用者に確かめる前に稼働 DB へ適用されたため（8.3）、SQL は戻していません。 |
| `hypotheticalEvent`（continuity） | 3.2 に記載なし | 削除した。`server-world.ts` の2か所と `specialist-settle.ts` の再開時の引き継ぎも削除 | 書き手は人物モデルの `observeTurnIntake` だけで、削除後は常に false でした。稼働 DB の `continuity_events` で `"hypothetical"` を含む行は0件です。 |

### 8.2 fixture の確認

- `bun run verify -- --domain collaboration --domain dialogue --domain capabilities --domain tool-runtime --domain memory --domain resources --domain agent-runtime --domain pipelines --domain inference --domain scheduler --domain model3d`
  - bun test の4バッチがすべて通りました（489、587、572、628 件、失敗0）。
  - Web は16ファイル89件が通りました。
  - 実行中に別セッションがソースを変えたため、報告は「invalidated」になりました。
- レビュー修正の後に追加で実行した試験です。
  - 対象: `api/domains/continuity`、`dialogue`、`world`、`api/application/world`、`server-world`、`conversation`、`capability-seed.test.ts`
  - 結果: 902件が通り、失敗は0でした。
- `bun run check:guards` は `domain-docs` が PASS です。`retired-modeling-migrations.ts` を `scripts/domains.ts` に登録しました。
  - `format` と `typecheck` は FAIL ですが、原因は今回の差分の外です。`packages/coding-runner`、`dialogue/service/work-intent.ts:223`、`dialogue/test/talk-work.test.ts:654` です。
- DB の写しで、新しい6件を除いた状態から全 migration を適用しました（独立レビュー）。
  - pipeline の work と、cascade で消える sources・receipts が消えました。interact と task は残りました。
  - 4列が消えました。
  - `collaboration.pipeline` と `review.workflow` の items・search・vectors が消えました。
  - `foreign_key_check` は空、`integrity_check` は ok でした。

### 8.3 稼働 DB（live）

- 新しい6件の migration は、18:06（JST）に私以外の再起動で適用されました。その直前のバックアップは `data/eumenes.sqlite3.pre-migration-20261219090643622.bak` です。
- 適用直後の照合では、適用済み412件とコードの checksum がすべて一致し、未知の id はありませんでした。
- 3機能のテーブルはありません。
- `capability_items` に3機能の登録は0件です。
- 手順の共同編集で残っていた会話中の担当7件は ended になりました。
- `collaboration_works` は task の1行だけです。
- `agent_executions` に `pipeline-authored:` の実行は0件でした。後始末は要りません。

### 8.4 開発環境への反映

- `bun run dev:apply`（19:28）は、新しい API の起動で止まりました（`API stopped during startup (exit 1)`）。
- 原因は別セッションが編集中の kakudo です。`api/domains/kakudo/contracts.ts` と、未追跡の `calc-contracts.ts` が互いを import しています。
  - 読み込むと `ReferenceError: Cannot access 'missingInput' before initialization` で落ちます。
- 今回の差分とは関係ありません。
- `chat --json` での確認（6節の手順7）は、反映が通ってから行います。

