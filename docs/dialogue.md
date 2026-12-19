# 会話の入力と記憶ツール（dialogue）

会話の入力の仕様は [conversation-input-spec](../spec/conversation-input-spec-2026-10-26.md)、記憶系の作り直しは [memory-architecture-redesign](../spec/.archived/memory-architecture-redesign-2026-11-22.md)。本書は、記憶系の作り直しで dialogue に入った即時の層の配線だけを書く。記憶側の公開操作は [memory.md](memory.md#即時の層明示の依頼の反映)、Agency 側は [agency.md](agency.md)。

## `memory` ツール

説明の正本は `api/domains/dialogue/contexts/local/memory-request.context.toml`（同じ規則は 1 か所だけ）。ツールの定義は常に同じ形で送る。

| 引数 | 内容 |
| --- | --- |
| `operation` | `request` |
| `kind` | `remember`・`correct`・`forget`・`suppress`（話題にしない）・`withdraw`・`goal` |
| `what` / `detail` | 対象や内容を書く |
| `ref` | `## Memory`・`read_memory` の短い参照（`m1`…）。訂正・忘却・抑制・取り下げの対象 |
| `quote` | 今回の本人の発言の原文の一部（`remember`・`correct` は必須）。空白・句読点・全半角の違いだけは許す |
| `memory` | 記録の中身。`text`（必須）、`polarity`、`validFrom`・`validUntil`（`YYYY`・`YYYY-MM`・`YYYY-MM-DD`）。`remember` は `kind`（preference・personal_fact・constraint・habit）と `semanticKey` も必須 |

必須の欠落はフィールドごとの拒否（`invalid_tool_arguments`）で返る。

### 適用と結果

会話の run の中、ツールを呼んだ時の writer transaction で記憶の公開操作に渡し、結果を同じ返事の中で返す（拒否のあとに引数を直して呼び直せる。1 返事で `memory` は 3 回まで）。全操作に run の ID を付けるので、自分の変更で自分の返事は失効しない。同じ依頼の再呼出し（再生成で言い換えたものを含む）は 2 回適用しない。依頼の同一性は、同じ run の中で、`remember` は（kind、`memory.kind`、`semanticKey`）、`ref` ありの `correct`・`forget`・`suppress`・`withdraw` は（kind、`ref`）、`ref` なしは（kind、`what` の正規化）。

| `status` | 意味 |
| --- | --- |
| `applied` | 反映済み。次の発言から読まれる。`remember`・`correct` は新しい版の参照 `ref` も返る |
| `resolving` | `ref` が無い訂正・忘却・抑制。対象を Agency が決めている途中で、まだ反映されていない |
| `rejected` | `reason` のとおり。`quote_mismatch`（引用が発言と一致しない）、`unknown_ref`（参照が古い）、`target_changed`（参照の記録が更新された。`read_memory` で読み直す）、`target_missing`、`target_excluded`、`forget_pending`、`limit_reached`、`invalid_*`、`memory_unavailable`、`target_resolution_unavailable` など |

- `remember`・`correct` の引用は、今回の run の本人の発言を新しい順に探す。
- 現在の事実を覚える依頼は `remember` で本人確認済みとして保存する。`record_goal` は本人が目指すことの記録に使う。
- 本人が直前の目標受付を事実の記憶として訂正した場合は `repair_goal_memory` を使う。`quote` は元の本人発言、`correctionQuote` は今回の訂正の原文を指す。直前の本人発言に紐づく目標受付が一件に定まり、対象が変更されていなければ、受付の取消と元の発言を根拠とした保存を同じトランザクションで確定する。元の受付から新規作成された目標が最初の版のままなら取り下げる。
- `forget`（`ref` あり）は、記録を除外し、根拠の発言を履歴から隠し、steward の inbox の依頼を「除外済み・確定待ち」にする（閉包削除は記憶担当）。`ref` が無ければ依頼は pending のまま inbox に積み、同じ `requestId` で対象の解決のポートへ渡す。
- `goal` は従来どおり steward の inbox に積む。

### 対象の解決のポートと待ち

`ref` が無い訂正・忘却・抑制は、次の順で扱う。

1. steward が永続に保持する（`steward.targetRequestInTransaction`。忘却は inbox の依頼と同じ id）。
2. Agency に `MemoryTargetPort.requestInTransaction(db, request)` で知らせる（`api/domains/dialogue/contracts/index.ts`）。Agency は run の終了後に対象を決め、記憶の即時の操作を呼ぶ（[agency.md](agency.md#対象の解決自由文の訂正忘却抑制)）。
3. モデルには `resolving` を返す。ポートが無ければ `target_resolution_unavailable` で拒否する。

**忘却だけは、決まるまで次の生成を始めない。** 除外前の生成は、除外する記録をまだ prompt に持つためである。

- 依頼と同じ transaction で、会話の他の job の後ろに「待ちの job」（`dialogue.targets_hold`）を積む。
- 待ちの間に claim された生成は、`steward.hasPendingForgetInTransaction` が真なら始めず、待ちの job の後ろに積み直す（run はそのまま。固定の待ちは置かない）。
- Agency が決定を確定したら、transaction の外で `dialogue.targetsSettled(conversationId)` を呼ぶ。待ちの job が終わり、生成が続く。決定が `hasPending…` を偽にしていなくても、待ちの job は 2 分で終わる（Agency の呼出しより十分長い安全の上限）。
- Agency が忘却の対象を除外した transaction で `dialogue.hideExcludedInTransaction(db, { messageIds, itemIds? })` を呼ぶと、根拠の発言が履歴から隠れる（次節）。
- 決められなかった依頼は、次の生成の prepare が `steward.takeUnresolvedTargetsInTransaction` で一度だけ取り、`## Host notice` に「『…』の対象を決められず、何も変えていません。」と出す。

`ref` ありの忘却は、除外した記録・発言を `AgencyLayerPort.memoryExcludedInTransaction`（任意）で同じ transaction のうちに Agency に伝える。

### 忘却で隠す履歴

除外した記録の根拠の発言は、閉包削除を待たずに次のものから外す。

- 最近の会話の写し（取り消して、区切りを `due='forget'` にする）と、それを根拠にした要約・状態。
- `read_history` などの読む道具の対象。表 `dialogue_forget_hidden`（`dialogue/0046-forget-hidden`）に message ID を持ち、閉包削除（forget の purge）で解放する。発言は、**その発言が属する会話**で隠す（忘却を頼んだ会話ではない）。
- 記憶が持つ「除外済みで閉包削除前」（`memory.withheldMessagesInTransaction`）。読む道具はこれも見る。最近の会話は、これから別の理由（予定の発話、以前の専門担当の対話の印）で記憶が止めた発言を除いたものだけを外す（ホスト自身の言葉は最近の会話に残す）。

発言が自分の prompt に入っていても、自分の忘却では返事は失効しない（入力の版を進める）。閉包削除が走り終わって発言が除外台帳に載ると、まだ生成中の返事は失効し、作り直される。

## 短い参照

- `## Memory` の項目は `- m3 本文（本人の発言、10-20から）` の形。参照は記憶が会話ごとに番号を進めて振る（同じ番号は二度と別の記録に振られない）。参照を含めて記憶の設定の `alwaysTokens`（既定 100 tokens）まで。載せる種類は `alwaysScope`（既定は制約・好み）で、機微・ほかの人の印の記録は載せない（長さの判定は桁数によらず固定幅で行うので、番号が変わっても同じ項目が残る）。その回の発言に関係する記録を差し込む `## Recall` の区画は無い（読むのは常時の区画と `read_memory` で、[記憶](memory.md#会話から記憶を確かめる)）。
- generation の prepare が、`## Memory` に出す項目の参照を記憶から受けて、表 `dialogue_memory_refs`（`dialogue/0047-memory-refs`。会話ごとに窓の key と項目→参照）に保存する。同じ文面を引く読み（背景の呼出しの prefix）はこの表から読む。
- 窓（出ている項目と版の並び）が変わると、古い参照は記憶側で消え、`unknown_ref` になる。履歴に残る古い参照で忘却しても、別の記録には当たらない。
- `read_memory` の結果は同じ窓の番号を続ける。傾向（L4）は「推定」、抑制された項目は「話題にしない」と付け、どちらにも参照は付かない。参照は run が現行のときだけ振る（取り消された run は窓を戻さない）。記憶の `revision` はモデルに渡さない。

## `## State` の予定・目標の欄

`## State` の末尾（既存の欄のあと）に足す。予定と目標を合わせて 150 tokens まで（`## State` 全体の上限の内側）。予定を先に詰め、入らない分は切る。

```text
予定:
- p1 水曜に歯医者（2026-11-25）
目標:
- 枠1 毎朝ストレッチを続ける（進行中）
```

- 予定は continuity の期限付きの計画（L3。open と確認待ち、種類は plan・intent）で、期限の近い順。全会話のものを出す。忘却・除外された根拠を持つ計画は continuity が外す。
- 目標は agenda の枠に入ったもの（Agency の `goalSlotsInTransaction`）。
- 抑制された話題の語を含む予定・目標は出さない。抑制の一覧を読めないときは、予定・目標の欄を出さない（読めないものは出さない側に倒す）。
- 予定が 150 tokens を使い切っても、目標の最初の 1 行の分は残す。

## 採用の検査

返事の採用の検査（`memory_stale`）は、記憶の窓の版と、除外台帳に載った発言が基準。自分の run の `memory` 操作による即時の変更は、検査から除く。追加では失効しない。生成の途中で他の変更（他の run の訂正・忘却・抑制）があれば、作り直す（`retryNotAdopted`）。

## 専門担当の発言と記憶の共有

専門担当（session 型のツールチェーン）が受けた発言と担当の返事は、記憶から外さない。dialogue が message 単位の宛先の記録 `dialogue_session_messages`（`message_id`・`session_id`・`toolchain_id`・`title`・`kind`=`input`|`answer`）を持ち、読み手はこれで扱いを分ける。会話エージェントへ戻した発言（`forwardToMain`）は記録から消える。記録は session が終わっても消さない（後日の `read_history` でも誰の発言かを示すため。本文は持たず message id と作業名だけ）。

| 読み手 | 担当が受けた発言 | 担当の返事 |
| --- | --- | --- |
| agency の反応の起点（`wordsOf`・`readUserMessageText`） | 入れない | 入れない |
| 会話エージェントの最近の会話（`conversation_utterances`） | 入れない | 入れない |
| `read_history`・`read_runs`・調べもの担当の会話履歴 | 入れる | 入れる。話者は「Eumenes（作業名）」 |
| 記憶の学習（steward） | 根拠にする | 直前の文脈としてだけ読む |
| World の抽出 | 入れる | 入れない（採用済みの答えに数えない） |
| メインの実行の出所（`executionSourceInTransaction`） | 入れない（担当の出所は `specialistExecutionSourceInTransaction`） | — |

専門担当のターン:

- 会話エージェントと同じ設定から作る人格（`## Role`）と話し方（`## Speaking`）を system に入れる。感情の規則は入れない。共通の規則は `contexts/specialist-turn/shared-agent.context.toml`。
- `read_memory`・`read_history` を host の道具として渡す（記憶が使えるときだけ `read_memory`）。読んだ記憶の項目と発言は読んだ時点の版で控え、返事の採用時に検査する。読んだ後に忘却・除外されていれば採用せずターンを1回だけやり直し、やり直しでも同じなら run を `memory_stale` で失敗にする。採用した run は読んだ出所を入力として記録する。
- 出力の `action` に `pass` がある。その発言だけを会話エージェントへ渡し、session は active のまま、後ろに並んだ発言は担当のまま、次の発言がターンを取る。記憶への記録・訂正・忘却を求める発言に使う。
- 渡された発言への会話エージェントの返事は、`## State` に「{担当}の作業中に、今回の発言だけが自分に渡された」の行が入り（`PASSED_FROM_ACTIVE_WORK`）、この host の印があるときだけ `## Rules` に `agency/rules-passed` が付く。発言がその作業を作る・変える・続ける依頼に読めるときは別の担当を探さず依頼も出さず、受け取れなかったことを伝えて何を変えたいかを尋ねる。関係のない依頼や質問にはいつもどおり答える。担当が離れた引き渡し（「担当の外として戻した」）には付かない（[提案](../spec/specialist-remaining-issues-2026-12-10.md) §3.7）。
- 共通の規則で、利用者の依頼はその範囲で下書きを作る・変える許可を含むと伝え、許可を求め直させない（[改善提案](../spec/specialist-over-asking-improvement-2026-12-09.md)）。
- 質問は出力の `action` の `ask` で、理由 `reason`（`target`＝依頼がどの作業・どの部分を指すかが一意に決まらない。位置や寸法などの値の問いは `value`、`consent`＝取り消せない操作の同意、`value`＝値が無く仮の値も決められない）と、尋ねずに進めるなら使う値 `assumed` を持つ。`reply` は質問に使わない。host は文面を読まず項目だけで検査し、`value` で `assumed` があれば `ask_has_assumed`、前のターンが質問で終わり（`dialogue_runs.specialist_asked`）このターンで作業が進んでいない `value` の質問は `ask_without_progress` として、`TOOL_RESULT` で担当へ差し戻す。差し戻しは1ターン1回で、2度目や最後の推論の質問は利用者へ届く。`target`・`consent` はそのまま利用者へ。差し戻しは warn `dialogue.specialist_ask_returned` に残る。
- 担当の出力の JSON で閉じ括弧が余るとき（ルートの後の `}`、次の項目の前でルートを閉じた `}`）は、host が取り除いてから読む（`specialist-brackets.ts`、warn `dialogue.specialist_output_completed`）。足すことはしないので、途中で切れた出力や種類の違う括弧はこれまでどおり直しの推論へ回る。担当は項目を書き、括弧の整合は host が持つ。
- 完結したルートのオブジェクトの後ろが閉じタグ（`</final>` など）だけのときも、host が取り除いてから読む（warn `dialogue.specialist_output_completed` の `kind` は括弧が `bracket`、閉じタグが `close_tag`）。開きタグや文が続く出力は対象外（[提案](../spec/specialist-remaining-issues-2026-12-10.md) §3.4）。
- 読めずに拒否した出力は、warn `dialogue.specialist_output_rejected` の `shape` に形を残す（`empty`・`not_object`＝最初の文字が `{` でない・`trailing_text`＝ルートの後ろに文字・`syntax`。本文は残さない）。`not_object` と `empty` の直しの推論には、それぞれ専用の一文（`correction-not-object`・`correction-empty`）を足す。
- 提供元が空の出力で終わったとき（`cloud_agent_empty_output`・`chat_output_empty`。中断を除く）は、契約に合わない出力（`empty_output`）として既存の1回の直しへ回す。回数は増やさず、直しの後も空なら `specialist_invalid_contract` で終わる（§3.3）。
- 担当のターンが返事を作れずに終わったとき（2回続けての拒否 `specialist_invalid_contract`、推論の回数切れ `specialist_turn_limit`、提供元・接続の失敗（会話エージェントの固定文と同じ判定 `callFailed`）、時間切れ `specialist_turn_timeout`）は、host の固定文「うまく進められませんでした。作業は変えていません。もう一度言ってもらえますか。」を担当の返事にする。時間切れも同じ文で失敗として知らせる。そのターンで操作が成功していれば「{作業名}を更新しました。」にする。run は `completed` で `error` に符号を残し、返事は通常の返事と同じく保存・読み上げされ、返事の下に「エラーの詳細」が出る。発言の event は `memory: "history_only"`（記憶に入れない）で、担当の経過（course）にはその符号が付く。session は active のまま、宛先も担当のままなので、言い直せば同じ担当へ届く。推論は足さない。観測つきのターン（人物モデルの面談など）では、知らせを観測側へ返事として渡さない。利用者の取消、control の失効（`larm_control_4xx`）、古くなったターン（`StaleTurn`。時間切れと重なっても）、host の観測で始まったターン、準備・採用の段の失敗、ほかの符号は今までどおり失敗の吹き出しだけになる（[提案](../spec/specialist-silent-failure-notice-2026-12-10.md)）。
- 状態つきの担当（`collaborationState`）で、契約に合う `invoke` に付いた状態更新だけが内容の不備（`superseded_fact_missing` など）で拒まれたときは、操作を実行して状態を前の版のまま残す（warn `dialogue.specialist_state_skipped`）。`reply`・`ask` に付いた不備、形の崩れ、版や session の食い違いは、これまでどおり直しの推論へ回すか失敗にする。状態の規則は、自分で決めて使った値を question でなく仮定（assumption）にし、未決が残っても作業を止めない。
- 担当の経過（course）と引継ぎの依頼の写しは、忘却・除外された発言を「（忘れた発言）」に置き換える。
- 送信時の画面が ready なら、その画面の adapter が返す事実の行（例: `- 画面で選択中の部品: post_1（size=[6, 6, 30]）`）を `SCREEN=` として入力に入れる。

### 画面に結び付いた担当（`session.screenBound`）

binding の `session.screenBound: true` の担当では、送信時の `viewing.screen` が宛先を決める（`specialist-screen-route.ts`）。

| 送信時の画面 | 行き先 |
| --- | --- |
| 省略（CLI・Live 音声など） | 今の宛先のまま |
| その担当の画面・ready | その担当の session。active ならそのまま、中断中なら resume、無ければ会話エージェントを経ずに開く（引継ぎの記録は `source: "screen"`）。別の担当の active session は suspend する |
| その担当の画面・ready 以外 | 今の宛先のまま |
| `null` または別の画面 | active の screenBound session を suspend（未保存の有無にかかわらず）し、会話エージェントへ |

- 宛先の検査に `addressee: { screen: artifactRevisionId }` の形がある。結果の session がその画面の担当でなければ `addressee_changed`。
- screenBound の担当の `return`（`forward: true`）は `pass` として扱い、session を離れない。
- 画面のタブを閉じても session は終えない（Web は close を送らない）。次に画面の外から送った発言で suspend する。期限内の suspended の screenBound session は、作業が保存済み・未作成でも掃除（`sweepInTransaction`）で終えず、期限で終わる。
- `## State` の担当の作業の行は、作業中・保留中・終了（一度だけ）の各行の末尾に adapter の `session.reportInTransaction` の1行（200字まで）を付ける。終了の行の値は work を終える前に読み、session の `report` 列に残す。
