# `vendor/*.tgz` 統合方式の見直し設計

2026年12月19日　**第1稿（合意待ち）**。[プロジェクト全体改善計画](project-improvement-plan-2026-12-19.md) Phase 4-1 の比較設計メモ。

## 1. 現行インベントリ（2026-12-19 実測）

[package.json](../package.json) は **12 件** の内部パッケージを `file:vendor/.../*.tgz` として参照している（`dependencies` 10 件、`optionalDependencies` 1 件、`devDependencies` 1 件）。

| パッケージ | 種別 | `vendor/` 容量 | 更新頻度・特徴 |
| --- | --- | ---: | --- |
| `eumenes-agency` | dep | 1.9 MB | **最高頻度**。`0.1.10` → `0.1.26` まで十数回のパッチ適用・再パック・正規化・SHA-256 照合（[vendor/agency/README.md](../vendor/agency/README.md)） |
| `eumenes-memory` | dep | 284 KB | 中〜高頻度 |
| `eumenes-memory-host` | dep | 236 KB | 中頻度 |
| `eumenes-memory-schema8` | devDep | （同上ディレクトリ） | 互換試験用の固定スキーマ |
| `eumenes-curiosity` | optionalDep | 100 KB | 中〜高頻度 |
| `eumenes-world-model` | dep | 304 KB | 低〜中頻度 |
| `eumenes-interact` | dep | 312 KB | 低頻度 |
| `eumenes-thought-plan` | dep | 108 KB | 低頻度 |
| `eumenes-pipeline` | dep | 28 KB | 低頻度 |
| `eumenes-steer` | dep | 12 KB | 低頻度 |
| `llm-fetch` | dep | 416 KB | 低頻度（`bunfig.toml` 待機例外対象） |
| `eumenes-skill-smith` | dep | **22 MB** | 大容量データ（`seeds/ruri-catalog.sqlite` 等）同梱が容量の主因 |

## 2. 統合方式の 3 案比較

| 観点 | 案 A: `packages/` ワークスペース統合 | 案 B: submodule / ローカル参照＋リリース時パック | 案 C: 現行 `.tgz` 運用の 1 コマンド自動化 |
| --- | --- | --- | --- |
| 変更・デバッグ速度 | ◎ 即座に編集・型検査・テスト可能 | ○ ソース編集可能だが上流 sync が必要 | △ 毎回 patch → pack → normalize → sha256 |
| リポジトリ独立性 | △ Eumenes 側が正本になる（別 repo と二重管理リスク） | ◎ 上流 repo 独立を維持 | ◎ 現行どおり完全独立・再現可能 |
| パッチ積み上げ摩擦 | ◎ ゼロ | ○ 通常のブランチ／PR で管理 | △ 解消はされない（手間のみ軽減） |
| 単体再現性・SHA 検証 | ○ lockfile / git commit で再現 | ○ submodule commit + pack 時 SHA | ◎ `manifest.json` + `.sha256` で厳密 |
| `bun install` 影響 | ◎ 余計な tgz 解凍なし | ○ 初期化手順が 1 工程増える | △ tgz 差し替えごとに `bun.lock` 差分大 |

## 3. 推奨案（ハイブリッド分割）

1. **高頻度パッケージ（`eumenes-agency` を最優先、次いで `eumenes-curiosity` / `eumenes-memory`）**:
   - **別リポジトリとの共有予定がある場合 → 案 B**（上流ソースをsubmoduleまたは明示参照にし、確定時のみ `.tgz` 化する）。
   - **Eumenes 専用に収束しつつある場合 → 案 A**（`packages/` へ移し Bun workspaces として直接保守する）。
2. **低頻度・安定パッケージ（`pipeline`, `steer`, `thought-plan`, `interact`, `world-model`, `llm-fetch` 等）**:
   - **案 C** を維持し、パッチ適用・pack・正規化・SHA-256・`manifest.json` 更新・`package.json` 更新を 1 コマンドに集約する。
3. **`vendor/skill-smith`（22 MB）**:
   - シード DB（`ruri-catalog.sqlite` 等）をパッケージ実行コードから分離し、再生成スクリプトまたは外部配布物として扱う案を別途評価する（`.git` 容量抑制にも直結）。

## 4. 案 C 基盤の実装記録（2026-12-19）

- [scripts/vendor-check.ts](../scripts/vendor-check.ts)（`bun run vendor:check`）を追加し、`package.json` の全 12 件の `file:vendor/.../*.tgz` について実在・`.sha256`・`manifest.json`（`sha256`・サイズ・`patchSha256`）を自動検証できるようにした。
- 実リポジトリで `vendor-check ok (12 tarballs verified)`、`scripts/vendor-check.test.ts` で **3 pass / 0 fail** を確認。

## 5. 合意待ち事項（DG-4）

- `eumenes-agency` の上流リポジトリを今後も独立運用するか、Eumenes `packages/` へ統合するか（案 A vs 案 B）。
- `eumenes-memory` / `eumenes-curiosity` も同じ方式に揃えるか、まず `eumenes-agency` 単体で先行実施するか。
