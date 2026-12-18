# 依存パッケージ監査と更新ポリシー（EUM026）

2026年12月19日。[全体課題一覧（2026-12-19）](project-issues-2026-12-19.md)の EUM026 に対する初回監査結果と今後の更新ポリシー。

> **注記**: 本監査は読み取り専用の調査のみを実施しており、`bun audit fix` や依存バージョン変更は行っていない。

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
