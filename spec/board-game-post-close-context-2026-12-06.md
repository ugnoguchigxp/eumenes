# 盤面ゲーム（オセロ・チェス）の閉鎖後コンテキスト整理とチェスの統一

> 2026年12月20日追記。長期保存と閉鎖後の会話への結果の引き継ぎは[ゲーム結果の新方針](game-results-on-request-2026-12-20.md)に変更した。以下は当初の設計。

2026年12月6日。オセロとチェスの画面を開いて遊んでいる最中は会話コンテキストを節約せずそのまま渡し、画面を閉じたあとは「対局したことと試合の結果」だけを残して盤面・ツール記録・途中の細かいやり取りを残さない仕組みに合意した。あわせて、チェスドメインの閉鎖時遮断・終局結果メモリー保存・読み上げ抑止をオセロと同等の水準に揃える。

## 目的と方針

| 局面 | 扱い |
| --- | --- |
| 画面を開いて対局中 | 盤面（チェスは FEN・棋譜も含む）、対局中の発話、通知返答、ツール記録を一切削らずそのまま `recent` に渡す |
| 画面を閉じたあと | `## State`・ツール候補・遅延通知・対戦相手推論を遮断する。`recent` および圧縮要約（`## Summary`）では、閉じた画面セッションの細かいやり取りと `toolCalls` を除外し、「対局したこと＋（終局していれば）試合の結果」の1行だけを残す。チャット画面（UI）のメッセージ履歴自体は保持する |
| 長期メモリー（`## Memory`） | `history_only` により対局中の雑談は自動抽出から除外し、終局した瞬間にだけ勝敗結果（オセロ・チェス各1件）を確定事実として保存する |

## 1. 閉じた画面セッションの履歴折りたたみ（オセロ・チェス共通）

### データの保持（`conversation` ドメイン）
- `UtteranceScreenScope`（`{ artifactRevisionId, sessionId, title, outcomes?: string[] }`）を追加し、`conversation_utterances` テーブルへ `screen_scope_json` 列を追加する（migration `conversation/0024-utterance-screen-scope`）。
- 受付（`intake.ts`）・応答確定（`generation-settle.ts`）・途中配送（`delivery-record.ts` / `executor-delegation.ts`）で、`historyOnlyScreenScope`（`conversationScreen` かつ `memory: "history_only"` の画面）を判定して `screenScope` を保存する。
- 終局遷移時の同一書き込みトランザクション内で `recordScreenOutcomeInTransaction` を呼び、対象画面セッションの最新発話の `screen_scope_json.outcomes` に試合結果を重複なく追記する。そのセッションに発話・通知返答が1件も記録されていない場合（画面操作だけで完結した場合）は、`messageId: null` の1行を追加する。

### プロンプトと要約での折りたたみ（`dialogue` ドメイン）
- `collapseClosedScreenUtterances(utterances, activeScreen)` を導入し、`ensureCutInTransaction`（`overHardLimit` 判定）、`conversationPrefixFrom`（`recent` 構築）、`completedUtterances` / `summaryMaterial`（`## Summary` 圧縮と機械要約）のすべてで共通適用する。
- `activeScreen` と `(artifactRevisionId, sessionId)` が一致する発話はそのまま残す。
- 閉じたセッションに属する発話群は `(artifactRevisionId, sessionId)` ごとにそのセッションの最後の出現位置へ1件にまとめる：
  - `text`: 終局結果があれば `（画面「<title>」で対局した。<outcomes>）`、なければ `（画面「<title>」で対局した）`
  - `toolCalls`: `[]`（盤面データ・ツール呼び出し履歴を残さない）
  - `collapsedMessageIds`: 元の全 `messageId` を保持し、忘却・撤回（`excludedOnlyIn` / `inheritedHistorySources` / `sourceRefs`）と整合させる
  - 既に折りたたまれた要素へ再適用しても冪等にする

## 2. チェスの閉鎖時遮断・終局結果メモリー・読み上げ抑止

### 閉鎖時遮断（[chess-adapter.ts](../apps/chess/application/chess-adapter.ts)・[chess-opponent.ts](../apps/chess/application/chess-opponent.ts)）
- オセロと同様に `screenOf(conversationId)` を持ち、`screenNotice` / `opponentNotice` に `Notice.screen` を付与して `afterCommit` 時に `sessionId` 一致を再確認する（`noticeScreenClosed` で閉鎖後の遅延通知も `screen_closed` キャンセル）。
- `instant.run` の `chess.board`（`store.read` 内）と `chess.play`（`store.write` 内）で `assertCurrent(db)` を実行し、閉鎖時は `screen_closed` を返す。
- `chess-opponent` は `prepareInTransaction`、推論直前、`acceptInTransaction` 直前、`settleInTransaction` の4段階で `screenOf` と `sessionSessionId` を検証し、閉じていれば `stalled("screen_closed")` として結果を破棄し通知しない。

### 終局結果のメモリー保存（`memory` ドメイン・`chess` ドメイン）
- `api/domains/memory/service/chess-result.ts` に `createChessResultMemory` を追加し、`recordChessResultInTransaction` を公開する。
- `createChess` に `recordResultInTransaction` を追加し、`write` を `db.transaction` で包んで終局遷移時に1回だけ呼ぶ。書式は `チェスの対局結果 利用者の勝ち（チェックメイト）` / `チェスの対局結果 利用者の負け（チェックメイト）` / `チェスの対局結果 引き分け（<理由>）` とし、`semanticKey: chess.result.<revision>` で重複保存を防ぐ。

### 読み上げ抑止と通知指示の出し分け（`api/domains/chess/service/conversation.ts`）
- 遊んでいる間の盤面・FEN・棋譜は削減しない。
- `screenNotice`・`opponentNotice`・`playAnswer` では利用者の指せる手一覧を省き、進行中は「利用者の指せる手は画面に表示されているため、読み上げたり列挙したりしない。」を添える。
- `screenNotice` の末尾指示を相手（探索AI / エージェント）× 場面（開始 / 終局 / 通常進行）で出し分け、「次の手を勧めるなら…」を削除する。`opponentNotice` も進行中と終局で出し分ける。
- `conversationFacts`・`boardAnswer` には合法手一覧を残し、「画面に表示済みのため、利用者に聞かれない限り読み上げない」と添える。

## 受入条件と検証項目

1. `conversation`: `screenScope` の保存・復元、古い DB スキーマへの後方互換、`recordScreenOutcome` の追記・重複抑止・新規1行追加が通ること。
2. `dialogue`: 画面を開いている間は発話と `toolCalls` がそのまま `recent` に残り、閉じた直後に1行へ折りたたまれ、要約（`## Summary`）にも細かいやり取りや盤面が入らないこと。忘却操作との整合が保たれること。
3. `chess` / `othello` / `memory`: チェスの閉鎖時遮断（推論停止・結果破棄・遅延通知キャンセル・`chess_board`/`chess_play` 拒否）、終局結果の長期メモリー1件保存、読み上げ抑止文面、閉鎖後コンテキスト折りたたみが結合テストで通ること。
