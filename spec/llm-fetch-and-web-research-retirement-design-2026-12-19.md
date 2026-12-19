# llm-fetch の削除と旧 web-research 取得経路の廃止設計

2026年12月19日　**合意済み（DG-W1 = 案 B）・実装済み**。

> **状態**: 利用者合意（「`web.note` さえ残れば良い」「これだけ残して全部消して良い」）に基づき、**DG-W1 = 案 B** で実装・検証済みです（§7 参照）。

## 1. 背景と目的

通常の Web 調べものは `web.note`（Codex SDK 経路）へ移行済みであり、旧 `web-research` 取得経路（`web.lookup` / `web.read` / `web.find` / `web.read_saved`）と `vendor/llm-fetch` は現行体験の中核から外れています。

現在、`vendor/llm-fetch`（`llm-fetch@0.1.4-eumenes.1`）が残っていることで次の保守負担が発生しています。

- **脆弱性監査の残件**: `llm-fetch` → `cheerio@1.2.0` → `cheerio-select` / `css-select` → `css-what@6.2.2` の経路で、`bun audit` 残件 **7 件のうち 3 件（moderate 3）** を占める（[依存パッケージ監査と更新ポリシー](dependency-audit-and-policy-2026-12-19.md)）。
- **供給網待機の除外**: [bunfig.toml](../bunfig.toml) の `minimumReleaseAgeExcludes`（現行 3 件: `llm-fetch`・`vite`・`forma-3d`）の 1 つになっている。
- **常時初期化の維持負担**: 旧取得アダプター・キャッシュ DB・HTTP API がサーバー起動時に常時初期化されたままになっている。

本設計の目的は、履歴・DB 互換性と `dots-mcp` の SSRF 防止を損なわずに `vendor/llm-fetch` と旧 `web-research` 取得経路を廃止し、依存ツリーから `cheerio` / `css-what` を完全に除去することです（`bun audit` 残件 **7 → 4 件**、`minimumReleaseAgeExcludes` **3 → 2 件** へ縮小）。

---

## 2. 現行の依存・配線棚卸し（2026-12-19 確認済み）

### 経路 1: `web-research` ドメイン（`web.lookup` / `web.read` / `web.find` / `web.read_saved`）

| 場所 | 役割・`llm-fetch` 依存 |
| --- | --- |
| `api/domains/web-research/adapters/llm-fetch.ts`（削除済み） | `createLlmFetch` / `createSafeHttpFetcher` / `createBuiltinContextGuard` / `duckDuckGo` / `LlmFetchError` を使用 |
| `api/application/toolchain/codex-web-search.ts`（削除済み） | `duckDuckGo` / `SearchProvider` を使用 |
| [api/application/server-core.ts](../api/application/server-core.ts) | `createWebResearch` + `createWebAcquisition` + `cache/web-research-v2.sqlite3` を常時初期化 |
| `api/domains/web-research/controller/index.ts`（削除済み） / [api/application/app-modules.ts](../api/application/app-modules.ts) | `/api/web-research/runs*`・`/api/web-research/cache/*` をマウント |
| `api/domains/capabilities/builtin/web-research.ts`（削除済み） | `web.lookup` / `web.read` / `web.find` / `web.read_saved` の組み込み定義 |
| `api/domains/capabilities/bundles/web-service-search.bundle.json`（削除済み） | `web.service-search`（`functionName: "service_search"`）が `browser.research` 失敗時の外部補完・本文読取として `tool:web.lookup@2`・`tool:web.read@2` を参照 |
| `client/web-research.ts`（削除済み） | 旧 `/api/web-research/*` 用クライアント |
| [api/application/toolchain/research-history-ports.ts](../api/application/toolchain/research-history-ports.ts) / [api/application/toolchain/toolchain.ts](../api/application/toolchain/toolchain.ts) | ツールチェーン側の `web-research` 配線および `web.find` / `web.read_saved` 参照 |

### 経路 2: `packages/dots-mcp`（SSRF 防止の URL / DNS 検証のみ）

| 場所 | 役割・`llm-fetch` 依存 |
| --- | --- |
| [packages/dots-mcp/src/webhook.ts](../packages/dots-mcp/src/webhook.ts) | `resolveSafeOutboundUrl` **のみ**を import し、解決済みアドレスを TLS 接続の `pinnedLookup` へ渡す |
| [packages/dots-mcp/src/auth.ts](../packages/dots-mcp/src/auth.ts) | `publicHttpsGet`（認証メタデータ取得等）で本番利用 |
| [api/domains/dots/service/events.ts](../api/domains/dots/service/events.ts) | `publicHttpsPost`（Webhook POST）で本番利用 |

### 履歴・DB・周辺メタデータ

- **SQLite migration**:
  - `web-research/0001-init`・`0002-attempt-timeout`・`0003-acquisition-timeout`（[api/domains/web-research/repository/index.ts](../api/domains/web-research/repository/index.ts)）
  - `toolchain-history/0002-rename-web-research`（[api/domains/toolchain-history/repository/index.ts](../api/domains/toolchain-history/repository/index.ts)）
  - `capabilities/0006` / `0008` / `0012`（[api/domains/capabilities/repository/index.ts](../api/domains/capabilities/repository/index.ts)）
- **共有リソース種別 `report`**: [api/domains/capabilities/builtin/resource-kinds.ts](../api/domains/capabilities/builtin/resource-kinds.ts)（`web-research:<runId>` のほか `agent-report`・`pursuit-report` と共有）および [api/application/resources/wiring.ts](../api/application/resources/wiring.ts)
- **忘却処理**: [api/domains/web-research/service/erasure.ts](../api/domains/web-research/service/erasure.ts)（`DELETE FROM web_research_runs WHERE id=?`）
- **Vendor 検証・除外設定**: [api/application/vendor.test.ts](../api/application/vendor.test.ts)・[scripts/vendor-check.ts](../scripts/vendor-check.ts)・[bunfig.toml](../bunfig.toml)

---

## 3. 設計方針（3 本柱）

### 柱 1: 履歴・DB 互換性の保全（[タスクボードの廃止](kanban-retirement-2026-12-18.md) 準拠）

1. **既存 migration SQL の凍結**: `web-research/0001-init`・`0002-attempt-timeout`・`0003-acquisition-timeout` の SQL は 1 文字も変更せず保持する（チェックサム不一致による起動停止を防ぐ）。
2. **既存行の保持と読み取り専用化**: `web_research_runs` テーブルの既存行は削除しない。[api/domains/web-research/service/resource-adapter.ts](../api/domains/web-research/service/resource-adapter.ts) から `WebResearchService`（`delivery-buffer`）依存を外し、`web_research_runs` を直接読む読み取り専用アダプターへ簡素化する（過去の `resource://report/web-research:<runId>` の参照を維持）。
3. **忘却経路の維持**: 過去の実行記録に対する忘却（`DELETE FROM web_research_runs WHERE id=?`）が引き続き機能するよう最小ヘルパーを残す。
4. **キャッシュ DB の扱い**: `cache/web-research-v2.sqlite3` は新規オープン・更新を終了する。既存キャッシュファイルの自動削除は行わない。
5. **カタログ廃止 migration**: `capabilities/0017-retire-web-research`（`after: ["capabilities/0016-retire-kanban"]`）を新規追加し、旧カタログ項目・検索索引・ベクトルのみを削除する。過去の `capability_revisions` / `capability_documents` は保持し、チェックサム試験を追加する。
6. **リソース種別 `report` の維持**: `kind: "report"` は `history.research`・`agent-report`・`pursuit-report` が使い続けるため維持し、`owner` / `producedBy` のみ整合させる。

### 柱 2: `web.service-search` の扱い（要合意: DG-W1）

現行の `web-service-search.bundle.json`（削除済み） は、ブラウザでのサイト内検索が失敗・不足したときに `tool:web.lookup@2` と `tool:web.read@2` で外部補完する構成になっています。`llm-fetch` を外す際、次のどちらかを選びます。

| 案 | 内容 | メリット | デメリット・影響 |
| --- | --- | --- | --- |
| **案 A（推奨）: ブラウザ専用のサイト内検索として維持** | `web.service-search` から `tool:web.lookup@2`・`tool:web.read@2` を外し、`browser.research` 単体でサイト内検索・候補採取を行う新リビジョンへ整理する。ログイン・CAPTCHA・接続不可などで取れない場合はその理由を返し、公開 Web からの代替調査が必要なら会話側の `web.note` に委ねる | 「指定サイトの検索欄で探す」機能を残しつつ、`llm-fetch` 依存と責務の重複をなくせる。`resource-kinds.ts` の `producedBy` 変更が最小 | `web-service-search.bundle.json` の新リビジョン作成と、外部補完を前提とした `agent-runtime` 系テストの見直しが必要 |
| **案 B: `web.service-search` ごと廃止** | `capabilities/0017-retire-web-research` で `toolchain:web.service-search`・`package:web.service-search`・`skill:web.service-search`・`profile:web.service-search` も公開対象から外し、サイト操作は `browser.operate`、公開 Web 調査は `web.note` に一本化する | カタログと試験がより単純になる。`web.service-search` の保守コストがゼロになる | 「YouTube で動画を探して」等の検索専用導線が失われ、`resource-kinds.ts` の `producedBy` や関連 UI テスト（`ResearchTaskCard.test.tsx` 等）も広めに整理する必要がある |

### 柱 3: `packages/dots-mcp` の SSRF 検証の自前置換

外部依存ゼロ（Node 標準 `node:dns/promises`・`node:net` の `BlockList` / `isIP` のみ）の `packages/dots-mcp/src/outbound-url.ts`（約 150 行）を新設し、`resolveSafeOutboundUrl`・`isPublicIpAddress`・`OutboundUrlError` を実装します。

現行 `llm-fetch` の `outbound-policy.ts` と同等の安全要件を維持します。

- URL 文字列長 1〜2,048 文字、構文検証、`http:` / `https:` のみ（[webhook.ts](../packages/dots-mcp/src/webhook.ts) 側でさらに `https:`・hash 禁止を継続）
- `username` / `password` の拒否、標準ポート（80 / 443）のみ許可
- `localhost` / `*.localhost` / `*.local` / `home.arpa` / `*.home.arpa` の拒否
- IPv4 プライベート・ループバック・リンクローカル・CGNAT（`100.64.0.0/10`）・ベンチマーク・ドキュメント・マルチキャスト等をすべて拒否
- IPv6 グローバルユニキャスト（`2000::/3`）のみ許可し、Teredo（`2001::/32`）・6to4（`2002::/16`）・ORCHID（`2001:10::/28`, `2001:20::/28`）・ベンチマーク（`2001:2::/48`）・ドキュメント（`2001:db8::/32`, `3fff::/20`）を `BlockList` で拒否
- DNS 解決結果が 1〜64 件であり、全件が有効な公開 IP であることを検証し、解決済みアドレスを TLS 接続の `pinnedLookup` へ渡す

[packages/dots-mcp/src/webhook.ts](../packages/dots-mcp/src/webhook.ts) の import を `./outbound-url` へ切り替え、[packages/dots-mcp/package.json](../packages/dots-mcp/package.json) とルート [package.json](../package.json) から `llm-fetch` を削除します。

---

## 4. 削除・変更対象の一覧

### 削除対象

- `vendor/llm-fetch/`
- `api/domains/web-research/adapters/`（`codex-search.ts`・`content-review.ts`・`llm-fetch.ts`・`page-links.ts`・`toolchain.ts`）
- `api/domains/web-research/contexts/`（`content-review/content-review-instructions.context.toml`）
- `api/domains/web-research/controller/index.ts`
- `api/domains/web-research/service/` のうち `body-storage.ts`・`cache.ts`・`delivery-buffer.ts`・`index.ts`・`saved-bodies.ts`・`submission.ts`
- `api/application/toolchain/codex-web-search.ts`・`api/application/toolchain/web-content-review.ts`
- `client/web-research.ts`
- 旧 `web-research` 実行専用テスト（`acquisition.test.ts`・`attempt-timeout.test.ts`・`content-review.test.ts`・`saved-bodies.test.ts`・`search-locale.test.ts`・`search-timeout.test.ts`・`web-research.test.ts`、`codex-web-search.test.ts`）

### 変更対象

- 依存・設定: [package.json](../package.json)、[packages/dots-mcp/package.json](../packages/dots-mcp/package.json)、`bun.lock`、[bunfig.toml](../bunfig.toml)（`minimumReleaseAgeExcludes` から `"llm-fetch"` を除去）
- `dots-mcp`: `packages/dots-mcp/src/outbound-url.ts`（新設）、[packages/dots-mcp/src/webhook.ts](../packages/dots-mcp/src/webhook.ts)、`packages/dots-mcp/test/outbound-url.test.ts`（新設）
- 配線・起動: [api/application/server-core.ts](../api/application/server-core.ts)、[api/application/app-modules.ts](../api/application/app-modules.ts)、[api/application/resources/wiring.ts](../api/application/resources/wiring.ts)、[api/application/toolchain/toolchain.ts](../api/application/toolchain/toolchain.ts)、[api/application/toolchain/toolchain-host.ts](../api/application/toolchain/toolchain-host.ts)、[api/application/toolchain/research-history-ports.ts](../api/application/toolchain/research-history-ports.ts)
- カタログ・DB: `api/domains/capabilities/builtin/web-research.ts`（削除済み）、[api/domains/capabilities/builtin/resource-kinds.ts](../api/domains/capabilities/builtin/resource-kinds.ts)、[api/domains/capabilities/service/builtin-seed.ts](../api/domains/capabilities/service/builtin-seed.ts)、[api/domains/capabilities/repository/index.ts](../api/domains/capabilities/repository/index.ts)（`capabilities/0017-retire-web-research` 追加）、`api/domains/capabilities/bundles/web-service-search.bundle.json`（削除済み）（DG-W1 に応じて更新または廃止）
- `web-research` 残置部分: [api/domains/web-research/index.ts](../api/domains/web-research/index.ts)、[api/domains/web-research/repository/index.ts](../api/domains/web-research/repository/index.ts)（migration SQL 不変）、[api/domains/web-research/service/resource-adapter.ts](../api/domains/web-research/service/resource-adapter.ts)（読み取り専用化）、[api/domains/web-research/service/erasure.ts](../api/domains/web-research/service/erasure.ts)
- 検査・メタデータ: [api/application/vendor.test.ts](../api/application/vendor.test.ts)、[scripts/domains.ts](../scripts/domains.ts)、[scripts/size-budget.json](../scripts/size-budget.json)
- 既存テスト: `web.lookup` / `web.read` や `/api/web-research/*` を参照する試験（`api/domains/agent-runtime/test/*`、`api/domains/tool-runtime/test/*`、`api/domains/capabilities/test/*`、`api/application/app.test.ts`、`client/test/core.test.ts` 等）

---

## 5. 段階的実装順と検証計画

### 実装順

1. **Stage 1（SSRF 検証置換）**: `packages/dots-mcp/src/outbound-url.ts` と単体試験を実装し、`webhook.ts` を `./outbound-url` へ切り替える。
2. **Stage 2（旧取得経路の廃止と履歴保全）**: `capabilities/0017-retire-web-research`（＋チェックサム試験）を追加し、DG-W1 の決定に従って `web.service-search` を更新または廃止する。`/api/web-research/*`・実行サービス・取得アダプターを除去し、読み取り専用リソースアダプターと忘却ヘルパーを残す。
3. **Stage 3（`llm-fetch` 完全除去）**: `vendor/llm-fetch/`・`package.json`・`packages/dots-mcp/package.json`・`bunfig.toml`・`vendor.test.ts` から削除し、`bun install` を実行する。

### 検証ゲート（fixture / 静的検査）

- `bun why css-what`・`bun why cheerio`・`bun why llm-fetch` がいずれも存在しないこと
- `bun audit --audit-level=high` が **0 件**、全体 `bun audit` 残件が **7 → 4 件** へ減少すること
- `bun run vendor:check` が **11 tarball** で通過すること
- `bun run check:guards`（**9/9 PASS**）および `bun run repo:hygiene` が成功すること
- `packages/dots-mcp/test/outbound-url.test.ts` で IPv4 / IPv6 境界・DNS リバインディング・非標準ポート・ローカルホスト名・解決件数上限・不正アドレス型を確認すること
- 旧版 DB（`web_research_runs` に既存行あり）で新版を起動・再起動する隔離試験で、`/api/web-research/*` が 404 になること、`resource://report/web-research:<id>` の読み取りと忘却が成功すること、migration チェックサムが一致すること
- `bun run verify -- --domain web-research --domain capabilities --domain dots --domain resources --domain agent-runtime --domain tool-runtime --domain web-note --domain dialogue` が通過すること

※ 上記はすべて fixture / 静的検査であり、実サイト疎通や実機器受入とは分けて記録します。

---

## 6. 合意が必要な判断事項

| ID | 判断内容 | 選択肢 | 決定 |
| --- | --- | --- | --- |
| DG-W1 | `web.service-search` の扱い | 案 A: ブラウザ専用として維持 / 案 B: `web.service-search` ごと廃止 | **案 B（利用者決定、2026-12-19）** |

---

## 7. 実施記録と検証結果（2026-12-19）

### 実施内容

- **Stage 1（`dots-mcp` SSRF 検証の自前置換）**: 外部依存ゼロの [packages/dots-mcp/src/outbound-url.ts](../packages/dots-mcp/src/outbound-url.ts)（`node:dns/promises`・`node:net` の `BlockList` / `isIP` のみ）と [outbound-url.test.ts](../packages/dots-mcp/test/outbound-url.test.ts) を追加し、[webhook.ts](../packages/dots-mcp/src/webhook.ts) と [webhook.test.ts](../packages/dots-mcp/test/webhook.test.ts) を切り替え。
- **Stage 2（`web-research` 取得経路と `web.service-search` の廃止）**:
  - `capabilities/0017-retire-web-research`（`after: ["capabilities/0016-retire-kanban"]`、SHA-256: `f33dd574571ce0f227fa03c0b93e453f64538b56e21efd2271322f7e384ba494`）を [api/domains/capabilities/repository/index.ts](../api/domains/capabilities/repository/index.ts) に追加し、旧カタログ項目・検索索引・ベクトルのみを削除（`capability_revisions` / `capability_documents` は保持）。
  - `api/domains/capabilities/builtin/web-research.ts`・`bundles/web-service-search.bundle.json` を削除し、`resource-kinds.ts` の `report` を `revision: 4`・`producedBy: ["history.research"]` へ更新。
  - `web-research` の既存 migration SQL 3 件は 1 バイトも変更せず保持し、`createWebResearchResourceAdapter` を読み取り専用化、`forgetWebResearchRunInTransaction` を残置。
  - 取得アダプター・HTTP API（`/api/web-research/*`）・`client/web-research.ts`・`cli/commands/web.ts`・`EUMENES_WEB_RESEARCH_TOOLS_ENABLED`・`child-operations.ts`・旧ブラウザ／単体試験を削除。`web-research` 専用の `api/application/control-logging.test.ts` も削除。
  - `api/application/toolchain/capability-seed.test.ts` と `api/application/media/model-archive.fixture.ts` の移行スキップ集合に `capabilities/0017-retire-web-research` を追加。
  - `bun run context:build` で `.s11tnext/`・`apps/.s11tnext/` カタログを再生成。
- **Stage 3（`vendor/llm-fetch` 完全除去）**: `vendor/llm-fetch/` を削除し、ルート [package.json](../package.json)・[packages/dots-mcp/package.json](../packages/dots-mcp/package.json)・[bunfig.toml](../bunfig.toml)（`minimumReleaseAgeExcludes` 3 → 2 件）・[api/application/vendor.test.ts](../api/application/vendor.test.ts) から除去して `bun install`。

### 検証結果（fixture / 静的検査）

- `bun why llm-fetch` / `bun why cheerio` / `bun why css-what`: **すべて lockfile に存在しないことを確認**（総パッケージ数 986 → **971**）。
- `bun audit --audit-level=high`: **0 vulnerabilities**。
- `bun audit`: **7 → 4 件（moderate 3 / low 1）**（`i18next`・`minimatch`・`katex` のみ、`css-what` 3 件解消）。
- `bun run vendor:check`: **ok（11 tarballs verified）**。
- `bun run typecheck`: **0 エラー（4,018 ファイル）**。
- `bun run check:guards`: **9/9 PASS（`failing=0, outsideWarnings=0`）**（`web/src/domains/avatar/space/systems.ts` の並行変更前の実行結果）。
- `bun run build:web && bun run bundle:check`: **ok（`entry: 54,344 B`、`initial: 305,027 B` gzip）**。
- `bun run repo:hygiene`: **ok**。`knip --include files`: 残 1 件（テスト参照ありの `web/src/domains/ui-compositions/toolchain-adapter.tsx`）。
- 対象単体・結合試験:
  - `packages/dots-mcp/` + `web-research` + `capabilities` + `tool-runtime` + `agent-runtime` + `web-note`: **364 pass / 0 fail**（71 ファイル、3,067 expect）
  - `client/test/core.test.ts`（Vitest）: **77/77 pass**
  - `collaboration-brave*.test.ts`: **4/4 pass**（144 expect）
  - `capability-seed.test.ts`: **5/5 pass**（637 expect）
  - `model-archive.test.ts`: **2/2 pass**（52 expect）
  - `app.test.ts`（`/api/web-research/*` の 404 確認含む）・`vendor.test.ts`・`migrations.test.ts`・`cli.test.ts`・`cli-chat*.test.ts`・`fixed-input-size.test.ts`・`requirements-toolchain.test.ts`: 通過
- `bun run verify -- --domain web-research --domain capabilities --domain dots --domain resources --domain agent-runtime --domain tool-runtime --domain web-note --domain dialogue`:
  - backend **412 pass / 0 fail**（73 ファイル、3,943 expect）、Web（Vitest）**9 ファイル / 46 pass**。
  - 実行中に別セッションによる `web/src/domains/avatar/space/systems.ts` の変更が入ったため、`Source changed during verification` でレポートは無効扱い（outside-scope warnings: 1、レポート: `verification-reports/runs/2026-12-19T02-17-33-870Z-94e46d60-f2c0-4836-b0c8-0d47f3c38ff4/report.json`）。
