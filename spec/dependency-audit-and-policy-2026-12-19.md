# 依存パッケージ監査と更新ポリシー（EUM026）

2026年12月19日。[全体課題一覧（2026-12-19）](project-issues-2026-12-19.md)の EUM026 に対する初回監査結果と今後の更新ポリシー。

> **更新結果（2026-12-19 実施済み）**: critical / high の全 25 件（critical 4 / high 21）、同一メジャー内の moderate / low 20 件、および `llm-fetch` 除去による `css-what` 3 件を解消済み（`bun audit --audit-level=high` → **0 件**、全体 **73 → 27 → 7 → 4 件〔moderate 3 / low 1〕**）。`minimumReleaseAgeExcludes` は **3 → 2 件**（`vite`・`forma-3d` のみ）へ縮小済み（下記 §5〜§7）。

## 1. 先端バージョン・併用依存の棚卸し

| パッケージ | 現行指定 | 注意点・保守判断 |
| --- | --- | --- |
| `bun` (`packageManager`) | `1.4.4` | ランタイム・テスト・format・typecheck を一括担当。更新時は `verify:all` と `postinstall`（DesignSystem build）を確認 |
| `typescript` | `7.0.2` | 型検査（`bun check`）で使用 |
| `@typescript/typescript6` | `6.0.2` | TypeScript 6 AST API のため **6 箇所** で併用中（下記 §2）。TS7 で同等 API が提供されるまで維持 |
| `vite` | `8.3.5` | `bunfig.toml` の `minimumReleaseAgeExcludes` 対象。critical 2 件該当（下記 §3） |
| `zod` | `4.4.3` | `vite.config.ts` で build 時 `dedupe: ["zod"]`。high 1 件該当（下記 §3） |
| `react` / `react-dom` | `19.2.7` | 安定利用中 |
| `hono` | `4.12.34` | moderate 1 件該当（下記 §3） |
| `vitest` | `4.1.8` | devDependency。critical 1 件該当（下記 §3） |
| `oxlint` | `1.86.0` | lint で `--deny-warnings` 運用 |
| `forma-3d` / `llm-fetch` | `0.4.5` / `vendor/*.tgz` | `bunfig.toml` の `minimumReleaseAgeExcludes` 対象 |

## 2. `@typescript/typescript6` 依存箇所（全 6 箇所）

2026-12-19 確認済み。これらが TypeScript 7 単一化の前提条件となる。

1. `packages/design-system/package.json`（devDependency 指定）
2. `packages/design-system/vite.config.ts`
3. `scripts/boundaries.ts`
4. `scripts/test-inventory.ts`
5. `scripts/size-budget.ts`
6. `scripts/sql-boundaries.ts`

## 3. `bun audit` 実測結果（2026-12-19）

合計 **73 件（critical 4 / high 21 / moderate 40 / low 8）** が報告された。以下は critical および主要直接依存・重要間接依存の到達性評価（**「到達しない」は現構成における暫定評価であり、更新を永久に見送る理由にはしない**）。

| パッケージ（現行版） | 重大度 | Advisory / 要旨 | Eumenes 構成での到達性と優先度 |
| --- | --- | --- | --- |
| `vite` (`8.3.5`, `7.3.6`) | critical (2) | ネットワーク公開 dev server での RCE（`<8.3.7` / `<7.3.8`） | 既定は `--host 127.0.0.1` のみだが、**最優先でパッチ更新**（`8.3.7+`）を推奨 |
| `vitest` (`4.1.8`, `4.0.16`) | critical (1) | Vitest UI server 待受時の任意ファイル読取・実行（`<4.1.0`） | devDependency。UI server は通常無効。`4.1.12+`（`@vitest/mocker` 修正含む）への更新候補 |
| `cross-spawn` (`7.0.6`) | critical (1) / high (2) | Windows のバッチ／引数インジェクション（`<7.1.1`） | 主開発環境は macOS だが、Windows 利用可能性に備え間接依存の引き上げを追う |
| `zod` (`4.4.3`) | high (1) | 過大な制約付きコレクション検証時のメモリ枯渇（`<4.6.6`） | API 入力検証の直接依存。`4.6.6+` への更新を優先検討（`dedupe` と初期バンドル再計測が必要） |
| `@modelcontextprotocol/sdk` (`1.31.0`) | high (2) / moderate (2) | 実験的タスク紐付け、検証時メモリ消費、OAuth リダイレクト等（`<1.32.0`） | 直接依存。`1.32.0+` への更新候補 |
| `hono` (`4.12.34`) | moderate (1) | `toSSG()` の出力先外書込み（`<4.13.5`） | API サーバーで `toSSG()` は未使用。定例更新で `4.13.5+` へ |
| `@hono/node-server` (`2.1.3`) | moderate (2) | パス解釈 / WS upgrade `ECONNRESET`（`<2.1.6`） | coding-runner 間接依存。定例更新で追従 |
| `body-parser` (`2.3.0`) | high (1) | 圧縮後末尾バイトでの DoS（`<2.4.0`） | `@modelcontextprotocol/sdk > express` 間接依存 |
| `dompurify` (`3.4.16`) | high (1) / moderate / low | テンプレート再構成等（`<3.5.0`） | `@excalidraw/excalidraw > mermaid` 間接依存 |

## 4. 更新ポリシー

1. **供給網保護の維持**: [bunfig.toml](../bunfig.toml) の `minimumReleaseAge = 604800`（7 日待機）を既定とし、`minimumReleaseAgeExcludes` への追加は理由と解除条件を記録する。
2. **定期監査**: 月次または主要リリース前に `bun audit` を実行し、直接依存の critical/high を優先処理する。
3. **更新時の検証ゲート**:
   - 更新前に作業ツリーがクリーンであること（または他セッションの WIP と分離されていること）。
   - 更新後に `bun run check:guards`、`bun run build:web`、`bun run bundle:check`（特に `zod` 更新時）、および影響 domain の試験を通す。
   - `minimumReleaseAgeExcludes` に入れたパッケージは、公開から 7 日経過後に除外を外す。

## 5. critical / high 解消の実施記録（2026-12-19）

`bunfig.toml` の `minimumReleaseAge = 604800`（7 日待機）を一切緩めずに、公開後 7 日以上経過した修正版へ更新した。

- **直接依存の更新**:
  - `@modelcontextprotocol/sdk`: `1.31.0` → `1.32.2`（`package.json`・`packages/coding-runner`）
  - `zod`: `4.4.3` → `4.6.7`（`package.json`・`packages/artifact-ui`・`packages/coding-runner`・`packages/dots-mcp`）
  - `vite`: `8.3.5` → `8.4.4`（`package.json`・`packages/design-system`）
  - `vitest`: `4.1.8` / `4.0.16` → `4.1.12`（`package.json`・`packages/design-system`。`@vitest/coverage-istanbul` も `4.1.12` へ揃えた）
- **`overrides`（`package.json`）**:
  - `@modelcontextprotocol/sdk: 1.32.2`、`cross-spawn: 7.1.2`、`body-parser: 2.4.0`、`dompurify: 3.5.1`、`lodash-es: 4.18.1`、`smol-toml: 1.9.1`、`undici: 7.30.5`、`ws: 8.23.2`、`@excalidraw/excalidraw>nanoid: 3.3.20`、`@excalidraw/mermaid-to-excalidraw>nanoid: 5.1.16`
- **検証結果**:
  - `bun audit --audit-level=high`: **25 vulnerabilities (4 critical, 21 high) → 0 vulnerabilities**（986 packages 検査、moderate/low の 27 件は定例更新対象）。
  - `bun run build:web`: **成功**（DesignSystem 264 ファイル型検査 0 エラー＋`vite@8.4.4` build 完了）。
  - `bun run bundle:check`: 更新直後は超過検出 — `entryGzip: 55,023 B`（旧記録 `53,416 B` / 上限 `54,484 B`）、`initialGzip: 312,903 B`（旧記録 `299,799 B` / 上限 `305,794 B`）。§6 に対策後の結果を記録した。
  - `bun test packages/coding-runner/test/claude-service.test.ts packages/dots-mcp/ api/domains/excalidraw/test/`: **37 pass / 0 fail**。
  - `bun x vitest run web/src/workspace/useSpecialistWorkspace.test.tsx`: **13 / 13 pass**（`vitest@4.1.12`）。

## 6. 同一メジャー moderate / low 解消の実施記録（2026-12-19）

`bunfig.toml` の `minimumReleaseAge = 604800`（7 日待機）を維持したまま、同一メジャーで公開後 7 日以上経過した修正版を `package.json` と `overrides` に適用した（コミット `79d4259f`）。

- **更新内容**:
  - `hono`: `4.12.34` → `4.13.24`（直接依存＋`overrides`）
  - `overrides`: `@hono/node-server: 2.1.11`、`fast-uri: 3.1.9`、`ip-address: 10.7.7`、`qs: 6.17.2`、`semver: 7.8.6`、`@babel/core>semver: 6.3.2`
- **検証結果**:
  - `bun audit --audit-level=high`: **0 vulnerabilities**（986 packages 検査）。
  - `bun audit`: **27 件 → 7 件（moderate 6 / low 1）**。残件はすべてメジャー更新必須の間接／周辺依存（下記）。
    - `css-what@6.2.2`（moderate 3件、修正は `>=8.1.0`）
    - `i18next@25.10.10`（moderate 1件、修正は `>=26.3.4`、`@eumenes/design-system` 経由）
    - `minimatch@10.2.3`（moderate 2件、修正は `>=11.0.1` / `>11.0.7`、`@microsoft/api-extractor` 経由）
    - `katex@0.16.47, 0.16.22`（low 1件、修正は `>=0.18.2`、`@eumenes/design-system` / `mermaid` 経由）
  - `bun test api/application/app.test.ts api/application/server.test.ts`: **26 pass / 0 fail**（171 expect）。
  - 初期 JavaScript の超過は、専用画面向けの API クライアントと会話の添付プレビューを、利用時に読み込むことで解消した。`bun run bundle:check` は既存の予算で合格（エントリ `54,336 B / 54,484 B`、初期合計 `305,092 B / 305,794 B`、gzip の実測値 / 上限）。
  - Zod 更新に伴う公開スキーマ・文字数制限差分（`48a3e911`）の解消後、`api/application/fixed-input-size.test.ts`・`api/application/toolchain/capability-seed.test.ts`・`api/application/toolchain/requirements-toolchain.test.ts` は **16 pass / 0 fail**（680 expect）。

## 7. `llm-fetch` 除去と `css-what` 解消の実施記録（2026-12-19）

[llm-fetch の削除と旧 web-research 取得経路の廃止設計](llm-fetch-and-web-research-retirement-design-2026-12-19.md)（**DG-W1 = 案 B**）に基づき、`vendor/llm-fetch` と旧 `web-research` / `web.service-search` を廃止し、`packages/dots-mcp` の SSRF URL 検証を自前実装（`node:dns/promises`・`node:net` のみ）へ置換した。

- `bun why llm-fetch` / `bun why cheerio` / `bun why css-what`: すべて lockfile から除去（986 → **971 packages**）。
- `bunfig.toml` の `minimumReleaseAgeExcludes`: `["llm-fetch", "vite", "forma-3d"]` → `["vite", "forma-3d"]`。
- `bun audit --audit-level=high`: **0 vulnerabilities**。
- `bun audit`: **7 → 4 件（moderate 3 / low 1）**。残件はすべてメジャー更新必須の 3 パッケージのみ：
  - `i18next@25.10.10`（moderate 1件、修正は `>=26.3.4`、`@eumenes/design-system` 経由）
  - `minimatch@10.2.3`（moderate 2件、修正は `>=11.0.1` / `>11.0.7`、`@microsoft/api-extractor` 経由）
  - `katex@0.16.47, 0.16.22`（low 1件、修正は `>=0.18.2`、`@eumenes/design-system` / `mermaid` 経由）
- `bun run vendor:check`: **ok（11 tarballs verified）**。
- `bun run build:web && bun run bundle:check`: **ok（`entry: 54,344 B`、`initial: 305,027 B` gzip）**。

## 8. 同一メジャー内の一括更新と未使用依存の削除（2026-12-23）

`minimumReleaseAge = 604800`（7 日待機）を緩めず、同じメジャーの中で最新の版へ更新した。`bun audit` は **4 件（high 2 / low 2）→ 1 件（low 1）**、lockfile のパッケージは 898 → 883 件。

**更新した直接依存**

| 対象 | 更新 |
| --- | --- |
| API | `hono` 4.13.24 → 4.13.27、`google-auth-library` 11.1.0 → 11.4.1、`sharp` 0.35.5 → 0.35.6、`@anthropic-ai/claude-agent-sdk` 0.3.289 → 0.3.348、`@anthropic-ai/sdk` 0.131.0 → 0.137.0 |
| 画面 | `react`・`react-dom` 19.2.7 → 19.3.1、`@tanstack/react-query` 5.101.0 → 5.108.7、`onnxruntime-web` 1.30.0 → 1.31.1、`@openuidev/react-lang` 0.3.0 → 0.4.1、`lucide-react` 0.556.0 → 0.577.0 |
| DesignSystem | `platejs` 53.5.2 → 53.5.8、`@platejs/markdown` 53.3.18 → 53.5.10、`recharts` 3.10.1 → 3.11.3、`katex` 0.16.47 → 0.19.1、`tailwindcss` 4.3.3 → 4.3.5、`tailwind-merge` 3.7.0 → 3.7.3、Radix 7 個 |
| dots-mcp | `@modelcontextprotocol/server` 2.3.1 → 2.5.0、`jose` 6.1.0 → 6.3.1、`standardwebhooks` 1.1.1 → 1.4.2 |
| 開発用 | `@playwright/test` 1.61.1 → 1.66.0（Chromium 160）、`knip` 6.38.0 → 6.56.2、Testing Library、`@types/*`。DesignSystem の `jsdom`・`@types/node` は root と同じ版に揃えた |
| 間接 | `es-toolkit` 1.52.0 → 1.53.1、`parse5` 8.0.1 → 8.1.1（どちらも high の解消） |

`@testing-library/jest-dom` は 6.9.1 に固定した。6.10.0 は、誤った公開として公式に非推奨になっている。

**削除した依存**

- `@modelcontextprotocol/client`：試験 1 本だけが使っていた。既存の `@modelcontextprotocol/sdk` のクライアントに替えた。
- DesignSystem の `@types/katex`（`katex` が型を同梱）と `typescript`（`bun check` は使わない）。
- `overrides` の `ws`：使うパッケージがなくなった。

**据え置いた依存と、上げるための条件**

| 依存 | 現行 → 最新 | 理由 |
| --- | --- | --- |
| `hono` | 4.13.27 → 5.0.3 | `@modelcontextprotocol/sdk` が `^4.11.4` を要求する |
| `@openai/codex-sdk` | 0.160.0 → 0.178.0 | `eumenes-agency` の peer が 0.160.0 固定。agency 側を先に更新する |
| `@playwright/mcp` | 0.0.83 → 0.0.87 | 拡張を探すプロファイルの既定が `Default` 固定に変わり、拡張との通信の版も 2 → 3 に上がった。別のプロファイルに拡張を入れた環境では接続できなくなる。`--profile-dir-name` を渡す設定と、実ブラウザーでの確認が要る |
| `three`・`@types/three` | 0.186 → 0.187 | 環境光の生成（PMREM）と viewport の扱いが変わり、背景とアバターの見た目に影響しうる。見た目の比較とあわせて行う |
| `katex`（間接） | 0.16.x → 0.18.2 以上 | 残る low 1 件。`@platejs/math`・`mermaid`・`micromark-extension-math` の対応待ち |
| `@anthropic-ai/sdk` 1、`lucide-react` 1、`@openuidev/react-lang` 1、`@tanstack/react-table` 9、`jsdom` 31、`@types/node` 26、`@testing-library/jest-dom` 8 | メジャー更新 | 互換性のない変更を含むので、個別に行う |

`api/domains/prototype/runtime` の依存は、独立した lockfile で配布する試作用ランタイムのものなので、今回の対象に含めない。

**検証**：型検査 5,081 ファイル（root）と 344 ファイル（DesignSystem）でエラー 0。DesignSystem の試験 987 件が合格。hono・SDK・sharp などを使う API の試験 141 ファイルは、更新前からの失敗 1 件を除いて合格。ブラウザ試験は CSP・Excalidraw・Google アカウント・調査ノート・グラフと数式・声の検出の 14 件が合格。`recharts` 3.11 は寸法を `clientWidth`・`clientHeight` から読むので、jsdom の試験 2 本の模擬を合わせた（製品コードの変更はない）。Google の実アカウント、Claude・Codex の実接続、実機器の音声では確かめていない。
