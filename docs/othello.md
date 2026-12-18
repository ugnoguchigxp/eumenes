# オセロ

普段の会話で「オセロを開いて」と送るか、右上の「アーティファクトを開く」から「オセロ」を選ぶ。保存済みの対局があればその盤面を表示する。着手と新しい対局の開始は盤面で操作する。着手は会話に頼むこともできる（[会話と一緒に遊ぶ](#会話と一緒に遊ぶ)）。

## 遊び方

| 画面の要素 | 内容 |
| --- | --- |
| 得点 | あなた（黒か白）とAIの石の数 |
| 状態の行 | 「あなたの番です。置ける場所はN か所です」、AIの応答待ちは「AIが考えています…」、終局後は「あなたの勝ちです（36対28）」「AIの勝ちです」「引き分けです」 |
| 直前の手 | 利用者の最後の着手から後の出来事。例「AIが c5 に置き、1枚返しました」「あなたは置ける場所がないため、パスしました」 |
| 盤面 | 列 a–h（左から）、行 1–8（上から）。置けるマスに点を出し、押せるのはそのマスだけ。直前の手を枠で囲み、返った石を回転させる |
| 新しい対局 | 「黒（先手）で新しい対局」「白（後手）で新しい対局」。白を選ぶとAIが先に1手打った盤面から始まる。進行中の対局は確認なしで置き換わる |

まだ対局を保存していない間は、利用者が黒の初期盤面を出す。

## 会話と一緒に遊ぶ

会話は利用者の側に立つ。対戦相手は探索AIのまま。[設計](../spec/othello-conversation-play-2026-12-06.md)

| 場面 | 動き |
| --- | --- |
| 画面で打つ・新しい対局を始める | 画面を開いている会話（Web では `main`）に通知が届き、会話が一、二文で反応する。通知には打った手と、探索AIの応答まで進めた盤面が入る（利用者の置ける場所は画面に表示済みのため含めず、読み上げない）。相手・開始・終局に応じて案内の指示を切り替える。通知への返事では石を置かない |
| 会話で「d3に置いて」「いい手を選んで打って」 | 会話が `othello_play`（即時回答型）で利用者の石を置く。backend が版・手番・置けるかを確かめ、探索AIの応答まで進めた盤面（利用者の置ける場所は含めない）をその場で返す。開いている盤面は変更通知で読み直す |
| 置けない・版が古い・終局 | 石を置かず、理由と今の盤面を返す。会話は自分から置き直さず、利用者に確かめる |
| 話しかける | 送信時の画面の版と保存版が一致すれば、盤面を会話の入力に入れる（従来どおり） |
| 「今何対何？」「どこに置ける？」 | オセロの画面を表示中に、会話が `othello_board`（即時回答型）で保存済みの盤面を読んで答える |
| 画面の状態 | Web は表示中の画面の状態（段階・表示中の版）を変化のたびに backend へ送る。通知や会話の自発の発話でも、会話の状態に「今の画面「オセロ」（…内容版 N）」が入る。[画面の状態の随時共有](../spec/othello-sharing-and-opponent-2026-12-06.md) |

盤面読み取りと着手の説明は、その会話でオセロの画面を表示できている間に提示する。画面を閉じたら対局用の推論と通知を止め、直近履歴と要約には「対局したことと（終局していれば）試合の結果」の1行だけを残す。相手の手が未確定なら、画面を開き直して「もう一度考えてもらう」で再試行できる。[開閉と記憶の設計](../spec/othello-conversation-scope-and-memory-2026-12-06.md)・[閉鎖後の履歴整理](../spec/board-game-post-close-context-2026-12-06.md)

## 会話（エージェント）と対局する

新しい対局を始めるとき、画面で相手を「AI（探索）」か設定済みのエージェント名（未設定時は `Eumenes`）から選ぶ。エージェントを選ぶと、画面を開いている会話がその対局の相手になる。[設計](../spec/othello-sharing-and-opponent-2026-12-06.md)

| 場面 | 動き |
| --- | --- |
| エージェントの番 | 盤面を相手の番で保存し、会話の設定済みモデルに、盤面と置ける場所ごとの事実（返る石の数・角か・空きの角の隣か・打った後に利用者が置ける場所の数・次に利用者が角を取れるか）を渡す。モデルは置ける場所の中から1手と選んだ理由のメモを答える。画面は「`<エージェント名>`が考えています…」 |
| エージェントの手が決まった | backend が版・手番・置けるかを確かめて置き、利用者に合法手が戻るまでパスを進める。利用者がパスして連続手番になったときは途中では通知せず、利用者に手番が戻るか終局した時点でまとめて通知する。通知には利用者の置ける場所を含めず、読み上げない。会話に「あなたの手が盤面に置かれた」通知が届き、自分の口調で一、二文で伝える。利用者の直前の手は同じ通知にまとめる |
| 手を決められなかった | モデルの停止・60秒の時間切れ・置ける場所以外の答えでは、相手の番のまま止める。画面に「`<エージェント名>`が手を決められませんでした」と「もう一度考えてもらう」が出る。探索AIは代わりに打たない |
| 待つ間に盤面が進んだ | 新しい対局を始めた場合など、会話が選んだ手は置かずに捨てる |
| 会話に石を置いてと頼む | エージェントが相手の対局では `othello_play` は利用者の石を置かず、画面で置くよう伝える |

## ルール

| 場面 | 扱い |
| --- | --- |
| 合法手 | 空きマスに置き、8方向のどれかで相手の石の連続を自分の石で挟むときだけ置ける。挟んだ列はすべて返す |
| パス | 手番の側に合法手がなく、相手にあれば自動でパスし、直前の手に表示する。利用者のパスも同じ（パスの操作はない） |
| 終局 | 両者とも合法手がないとき（盤面が埋まった、片方の石がなくなった場合を含む） |
| 勝敗 | 終局時の石の数で決める。同数は引き分け。空きマスは数えない |

利用者が置くと、backend がその1手の後、利用者に合法手が戻るか終局するまで AI の手とパスを続けて進め、まとめて1回で保存する。

## AI

固定の深さ4の alpha-beta 探索（`apps/othello/domain/service/ai.ts`）。局面の評価は次の合計。

| 要素 | 内容 |
| --- | --- |
| 位置 | マスごとの重み。角 +100、角に接する斜め −50・辺 −20 など。角が埋まると、その角に接するマスの減点を外す |
| 着手可能数 | (自分の合法手 − 相手の合法手) × 5 |
| 終局 | 石の数の差だけで決め、勝ちを ±10,000 で他より優先する |

同じ評価の手は、重みの高い順・マスの番号順で最初のものを選ぶ。乱数は使わず、同じ局面では同じ手を返す。

## 保存と登録

| 項目 | 内容 |
| --- | --- |
| domain | `apps/othello/domain`（tier 0、依存なし）。ルール・AI・進行・保存を持つ |
| 保存 | `othello_games`（進行中の1局、`id='current'`、盤面・手番・全手順・会話が相手のときはその会話と止まった理由を JSON で保存）と `othello_operations`（操作の受付記録）。migration `othello/0001-games` |
| 長期メモリー | 記憶が有効なら、終局の書き込みで勝敗と双方の最終石数を1件保存する。次の対局を始めても結果は `read_memory` で確認できる。盤面・着手途中の発言・ツールの記録は会話履歴から参照する |
| 書き込み | `othello.move`（`{expectedRevision, cell}`）、`othello.start`（`{expectedRevision, userColor, opponent?}`）、`othello.retry-opponent`（`{expectedRevision}`）。画面からだけ受け付け、表示中の版と違えば `revision_conflict` で拒否して画面が読み直す。同じ操作IDの再送は最初の結果を返す。会話からは `othello.play`（`{cell, revision}`、即時回答型）で利用者の石だけを置く |
| 着手の通知 | 画面の操作に付いた会話ID（`ToolchainActionEventV1.conversationId`）へ、commit 後に `dialogue.notify`（requestId `othello-screen:<操作ID>`）。再送と会話IDの無い操作は通知しない。会話が相手の対局では、利用者の手は会話の手の通知（`othello-opponent:<版>`）にまとめる。まだ答え始めていない前の通知は、新しい通知が取り下げる。失敗は `othello.notice_failed` の警告だけで、着手は残る |
| 会話の手 | queue の仕事 `othello.opponent-move`（`apps/othello/application/othello-opponent.ts`）。指示は `apps/othello/contexts/opponent.context.toml`。失敗は `othello.opponent_failed` の警告（コードだけ） |
| 拒否コード | `othello_illegal_move`、`othello_not_user_turn`、`othello_not_opponent_turn`、`othello_opponent_unavailable`、`othello_game_over`、`invalid_othello_input` |
| 登録 | `apps/othello/othello.bundle.json`、`artifact:othello.board@2`（上部メニューの入口。相手の選択と再試行）、`adapter:othello@1`、`query:othello.game@1`、`toolchain:othello.play@2`（`binding:othello.play@1`、instant、入力 `builtin:othelloPlay`）、`toolchain:othello.board@2`（`binding:othello.board@1`、instant、読み取り）。OpenUI の `othello-board` view（`apps/othello/web/view.tsx`）がアプリの部品 `OthelloBoard` を呼ぶ。Web adapter は `apps/othello/web/toolchain-adapter.ts` |
| 会話から表示 | 会話が画面を開く意図を `open_artifact` と判定し、公開中の `artifact:othello.board@2` を Web に渡す。[会話から登録済みの画面を開く](../spec/conversation-artifact-open-2026-12-06.md) |
| ツールチェーンからの実行 | `toolchain:othello.open@4` と `binding:othello.open@2` が `tool:othello.open@1` を既存 adapter の読み取り操作へ接続する。[担当の画面を開く共通経路](assignments.md#担当の画面を開く) |

## 検証

| 種類 | 試験 | 状況 |
| --- | --- | --- |
| domain | `apps/othello/domain/test/othello.test.ts`（合法手・8方向の反転・AIのパス・利用者のパスと終局・全滅・満盤の引き分け・角の選択・AIとの対局を最後まで・版と再送） | 固定試験済み |
| HTTP 結合 | `apps/othello/application/othello.test.ts`（入口・source・着手・再送・版の競合・不正手・白で開始） | 固定試験済み |
| 会話から開く | `apps/othello/application/othello.test.ts`（普段の会話の表示要求、登録機能として依頼した場合の実行、保存済み盤面との照合） | 固定試験済み |
| 会話と一緒に遊ぶ | `apps/othello/domain/test/othello.test.ts`（結果文・拒否文・拒否で保存が変わらない・通知文の置ける場所非表示と読み上げ禁止・相手/場面別の指示出し分け）、`apps/othello/application/othello.test.ts`（画面の着手の通知が一度だけ届く・会話IDの無い操作は通知しない・`othello_play` で置く・古い版は置かない）、`web/src/domains/toolchain-artifacts/dispatcher.test.ts`（操作に会話ID） | 固定試験済み。実モデルでの通し確認は未実施 |
| 会話（エージェント）と対局する・画面の状態の共有 | `apps/othello/domain/test/othello.test.ts`（空きの角の隣・次手角奪取の事実、終局通知）、`apps/othello/application/othello.test.ts`（利用者パス連続手番での途中通知抑止とまとめ通知）、`api/domains/dialogue/test/screen-presence.test.ts`、`web/src/workspace/useScreenReporter.test.tsx`、`apps/othello/web/toolchain-adapter.test.tsx`（エージェント名の反映と既定値 `Eumenes`）（内訳は[設計](../spec/othello-sharing-and-opponent-2026-12-06.md#検証)） | 固定試験済み。開発環境で実モデルとの終局、結果の保存、閉じた後のモデル入力を確認済み。[通し確認](../spec/othello-conversation-scope-and-memory-2026-12-06.md#開発環境での通し確認) |
| 部品 | `apps/othello/components/OthelloBoard/OthelloBoard.test.tsx`（相手の選択・エージェント名表示・考え中・再試行を含む） | 固定試験済み |
| ブラウザ | `tests/browser/othello.spec.ts`（実際のルールとAIで最後まで対局、AIのパス、利用者のパスと終局、390px・1440px の明暗）。画像は git 管理外の `verification-reports/images/othello-2026-12-06/` | 固定試験済み |

2026-12-06 の開発環境での通し確認では、最初の2回は担当検索の前に確認質問が返った。機能名で登録済みの担当を探すよう会話の指示を補い、同じ「オセロの対局画面を出してください。」で `othello.open` の選択と Web での64マス表示を確認した。表示前後で保存済みの版30と盤面データが一致した（run `fbf8bb51-6baf-48a4-acdf-0a60670a5cc4`）。

同日の普段の会話（`main`）で「オセロを開いて」を確認した3回は、いずれも盤面が開かなかった。初回は開発の受付に回ったため、画面を開くだけの依頼は通常の会話に渡すよう指示を補った。反映後も、以前案内した外部ページや過去の実行を根拠に返答し、担当検索と画面を開く合図は出なかった（最終 run `71303caa-6ec9-4609-a2d0-6789b9c2094e`）。

表示専用の経路を実装して反映した後、12時36分（日本時間）に、普段の会話（`main`）で「オセロを開いて」と一度送信して盤面が開くことを確認した。画面に表示された64マスすべてが保存版30（60手）と一致し、表示前後で保存版と盤面データも一致した（run `0fca74af-c563-4933-9e76-6f5806f4625f`）。

```sh
bun run verify -- --domain othello
bun test apps/othello/application/othello.test.ts
bunx playwright test tests/browser/othello.spec.ts
```
