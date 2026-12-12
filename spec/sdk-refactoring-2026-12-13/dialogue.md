# DL　会話と専用エージェントから SDK を使う

[分担](sessions.md) ／ [推論](inference.md) ／ [文脈](context.md) ／ [記憶](memory.md) ／ [採用](agency.md)

`api/domains/dialogue/` の変更をこの担当に集約する。利用者の言葉をどの担当が受けるか、どの発言が誰の履歴に残るか、どの返事を確定するかを引き続き所有する。

## DL1　現在の会話を比較できるようにする

[入力の準備](../../api/domains/dialogue/service/generation-prepare.ts#L400)、[会話の組立て](../../api/domains/dialogue/service/conversation-input.ts)、[予算](../../api/domains/dialogue/service/answer-budget.ts)、[専門担当](../../api/domains/dialogue/service/specialist-memory.ts)を通す。主会話、背景、専門担当の三つを別々に固定し、同じレイアウトにそろえない。

- 合成入力は、記憶が無効・空・有効、制約と本人以外の事実、作業中の担当、担当から戻した発言、画面を離れた直後、長い履歴、容量不足、補足の到着を含める。
- 検査するのは message の role・順序・本文、ツール定義、短い参照と版、選択された発言 ID、履歴の区切り、出典、受付・採用結果。固定時計を使い、実際の会話内容を検証記録に残さない。

## DL2　一度に一つの接続を切り替える

| 前提 | 変更 | 維持する処理 |
| --- | --- | --- |
| IF3 の公開型 | `service/context.ts`、`service/index.ts` と生成・専門担当の実行先で推論と採用の型を用途別にする | 権限・期限・取消、ストリームの公開、専門担当の実行元 |
| CX2 の候補受入 | 見積もりと切断の計算は CX の互換入口を呼ぶ。[評価入力一覧](../../api/domains/dialogue/eval/context/experiment.ts)にも候補の識別情報を含める | 話題・時間・担当と履歴境界の保存、独自の指示、`window_too_small` |
| ME2 の候補受入 | 読取り、窓の版検査、明示操作を分離。記憶の整列を会話側で繰り返さない | 短い参照と対象の解決、同じ run の変更に関する現行の例外 |
| AG・ST の互換結果 | 使用済みの補足 ID、質問、採用根拠を公開契約で扱う | 未使用の補足、質問の版、元の宛先、[読者ごとの取扱い](../../docs/dialogue.md#専門担当の発言と記憶の共有) |

同じファイルを複数票が使う場合は順番に適用する。まだ届かない契約は現在の版を使い、各接続を単独で比較する。新しい計画で進行中のアプリや3Dの操作仕様を変更しない。

## DL3　忘却と取消を通しで検査する

[記憶窓の検査](../../api/domains/dialogue/service/memory-window.ts)はストリーム公開前と回答採用時の双方に必要。入力を準備した後、別の run で訂正・忘却し、未公開の句が流れず、最終回答も保存されないことを確認する。追加だけの変更、同じ run の即時操作、何も載せなかった窓では現行の失効判定を維持する。

- 部分　`bun test ./api/domains/dialogue/test/context-inputs.test.ts ./api/domains/dialogue/test/memory-integration.test.ts ./api/domains/dialogue/test/specialist-memory.test.ts ./api/domains/dialogue/test/steer-settle.test.ts`
- 結合　`bun run verify -- --domain dialogue --domain conversation --domain agent-runtime --domain memory --domain inference --domain voice-dialogue`。評価対象一覧が変わる場合は `test/context-eval/freeze.test.ts` と `integrity.test.ts` も確認する。
- 通し　`bun test ./api/application/cli-chat-integration.test.ts ./api/application/agent-attempt-purge.test.ts` と [H の CX＋ME＋DL 経路](release.md)。実画面が必要な検証は別記する。

各接続で未使用になった型・再計算だけを削除する。試験不一致なら該当入口を元の公開型に戻し、後続の接続を含めて再検証する。
