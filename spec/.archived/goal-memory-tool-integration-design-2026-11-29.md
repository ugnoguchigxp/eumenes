# 目標の操作を `memory` に統合する設計

- 日付: 2026-11-29
- 状態: 合意（2026-11-29、利用者「メモリー関連の登録、更新は一元化してしまいましょう」）。実装・固定試験・自然文での登録の受入済み（§6）。2026-11-29にアーカイブ。残件は一覧の入力サイズ計測と、同じメモIDで編集された設計書の版照合。
- 利用者の方針（2026-11-29）: 「ゴール周りは独自ツールになってるのか。memory と統合したい。関心とかとおなじく goal 関係の更新をできる様にしたい」「メモリー由来から、目標だったり、私の関心事だったり、私の基本情報は ContextWindow に存在していい」「目標は10スロットまであって構わない」
- 対象 domain: `dialogue`（`memory` の引数と実行）、`application`（agency の目標の口）、`capabilities`（`read_memory` の結果）。agency パッケージは変えない
- 位置付け: [1回の入力を小さくする計画](../.archived/conversation-input-size-budget-design-2026-11-28.md) §4 の「目標の 3 本」の行き先を、担当への退避からこの設計に置き換える。[目標の再設計](goal-idle-deliberation-redesign-2026-11-26.md)（登録・設計書・許可・進行）の筋書きは変えない

## 1 今の事実

`memory` は会話エージェント自身のツールで、steward 専用ではない。対象ごとに保存先と反映の仕方が違う。

| 対象 | 保存先 | 会話エージェントの操作 | 反映 |
| --- | --- | --- | --- |
| 好み・習慣・本人の事実・制約 | 記憶（`memory` domain） | `memory`（remember・correct・forget・withdraw・suppress） | その返事の中で直接書く。steward は後から整理する |
| 本人の目標（「〜したい」） | 目標（`goals` domain、採用 30・提案 50 まで） | `memory`（`kind: goal`） | steward への依頼として積み、後で反映する。steward は依頼が無くても会話の出来事から目標を拾う |
| 登録目標（10 枠） | 同じ `goals` domain の別の区画 ＋ 枠・設計書・作業許可 | `list_goals`・`register_goal`・`update_goal`（agency パッケージの返答用ツール） | その返事の中で直接書く |

| 点 | 事実 |
| --- | --- |
| 目標の 3 本の中身 | 引数の検査、今回の発言に `quote` が含まれるかの検査、ホストの目標の操作（登録・改訂・取下げ・解放・許可・取消）への振り分け。操作の実体はホスト（`application/agency`）にある |
| モデルが渡している識別子 | `update_goal` は `slot`・`goalId`・`revision`・設計書の `id` と `digest`（64 桁）を、`list_goals` の結果から写して渡す |
| 入力に占める量 | ツール定義 732（3 本）＋ system の目標の規則 423。`memory` は 456 |
| 入力の表示 | `## State` の「目標:」は登録目標の枠（本文と状態）。steward の本人の目標は返答の入力には載っていない（World の調べものと開発の監督の資料に使う） |
| `memory` の `quote` の検査 | remember・correct は、今回の発言に `quote` が原文のまま含まれるかを検査している（目標の 3 本と同じ検査） |

## 2 つくるもの

### 2.1 `memory` の目標の操作

`kind: goal` を登録目標（10 枠）への操作にし、`goal` に操作を書く。目標の 3 本はなくす。

| 利用者の言葉 | `memory` の呼出し | 今のツール |
| --- | --- | --- |
| 「〜を目標に登録して」 | `kind: goal`、`goal: { action: "register", slot: null, desiredState, priority }`、`quote` | `register_goal` |
| 「枠 3 の目標を〜に変えて」 | `goal: { action: "revise", slot: 3, desiredState }`、`quote` | `update_goal`（revise） |
| 「枠 3 は取り下げる」 | `goal: { action: "withdraw", slot: 3 }`、`quote` | `update_goal`（withdraw） |
| 「終わった枠を空けて」 | `goal: { action: "release", slot: 3 }`、`quote` | `update_goal`（release） |
| 「その設計でモックを進めていい」 | `goal: { action: "authorize_mock", slot: 3, design: "d2" }`、`quote` | `list_goals` → `update_goal`（authorize_mock） |
| 「許可を取り消す」 | `goal: { action: "revoke_mock", slot: 3 }`、`quote` | `update_goal`（revoke_mock） |
| 「目標の状態は？」「設計書はある？」 | `read_memory`（結果に登録目標の枠・版・許可・設計書の参照を含める） | `list_goals` |

| 項目 | 今 | 統合後 |
| --- | --- | --- |
| 識別子 | モデルが `goalId`・`revision`・設計書の `digest` を写す | モデルは枠番号と設計書の短い参照（`d2`）だけ。ホストが `goalId`・版・`digest` に解く |
| 古い設計書への許可を防ぐ検査 | `digest` の一致 | 同じ検査を残す。短い参照は `read_memory`・`read_note` が見せた版に結び付け、現行版と違えば拒否して現行版のメモ ID を返す |
| 発言の検査 | `quote` が今回の発言に含まれる | 同じ（`memory` の既存の検査を使う） |
| 結果の形 | `status: registered / updated / refused` と枠の状態 | 同じ内容を `memory` の結果として返す（`rejected` なら理由コード。直して同じ返事の中で呼び直す） |
| 作業の許可（作業先・読み書きの範囲・検査。目標の作業担当が有効なとき） | `register_goal`・`update_goal` の `workPermission` ほか | `goal` の中に同じ引数を持つ。検査は変えない |
| 目標の作業からの質問への回答 | `assignment` の `answer`（`update_goal` には出していない） | 変えない |
| system の目標の規則（423） | 3 本の使い方 | 「目標の登録・改訂・許可は `memory` の `kind: goal`、状態は `read_memory`。明示の依頼だけ登録し、単なる関心は登録しない」に縮める |

### 2.2 本人の目標（steward）の扱い

| 項目 | 今 | 統合後 |
| --- | --- | --- |
| `memory`（`kind: goal`）の行き先 | steward への依頼 | 登録目標の操作 |
| steward の目標の反映 | 依頼と、会話の出来事の両方から | 会話の出来事から（依頼の口はなくなる）。仕組みは変えない |

### 2.3 置く場所

| 層 | すること |
| --- | --- |
| `dialogue` | `memory` の引数に `goal` を足す。`kind: goal` の実行を、steward への依頼から目標の口（`deps.agency` に足す操作）の呼出しに変える |
| `application/agency` | 目標の口を、今の 3 本が呼んでいるホストの操作でつくる。返答のツールから 3 本を外す（`goalReplyTools` の包みをやめる） |
| `capabilities`・`dialogue` | `read_memory` の結果に登録目標の枠の詳細を足す |
| agency パッケージ | 変えない（3 本を使わなくなるだけ） |
| agency が無い構成（LARM の会話） | `kind: goal` は `rejected: goal_unavailable` |

## 3 入力の量（見込み）

| 項目 | 今 | 統合後 |
| --- | ---: | ---: |
| 目標の 3 本 | 732 | 0 |
| `memory` | 456 | 約 650 |
| system の目標の規則 | 423 | 約 150 |
| 合計 | 1,611 | 約 800 |

どれも毎回読取りになる先頭の部分で、発言ごとに新しく送る量は変わらない。

## 4 危険と確かめ方

| 危険 | 確かめ方 |
| --- | --- |
| 明示でない関心を目標に登録する | 固定試験: `quote` が今回の発言に無ければ拒否。規則に「明示の依頼だけ」を残す |
| 古い設計書を許可してしまう | 固定試験: 見せた版と現行版が違えば拒否して現行版を返す |
| `memory` の引数が増えて、記憶の操作の拒否と呼び直しが増える | 固定試験の拒否理由と、実測（利用者の指示があったとき）で `memory` の拒否の件数を前後で比べる |
| 目標の再設計の筋書き（登録 → 設計相談 → 許可 → 進行）が変わる | 既存の目標の試験（`goal-agenda`・`goal-permission`・`always-on-state`）を、入口だけ `memory` に替えて通す |
| 並行作業（agency の取込み、目標の作業）と同じファイルに触る | 着手時に作業中のファイルを確かめ、重なる所は後に回す |

## 5 決めること

| 点 | 案 |
| --- | --- |
| 「〜したい」と言っただけの目標 | 今のまま steward が会話から拾う（10 枠には入れない）。10 枠は明示の登録だけ |
| steward の本人の目標を返答の入力に載せるか | 載せない（今と同じ）。載せるなら `## State` の「目標:」に枠の後へ足す |
| 状態の読取り | `read_memory` に含める（ツールを増やさない） |
| 進める順 | 1 `memory` に目標の操作を足して 3 本を外す → 2 `read_memory` に枠の詳細 → 3 規則の短縮。それぞれ固定試験 |

## 6 実施記録（2026-11-29）

設計から変えた点。

| 点 | 設計（§2） | 実装 | 理由 |
| --- | --- | --- | --- |
| 状態の読取り | `read_memory` の結果に含める | `memory` の `goal.action: list`（発言の引用は要らない） | 目標の操作を 1 か所に集める。`read_memory` は記憶の保存先だけを読み、目標の一覧は agency のホストが持つ |
| 本人が口にした目標（steward への依頼） | 口をなくす | 残す。`goal` の操作が無い `kind: goal` は、今までどおり steward への依頼 | agency が無い会話の構成でも同じ依頼を使っている |
| 入力の「目標:」 | 決めること（§5） | 10 枠すべてを載せる。予定の上限（150 token）とは別にし、目標の文は 1 枠 100 字まで（全文は `goal.action: list`） | 利用者「目標は10スロットまであって構わない」 |

| 変えたもの | 内容 |
| --- | --- |
| `memory` の引数 | `goal`（`action`・`slot`・`desiredState`・`priority`・`design`・`workPermission`・`permit`）。`list` 以外は `quote` が要る（`dialogue/contracts/goal-operation.ts`） |
| agency のホスト | 返答のツールに目標の 3 本を出さない。`memory` の目標の操作を受けて、パッケージの目標の口（`withGoalReplyTools`）に渡す。枠から目標の ID・版・設計書の digest を解く（`application/agency/always-on-goal-reply.ts`） |
| 古い設計書への許可 | 渡された設計書のメモ ID が現行と違えば `design_not_current` と現行のメモ ID を返す。設計書がまだ無い目標は、設計書なしで許可する（今までと同じ） |
| agency が無い会話 | `goal` の操作は `rejected: goal_unavailable` |
| 会話が `memory` を出さない構成（steward なし） | agency のホストが目標のために `memory` を出す。目標以外の `memory` は `refused: memory_unavailable` |
| 規則文 | `goal-reply`・`goal-work` を `memory` の形に。`memory` の説明に目標の操作を 1 文 |
| 履歴の印 | 目標の操作は `[道具: memory]` として残る。3 本の名前の扱いは消した |

固定入力量（JSON 形の推定 token）: 目標の 3 本 732 → 0、`memory` 456 → 883、目標の規則込みの system 2,201 → 2,200。Codex 経路の 1 行の形では、`memory` の引数は 194（うち目標の部分 98）。

固定試験: `always-on-goal-reply.test.ts`（振り分け、設計書の版、枠の空き、不正な引数、`memory` を出さない構成）、`generation-tools.test.ts`（引数の検査）、`memory-immediate.test.ts`（agency が無いときの拒否）、`state-text.test.ts`（10 枠の表示）、既存の目標の試験（`goal-agenda`・`goal-agenda-regressions`・`always-on-state`）を `memory` の入口に替えて成功。`bun run verify -- --domain dialogue` は成功、`api/application/agency` の試験 279 件は成功。

### 6.1 独立レビュー（2026-11-29、1 回）

重大な不具合はなし。発言の引用の検査、版の検査、作業の許可の引数の受け渡しは、パッケージの口で今までどおり行われていることを確認した。

| 指摘 | 対処 |
| --- | --- |
| 枠に設計書が無いとき、渡された設計書を無視して設計書なしで許可していた（作り直し中に、利用者が見ていない次の設計書への許可になりうる） | 設計書を渡されたのに枠に現行の設計書が無い・違うときは `design_not_current` で拒否する。試験を追加 |
| `memory` の `operation` を見ずに目標の操作として扱い、知らない項目を黙って捨てていた | `operation: request` と `memory` の項目だけを受け、ほかは `invalid_goal_input`。試験を追加 |
| 目標の文を 100 字で切るとき、絵文字の途中で切れうる | 文字単位で切る |

残した点: 設計書の一致はメモ ID で見る。設計書は保存のたびに新しい ID になるが、同じ ID のまま本文を編集された場合は見分けない（§2.1 の「見せた版に結び付ける」は実装していない）。3 本のときも、許可の直前に `list_goals` で読んだ値を渡す手順だったので、この点は同じ。

### 6.2 一覧の結果を絞る（2026-11-29、反映後の実測を受けて）

`goal.action: list` の結果が、登録 2 件で約 12,200 字（約 4,300 token）あり、その発言の新しい入力が約 6,200 になった。大半は根拠の参照（試行・検証の記録の ID の並び）だった。

| 情報 | 一覧での扱い |
| --- | --- |
| 目標の文・状態・優先度・版・更新日時、進み具合（状態・理由・未達・次の一手・待ち・見直し）、未回答の質問、許可、作業先 | 残す |
| 目標の ID・保存区画、設計書の digest、進行の版 | 外す（ホストが枠から解く） |
| 根拠の参照 | 外す（会話はその先の記録を読めない） |
| 直近の試行 | 依頼 200 字、観測 300 字まで |
| 作業報告 | 新しい 2 件、各 300 字まで（全文は作業報告のメモ） |
| 空きの枠 | 番号の並び（`freeSlots`）だけ |

枠から ID・版・digest を解くとき（改訂・取下げ・許可など）は、絞る前の一覧を使う。固定試験: `always-on-goal-reply.test.ts`、`goal-agenda.test.ts`。絞った後の大きさは実測していない（利用者「妥当に思えますね。一旦はこのままにしましょう」）。

### 6.3 自然文での登録（2026-11-29）

登録時の `goal.desiredState` をモデルに渡すツールスキーマの必須項目にした。`memory` の説明では、目標の内容と達成条件を入れ、`quote` に今回の依頼の短い一節を原文のまま写すよう明記した。会話の指示では、本人の明示の依頼を登録の承認とし、将来の達成条件は登録時に保存して進行中に確認することを明記した。固定試験で達成条件の欠落・空欄や依頼の引用不備の拒否と、正しい登録が条件を保持して一度だけホストに届くことを確認した。`dialogue` と `goals` の標準検証は合格した。 [ツールの説明](../../api/domains/dialogue/contexts/local/memory-request.context.toml) · [登録の入力定義](../../api/domains/dialogue/contracts/goal-operation.ts) · [登録の試験](../../api/application/agency/always-on-goal-reply.test.ts)

開発環境の最初の試行では、並行検証用サーバーの旧版で引用が原文に一致せず登録は0件だった。通常環境へ切り替えた後もモデルが追加確認を求めて登録を試みなかったため、承認の扱いを会話の指示に明記して再反映した。

修正後、通常環境の検証会話 `verify-goal-registration-20261129-d` で、銀色の受付票の確認を目標に登録し、別の発言で確認を報告したら達成とするよう、引数名を使わず依頼した。ツールは初回の1回だけ呼ばれて `registered` を返し、一覧APIでも達成条件を含む記録が4番に1件だけ増えた。回答の実行IDは `79841233-15a8-49ca-93c9-de6246cd154b`。登録を頼まず関心だけを述べた別の会話では、登録は0件だった。検証目標は4番に残した。

