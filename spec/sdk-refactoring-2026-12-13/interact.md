# BR　Interact の形式変換とブラウザー操作

[分担](sessions.md) ／ [ブラウザーの仕様](../../docs/browser.md) ／ [配布](release.md)

対象は `eumenes_interact/packages/eumenes-interact` と本体の `browser`。初回は現在の操作、承認、完了判定を維持して境界を整理する。ブラウザーに新しい権限を与えない。

## BR1　配布版を基準にする

[provenance](../../vendor/interact/provenance.json) の 0.1.3-eumenes.2、契約版3、core 形式1、採用差分、Skill・配布 manifest の hash を [interact-release.ts](../../api/application/browser/interact-release.ts) と照合する。開発元 0.1.4 が提供する入口の差を記録し、今回の移管に無関係な更新を混ぜない。

## BR2　操作の意味と形式の境界

[interact-inference.ts](../../api/application/browser/interact-inference.ts) の `interactActionSchema`、`interactActionToPart`、`actionHistory` を調べる。開発元の `partCallJsonSchema` と本体の Skill 向け `invoke / reply` の間で、次の変換を固定する。

| 入力 | 保持する結果 |
| --- | --- |
| `reply` と質問文、`invoke` と通常の部品 | 質問は `ask`、部品名と引数は対応する part へ。承認を追加しない |
| `done` と最終文、過去の操作履歴 | 根拠と最終文が失われず、次の入力に既存形式で戻る |
| 壊れた JSON、未知の操作、余分な引数 | 現行と同じ段階で受理・拒否し、不正な入力から実行可能な命令を合成しない |

別の consumer でも同じ変換が必要なら、開発元 `src/adapters/` の明示的な変換として提供する。製品の Skill 表記にだけ依存する部分は本体に残す。[interact-step.ts](../../api/domains/browser/service/interact-step.ts) では既存の `prepareStep`、`parseStep`、`applyResult` を使い、実際の操作・承認・履歴の秘匿・結果の照合は本体に残す。

## BR3　合流

開発元は `bun run verify`、`bun run check:package`。本体では `bun test ./api/application/browser/interact-inference.test.ts ./api/application/browser/interact-migrations.test.ts ./api/application/browser/interact-integration.test.ts` → `bun run verify -- --domain browser --domain collaboration --domain agent-runtime --domain tool-runtime`。`tests/browser/browser-interact.spec.ts` を個別に確認する。

合成ページで承認待ちに中断、再開、取消、古い結果の返却を挟む。未承認の副作用0、重複実行0、partial の保持、会話範囲外の資料返却0を確認する。変換と旧履歴の互換を確認した場合だけ本体の重複処理を除く。復帰は配布物・Skill・manifest・変換処理を一組で戻す。
