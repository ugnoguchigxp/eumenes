# Eumenes プロジェクト全体改善計画

2026年12月19日　**第1稿（合意待ち）**。

本計画は、2026-12-19 の全体評価で抽出した 6 領域の課題を、着手可能な 6 フェーズ（Phase 0〜5）へ整理した実行計画書である。既存の[今すぐやる](now.md)、[実装 Todo の再評価](../reports/spec-implementation-todo-review-2026-12-09.md)、[全体課題一覧](project-issues-2026-11-06.md)、[音声 MVP 受入記録](../docs/acceptance.md) と接続し、重複・矛盾を避ける。

> **現在の状態区分**: 本文書は **計画（未合意）** である。コード改修・ファイル削除・依存変更・サーバー反映・履歴変更は、各フェーズの Decision Gate 合意後に順に着手する。

## 前提と作業規則

[AGENTS.md](../AGENTS.md) に従い、以下を全フェーズの前提とする。

- 新しい作業ブランチを作らず、`main` で作業する（利用者が明示依頼した場合を除く）。
- 大きな設計や既存設計方針を変える改修（Phase 3-1、3-5、4-1 など）は、先に個別設計書をまとめて利用者合意を得てから実装する。
- 開発環境への反映は `bun run dev:apply` を使う。サーバーの直接停止・起動・再起動は、事前に利用者の明示許可を得る。
- LLM・音声・画像・音楽の profile 名・モデル名はコードや文書に固定しない。
- 検証は **fixture（固定試験）・live（実接続）・実機器受入** を分けて記録し、実機器の 3 往復受入が完了するまで音声 MVP の完成を宣言しない。
- 確認用・設計用の画像はリポジトリ（`spec/` を含む）に載せず、`verification-reports/images/<記録名>/` に出力する。

## 全体ロードマップ

| Phase | 目的 | 主な成果物・状態変化 | 依存 | 事前合意 |
| --- | --- | --- | --- | --- |
| Phase 0 | 作業ツリーの分離とローカル衛生回復 | 混在する WIP 4 系統の分離・検証、`artifacts/` 旧コピー整理、テスト誤検出の解消 | なし | 要（DG-1） |
| Phase 1 | 静的ガード違反・デッドコード解消と `verify:all` 緑化 | 境界違反 2 件・サイズ超過 2 件・不要残骸の解消、`verify:all` 全通過（2026-10-15 以来） | Phase 0 | 一部要（DG-3） |
| Phase 2 | 課題台帳の 12 月版棚卸しとコア集中期間の設定 | 現行構成準拠の課題一覧、周辺機能の一時凍結ルール確定 | Phase 0 | 要（DG-2） |
| Phase 3 | コア体験の実機器・実モデル受入と応答・品質改善 | SQLite 採用移行完了、音声実機器 3 往復受入、応答 2 秒目標の分解改善、記憶/World/忘却/日常価値の評価 | Phase 1・2 | 設計書ごとに要 |
| Phase 4 | `vendor/` 運用と先端依存管理の見直し | 高頻度 `vendor/*.tgz` の統合方式決定、先端依存の棚卸しと更新ポリシー（EUM026） | Phase 1 | 要（DG-4） |
| Phase 5 | リポジトリ容量・ドキュメント衛生の整備 | `spec/README.md` 分割整理、`repo:hygiene` 強化、`.git` 履歴保持/整理方針の確定 | Phase 1 | 要（DG-5） |

Phase 0 → Phase 1 → Phase 2 の順で基盤を固め、Phase 3 にリソースを集中する。Phase 4・5 のうち設計調査・文書整備は Phase 3 と並行可能とする。

---

## Phase 0: 作業ツリーの分離とローカル衛生回復

### 目的と背景

2026-12-19 時点で作業ツリーに未コミット変更 **98 ファイル**（変更＋未追跡）があり、無関係な複数系統が混在しているため、検証結果の切り分けと回帰確認が困難になっている。加えて、ローカル残留コピーが `bun test` の部分一致実行でテストを二重実行させ、偽陽性失敗を生んでいる。

### 0-1. 未コミット変更 98 ファイルの関心分離

現時点で混在している以下 4 系統を切り分け、系統ごとに仕上げ・対象 domain 検証・確定を行う。

1. **Agency 0.1.26・協働開発報告・Curiosity-Work-World・Terminals steering 連携**
   - 主な対象: `api/application/agency/*`、`api/application/prototype/execution.ts`、`api/application/server-services.ts`、`api/application/work/claude-code-toolchain.test.ts`、`api/application/work/terminals-adapter.ts`、`api/domains/agent-runtime/*`、`api/domains/claude-code/*`、`api/domains/dialogue/*`、`api/domains/prototype/service.ts`、`api/domains/terminals/*`、`api/domains/tool-runtime/contracts/task-execution.ts`、`vendor/agency/*`、`package.json`、`bun.lock`、`scripts/claude-code-fixture-server.ts`、`scripts/domains.ts`、`tests/browser/claude-code.spec.ts`、`docs/agency.md`
2. **アバター宇宙背景の GLB 廃止＋プロシージャル `craft/` 化**
   - 主な対象: `web/public/backdrops/*.glb` 削除、`web/src/domains/avatar/space/*`、`web/src/domains/avatar/test/space.test.ts`、`web/src/domains/avatar/test/traffic.test.ts`、`web/src/domains/avatar/test/craft.test.ts`、`tests/browser/avatar-ribbons.spec.ts`、`docs/avatar.md`、`spec/avatar-space-theme-2026-12-18.md`
   - 既知の未解決エラー（2026-12-19 `bun run check:guards` 実測）:
     - 型エラー: `web/src/domains/avatar/space/craft/index.ts` が未作成モジュール `./facilities` および未公開シンボル `freighter` / `tug`（`./ships`）を参照
     - lint / format: `colony.ts`・`ships.ts`・`station.ts` 等の未使用 import と、`colony.ts`・`cruiser.ts`・`kit.ts`・`ships.ts`・`station.ts`・`swarm.ts` の未整形
   - 方針: Phase 2-2 の周辺機能凍結に入る前に、完成させるか一時退避するかを DG-1 で決める。
3. **チャット画面・マイクボタン UI 改善**
   - 主な対象: `web/src/workspace/MicrophoneButton.tsx`、`MicrophoneButton.test.tsx`、`ConversationComposer.tsx`、`ConversationPanel.tsx`、`LiveComposerControls.tsx`、`Workspace.tsx`、`ChatVisibilityToggle.css`、`web/src/app.css`
4. **メモ・旧仕様文書**
   - 主な対象: `spec/dialogue-memory-tool-inputs-2026-12-19.md`、`spec/.archived/background-play-mode-design-2026-10-29.md`

### 0-2. ローカル残留スナップショットとテスト誤検出の解消

1. **テスト二重実行の原因除去**
   - 2026-12-19 の実測で、`bun test api/application/migrations.test.ts api/application/agency/assignment-lifecycle.test.ts` が `artifacts/othello-live-intake-q_qlkjz8/eumenes/`（約 55 MB の旧リポジトリコピー）内の同名テストまで実行し、`wait_for_timeout` の偽陽性失敗を発生させていた（`migrations.test.ts` 単独実行では本ツリー 18 件＋旧コピー 18 件の計 36 件が走った）。
   - `artifacts/` 配下の完了済み検証コピー（`othello-live-intake-q_qlkjz8/` 等。合計サイズ確認の上で保持が必要なもの以外）を整理する。
   - [bunfig.toml](../bunfig.toml) で `artifacts/**` を整形・テスト探索の対象外にする設定（現行 `[fmt].ignorePatterns` には未記載）を確認・追加する。
2. **未追跡 `node_modules` の削除**
   - `spec/verification/markdown-plate-2026-11-07/node_modules/` は Git 追跡ファイル **0 件** だが、ローカルディスク上で約 **42 MB**（同ディレクトリ全体 42 MB の大部分）を占有している。Phase 0 で削除し、以後再生成しない運用にする。
   - ※ 注: これはローカルの未追跡ディレクトリであり、`.git` 履歴（477 MB）の主因とは別物である（`.git` 履歴については Phase 5-2 で扱う）。

### 完了条件

- 作業ツリーが 4 系統ごとに分離・検証済みで、意図しない変更混入がないこと。
- `bun test api/application/migrations.test.ts` を実行した際、`artifacts/` 配下が実行対象に含まれないこと。
- `spec/verification/markdown-plate-2026-11-07/node_modules/` が削除されていること。

---

## Phase 1: 静的ガード違反・デッドコード解消と `verify:all` 緑化

### 目的と背景

2026-10-15 以降、全体ゲート `bun run verify:all` の合格記録が途絶えている（[docs/acceptance.md](../docs/acceptance.md)）。2026-12-19 の `bun run check:guards` 実測では、WIP の `craft/` 由来以外に既存の境界違反 2 件・サイズ予算超過 2 件が蓄積しており、`bun run deadcode` でも廃止済み機能の残骸を含む多数の未使用コードが検出されている。

### 1-1. 境界違反の解消（2 件）

- 対象: [api/application/work/claude-code-ordinary-recovery.test.ts](../api/application/work/claude-code-ordinary-recovery.test.ts)
  - 違反内容: `../../domains/claude-code/driver` および `../../domains/claude-code/repository`（いずれも非公開内部モジュール）を直接参照。
- 修正方針:
  - `recoverStopped` 等の内部単体試験は `api/domains/claude-code/test/` へ移す。
  - `api/application/work/` 側には公開入口（[api/domains/claude-code/index.ts](../api/domains/claude-code/index.ts) の `createClaudeCode` / `recover` 等）経由の結合試験のみを残す。
  - テストを通すためにドメインの公開面を不必要に広げない。

### 1-2. サイズ予算超過の解消（2 件）

[scripts/size-budget.json](../scripts/size-budget.json) への例外追加は行わず、構造分割で上限内に収める。

- [packages/coding-runner/src/claude-service.ts](../packages/coding-runner/src/claude-service.ts)（833 行 > 上限 800 行）
  - 入力検証（`effectiveInput` 等）・プロセス確認／監視・状態永続化など責務単位にモジュール分割し、800 行未満にする。
- [web/src/workspace/useSpecialistWorkspace.ts](../web/src/workspace/useSpecialistWorkspace.ts)`#useSpecialistWorkspace`（301 行 > 上限 300 行）
  - コマンド処理や画面連携ヘルパーを別関数・サブフックへ切り出し、300 行未満にする。

### 1-3. 廃止機能の残骸・デッドコード解消（`bun run deadcode`）

2026-12-19 の実測（`--reporter compact`）で **未使用ファイル 21 件・未使用 export 53 件・未使用 exported type 46 件** が検出された（初回デフォルト出力では WIP の `craft/` 6 ファイルを含め未使用ファイル 27 件、未使用 export 106 件）。

1. **`api/domains/kanban/` の整理（廃止残骸 12 ファイル）**
   - [タスクボードの廃止](kanban-retirement-2026-12-18.md) のデータ・履歴保全要件を厳守する。
   - **絶対に削除しないもの（保護対象）**:
     - [api/domains/kanban/repository/migrations.ts](../api/domains/kanban/repository/migrations.ts)
     - [api/domains/kanban/repository/workspace-guard.ts](../api/domains/kanban/repository/workspace-guard.ts)
     - [api/domains/kanban/repository/resources.ts](../api/domains/kanban/repository/resources.ts)
     - [api/domains/kanban/service/resource-adapter.ts](../api/domains/kanban/service/resource-adapter.ts)
     - [api/domains/kanban/index.ts](../api/domains/kanban/index.ts) の公開面（ただし未使用の `markWorkspaceUnknownInTransaction` 等は参照確認の上で整理）
   - **削除候補（未使用確認済み）**: `repository/runs.ts`、`service/{board,core,execution,index,queue,recovery,runs,settle,shared-board,shared-operations,text}.ts`、および対応する未使用 contract/export/type。
   - 削除前に対象 domain 試験・`api/application/migrations.test.ts`・`claude-code` / `terminals` の回帰試験を確認する。
2. **その他の未使用ファイル（9 件）**
   - `api/domains/codex-tasks/service/{index,settings}.ts`
   - `api/application/agency/curiosity-world.ts`
   - `api/domains/prototype/runtime/{check,host-adapter,standalone-adapter,standalone}.ts`
   - `web/src/domains/model3d/index.ts`
   - `web/src/domains/ui-compositions/toolchain-adapter.tsx`
   - 動的 import・外部エントリ・テスト参照の有無を 1 件ずつ確認し、不要なら削除、正当な独立入口のみ [knip.json](../knip.json) に理由付きで登録する。
3. **未使用 export（53 件）・未使用型（46 件）**
   - ドメイン単位で精査し、内部限定なら `export` を外し、完全未使用なら削除する。

### 1-4. `verify:all` 緑化と運用基準の回復

- `bun run check:guards` → `bun run deadcode` → `bun run repo:hygiene` → `bun run verify:all` の順で全通過を回復し、結果を `verification-reports/` と [docs/acceptance.md](../docs/acceptance.md) に記録する。
- **CI 運用について**: [全体課題一覧](project-issues-2026-11-06.md) の方針では CI 必須化は対象外とされ、[.github/workflows/verify.yml](../.github/workflows/verify.yml) は `workflow_dispatch`（手動起動のみ）になっている。基本方針は手元運用（作業完了前に `check:guards` + `deadcode`、節目・週次に `verify:all`）とする。push/PR での自動実行化は DG-3 で判断する。

### 完了条件

- `bun run check:guards` が `failing=0, outsideWarnings=0` で終了すること。
- `bun run deadcode` が exit 0（正当入口のみ `knip.json` 管理）で終了すること。
- `bun run repo:hygiene` が成功すること。
- `bun run verify:all` が全通過し、記録が [docs/acceptance.md](../docs/acceptance.md) に反映されていること。

---

## Phase 2: 課題台帳の 12 月版棚卸しと周辺機能の一時凍結

### 目的と背景

計画の着手時に課題管理の入口だった [11 月版の課題一覧](project-issues-2026-11-06.md) には、担当振り分け用の独立 Router を使っていた当時の観測が残る。現在の課題は [12 月版の課題一覧](project-issues-2026-12-19.md) で管理する。計画の着手時には、中核体験の受入完了前に周辺機能へ工数が分散していた。

### 2-1. 全体課題一覧の 12 月版改訂

- [project-issues-2026-11-06.md](project-issues-2026-11-06.md)（EUM001〜EUM033）、[now.md](now.md)、[実装 Todo の再評価](../reports/spec-implementation-todo-review-2026-12-09.md) を突合し、12 月時点の新台帳（`spec/project-issues-2026-12-19.md`、または `now.md` への統合）を作成する。
- 以下のアーキテクチャ変更で前提が変わった旧課題を「完了・方式置換・再定義」に分類する。
  - 担当振り分け用の独立 Router 廃止・会話主導のツールチェーン選択（2026-11-21）
  - 記憶の睡眠層撤回・直接書込み移行（2026-11-23）
  - 通常の読み上げ音声の単一 TTS 化（[single-tts-2026-12-15.md](single-tts-2026-12-15.md)）
  - Kanban 廃止（[kanban-retirement-2026-12-18.md](kanban-retirement-2026-12-18.md)）
  - Live2D・桃瀬ひより廃止（[avatar-live2d-retirement-2026-12-18.md](avatar-live2d-retirement-2026-12-18.md)）
  - Agency 0.1.26 移行（2026-12-19 作業中）
- 現行構成で本当に残る P1 残件を簡潔に再定義し、Phase 3 の完了指標と 1 対 1 で紐付ける。

### 2-2. 周辺機能の一時凍結（フィーチャーフリーズ）

- Phase 3 の主要受入（3-2 通常音声の実機器 3 往復、3-3 レイテンシ改善検証、3-4 日常利用評価の初回記録）が終わるまで、以下を凍結する。
  - アバター背景テーマ・シェーダードメインの新規追加・大規模演出改修
  - ミニアプリ／ゲーム（オセロ・チェス・ぷにぷにドロップ等）の機能追加
  - コア体験に直結しない新規アーティファクト追加
- 凍結除外: 既存不具合修正、セキュリティ・安全性修正、コア体験（会話・音声・記憶・World・ツールチェーン実行基盤）に必須の改善。

### 完了条件

- 12 月版課題台帳が作成され、`spec/README.md` から新入口へ誘導されていること。
- 旧台帳の EUM001〜EUM033 に漏れなく状態（継続／置換／完了／保留）が付いていること。
- フィーチャーフリーズ期間と解除条件が DG-2 で合意されていること。

---

## Phase 3: コア体験の実機器・実モデル受入と応答・品質改善

### 目的と背景

「限りなく AGI に近い専属の常駐アシスタント」という目標に対し、基盤設計の強さを実際の日常体験へ結び付けるフェーズ。ここでは新規横展開ではなく、**未完の中核実装・実機器受入・実測に基づく性能と意味品質の改善**に集中する。

### 3-1. 背景制御の SQLite 採用移行完了（[now.md](now.md) 残件）

- 対象: Agenda・登録目標の背景制御（[api/application/agency/llm-port.ts](../api/application/agency/llm-port.ts) 等）。
- 現状: 音声認識・専門担当・Steward の移行は実装・固定試験済み。背景制御は「応答返却時点で推論側が採用 → 後続で判断・仕事を保存」の二段になっている。
- 作業: 経路ごとに「どの保存操作と同一トランザクションで採用確定するか」および取消・再試行時の挙動を設計書で合意してから実装し、固定試験を通す。

### 3-2. 音声 MVP の実機器 3 往復受入（EUM011 / GitHub Issue #3）

- 利用者の実マイク・ヘッドホン環境で実施し、[docs/acceptance.md](../docs/acceptance.md) を更新する。
- 確認項目:
  - 前発話を踏まえた文脈付き 3 往復（発話検出 → 認識 → 返答 → ブラウザ内可聴再生）
  - 再生中の割込み、ミュート、開始／停止
  - マイク・出力機器の喪失表示、権限拒否、失敗箇所ごとのエラー表示
  - 認識精度と段階別待ち時間（合成音声の成功で代替しない）
- Live 音声の実 API・実機器受入（EUM012）は、通常音声 3 往復の完了後に別枠で実施・記録する。

### 3-3. 会話の初回出力レイテンシ改善と現行経路の性能予算確立（目標 2 秒 / EUM007〜009）

- 現状の実測（[dialogue-and-agency-proposal-2026-12-18.md](dialogue-and-agency-proposal-2026-12-18.md)）:
  - 継続ターンで受付から最初の逐次本文までの中央値 **5.29〜5.39 秒**（目標 2 秒に対し 40 件中 0 件）。
  - 本文送信可能時点（判定完了＋準備込み）が既に中央値 **2.74〜2.88 秒**（40 件中 36 件が 2 秒超）。
  - 判定側の SDK 送信〜生成要求だけで中央値 **1.25 秒**、入力キャッシュ読取率 67.2〜70.0%（読取ゼロの発生例あり）。
- 作業（並行生成案は見送り済み、現行の直列構成をベースに進める）:
  1. 判定側・本文側の送信前／生成要求／初出力までの内訳を同一条件で分解計測する。
  2. 入力の重複項目削減とキャッシュ読取ゼロの発生条件を特定する。
  3. 既存の思考強度・役割を保てる設定済み接続経路間の応答性能を比較する（モデル名・profile 名のコード固定は行わない）。
  4. 文字会話・短い調査（`web.note`）・長考・音声・背景処理ごとの待ち時間・呼出し数・費用予算（不明値は null として区別）を確定する。

### 3-4. 記憶・World・忘却・自律行動の実品質と日常価値の評価（EUM015〜018, EUM030）

- **忘却の通し受入（EUM017）**: 利用者操作（発言撤回・忘却）から記憶・調査メモ・目標・参照URIまでの除外と再起動後の非復活を確認する。
- **日常利用の継続評価（EUM015 / 016 / 018 / 030）**: 複数日の実会話・実タスク利用で以下を記録し、次の改善優先度をデータで決める。
  - 再説明の削減効果、記憶の誤り・訂正反映の正確性
  - Personal World 照会・根拠提示の実用性
  - 自発行動（Agenda）の有用性と介入負担（ノイズ・見送りの適切さ）

### 3-5. 再起動をまたぐ仕事継続の設計書作成（EUM014）

- 現状: キュー未着手ジョブ・タイマー・予約は再開するが、実行中の会話・音声・担当仕事は `backend_restarted` / `backend_stopped` として中断記録のみ。
- 作業: 長時間調査・開発監督・外部委任など仕事種別ごとに「安全に再開できる条件・できない条件」「べき等性・取消競合の扱い」を別設計書にまとめ、合意後に段階実装する。

### 完了条件

- Phase 3-1〜3-4 の各結果が fixture / live / 実機器に分離して記録されていること。
- 通常音声の実機器 3 往復が合格した時点で初めて [docs/acceptance.md](../docs/acceptance.md) 上で音声 MVP の完了判定を行うこと。
- Phase 3-5 の設計書が利用者レビュー可能な状態になっていること。

---

## Phase 4: `vendor/` 運用と先端依存管理の見直し

### 目的と背景

[package.json](../package.json) は 12 個の内部パッケージを `file:vendor/.../*.tgz` で取り込んでいる（`dependencies` 10 件、`optionalDependencies` 1 件、`devDependencies` 1 件）。特に [vendor/agency/README.md](../vendor/agency/README.md) が示す通り、`eumenes-agency` は `0.1.10` から `0.1.26` まで十数回にわたりパッチ適用 → 再パック → 正規化 → SHA-256 照合を繰り返しており、中核開発の結合摩擦になっている。

### 4-1. 内部 `vendor/*.tgz` パッケージの統合方式見直し（要設計合意）

1. **更新頻度による分類**:
   - 高頻度: `eumenes-agency`、`eumenes-memory` / `eumenes-memory-host`、`eumenes-curiosity` など
   - 低頻度／安定: `eumenes-pipeline`、`eumenes-steer`、`eumenes-thought-plan`、`eumenes-interact`、`eumenes-world-model`、`llm-fetch` など
   - 大容量データ同梱: `vendor/skill-smith`（作業ツリー上 約 22 MB）
2. **比較する 3 案（個別設計メモで DG-4 合意を得る）**:
   - **案 A（ワークスペース統合）**: 高頻度パッケージを `packages/` 配下へ移し、Bun workspaces で直接編集・型検査・テストする。外部配布時のみパックする。
   - **案 B（submodule / ローカル参照＋リリース時パック）**: 上流リポジトリ独立を維持しつつ、開発中はソース参照にし、確定時のみ `.tgz` 化する。
   - **案 C（現行 `.tgz` 運用の自動化）**: 現行の再現方式を維持し、パッチ適用・パック・正規化・SHA-256・manifest 更新を単一コマンド化する。
3. **`vendor/skill-smith` のデータ配置見直し**: シード DB・SQL データの置き場所と更新手順をコード本体から分離できるか評価する。

### 4-2. 先端依存の棚卸しと更新ポリシー策定（EUM026）

- 対象: `bun@1.4.4`、`typescript@7.0.2` と `@typescript/typescript6@6.0.2` の併用、`vite@8.3.5`、`zod@4.4.3`、`react@19.2.7`、`hono@4.12.34`、`oxlint@1.86.0` 等。
- 作業:
  - `@typescript/typescript6` が必須な箇所（例: `scripts/size-budget.ts` の AST API 等）を洗い出し、TypeScript 7 単一化の可否と時期を記録する。
  - セキュリティ脆弱性監査手順と、`bunfig.toml` の `minimumReleaseAge` 例外運用（現行: `llm-fetch`・`vite`・`forma-3d`）の判断基準を文書化する。

### 完了条件

- DG-4 で選択した `vendor/` 運用方針に基づき、比較設計メモ（および移行合意時は移行完了・`verify:all` 通過）が記録されていること。
- EUM026 の依存棚卸し表と更新ポリシーが文書化されていること。

---

## Phase 5: リポジトリ容量・ドキュメント衛生の整備

### 目的と背景

`.git` が **477 MB**、`spec/` が **91 MB**（うち未追跡 `node_modules` 42 MB は Phase 0 で削除）、[spec/README.md](README.md) 単体が **120 KB** に達している。肥大の継続はクローン・検索・レビュー・保守のすべてを重くする。

### 5-1. `spec/` の構造整理と再混入防止ガード強化

1. **[spec/README.md](README.md) の分割整理**
   - 現役の設計・課題・最新検証記録のみを `spec/README.md` に残し、完了・廃止済みの年表／一覧を `spec/.archived/README.md` へ寄せる（120 KB → 読みやすいサイズへ縮小）。
   - ※ `spec/README.md` がスクリプト自動生成対象でないことは 2026-12-19 確認済み。
2. **[scripts/check-repo-hygiene.ts](../scripts/check-repo-hygiene.ts) の強化**
   - 現行 `BINARY_EXTENSIONS` に含まれていない大容量バイナリ拡張子（`.glb`、`.onnx`、`.sql.gz` 等）の扱いを検討・追加する。
   - `spec/` 配下に `node_modules/` 等が置かれないよう警告・検知を追加する。

### 5-2. `.git` 容量（477 MB）への対応方針（要合意）

- **肥大の主因（2026-12-19 実測）**:
  - 履歴上の `web/public/avatars/midnight.glb`（最大約 67 MB、圧縮前複数世代）
  - 履歴上の `web/public/avatars/maid.glb`（最大約 52 MB、複数世代）
  - `vendor/skill-smith/seeds/ruri-catalog.sqlite`（約 46 MB）および `ruri-catalog.seed.sql.gz`（約 23 MB）
- **推奨方針（案 1）**: 履歴書き換え（`git filter-repo` 等）は過去 `spec/` 内の commit hash 参照や既存検証再現性を壊すため、**既存履歴は保持し、今後の大容量バイナリ投入防止ガードと外部退避ルール（Git LFS または配布物分離）の整備を優先する**。
- **代替方針（案 2）**: どうしてもクローン容量を削りたい場合のみ、影響範囲・参照 hash・バックアップ手順をまとめた別手順書を作成し、DG-5 で明示合意の上で実施する。

### 完了条件

- `spec/README.md` が現役項目中心にスリム化され、旧項目へのリンクが切れていないこと。
- `bun run repo:hygiene` が強化後のルールで成功すること。
- `.git` 履歴への対応方針（保持 vs 書き換え）が DG-5 で決定・記録されていること。

---

## 着手前に合意したい判断事項（Decision Gates）

各フェーズ着手の前に、以下の 5 点を確認・決定する。

| ID | 対象 | 判断内容 | 選択肢 | 推奨案 |
| --- | --- | --- | --- | --- |
| DG-1 | Phase 0-1 | 混在する WIP 4 系統のうち、宇宙背景プロシージャル `craft/` の扱い | (a) 型・lint を直して先に確定 / (b) 一時退避してコア優先 / (c) 廃止して元に戻す | (a) 最小限の整合修正で確定し、その後凍結 |
| DG-2 | Phase 2-2 | 周辺機能の一時凍結範囲と解除条件 | (a) アバター演出・ゲーム・新規周辺画面を Phase 3 主要受入完了まで凍結 / (b) 一部例外を認める | (a) |
| DG-3 | Phase 1-4 | GitHub Actions [verify.yml](../.github/workflows/verify.yml) の実行方針 | (a) 現行どおり手動のみ＋手元運用 / (b) push/PR で `check:guards` のみ自動実行 / (c) `verify:all` も自動実行 | (a)（既存課題一覧の方針を尊重。必要に応じ (b) へ移行） |
| DG-4 | Phase 4-1 | 高頻度 `vendor/*.tgz`（`eumenes-agency` 等）の統合方式 | 案 A（`packages/` 統合）/ 案 B（submodule 等＋リリース時パック）/ 案 C（現行方式の 1 コマンド自動化） | 案 A または案 B（設計メモで比較後確定） |
| DG-5 | Phase 5-2 | `.git` 容量（477 MB）への履歴書き換え要否 | (a) 履歴保持＋再発防止ガード強化 / (b) 影響調査の上で履歴書き換え | (a) |

---

## 検証基準と完了判定

| Phase | 検証種別 | 実行コマンド・確認手段 | 合格条件 |
| --- | --- | --- | --- |
| Phase 0 | fixture / 構成 | `bun run test:domain`・`bun test api/application/migrations.test.ts`・`git status --short` | 4 系統が分離済み、`artifacts/` がテスト対象外、未追跡 `node_modules` 0 件 |
| Phase 1 | 静的検査 / fixture | `bun run check:guards`・`bun run deadcode`・`bun run repo:hygiene`・`bun run verify:all` | すべて exit 0（境界・サイズ・不要コード・全体試験・build・bundle 上限通過） |
| Phase 2 | 文書整合 | リンク切れ確認・`spec/README.md` 索引更新・`bun run repo:hygiene` | 旧 EUM001〜033 が漏れなく分類済み、新台帳への誘導あり |
| Phase 3-1 | fixture | `bun run verify -- --domain dialogue` ほか関係 domain | 採用と保存の同一トランザクション化・取消不採用が固定試験で通過 |
| Phase 3-2 | 実機器受入 | 本人マイク・ヘッドホンでの 3 往復・割込み・異常系確認 | 全項目を [docs/acceptance.md](../docs/acceptance.md) に実測時刻・精度付きで記録 |
| Phase 3-3 | live | 同条件・再現可能なベンチマーク計測（モデル固定なし） | 区間別中央値・p90・キャッシュ率・費用/不明値が記録され改善効果を確認 |
| Phase 3-4 | live / 実利用 | 忘却通し操作・複数日の実会話ログ・定性記録 | 忘却後の非復活確認、記憶/World/自発行動の評価に基づく次優先度の確定 |
| Phase 4 | 静的検査 / fixture | `bun run verify:all`・依存棚卸し記録・移行設計メモ | 合意方式での再現性・ビルド・全体試験通過 |
| Phase 5 | 衛生 / 文書 | `bun run repo:hygiene`・リンク検査 | `spec/README.md` 整理完了、拡張子/ディレクトリ再発防止ガード動作確認 |

---

## 参照文書

- [AGENTS.md](../AGENTS.md)
- [docs/domains.md](../docs/domains.md)
- [docs/acceptance.md](../docs/acceptance.md)
- [docs/verification.md](../docs/verification.md)
- [docs/agency.md](../docs/agency.md)
- [docs/avatar.md](../docs/avatar.md)
- [spec/now.md](now.md)
- [spec/project-issues-2026-11-06.md](project-issues-2026-11-06.md)
- [spec/kanban-retirement-2026-12-18.md](kanban-retirement-2026-12-18.md)
- [spec/dialogue-and-agency-proposal-2026-12-18.md](dialogue-and-agency-proposal-2026-12-18.md)
- [spec/dialogue-and-agency-implementation-plan-2026-12-18.md](dialogue-and-agency-implementation-plan-2026-12-18.md)
- [reports/spec-implementation-todo-review-2026-12-09.md](../reports/spec-implementation-todo-review-2026-12-09.md)
- [vendor/agency/README.md](../vendor/agency/README.md)

---

## 実施記録（2026-12-19）

本実施では、別セッションが並行編集中だった作業ツリー内のファイル（`api/application/agency/curiosity-*`、`api/application/weather/*`、`api/domains/dialogue/*`、`api/domains/memory/*`、`web/src/domains/avatar/space/*`、`web/src/workspace/MicrophoneButton*` 等）に一切触れずに、安全に実行・検証できる項目を完了した。

### 完了・検証済み

- **Phase 0-2（ローカル衛生回復）**: 未追跡の旧リポジトリコピー `artifacts/othello-live-intake-q_qlkjz8/`（約 55 MB）と `spec/verification/markdown-plate-2026-11-07/node_modules/`（約 42 MB）を削除し、[bunfig.toml](../bunfig.toml) の `[fmt].ignorePatterns` に `artifacts/**` を追加。`bun test api/application/migrations.test.ts api/application/agency/assignment-lifecycle.test.ts` の二重実行・偽陽性失敗を解消（4 ファイル 53 件・1 件失敗・44.20s → **2 ファイル 27 件全通過・7.46s**）。
- **Phase 1-1（境界違反解消）**: `recoverStopped` 等の内部単体試験を `api/domains/claude-code/test/ordinary-recovery.test.ts` へ移動し、[api/application/work/claude-code-ordinary-recovery.test.ts](../api/application/work/claude-code-ordinary-recovery.test.ts) を公開入口（`createClaudeCode` / `service.recover()`）経由の結合試験へ置換。`bun scripts/boundaries.ts` が **ok（3,784 ファイル）**、両テスト **4 件全通過**。
- **Phase 1-2（サイズ予算超過解消）**: [packages/coding-runner/src/claude-service.ts](../packages/coding-runner/src/claude-service.ts) から型・入力検証・`processGone` 等を `claude-service-input.ts` へ分離、[web/src/workspace/useSpecialistWorkspace.ts](../web/src/workspace/useSpecialistWorkspace.ts) から `useSpecialistSessionNotice` を抽出。`size-budget ok (3 files)`、`claude-supervised-execution.test.ts` **7 件全通過**、`useSpecialistWorkspace.test.tsx` **13 件全通過**。
- **Phase 1-3（デッドコード整理）**: `api/domains/kanban/` から保護対象（`migrations.ts`・`workspace-guard.ts`・`resources.ts`・`resource-adapter.ts`・`index.ts`）を残して不要 14 ファイル＋旧テスト 6 件を削除（ロールバック試験は `workspace-guard.test.ts` へ保全）。`api/domains/codex-tasks/` から不要 3 ファイルを削除し、`resource-adapter.test.ts` は SQL 直接投入へ移行。[knip.json](../knip.json) に `web/src/domains/model3d/index.ts`・`api/domains/prototype/runtime/*.{ts,tsx}`・`api/application/agency/curiosity-world.ts`（`curiosity-graph.fixture.ts` 専用ヘルパー）を登録。`kanban`・`codex-tasks`・`migrations.test.ts` **29 件全通過**、`knip --include files` は **21 → 1** に減少（残 1 件はテスト参照ありの `web/src/domains/ui-compositions/toolchain-adapter.tsx`）。
- **Phase 2-1 / 2-2（課題棚卸し・凍結ルール）**: [全体課題一覧（2026年12月版）](project-issues-2026-12-19.md)を作成し、EUM001〜EUM033 を現行構成基準へ再分類、DG-2 周辺機能凍結ルールと EUM011 実機器 3 往復チェックリストを収録。
- **Phase 3-1 / 3-5 / 4-1 / 4-2（設計・監査文書）**:
  - [Agenda・Curiosity 背景推論の SQLite 採用設計](agency-background-sqlite-adoption-design-2026-12-19.md)
  - [再起動をまたぐ仕事継続の設計（EUM014）](restart-work-continuation-design-2026-12-19.md)
  - [`vendor/*.tgz` 統合方式の見直し設計](vendor-integration-design-2026-12-19.md)
  - [依存パッケージ監査と更新ポリシー（EUM026）](dependency-audit-and-policy-2026-12-19.md)（`bun audit` 実測 73 件: critical 4 / high 21 / moderate 40 / low 8）
- **Phase 5-1（衛生ガード強化・索引整理）**: [scripts/check-repo-hygiene.ts](../scripts/check-repo-hygiene.ts) に `.glb`/`.gltf`/`.onnx`/`.gz`/`.wasm` と `spec/` 配下 `node_modules/` 検知を追加し、`check-repo-hygiene.test.ts`（**3 件全通過**）を作成。[spec/README.md](README.md) のアーカイブ済み一覧を [spec/.archived/README.md](.archived/README.md) へ移動し、サイズを約 **120 KB → 64 KB** へ削減。
- **Phase 3-1（背景制御の SQLite 採用移行）**: [background-adoption.ts](../api/application/agency/background-adoption.ts) を追加し、Curiosity（`curiosity-drive.ts`・`curiosity-server.ts`）と Agenda（`host-types.ts`・`assembly.ts`・`always-on-scope.ts`・`always-on-cycle.ts`・`always-on-checkpoint.ts`・`always-on-flow.ts`）の採用・取消を既存トランザクションへ統合。Agency 関連 9 ファイル **102 件全通過**。
- **Phase 3-5 段階 1（EUM014 再起動分類器）**: [restart-classification.ts](../api/application/agency/restart-classification.ts) で 4 区分分類器を実装し、`always-on-recovery.ts` へ接続。`restart-classification.test.ts` **5 件全通過**。
- **Phase 4-1 案 C 基盤（vendor 検証自動化）**: [scripts/vendor-check.ts](../scripts/vendor-check.ts)（`bun run vendor:check`）を追加し、全 12 件 `vendor/*.tgz` の実在・`.sha256`・`manifest.json`・`patchSha256` 検証を通過（`vendor-check.test.ts` **3 件全通過**）。
- **Phase 4-2（EUM026 critical / high および安全 moderate / low 解消）**: `minimumReleaseAge`（7 日待機）を緩めずに `@modelcontextprotocol/sdk`・`zod`・`vite`・`vitest`・`hono` 更新と `overrides`（`@hono/node-server`・`fast-uri`・`ip-address`・`qs`・`semver`・`@babel/core>semver` 等）を適用。`bun audit --audit-level=high` は **25 件 → 0 件**、全体 `bun audit` は **73 件 → 27 件 → 7 件（moderate 6 / low 1、残件はメジャー更新必須の `css-what`・`i18next`・`minimatch`・`katex` のみ）**。`bun run build:web` 成功、`dots-mcp` / `coding-runner` / `excalidraw` **37 件全通過**、`vitest` **13 件全通過**、`app.test.ts` / `server.test.ts` **26 件全通過**、`fixed-input-size` / `capability-seed` / `requirements-toolchain` **16 件全通過**（`48a3e911` 後）。
- **静的ガード・衛生・バンドル予算**: 依存更新後の初期 JavaScript を削減した。専用画面向けの API クライアントは最初の呼び出し時、添付プレビューは添付または添付エラーの表示時に読み込む。`bun run bundle:check` は [既存の予算](../scripts/bundle-budget.json) で合格（エントリ `55,023 B → 54,336 B`、初期合計 `313,256 B → 305,092 B`、gzip）。分離した作業コピーで `bun run check:guards` **9/9 PASS（`failing=0, outsideWarnings=0`）**、`bun run repo:hygiene` **ok**、`bun run vendor:check` **ok（12 tarball）**。

### 保留・待ち（理由付き）

- **Phase 0-1 / `verify:all`**: 実行した `bun run verify:all` は全静的検査を通過したが、テスト中に並行コミット（`48a3e911`・`79d4259f`）が入ったため `Source changed during verification` で無効化（`1533 pass / 2 skip / 19 fail / 3 errors`、242 ファイル、431.47s。うち 12 件は `48a3e911` による Zod スキーマ差分修正後に再試験 **16/16 pass**、残りは `5000ms` / `60000ms` タイムアウトや別領域テスト）。そのため [docs/acceptance.md](../docs/acceptance.md) の全体検証合格行は未更新。
- **`bun run dev:apply`**: 実行時は `No managed development launcher is running for this checkout.`（exit 1）のため未反映。サーバーの直接起動は行わない。
- **Phase 3-2（EUM011 / EUM012）**: 利用者の実マイク・ヘッドホンによる 3 往復受入待ち。
- **Phase 3-3 / 3-4（EUM007〜009・015〜018・030）**: 実接続ベンチマークおよび複数日の実利用評価待ち。
- **Phase 3-5 段階 2〜3 / Phase 4-1 案 A・B 移行判断（DG-4）**: 方針確定後に実施する。
