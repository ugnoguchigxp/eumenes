# オセロの画面の状態の随時共有と、会話が対戦相手になる対局

2026年12月6日。利用者は2つの検討を依頼した。画面の状態を会話側へ随時共有する方法と、会話が対戦相手として機能する方向性である。着手イベントの共有、合法手と手番の確認、盤面への反映も含む。提案を利用者が「推奨どおり」で合意し、同日に実装した。前提は[会話と一緒に遊ぶ](othello-conversation-play-2026-12-06.md)（画面の着手の通知、`othello_play` による利用者の石の着手）。

## 決定事項

| 事柄 | 決定 |
| --- | --- |
| 対戦相手の方式 | ホストが会話のモデルに合法手から1手を選ばせる（会話の返事に着手の権限は与えない） |
| 手を決められなかったとき（モデル停止・時間切れ・答えが合法手でない） | 相手の番のまま止め、画面の「もう一度考えてもらう」で再試行する。探索AIは代わりに打たない |
| 強さ | 盤面と、合法手ごとの事実（返る石の数・角か・空きの角の隣か・打った後に利用者が置ける場所の数・次に利用者が角を取れるか）だけを渡す。探索AIの評価値は渡さない |
| 1手の上限時間 | 60秒（`OPPONENT_MOVE_MS`） |

## 1. 画面の状態の随時共有

| 部品 | 場所 | 内容 |
| --- | --- | --- |
| Web | `web/src/workspace/useScreenReporter.ts` | 表示中の登録画面の公開状態（段階・表示中の版・選択など。adapterRef は送らない）が変わると、200ms まとめて `PUT /api/conversations/:id/screen` に送る。表示中は30秒ごとに再送し、閉じたら `{closed}` を送る。`screen-observation.ts` は記録の変化を購読者に知らせる |
| 契約 | `screenReportSchema`（`api/domains/dialogue/contracts/specialist.ts`） | `{screen: ScreenObservation}` か `{closed: {sessionId, sequence}}` |
| backend | `api/domains/dialogue/service/screen-presence.ts` | 会話ごとに最新の1件をメモリーに持つ。同じ `sessionId` で `sequence` が古い報告は捨てる（`accepted:false`）。閉じた報告は、保持中と同じ画面セッションのときだけ消す（別のタブが表示中の画面を消さない）。最後の受信から90秒で失効し、報告を受けるたびに失効した会話の分を掃除する。SQLite には保存しない |
| 会話の状態 | `screenLinesInTransaction`（`resource-context.ts`） | 発言に画面の観測が無い run（通知・自発の発話・CLI）は今の画面を使い、`- 今の画面「オセロ」（…内容版 N…）` と書く。画面の domain の事実（送信時の盤面）は、利用者が送信時に見ていたものを伝える行なので、今の画面では出さない（通知や即時回答が自分の盤面を持つ） |

### 盤面を読む即時回答 `othello_board`

| 事柄 | 内容 |
| --- | --- |
| 登録 | `toolchain/binding: othello.board@1`（instant、入力 `builtin:emptyInput`、操作 `othello.board` は読み取り） |
| 結果 | `オセロの盤面（保存済みの対局（画面の表示とは限らない） 版N。…）` から始まる盤面の行。画面が表示中の版は、会話の状態の「今の画面」の行が伝える |

### 通知の重なり

| 事柄 | 内容 |
| --- | --- |
| 仕組み | `Notice.supersedes`（任意）。受け付けるとき、名指しされた同じ会話の通知の run がまだ始まっていなければ `notice_superseded` で取り消す。答え始めた通知と別の会話の通知は止めない（`withdrawQueuedNotice`） |
| オセロ | adapter が会話ごとに最後に送ったオセロの通知の requestId をメモリーに持ち、次の通知（画面の着手・相手の着手）で `supersedes` に書く |

## 2. 会話が対戦相手になる対局

### 流れ

| 段階 | 誰が | 何をする | 確認すること |
| --- | --- | --- | --- |
| 開始 | 画面 → domain | `othello.start` の `opponent: "conversation"` で、画面を開いている会話を相手に保存する。利用者が白なら、会話（黒）の番で止まる | 会話IDがあること（無ければ `othello_opponent_unavailable`） |
| 利用者の着手 | 画面 → domain | `othello.move` を保存する。相手が会話なら探索AIを動かさず、相手の番で止める | 版・利用者の手番・合法手 |
| 着手イベントの共有 | adapter | 同じトランザクションで手を選ぶ仕事 `othello.opponent-move`（dedupe `othello-opponent:<版>`）を積む。この手の画面の通知は出さない（会話の手と一緒に伝える） | 相手の番か（`awaitingOpponentInTransaction`） |
| 合法手と手番の確認 | 仕事 → domain | `opponentTurnInTransaction(版)` が、盤面の行（利用者の置ける場所は含めない）と、合法手ごとの事実を作る | 版が積んだときのままか（違えば stale で終わる） |
| 手を選ぶ | 仕事 → モデル | 利用者操作の制御（`captureUserControlInTransaction`、route `subagent`＝会話の設定済みモデル）で、出力 schema `{cell: 合法手の列挙, remark}` の答えを1つ得る。指示は `othello.contexts.opponent` | schema、合法手の列挙、60秒 |
| 盤面への反映 | domain | `opponentMoveInTransaction({revision, cell, remark})` で置き、利用者に合法手が戻るか、終局するか、利用者がパスして会話の番に戻るまで進める。受付記録は `opponent:<版>`（再実行で二度置かない） | 版（進んでいれば `revision_conflict` で選んだ手を捨てる）・相手の手番・合法手 |
| 会話への共有 | 仕事 | 同じトランザクションで通知 `othello-opponent:<版>`（savepoint 内。通知が拒まれても手は残り、警告 `othello.notice_failed` だけ）。利用者がパスして再び会話の番なら次の仕事を積み、その途中では通知せず、利用者に手番が戻るか終局した時点でまとめて1件通知する | — |
| 失敗 | 仕事 → domain | `opponentStalledInTransaction(版, コード)` で保存状態に `stalled` を書く（版は進めない。保存できる形 `^[a-z_]+$` でないコードは `othello_opponent_failed`）。警告ログ `othello.opponent_failed` はコードだけ | — |
| 再試行 | 画面 → domain | `othello.retry-opponent`（`{expectedRevision}`）が `stalled` を外して版を進め、仕事を積み直す | 版・止まっていること（違えば `othello_not_opponent_turn`） |
| 画面 | Web | 変更通知で読み直す。相手の番は「会話が考えています…」、止まったら「会話が手を決められませんでした」と再試行のボタン | — |

### 文面

相手の着手の通知（進行中・利用者の置ける場所は含めず、読み上げないよう指示する）:

```
【通知】オセロの対局（相手はあなた）で、あなたの手が盤面に置かれた（対局 版3）。流れ: 利用者が d3 に置き1枚返した → あなたが c3 に置き1枚返した。
あなたが手を選んだときのメモ: 中央を保つ
オセロの盤面（保存済みの対局 版3。列a–hは左から、行1–8は上から。黒●が利用者、白○があなた（この対局の利用者の相手）、・は空き）
…
手数 2、石の数 利用者 3・あなた 3。利用者の番
…
利用者に、あなたが置いた手を一、二文で伝えてください。利用者の置ける場所は画面に表示されているため、利用者がどこに置けるかは読み上げたり列挙したりしない。この通知への返事では石を置かない。
```

終局時は「利用者に、あなたが置いた手と終局の結果を一、二文で伝えてください。この通知への返事では石を置かない。」とする。

手を選ぶ呼び出しの入力（盤面の行に続けて。`角`・`空きの角の隣`・`次に利用者が角を取れる` は該当するときだけ出す）:

```
あなたの置ける場所 3か所:
- c3: 返る石 1枚、置いた後に利用者が置ける場所 4か所
- e3: 返る石 1枚、置いた後に利用者が置ける場所 5か所
- c5: 返る石 1枚、置いた後に利用者が置ける場所 5か所
```

盤面の行の手番は、会話が選んでいる間は `あなたの番（手を選んでいるところ）`、止まっているときは `あなたの番（前回は手を決められなかった。利用者が画面で頼み直すと、もう一度選ぶ）`。

### 構成

| 部品 | 場所 | 内容 |
| --- | --- | --- |
| 保存状態 | `GameState.opponent?: {conversationId, stalled?}` | 保存済み JSON の任意項目（migration なし）。無ければ従来の探索AI |
| 画面のデータ | `OthelloBoardData.opponent`・`opponentState` | `search`／`conversation`、`thinking`／`stalled`／null |
| 仕事 | `api/application/othello/othello-opponent.ts` | queue の handler。`replay_safe`・`maxAttempts: 2` で、選んでいる途中に再起動したら同じ版のまま一度だけ選び直す。選べなかった試行は再試行しない（`classify: fail`） |
| adapter | `api/application/othello/othello-adapter.ts` | 操作 `othello.retry-opponent`・`othello.board` を追加。queue と inference が無い環境では会話を相手にした対局を始めない。commit 後の処理は操作IDごとに持ち、ledger が `afterCommit(操作ID)` で渡す（速い2手目が拒まれても1手目の通知は消えない） |
| 利用者の石を会話が置く `othello_play` | domain | 会話が相手の対局では `othello_not_available_against_you` で断る |
| 登録 | `othello.bundle.json` | `schema:othello-start@2`（`opponent` 任意）、`schema:othello-retry@1`、`artifact:othello.board@2`（開始の schema と再試行の操作）、`binding:othello.open@2`、`toolchain:othello.open@3`、`othello.board@1` 一式 |
| 画面部品 | `OthelloBoard`（design-system）、`OthelloBoardView`（artifact-ui）、`web/src/domains/othello/toolchain-adapter.ts` | 次の対局の相手の選択（`RadioButtonGroup`）、相手の名前（`AI`／設定の `agentName`、未設定時は `Eumenes`）、考え中・止まった表示、再試行のボタン。盤面を止めるのは画面自身の送信中だけ（変更通知による再読込では止めない） |
| SystemContext | `api/domains/othello/contexts/opponent.context.toml` | 手を選ぶ指示。例示は書かない |

## 検証

| 段階 | 試験 | 状態 |
| --- | --- | --- |
| domain | `api/domains/othello/test/othello.test.ts`（相手の番で止まる、合法手ごとの事実、古い版の手を捨てる、再実行で二度置かない、止まる・再試行、白で始めると会話が先、会話IDが無ければ始めない、`othello_play` を断る） | 固定試験済み |
| 画面の状態 | `api/domains/dialogue/test/screen-presence.test.ts`（古い報告を捨てる、閉じる、90秒で失効）、`web/src/workspace/useScreenReporter.test.tsx`（変化ごとに一度、再送、閉じる、adapterRef を送らない） | 固定試験済み |
| 結合 | `api/application/othello/othello.test.ts`（会話相手の対局を画面から始めて打つと、モデルの選んだ合法手が置かれ、通知が1件届く。合法手でない答えで止まり、再試行で置かれる。`othello_board` の結果。今の画面が通知の状態に入り、閉じると消える。新しい通知が未着手の通知を取り下げる） | 固定試験済み |
| 画面部品 | `packages/design-system/src/components/OthelloBoard/OthelloBoard.test.tsx` | 固定試験済み |
| 実モデル | 検証用の会話で、利用者の着手 → 会話の手 → 会話の発話を3往復 | 未実施 |
