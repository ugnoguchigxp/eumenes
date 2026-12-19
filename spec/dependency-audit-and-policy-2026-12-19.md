# 依存パッケージ監査と更新ポリシー（EUM026）

2026年12月19日。[全体課題一覧（2026-12-19）](project-issues-2026-12-19.md)の EUM026 に対する初回監査結果と今後の更新ポリシー。

> **更新結果（2026-12-19 実施済み）**: critical / high の全 25 件（critical 4 / high 21）を同一メジャー更新・`overrides` で解消済み（`bun audit --audit-level=high` → **0 件**）。`minimumReleaseAgeExcludes` の緩和は不要だった（下記 §5）。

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
  - `bun run bundle:check`: **超過検出** — `entryGzip: 55,023 B`（記録値 `53,416 B` / 上限 `54,484 B`、+539 B）、`initialGzip: 312,903 B`（記録値 `299,799 B` / 上限 `305,794 B`、+7,109 B）。`zod@4.6.7` / `vite@8.4.4` および並行作業中の Web 変更を含むため、`scripts/bundle-budget.json` は無断更新せず再記録可否を確認待ちとする。
  - `bun test packages/coding-runner/test/claude-service.test.ts packages/dots-mcp/ api/domains/excalidraw/test/`: **37 pass / 0 fail**。
  - `bun x vitest run web/src/workspace/useSpecialistWorkspace.test.tsx`: **13 / 13 pass**（`vitest@4.1.12`）。
