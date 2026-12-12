# ST　Steer の追加指示を一度だけ引き渡す

[分担](sessions.md) ／ [AG](agency.md) ／ [DL](dialogue.md)

**初回の推奨は版を据え置くこと。** `eumenes_steer` は実行中の補足の参照を短期間預かる。会話本文、採用した回答、永続的な処理位置は本体が持つ。

## ST1　現在の責務を固定する

開発元の `src/contracts.ts`、`src/inbox.ts` と [agenda-steer.ts](../../api/application/agency/agenda-steer.ts) を合わせて読む。同じ ID・版の再送、同一 ID の内容違い、期限切れ、推論直前の追加、推論中の次の発言、失敗・解放・終了を順に試す。

| 境界 | 検証すること |
| --- | --- |
| `enqueue` と `claim` | 受付済み参照の順序と重複・衝突の区別を維持し、別の run に混ぜない |
| モデルへの受渡し | 本体が現在の本文を読み、失効・忘却したものを送らない。既に渡した補足は元の位置を維持 |
| `settle` と `close` | 呼出し失敗時は解放、成功時は実際に渡した対象を本体で追跡。終了後の遅延応答で別の受付を確定しない |

## ST2　必要な場合に限る改修

開発元の公開型だけで同じ順序と再送時の状態を表せるなら、配布更新・本体削除は0件。表せない遷移が再現した場合は失敗例と契約案を提出する。補足が最終回答に使われたかの判断、権限、永続化、代替の再受付を Steer に追加しない。

開発元は `bun run verify` と `bun run pack:check`。本体では `bun test ./api/application/agency/always-on.test.ts ./api/domains/dialogue/test/steer-settle.test.ts` → `bun run verify -- --domain dialogue --domain conversation --domain inference`。失敗直後に追加指示が届く通し例で消失と二重採用が各0件となることを確認する。AG・DL が既存の統合試験を所有する。
