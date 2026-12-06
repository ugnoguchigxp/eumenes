# オセロ

普段の会話で「オセロを開いて」と送るか、右上の「アーティファクトを開く」から「オセロ」を選ぶ。保存済みの対局があればその盤面を表示する。着手と新しい対局の開始は盤面で操作する。

## 遊び方

| 画面の要素 | 内容 |
| --- | --- |
| 得点 | あなた（黒か白）とAIの石の数 |
| 状態の行 | 「あなたの番です。置ける場所はN か所です」、AIの応答待ちは「AIが考えています…」、終局後は「あなたの勝ちです（36対28）」「AIの勝ちです」「引き分けです」 |
| 直前の手 | 利用者の最後の着手から後の出来事。例「AIが c5 に置き、1枚返しました」「あなたは置ける場所がないため、パスしました」 |
| 盤面 | 列 a–h（左から）、行 1–8（上から）。置けるマスに点を出し、押せるのはそのマスだけ。直前の手を枠で囲み、返った石を回転させる |
| 新しい対局 | 「黒（先手）で新しい対局」「白（後手）で新しい対局」。白を選ぶとAIが先に1手打った盤面から始まる。進行中の対局は確認なしで置き換わる |

まだ対局を保存していない間は、利用者が黒の初期盤面を出す。

## ルール

| 場面 | 扱い |
| --- | --- |
| 合法手 | 空きマスに置き、8方向のどれかで相手の石の連続を自分の石で挟むときだけ置ける。挟んだ列はすべて返す |
| パス | 手番の側に合法手がなく、相手にあれば自動でパスし、直前の手に表示する。利用者のパスも同じ（パスの操作はない） |
| 終局 | 両者とも合法手がないとき（盤面が埋まった、片方の石がなくなった場合を含む） |
| 勝敗 | 終局時の石の数で決める。同数は引き分け。空きマスは数えない |

利用者が置くと、backend がその1手の後、利用者に合法手が戻るか終局するまで AI の手とパスを続けて進め、まとめて1回で保存する。

## AI

固定の深さ4の alpha-beta 探索（`api/domains/othello/service/ai.ts`）。局面の評価は次の合計。

| 要素 | 内容 |
| --- | --- |
| 位置 | マスごとの重み。角 +100、角に接する斜め −50・辺 −20 など。角が埋まると、その角に接するマスの減点を外す |
| 着手可能数 | (自分の合法手 − 相手の合法手) × 5 |
| 終局 | 石の数の差だけで決め、勝ちを ±10,000 で他より優先する |

同じ評価の手は、重みの高い順・マスの番号順で最初のものを選ぶ。乱数は使わず、同じ局面では同じ手を返す。

## 保存と登録

| 項目 | 内容 |
| --- | --- |
| domain | `api/domains/othello`（tier 0、依存なし）。ルール・AI・進行・保存を持つ |
| 保存 | `othello_games`（進行中の1局、`id='current'`、盤面・手番・全手順を JSON で保存）と `othello_operations`（操作の受付記録）。migration `othello/0001-games` |
| 書き込み | `othello.move`（`{expectedRevision, cell}`）、`othello.start`（`{expectedRevision, userColor}`）。画面からだけ受け付け、表示中の版と違えば `revision_conflict` で拒否して画面が読み直す。同じ操作IDの再送は最初の結果を返す |
| 拒否コード | `othello_illegal_move`、`othello_not_user_turn`、`othello_game_over`、`invalid_othello_input` |
| 登録 | `othello.bundle.json`、`artifact:othello.board@1`（上部メニューの入口）、`adapter:othello@1`、`query:othello.game@1`。OpenUI の `othello-board` view が DesignSystem の `OthelloBoard` を呼ぶ。Web adapter は `web/src/domains/othello/toolchain-adapter.ts` |
| 会話から表示 | 会話が画面を開く意図を `open_artifact` と判定し、公開中の `artifact:othello.board@1` を Web に渡す。[会話から登録済みの画面を開く](../spec/conversation-artifact-open-2026-12-06.md) |
| ツールチェーンからの実行 | `toolchain:othello.open@1` と `binding:othello.open@1` が `tool:othello.open@1` を既存 adapter の読み取り操作へ接続する。[担当の画面を開く共通経路](assignments.md#担当の画面を開く) |

## 検証

| 種類 | 試験 | 状況 |
| --- | --- | --- |
| domain | `api/domains/othello/test/othello.test.ts`（合法手・8方向の反転・AIのパス・利用者のパスと終局・全滅・満盤の引き分け・角の選択・AIとの対局を最後まで・版と再送） | 固定試験済み |
| HTTP 結合 | `api/application/othello/othello.test.ts`（入口・source・着手・再送・版の競合・不正手・白で開始） | 固定試験済み |
| 会話から開く | `api/application/othello/othello.test.ts`（普段の会話の表示要求、登録機能として依頼した場合の実行、保存済み盤面との照合） | 固定試験済み |
| 部品 | `packages/design-system/src/components/OthelloBoard/OthelloBoard.test.tsx` | 固定試験済み |
| ブラウザ | `tests/browser/othello.spec.ts`（実際のルールとAIで最後まで対局、AIのパス、利用者のパスと終局、390px・1440px の明暗）。画像は `spec/verification/othello-2026-12-06/` | 固定試験済み |

2026-12-06 の開発環境での通し確認では、最初の2回は担当検索の前に確認質問が返った。機能名で登録済みの担当を探すよう会話の指示を補い、同じ「オセロの対局画面を出してください。」で `othello.open` の選択と Web での64マス表示を確認した。表示前後で保存済みの版30と盤面データが一致した（run `fbf8bb51-6baf-48a4-acdf-0a60670a5cc4`）。

同日の普段の会話（`main`）で「オセロを開いて」を確認した3回は、いずれも盤面が開かなかった。初回は開発の受付に回ったため、画面を開くだけの依頼は通常の会話に渡すよう指示を補った。反映後も、以前案内した外部ページや過去の実行を根拠に返答し、担当検索と画面を開く合図は出なかった（最終 run `71303caa-6ec9-4609-a2d0-6789b9c2094e`）。

表示専用の経路を実装して反映した後、12時36分（日本時間）に、普段の会話（`main`）で「オセロを開いて」と一度送信して盤面が開くことを確認した。画面に表示された64マスすべてが保存版30（60手）と一致し、表示前後で保存版と盤面データも一致した（run `0fca74af-c563-4933-9e76-6f5806f4625f`）。

```sh
bun run verify -- --domain othello
bun test api/application/othello/othello.test.ts
bunx playwright test tests/browser/othello.spec.ts
```
