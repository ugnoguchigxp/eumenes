# CX　ContextWindow の独立プロジェクト化

[分担](sessions.md) ／ [ME が供給する記憶](memory.md) ／ [DL が組み立てる会話](dialogue.md) ／ [受入](release.md)

**提案**　`eumenes_context`（仮称）から `eumenes-context` を配布する。初版は、入力と制約が同じなら同じ予算・切断位置を返す TypeScript ライブラリ。リポジトリの作成、パッケージ名、配布方法は合意後に確定する。合意前に Eumenes の外へファイルを作らない。

## CX1　現行の計算結果を固定する

[会話入力仕様](../conversation-input-spec-2026-10-26.md)は旧 ContextWindow 仕様の入力構成を更新している。後続の[記憶の共有](../../docs/dialogue.md#専門担当の発言と記憶の共有)も踏まえ、実際の [context-budget.ts](../../api/infrastructure/context-budget.ts) と[既存試験](../../api/domains/inference/test/context-budget.test.ts)を比較基準にする。初版で古いレイアウトや区画を復活させない。

| 公開候補 | 入力 → 出力 | 比較例 |
| --- | --- | --- |
| `estimateTextTokens`、`estimateJsonTokens`、`estimateMessageTokens` | 文字列・構造化データ・メッセージ列 → 見積値 | 日本語、ASCII、絵文字、空列、構造文字、画像、ツール呼出し |
| `planWindow`、`logTargets` | window・固定量・出力予約・既存の配分規則 → `WindowPlan` | 既定値、明示出力、上限、丸め、使用不可の境目 |
| `headWithin` | 文字列・見積上限・省略記号 → text と cut | 空文字、0、境界の1文字前後、サロゲートペア、記号が入らない上限 |
| `exchangeEnd` | role 列・開始・終端 → 次の会話境界 | 先頭が assistant、連続 user、ツール応答、末尾 |

手計算の基準例は `window=32768, fixed=2048, output=8192`。`planned=26214`、`workMin=6553`、`room=9421`、`usable=true`。同じ条件で `fixed=3469` と `3470` を比較し、残量8,000と7,999の境界を固定する。見積値を課金用トークン数に使わない。

## CX2　独立版を作る

| 新規プロジェクト内の配置案 | 担当するもの |
| --- | --- |
| `src/index.ts`、`package.json` | 公開型と関数の一覧、ルートの ESM と型定義。利用者は内部ディレクトリに依存しない |
| `src/estimate.ts`、`src/window.ts`、`src/cut.ts` | 文字・構造・メッセージの見積り、窓の配分、切断位置と会話境界の計算 |
| `test/fixtures/`、`test/consumer/` | CX1 で固定した入出力、梱包した候補を外から利用する試験 |

1. 開発元に公開型・計算・合成 fixture・消費側試験を置く。DB、モデル、時計、ネットワーク、Eumenes の domain への依存を持たせない。数値、丸め、切断単位を維持する。
2. Eumenes に固有の区画・出力予約・係数は明示した互換設定で渡す。呼出し側が値を省略した場合も現在と同じ結果にする。計算途中の定数を両方で管理しない。
3. 旧版の出力を事前に固定し、値と型を比較する。空の consumer で配布物だけから計算できることを示す。型検査・単体・梱包・consumer のコマンドを新規プロジェクトの計画と一緒に確定し、実行したコマンドを H へ渡す。

## CX3　本体から計算を除く

H の受入後、`api/infrastructure/context-budget.ts` を公開型と互換設定を結ぶ入口にする。`TOKEN_ESTIMATE`、`SECTION_LIMITS`、`EVENT_SHARE_OF_LOG` 等の既存の公開定数も移行前の値・型で参照できるようにする。`inference/contracts/context-budget.ts` の公開名は IF が維持する。LARM や Memory に上位の inference 参照を足さない。`api/domains/dialogue/eval/context/experiment.ts` の評価入力が実装本体を含むよう DL が配布物の hash を照合する。

モデルの実容量と接続版は IF、記憶の可視性と版は ME、最近の会話の境界・要約依頼・入力順は DL に残す。共通の履歴圧縮、キャッシュ方針、入力の最適化は初版の同値性を確認した後の研究対象。移行のために要約回数や促しを変えない。

### 合格と復帰

`bun test ./api/domains/inference/test/context-budget.test.ts ./api/domains/inference/test/context-fit.test.ts ./api/domains/larm/test/context-exact.test.ts` → `bun run verify -- --domain larm --domain inference --domain memory --domain dialogue --domain agent-runtime`。DL と同じ合成会話を再生し、各予算、切断位置、順序、本文、参照、使用不可判定の差0件を確認して旧計算を除く。失敗時は入口の実装と H の依存一式を元に戻す。
