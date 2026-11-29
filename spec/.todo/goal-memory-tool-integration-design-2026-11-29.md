# 目標の操作を `memory` に統合する設計

- 日付: 2026-11-29
- 状態: 未合意・未実装（設計案）
- 利用者の方針（2026-11-29）: 「ゴール周りは独自ツールになってるのか。memory と統合したい。関心とかとおなじく goal 関係の更新をできる様にしたい」「メモリー由来から、目標だったり、私の関心事だったり、私の基本情報は ContextWindow に存在していい」「目標は10スロットまであって構わない」
- 対象 domain: `dialogue`（`memory` の引数と実行）、`application`（agency の目標の口）、`capabilities`（`read_memory` の結果）。agency パッケージは変えない
- 位置付け: [1回の入力を小さくする計画](conversation-input-size-budget-design-2026-11-28.md) §4 の「目標の 3 本」の行き先を、担当への退避からこの設計に置き換える。[目標の再設計](goal-idle-deliberation-redesign-2026-11-26.md)（登録・設計書・許可・進行）の筋書きは変えない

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
