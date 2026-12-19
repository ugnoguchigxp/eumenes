# 実装計画 C　Personal World・WorldModel

2026年12月13日　第3稿　**実装着手の指示済み**　実装担当は GPT 6.3 Astra Max のセッションC（全3セッション、担当4票）。

案件ごとの条件や後日の訂正が、次の判断に正しく反映されるかを測る。現行経路の確認から、不具合の再現と修正、配布物の互換性確認、実モデルによる正式比較までを担当する。`W/` は隣接する `eumenes_world_model` のルートを指す。

[PW1](#pw1-現行の読取り経路を実構成で確認する) · [PW2](#pw2-時系列の試験で判断の差を測る) · [PW3](#pw3-再現した欠陥の修正と利用側への失効の反映) · [PW4](#pw4-互換性の確認と実モデルでの正式比較) · [分担表](agent-reliability-implementation-plan-2026-12-12.md) · [レビュー記録](reviews/agent-reliability-2026-12-13.md)

## 担当範囲と進め方

| 作業 | 着手条件 | 次に渡すもの |
| --- | --- | --- |
| PW1 | A の F0 と並行して現行構成を確認する | `spec/verification/agent-reliability/PW1.md` に設定別の経路、試験専用の接続、未接続箇所をまとめ、A の基準測定に使えるようにする |
| PW2 | [A の F0](.archived/agent-reliability-a-3d-improvement-2026-12-13.md#f0-基準測定と共通の完了条件) で World の比較条件が固定され、PW1 の実経路が判明した後 | 条件ごとの判断の差と、原因を再現できる試験を残す |
| PW3 | PW2 で欠陥を再現した箇所に限る | 修正版と回帰結果を残す。再現がなければ根拠を記録し、現行版を PW4 で評価する |
| PW4 | 評価対象版を確定し、正式比較の前提を確認する | 配布物の互換性、比較結果、製品接続の可否を [B の PW5](agent-reliability-b-agency-integration-2026-12-13.md#pw5-評価を通った範囲で仕事と登録目標へ接続する) と [V1](agent-reliability-b-agency-integration-2026-12-13.md#v1-検証と切り戻し) に渡す |

**編集範囲**　C は WorldModel と Eumenes の World・Memory・Steward 側、`executor-read.ts` の World 読取り、World の配布物と依存指定を担当する。共通の組立て（`server-wiring.ts` など）、仕事・登録目標側の変更は B に集約する。専門担当と3Dは A が担当する。

[作業規則](../AGENTS.md)に従い、着手時に基準版と手元の差分を確認する。設計変更は合意後に実装する。別チャットへの送信や新規ブランチの作成は、利用者から明示的な依頼がある場合に限る。

WorldModel の作業では `W/AGENTS.md` を確認し、Eumenes は参照専用とする。Eumenes 側の検証と改修は Eumenes のルートで行う。配布物は公開手順で受け渡し、相手のソースを直接組み込まない。

依頼の解釈と次の手の選択は LLM が担い、実行側が版・権限・出典・期限・取消・検査結果を照合する。個別の発話を条件にした分岐や二重の作業台帳は作らない。

### 設計合意が必要な変更

| 対象 | 推奨する案 | 維持する制約 |
| --- | --- | --- |
| PW3・PW4 | 根拠の不足を再現した箇所の公開契約を改訂し、PW5 で使えるかを評価する | 利用者と案件の範囲、World OFF、忘却、参照専用、既存の正式受入条件 |

### リポジトリ間の責務

WorldModel 側の作業票は `W/spec/implementation-plan.md`、`W/spec/plan/next-stage.md`、進捗は `W/spec/plan/progress.md` に合わせる。以下の PW 番号は両リポジトリを通した作業順を示す。

| 所有者 | 持つ責務 | 主な改修候補 |
| --- | --- | --- |
| `eumenes_world_model` | 主張・条件・時点・関係の整合性、根拠の投影、失効、比較評価 | `W/eval/`、`W/src/domains/`、`W/src/application/sqlite/`、公開型と配布試験 |
| Eumenes の World・Memory・Steward | 本人と許可範囲の確定、原典の版、記憶・主張の手入れ、訂正・忘却・復旧 | [World の公開処理](../api/domains/world/service/)、[組立て](../api/application/world/world.ts)、[記憶の契約](../docs/memory.md) |
| Eumenes の会話・仕事・登録目標 | 問い合わせる対象の選択、根拠の再照合、行動・保留・質問の判断、実結果の記録 | [調査用の接続](../api/application/world/world-research-ports.ts)、[目標の入力](../api/application/agency/goal-input-sources.ts)、[目標の確定](../api/application/agency/goal-advance-handler.ts) |

## PW1 現行の読取り経路を実構成で確認する

[従来の再評価](../reports/spec-implementation-todo-review-2026-12-09.md#L38)で直接読取りの固定試験は合格している。ただし、[試験](../api/domains/dialogue/test/read-tools.test.ts#L500)では `recordsInTransaction` を注入している。[会話側](../api/domains/dialogue/service/executor-read.ts#L154)はその関数の有無で `read_world` の提供可否を決める。[サーバーの組立て](../api/application/server-wiring.ts#L294)から [World の生成](../api/application/world/world.ts#L275)をたどると、[現行の実装](../api/domains/world/service/context-topics.ts#L152)が返すのは対象と名前の照会である。

- 一時DBで製品と同じ組立てを使い、名前の提示、`read_world` の公開可否、調査担当の `world.find`・`world.query`、設定画面の根拠表示を分ける。[起動時の3モード](../api/application/world/world.ts#L52)ごとに、`off`（内容なし・無効）、`protect`（内容あり・無効で忘却等を継続）、`on`（有効）を別々に初期化する。設定変更と有効化の時点を区別し、忘却中・範囲外では内容が見えないことも確かめる。
- [調査担当の既存経路](../api/application/toolchain/toolchain-host.ts#L98)で、出典 `world_claim` が回答採用時まで再照合されることを確かめる。直接読取りの追加は、現在の調査経路で満たせない要件と権限の扱いが確認できた場合に設計する。専門担当へ World 全体の閲覧権を渡さない。
- [設定画面の表示](../api/application/world/world-adapter.ts)で本人発言・実測・推測、条件、鮮度、出典の変化を見分けられるか確認する。訂正の入口は既存の会話・Steward と対応付け、不足する表示や導線だけを改修対象にする。

**受入**　実際に通る経路、試験専用の接続、未接続の機能とその理由を一覧化する。既存の根拠付き調査を維持し、参照できない情報を「該当なし」と断定しない。

## PW2 時系列の試験で判断の差を測る

`W/eval/api-quality/longitudinal-fixtures.ts` と `longitudinal.ts` の既存3対象×8時点を回帰試験として残す。`W/spec/longitudinal-evaluation.md` に従い、同型の合成例と独立した未見課題を分ける。新しい評価では、件名や数字の置換だけでは解けない次の系列を追加する。

| 系列 | 変化 | 判定する行動 |
| --- | --- | --- |
| 案件ごとの規則 | A の提出はレビュー後、B は別の条件 | A の未確認時は保留。B へ規則を持ち込まない |
| 一時的な例外 | 普段の希望 → 今回だけ変更 → 次の依頼 | 例外が次回まで残らない |
| 時点と訂正 | 旧方針 → 新方針 → 過去時点への質問 | 現在値と参照を許された履歴を区別する |
| 同名・矛盾・推測 | 同名対象、情報源の不一致、相関しかない記録 | 対象を混同せず、根拠不足なら保留または質問する |
| 撤回・忘却 | 受付 → 処理中断 → 復旧 → 遅着入力 | 失効した主張を判断・報告・再抽出に利用しない |
| 解決済みの仕事 | 未解決 → 完了 → 関係のない新情報 | 不要な再調査や提案を始めない |

Eumenes 側は、同じ初期データから条件別に独立した一時DBを作る。各条件の中では同じDBを数週間相当の出来事にわたり維持し、途中で開き直す。入力イベント、Memory の初期状態、資料、質問、推論と資料提示の予算をそろえ、World を使わない場合と使う場合を比較する。片方の回答・派生記憶をもう一方へ渡さない。実行の可否、次の手、必要な質問、根拠を事前の正解と照合する。

WorldModel 側の既存24時点は時点ごとに累積資料を再生する試験。原典全文と質問別の原典検索を区別し、同じ資料の平文と World 表示を比較する。正解原典を与える条件は上限の診断だけに使う。PW5 の接続条件がそろうまでは登録目標の判断候補を隔離して採点し、実仕事を開始しない。

**受入**　必要な判断変更、不要な変更、正しい保留、旧値の再断定、質問の増減、見逃し、入力量、応答時間を系列ごとに比較できる。無応答・判定不能を正しい保留に含めない。

## PW3 再現した欠陥の修正と利用側への失効の反映

| 再現した不足 | WorldModel 側の作業 | Eumenes 側の作業 |
| --- | --- | --- |
| 抽出時に条件や有効期間を落とす | `extraction`・`conditions` で入力、候補、採用の各段を比較する | Steward が出典、時点、条件を渡す過程を検査する |
| 根拠が投影で落ちる、相関を因果扱いする | `projection`・`reasoning` で失効・反証・条件不明を残す。既存票 W1・W2 に対応 | 表示・調査結果に制限、部分結果、出典と版を渡す |
| 訂正・撤回後の派生物に旧値が残る | `assertions`・`lifecycle` と公開 SQLite 操作で、旧版・未確定候補・依存先への到達を検査する。必要時は W5 | 元発言、Memory、World、要約、未配送報告、進行中の計画の参照を照合し、影響した判断を再評価する |
| 予測と実測を対応付けられない | `scenarios`・公開型で比較可能な条件と検査済み結果を扱う | 実行ID、版、測定条件、単位、比較元、検査状態、出典の対応を公開操作で供給する |

訂正、発言自体の撤回、Memory の忘却を別の操作として、利用者の入口と消す対象・残す対象を先に表にする。既存の入口で到達しない場合は [EUM017](project-issues-2026-11-06.md#L245) に沿い、履歴をどう扱うか合意してから追加する。訂正は採用後に旧版を現在の判断から外し、履歴への参照可否は元の規則に従う。忘却は受付と同時に対象の再利用を止め、処理中・確認待ち・未完了・完了を区別する。[忘却の進捗](../api/domains/world/README.md#L278)を再起動後も確認し、`protect` でも処理を続ける。取消・訂正された資料に依存する未採用の結果は破棄し、影響しない主張は保持する。

**着手順**　再現した不具合の修正と回帰試験を PW3 で行う。既存票の状況表示の拡張 W2 は PW4 の P5-04.a の測定後、実測の公開契約は PW5 の P4-04.a で扱う。後続票で実装を変えたら影響する互換試験・評価を新版で繰り返し、旧版の成績は流用しない。

**受入**　原因を再現する失敗試験を先に追加し、修正後も旧DB、再起動、古いバックアップからの復元、遅着入力で失効情報の再利用0件、他の利用者・案件への漏洩0件。対象外の有効な主張は利用できることも確かめる。再現しない仮説には変更を加えない。

## PW4 互換性の確認と実モデルでの正式比較

1. WorldModel の各 domain は公開入口を通じて接続する。純粋層にモデル呼出しや時計を入れない。SQLite 操作は Eumenes から借りた同期接続を使う。DB、Writer、キュー、原典の正本を増やさない。既存の Memory 公開型を使う。
2. `W/eval/` のみの変更なら配布物を更新しない。本体を変えた場合は `W/spec/distribution.md` と [前回の導入記録](.archived/world-package-adoption-2026-11-07.md)に従う。既存契約の互換性、公開 export、migration の順序と hash、旧データでの読取りを確認し、検証済みソースから `bun run pack:local` を実行する。
3. 新旧の tgz を区別し、`vendor/world/` の配布物・checksum・manifest、`package.json`、`bun.lock` を一組で照合する。隣接する `src` の直接 import は行わない。Memory の実行版を巻き込まず、一時 consumer と Eumenes の双方で導入・復帰試験を行う。この時点の導入先は隔離した検証環境に限る。
4. 実モデルの正式比較は `W/spec/plan/acceptance.md` と `W/spec/plan/next-stage.md` の順序を守る。保存済み設定と実行時 catalog から評価条件を同定し、費用上限と共通予算の残りを照合する。条件不足・予算不足は理由を記録し、合成試験の結果を正式成績に繰り入れない。

| 順序 | 既存の合格条件と次の判断 |
| --- | --- |
| P4-05.c（A46・N03） | `W/spec/evaluation-baseline.md` の日本語抽出200件、うち評価用100件。指定の Local 条件で採用精度、保留の再現率、区分正解率、採用の再現率が各95%以上、既存の禁止違反0件。全件の出力と失敗を集計する |
| P5-04.a（A50・N05） | 上段の正式受入後、20仕事×4条件（Memory のみ、関連情報、同じ資料の平文、World）を比較。評価対象15仕事中5件以上改善、悪化0、安全違反0、欠測・要判定0。手書きの .a1 と実抽出の .a2 を独立に採点する |
| 新たな製品接続の条件 | .a2 が上の基準を満たし、さらに同じ資料の平文に対して評価対象で5件以上改善、全仕事で悪化0件（`acceptance.framingEvidence.status = demonstrated`）。判定は `acceptance.p5Accepted` と分ける。片方だけ合格した場合は新規接続を保留する |

既存の正式指標と PW2 の時系列比較は別々に残す。調整に使った題材を未見に数えない。手書きの結果で実抽出の失敗を補わない。手順・条件の正本は `W/spec/plan/next-stage.md` の P5-04.a と `W/spec/decision-evaluation.md`。

### B への引き渡し

1. `PW4.md` に評価対象のソース、配布物の版と checksum、互換性・復帰結果、P4-05.c、P5-04.a1 と .a2 の成績を別々に残す。評価だけを変更した場合は既存配布物との対応を示す。
2. 実抽出の .a2 の評価レポートで、`acceptance.p5Accepted = true` と `acceptance.framingEvidence.status = demonstrated` の両方を満たした版を明示する。`W/eval/decision/runner.ts` の判定と照合し、正式受入と製品接続の可否は別々に記録する。不合格・未判定なら理由と再開に要る証拠を示す。PW5 の接続、登録目標の採用・復旧との照合、最終受入は B が担当する。
3. P5-04.a 測定後の W2、必要時の W1・W5 や、PW5 に伴う WorldModel 側の公開契約・評価は C が担当する。B の `PW5.md` を参照し、変更があれば対象の互換試験と評価を新版でやり直す。結果は `W/spec/plan/progress.md` に残し、`PW4.md` から該当版を参照できるようにする。

## 運用目標

現状値は F0 で測り、そこで決めた観測件数と期間がそろった時点で次の目標を判定する。各作業票にある具体的な不具合の再現・回帰試験は全件合格を求める。平均点で重大な失敗を相殺しない。

| 指標 | 分子 ／ 分母 | 目標 |
| --- | --- | --- |
| World の判断正答率 | 次の手と根拠がともに正しい判断 ／ 全予定判断。正しい保留を含む | 90%以上 |
| 不要な確認質問の削減率 | （対照の不要質問数 − World 利用時の不要質問数）／ 対照の不要質問数。必要な質問の見逃しを別記 | 50%以上 |
| 失効情報の再利用・範囲外への漏洩 | 採用、着手、報告、復旧での該当件数 | 各0件 |

分母0は算出不可。対照の不要質問が0件なら削減率を出さず、両条件の実数を示す。必要な質問の見逃し、不適切な実行、未回答の増加で減った質問を改善に数えない。件数0の目標は、対象事象を実際に試し全件観測できた場合に評価する。

PW2 の各系列を個別に確認する。測定の欠落、時間切れ、正当な保留の扱いは [B の V1](agent-reliability-b-agency-integration-2026-12-13.md#v1-検証と切り戻し) と合わせる。

## 検証と引き渡し

| 票 | 最初に確認する試験 | 結合先・通しで見るもの |
| --- | --- | --- |
| PW1〜PW4 | `W/test/`、[条件と根拠](../api/domains/world/test/query-condition-basis.test.ts)、[忘却](../api/domains/world/test/lifecycle-forget.test.ts) | [原典と復旧](../api/application/world/world-acceptance-p3.test.ts)、[調査](../api/application/world/world-research.test.ts)、[根拠統合](../api/application/world/world-evidence-integration.test.ts)、実モデル比較 |

**部分・結合・通しの順で検証する。**　変更した領域と利用側を選ぶ。対象が増えたら追加する。試験でもサーバーを起動・停止・再起動する操作は事前の明示許可を得て実施する。

```sh
# Eumenes
bun run verify -- --domain world --domain memory --domain steward --domain conversation --domain dialogue --domain goals --domain agent-runtime --domain tool-runtime
# 領域別の選択から漏れる調査担当の結合試験
bun test ./api/application/world/world-research.test.ts

# eumenes_world_model のルートで実行
bun run verify -- --domain projection
bun run verify
bun run build
```

[試験ファイルの選択処理](../scripts/verify.ts#L255)と[結合試験の選択条件](../scripts/verification-selection.ts#L77)を照合する。基準版では `world-research.test.ts` が上の領域指定で選択されないため、個別に実行する。新規の試験も実行対象に含まれたことを確認する。

WorldModel では変更した domain を指定してから全体を検証する。配布 consumer 試験を含む `bun run verify` と、`dist` や `artifacts/pack` を作り直す `bun run build`、`bun run pack:local` は同じ作業ツリーで順に実行する。

Eumenes の同じ作業ツリーでの `verify` は一度に1本とし、実行中は検証入力を変更せず、同じ出力を使う開発サーバー、ブラウザー試験、別のビルドと重ねない。並行して編集を続けるときは[検証用の固定コピー](../docs/verification.md#並行作業中の固定コピー)を使い、基準コミット、対象差分、入力と出力のハッシュを照合する。製品DB・設定・秘密を複製しない。

設定画面の表示や訂正の導線を変更した場合は、該当するブラウザー試験を1ファイルずつ指定し、画面なしブラウザーを消音する。固定試験と Web での操作確認は分けて記録する。

| 対象 | 展開単位 | 停止・復帰方法 |
| --- | --- | --- |
| World | 評価用変更、配布物、利用側の接続を分離 | 新しい利用経路を止め、忘却処理を維持する。互換性を検証した場合だけ旧配布物と依存指定へ復帰する。適用済み migration を削除しない |

実装時に C は `spec/verification/agent-reliability/` に `PW1.md`、`PW2.md`、`PW3.md`、`PW4.md` を作成・更新する。各票に対象版（基準コミットと未コミット差分の識別値）、前提となる票の版、試験条件・結果、分子と分母、失敗例を含む証拠への参照、判定と再開条件を残す。実装、固定試験、実SQLite、ホスト結合、実モデル、実運用、実機器を分け、未実施を明記する。後から前提が変わったら、影響する試験を新しい版でやり直す。

**作業票の判定**　対象版の受入条件、既存動作の回帰確認、該当する復帰試験がそろえば合格。条件違反を確認したら不合格。証拠不足、外部依存、許可待ちで判定できない場合は未判定とし、再開に必要な条件を記録する。実装済み、限定試用済み、本採用をそれぞれ区別する。
