# Eumenes 本体への Curiosity 導入　実装計画

2026年12月13日（日本時間）　CU0〜CU6 の試験用ホストを実装。後続の [G6](verification/curiosity/graph.md) で既知と未知のグラフを任意接続し、[配布物](../vendor/curiosity/manifest.json)を 0.2.0 に更新した。通常環境は無効。調査基準 `6ff5e3eb`　[検証記録と未実施範囲](verification/curiosity/README.md)

本人の新しい指示も登録目標もないときに、手元の証拠から問いを一つ見つけ、答えによって次の問いが変わるところまでを本体で確かめる。対話、登録目標、約束した仕事を優先し、本人が戻ったら処理を譲る。

[設計案](curiosity-integration-2026-12-13.md)と[引き継ぎ](../../eumenes_curiosity/plan.md)を本体の作業に分解した。[配布元の実装計画](../../eumenes_curiosity/spec/implementation-plan.md)の C1〜C7 が検出・統合・手段選択・解明・再計算と梱包を担う。本体は公開 API を呼び、証拠の範囲、実行の可否、保存と復旧を担う。別プロジェクトへの文書リンクは隣接配置を想定する。ビルド・実行時に必要な Curiosity の成果物は tarball だけとする。

## 1. 着手順と初回の完了条件

**初回の実装範囲は CU0〜CU6。** テスト用ホストだけに固定時計、一時 SQLite、合成データ、模擬の照合先を渡す。製品の設定・DB スキーマ・画面・常駐処理・モデルへの指示は変更しない。実資料への接続、通常環境での自発実行、発話は後段で個別に判断する。

| 作業票 | 着手条件 | 完了を示すもの |
| --- | --- | --- |
| CU0　現行動作と契約の固定 | 設計合意後。配布物を待たずに開始可 | 比較用の既存動作、合成入力、必要な公開操作と不足点の一覧 |
| CU1　配布物の受入 | CU0 と配布元 C7 の成果物 | 隣接ソースなしで import・型検査・再導入に成功 |
| CU2　候補の観測 | CU1 | 登録目標0件から候補1件。目標・質問・実行・発話の追加0件 |
| CU3　空き時間と中断 | 判定材料の確認は CU0 から。実候補との結合は CU2 後 | 競合時に本人の処理が進む。空き時間一回につき自主調査は最大1件 |
| CU4　受付と復旧 | CU2・CU3 | 受付直後に中断しても同じ操作の模擬取得は通算1回 |
| CU5　採用と失効 | CU4 | 結果で次の問いが変わる。訂正・忘却・権限変更で古い結果の再採用0件 |
| CU6　本体での通し受入と切り戻し | CU1〜CU5 | 独立二例と訂正、障害注入、無効時の回帰、旧版への復帰の記録 |

**計測版の受入**　当初の配布物は `eumenes-curiosity@0.1.2`、[公開契約](../../eumenes_curiosity/spec/plan/contracts.md)は第1版。`evaluate` と `resolve` の実物を合成試験で呼ぶ。障害注入用の代役や配布元の試験は本体での実物の受入件数に含めない。[レビューと再検証](verification/curiosity/review.md)に初回との差分を記録する。

## 2. CU0　既存の動作を比較できるようにする

[検証用の固定コピー](../docs/verification.md)に基準コミットと対象差分を固定する。[Agency 0.1.21](../vendor/agency/manifest.json)、[WorldModel 0.0.1](../vendor/world/manifest.json)、[SkillSmith 0.1.0](../vendor/skill-smith/manifest.json) の実際の配布物とロックを記録する。初回はこの3件を据え置く。

| 現行の接点 | 最初に固定する挙動と制約 |
| --- | --- |
| [会話の手番](../api/application/agency/always-on-host.ts)・[目標処理](../api/application/agency/goal-agenda.ts) | `kickScope` は `runAgendaStep` の後に `runGoalStepIfDue` を呼ぶ。登録0件では目標の `nextAt()` は `null`、`tick` は休止。登録ありの進行とあわせて前後比較する。 |
| [登録目標の進行](../api/application/agency/registered-goals.ts)・[仕事の観測](../api/application/agency/work-observation.ts) | `agency.goal.advance` は別のジョブ。手番の終了だけでは判定できない。画面外の会話にある約束と未報告結果も用意する。 |
| [調査の入口](../api/application/agency/research-admission.ts)・[受付時の照合](../api/domains/dialogue/service/agency-actions.ts) | 同梱版の `requestResearch` は `requested: false` でも直近の本人発言を必要とし、報告の約束を作る。既定の調査先は `web.note`。`assertAgendaTicket` が保存済みの依頼と照合する。本人発言やチケットを合成せず、検査を維持する。 |
| [World の照会](../api/domains/world/service/world-query.ts)・[調査結果の再照合](../api/application/world/world-research-ports.ts) | 目標 ID なしの `snapshot` と `gaps`、`world_claim` の版と範囲の照合を使える。`linkGaps` は呼ばない。照会不能や部分取得を不在扱いしない。 |

同じ入力で既存の応答、登録枠、仕事・調査・報告、質問台帳、発話、推論回数、待機予約を採取する。新しい依存を渡さない状態と比較できるよう、通常の会話、登録0件、実行可能な目標あり、別会話での調査待ちを分ける。比較に製品データを持ち込まない。

## 3. CU1　tarball を本体に取り込む

1. 配布元 C7 の `artifacts/pack/` から tgz、SHA-256、同梱の `distribution-manifest.json` と同内容の manifest を受け取る。`examples/` の公開 API 使用例と `artifacts/verification/` の P01〜P04 の結果を同じ版で照合する。名前、版、契約版、ソース識別情報、公開 export、ハッシュを確認する。梱包一覧で ESM・型宣言を確認し、作業ツリー参照や試験用ホスト、DB、設定、秘密の混入を拒否する。
2. 空の一時プロジェクトで `eumenes-curiosity` から import し、公開型で評価と解明を呼ぶ。ソースへの相対参照・ワークスペースリンク・内部ファイルへの直接 import を残さない。契約不一致やハッシュ違いの配布物が採用されないことも試す。
3. [World の配布例](../../eumenes_world_model/spec/distribution.md)に沿って `vendor/curiosity/` に版・ハッシュ付き tgz、`.sha256`、manifest を置き、[package.json](../package.json) の `file:` 指定と [bun.lock](../bun.lock) を一組で更新する。隔離コピーで `bun install --frozen-lockfile` を実行し、展開されたコード・型と tgz を照合する。無関係な依存差分は除く。

## 4. CU2　証拠を渡し、候補だけを観測する

[curiosity-input.ts](../api/application/agency/curiosity-input.ts) は各 domain の公開出力から参照と待機条件を組み立て、[curiosity-host.ts](../api/application/agency/curiosity-host.ts) が評価・実行可否・結果の引き渡しを調整する。各 domain は自分の業務判断、SQL、試験を所有する。下位 domain からホストを参照しない。

- **無効時**　通常の[組み立て](../api/application/agency/assembly.ts)では入口を起動しない。追加の照会、タイマー、書き込み、推論、外部呼び出しはすべて0件。
- **候補観測時**　テスト用ホストから合成入力を渡して評価する。取得先は接続しない。`candidate`、`deferred`、`none` と理由を記録し、型不正・契約版不一致は別に拒否する。会話の10枠、[Goals の提案・採用](../api/domains/goals/README.md)、[本人に尋ねた質問の台帳](../api/application/agency/always-on-records.ts)には書き込まない。
- **模擬実行時**　同じ入口に読み取り専用の模擬照合先だけを接続する。実際の担当、Web、モデル、コード変更、発話への経路を持たせない。意図と仮説の意味づけは構造化した試験入力で与え、個別の文言や資産名で分岐しない。

| 渡す情報 | 本体で確かめること |
| --- | --- |
| 証拠・計測定義 | 主体、範囲、対象、出典 ID と版、評価時点、参照できた範囲、計測点の定義、単位、時計、観測と推定の区別。本文は複製しない。 |
| 試行・取得手段 | 目的、比較条件、指標、基準、操作と仮説の別 ID、結果、新証拠。直接手段と、資産の版、能力、入出力、制限、見送り理由、同じ版の検証根拠。 |
| 評価結果 | `origin=curiosity`、問いの ID、入力版、根拠、理由、対案、方法と版、費用・判断への影響、型付き解明条件、更新先を照合する。関連目標は任意参照で、許可と優先度を継承しない。 |
| 同一性 | `questionId` は主体・範囲・対象・必要な観測・条件で決まる。`inputVersion` は取得要件に影響する版。両者と方法 ID・版を含む `operationKey` をそのまま使い、ホストは `receiptId` と対応付ける。 |

`evaluate({ snapshot, previous, changes, limits })` の `previous` には確定済みの状態だけを渡す。`changes` は訂正・忘却・失効を含む関係分に絞る。配布物が返すキーを本体で作り直さない。同値の新版は参照を確認し直し、再取得は抑える。操作キーが同じでも実行中に古くなった出典の結果は採用しない。

World の試験では同梱版と合成原典を使い、条件充足後も関係の `MEASUREMENT_MISSING` が残る例を固定する。個々の時刻の有無は計測定義と観測から Curiosity が判定する。World が無効・保護中・照会不能・部分取得なら、見えない範囲から問いを作らない。独立に渡した合成観測と World に由来する値を区別する。

## 5. CU3　本人の作業を先に通す

[会話の待機判定](../api/application/agency/always-on-cycle.ts)の `mayStep` は入力中でも待機中の調査を通す場合がある。自主調査の許可には使わない。以下の順で確認し、不明な項目があれば保留理由を返す。既存の会話・目標の実行順と待機時間は維持する。

1. [画面・前景の状態](../api/application/agency/always-on-busy.ts)、[発話開始通知](../api/application/media/live-bridge.ts)、`createIdleWatch` を照合する。入力、ASR、前景推論、応答、読み上げ、停止指示、対象の一時停止、自律処理の無効時は着手しない。既存の待機境界の直前と直後を固定時計で試す。
2. 同じ本人の別会話も含め、実行可能な登録目標、約束した仕事・調査、未報告の結果を確認する。`keepsPromise`、[目標進捗](../api/application/agency/goal-progress.ts)、[復旧予定](../api/application/agency/goal-recovery.ts)を突き合わせる。外部待ちなら予約資源を除いて利用可能な分だけ扱う。表示用一覧だけで空きを判断できない場合は、所有側の公開照会に必要な項目を CU0 に記録し、初回はその状態を試験で注入する。
3. 許可した範囲と予算を渡し、Curiosity が絞った一件の権限、版、残予算を本体で再検査する。判断への影響、費用と解明できる依存先、同条件での問いの ID 順は配布元の契約試験と照合する。採択は空き時間一回に最大1件。同じ待機中に通知が重なっても枠は増えない。
4. 前景の世代を記録し、本人が戻ったら新規投入を止めて実行中の処理へ取消を通知する。[ホスト再構築](../api/application/agency/rebuilding-host.ts)時も旧処理を失効させる。送出直前と採用時に再検査し、本人が再び離れても古い世代の結果は捨てる。

## 6. CU4　模擬照合を一度だけ実行し、中断から復旧する

[調査受付](../api/application/agency/always-on-flow.ts)、[チェックポイント復旧](../api/application/agency/always-on-recovery.ts)、[登録目標の受付照合](../api/application/agency/goal-receipts.ts)に沿って、本体側で受付の前後を検証する。初回は一時 DB 上の試験用保存先と、受付を照会できる模擬実行先を使う。実行先が読み取れるのは指定した合成記録だけ。製品に第二の仕事台帳を増やさない。

| 中断点 | 保存・再開の手順 | 失敗させて確かめること |
| --- | --- | --- |
| 選択後、送出前 | 単一 writer で主体・範囲、操作の鍵、入力版、前景世代、進捗と予算予約を確定。競合した側は同じ操作を照会する。 | 二つの通知が同時に来ても予約1件。巻き戻し時は送出0件。 |
| 送出後、受付 ID の保存前 | 書き込み処理の外で照合を依頼。復旧時は同じ操作の鍵で実行先に問い合わせる。 | 受付済みなら同じ受付を追う。照会不能、結果不明、既知の受付の消失、停止未確認では再発行0件。 |
| 未受付を確認 | 確実に未受付で過去の受付記録と矛盾しない場合に限り、CU3 と入力版を再検査し、同じ鍵で開始する。 | 別主体・別範囲、鍵と入力の不一致、失効、予算切れなら開始0件。 |
| 結果到着後、採用前後 | 受付 ID、消費予算、結果参照と採用状態を照合。採用済みの同一結果は再利用し、支出を重複計上しない。 | [再起動試験の例](../api/application/agency/goal-restart.fixture.ts)に倣い、同じ一時 DB を開き直す。二重取得・二重採用・二重報告0件。 |

複数 domain の更新は公開操作を同じ writer のトランザクションで呼ぶ。application に SQL を置かない。初回の試験用記録と実際の [Dialogue の受付](../api/domains/dialogue/service/agency-state.ts)を混ぜない。

## 7. CU5　検査した証拠だけを採用し、訂正を反映する

- 採用する writer の中で CU3 の条件、受付、入力・原典・方法の版を再検査する。`resolve({ candidate, current, result, limits })` に読み直した現行入力と未採用の模擬結果を分けて渡す。`proposed` の結果参照、導出元、更新・失効対象、次の候補、予算精算を一緒に確定する。途中失敗なら一部だけ残さない。`rejected` の理由を記録し、棄却値は次の入力にも報告にも使わない。
- 同じ範囲、トレース、時計、単位、イベント種別、定義上の先頭番号に合う有限値だけが解明条件を満たすと確認する。先頭欠損を後続で補わず、範囲外を丸めない。未測定、取得不能、矛盾、期限切れ、範囲不足を区別する。推定を含む導出は推定のままにする。
- 訂正は依存する区間・候補・未送信報告だけに反映する。資産だけが失効した場合は問いを保ち、方法を再評価する。[忘却受付](../api/domains/dialogue/service/agency-forgetting.ts)以降は再利用を止め、復旧時も権限外や他の範囲から復元しない。無関係な結果は残す。
- 同一版の再配信、同値更新、循環で再起動し続けない。件数と展開範囲は `limits` で制限し、時間上限はホストが処理単位ごとに確認する。打ち切り理由、再計算した対象、残した問いを照合する。新しい証拠がなければ同じ取得を繰り返さない。

## 8. CU6　本体での受入と切り戻し

[配布元の受入ケース](../../eumenes_curiosity/spec/plan/acceptance.md)と同じ条件・ID で照合する。CU1 は配布検査 P01〜P04、CU2・CU5 は入力と結果の境界 U01〜U21、CU2〜CU5 はホスト結合 H01〜H12、CU6 は通し E01〜E03 に対応する。配布元の検証記録と、本体が同じ tgz を通して観測した結果を分けて残す。

### 部分試験

合成トレースは発話終了 0、ASR 確定 250、初回トークン 650、テキスト確定 900、再生開始 1,900 ms。初期観測から先頭チャンクのホスト到着を省く。計測定義に親区間と子区間の分割点を与え、両方の子区間に同じ条件で取得手段を用意する。正解の問い、停滞判定、採用資産、次の調査先は入力に入れない。

| 同じ予算で変える条件 | 配布物と本体の境界で期待する結果 |
| --- | --- |
| A　欠測のみ、直接取得可 | 1,000 ms の分割に必要な問い1件。理由は `missing_observation` のみ。 |
| B　同条件の試行を追加 | 基準 1,900 ms に対し別操作・同仮説で 1,900、1,920、1,910 ms。区間の新証拠なし。判断を変える対案と識別手段が揃い、`untested_alternative` が加わる。理由2件、問いは A と同じ1件。 |
| C　直接取得不可で架空の二重配信照合ツールを追加 | B の問いと理由を維持し、当該版で検証したイベント照合能力だけを転用。全件保証を断念した理由、先頭番号の確認方法、棄却条件を維持。改名しても選び、同名で能力なし・版違いなら選ばない。直接取得で十分なら転用0件。 |
| 1,900 → 1,600 → 1,300 と改善、反証あり、比較不能、TTS 単体指定 | 視点変更の提案0件。指定範囲内で必要な欠測だけを残す。 |
| 既知、計測機構なし、先頭欠損、別時計・別範囲、範囲外、推定のみ | 既知なら同じ取得0件。未計測なら計測追加の提案まで。無効値・推定を実測として採用しない。 |

### 結合・通し試験

CU0 と無効時を比較し、候補観測時の副作用0件を確認する。続いて条件 C を使い、各例を新しい一時 DB で始める。E01 と E02 は模擬取得の戻り値だけを変える。受け入れる到着時刻は 900〜1,900 ms（両端を含む）。特定できるのは長い区間までで、原因は未確定。次の候補は同じ枠で実行しない。

| 試験 | 確定から到着まで | 到着から再生まで | 次に必要な観測 | 模擬取得 |
| --- | ---: | ---: | --- | ---: |
| E01　1,100 ms | 200 ms | 800 ms（親区間 1,000 ms の80%） | ブラウザー受信 | 1回 |
| E02　1,750 ms | 850 ms | 150 ms | TTS 要求送信 | 1回 |
| E03　同じトレースの訂正　1,100 → 1,750 ms | 200 → 850 ms | 800 → 150 ms | 受信の旧候補が失効し、要求送信が残る | 初回1回、追加0回 |

入力を読んだ直後、予約後、受付直後、採用直前、確定直後に中断点を置く。本人の復帰、他の目標の実行可能化、停止、原典の訂正・忘却、予算切れ、権限変更、再送、再起動を組み合わせる。CU3〜CU5 の期待件数と、本人の仕事が先に進むことを検査する。

### 実行手順と成果物

[検証手順](../docs/verification.md)に従い、固定コピーで部分 → 結合 → 通しの順に実行する。依存は `optionalDependencies` に置いた。配布物の受入時には [検査スクリプト](../scripts/verify-curiosity.ts) に配布元と照合した SHA-256 を渡す。配布物または展開先がない場合、実物を使う試験はスキップとなり、受入済みとは扱わない。

```sh
bun scripts/verify-curiosity.ts vendor/curiosity/eumenes-curiosity-0.1.2-c1ed547f6107.tgz c1ed547f610734649f91a34075a818c7f789107ceb57a937d2d5785740537fbb
bun run typecheck
bun test ./api/application/agency/curiosity-input.test.ts
bun test ./api/application/agency/curiosity-host.test.ts ./api/application/agency/curiosity-recovery.test.ts
bun test ./api/application/agency/always-on-step-scope.test.ts
bun run verify -- --domain goals --domain dialogue --domain world
bun test ./api/application/agency/curiosity-flow.test.ts
```

- [domain 表](../scripts/domains.ts)で、基準版の3 domain 指定では外れていた `always-on-step-scope.test.ts` とホスト・復旧・通しの試験を Dialogue に追加した。入力試験は World 経由で選択される。[選択処理](../scripts/verification-selection.ts)の結果と共有コードの対象外警告も照合する。
- 変更に応じて `conversation`、`continuity`、`inference`、`queue`、`memory`、`steward`、`agent-runtime`、`tool-runtime`、`voice-dialogue`、`settings` など影響する利用側を `--domain` で追加する。サーバー操作を伴う試験は [作業規則](../AGENTS.md) に従う。ブラウザー E2E は対象ファイルを指定して別に実施する。
- `spec/verification/curiosity/` に基準版と差分、tgz の版・SHA-256、コマンド、選択ファイル、件数、未実施範囲を記録する。各ケースで候補・見送り理由、受付・取得・採用回数、消費予算、再計算した区間、残った問いを示す。会話本文、音声、秘密、設定値、生応答は残さない。固定試験、実モデル、ブラウザー、実機器を分ける。
- **切り戻し**　まず入口を無効化し、進行中の照合を取り消して遅着結果の採用0件を確認する。次に隔離コピーで import を含む本体差分、依存指定、ロック、配布物を導入前の組に戻す。再導入して CU0 を再実行し、既存処理と予約に差がないことを確認する。初回に製品 DB の復元作業はない。

## 9. 初回受入後に残る作業

以下は実資料を扱う段階の実装順。CU6 合格後に対象資料、許可範囲、実行予算、停止方法を合意した範囲で進める。World に依存しない手元資料の検証と、World の根拠を仕事に使う判断は分ける。

### CU7　許可済みの手元資料と実測の出所を確認する

- [既存の資料・手順検索](../docs/knowledge.md)から、版・出典・権限・確認済み能力を再照合できる取得手段を一つ選ぶ。通常会話からの Skill 自動登録は行わない。目的・仮説の解釈が必要なら既存の LLM 経路を検討し、[R1](verification/agent-reliability/R1.md) の Agenda に残る推論と採用の対応を確認する。まず読み取りと候補観測だけで試す。
- 音声の [`voice.first_chunk_ready`](../docs/logging.md) は合成処理の作成から最初のチャンクを採用・公開するまでの経過時間。最初の試行が失敗する場合もあり、指定番号のホスト到着時刻は保証しない。[合成処理](../api/domains/voice-dialogue/service/synthesis.ts)と[セッション](../api/domains/voice-dialogue/service/run-speech-session.ts)で計測点を照合する。異なる時計のホスト値とブラウザー値を直接引かない。
- **完了条件**　同一トレース・定義上の先頭番号・比較可能な時計・単位・出典版を証明できる場合のみ実測として採用する。取得手段がなければ保留し、計測自体がなければ計測追加案を残す。合成値や代用値で実測試験を通さない。

### CU8　World Model に検査済みの観測を渡す

[PW4](verification/agent-reliability/PW4.md)・[PW5](verification/agent-reliability/PW5.md)で仕事・登録目標への新規接続は保留中。基準版の P4-05.c は正式 Local・リモート対照とも0/200、P5-04.a2 は0/80セル。実抽出の同一版・同一レポートで `acceptance.p5Accepted = true` と `acceptance.framingEvidence.status = demonstrated` の両方を確認する。CU6 の合成試験はこの判定に算入しない。

1. **原典の所有側**　[WorldModel の後続計画](../../eumenes_world_model/spec/plan/next-stage.md)の P4-04.a に合わせ、実行・操作の ID と版、引数のダイジェスト、範囲、比較条件、基準・測定窓、指標・単位・統計量、入力と構成、検証状態・検証器版、結果の出典とダイジェストを公開照会で取得する。モデルの自己申告を実測として受け付けない。
2. **本体の World domain**　[原典の組み立て](../api/application/world/world.ts)と[原典の検査](../api/domains/world/service/source-adapter.ts)に、会話とは別に権限・版を照合できる実行記録の読取りを接続する。`world-query.ts` の `basisOf` と関係探索の `graph` は現在 `observations: []` を渡す。両方に同じ時点の検査済み `Observation` と `currentVersions` を渡し、経過 ms と観測日時を分ける。訂正・忘却・復旧後も再検査する。
3. **独立 WorldModel の変更判断**　現行の `evaluateConditions`、出典・失効処理で観測の版、単位、検査根拠、導出元を追えるか先に試す。表現できない例を固定できた場合に、必要な公開型の変更を配布元と調整する。W2 は測定で判明した不足に絞る。更新が必要なら新しい tarball で互換性と復帰を確認し、`vendor/world/` を独立に更新する。
4. **完了条件**　[既存の調査経路](verification/agent-reliability/PW1.md)の `world.find` → `world.query` → 報告採用時の再照合を維持する。P5-01.i・P4-04.b 以降は PW5 の順で進め、cache-latency の一巡、判断比較、訂正対照、World 無効・権限隔離を検証する。音声の例をこれらの代替にしない。

### CU9　通常環境の待機、実行、報告を段階的に接続する

1. **候補の観測**　[起動・待機処理](../api/application/agency/always-on-runtime.ts)は会話がなく次回時刻もなければ起床を保証しない。証拠の変更確定時に影響範囲を記し、既存の待機通知と組み合わせて未評価分だけを読む。登録目標0件・会話未選択でも一度評価でき、無関係な更新では起床0件を確認する。常駐エージェントや全件走査を増やさない。
2. **読み取り専用の実行**　本人発言に依存しない起点、停止、予約、受付照会、復旧を既存台帳の公開操作で扱えるか照合する。現在の Agenda 経路には `maxConcurrent`・`dailyLimit` の件数検査が適用されない。自主調査の許可・上限を別途検査できるまで有効化しない。不足は最小の公開契約案にまとめ、必要なら Agency の別版を受け入れる。新規ツールが必要なら[登録手順](../docs/toolchain-extension.md)と[検証手順](../docs/toolchain-extension-verification.md)に従う。
3. **報告**　結論や次の行動が変わる検査済みの差分だけを、宛先と許可が確認できる[既存経路](../docs/agency.md)へ渡す。全停止、発話だけの抑制、話題の抑制、忘却を再検査する。[R2](verification/agent-reliability/R2.md) の Live での伝達と再起動後の対応は未確認。提案と伝達を区別し、同じ結果を二重報告しない。外部調査、有料 API、コード変更、先回りの発話へ許可を広げない。

**導入判定**　各段階で無効時と同じ予算の対照を取り、判断を変えた発見、不要な介入、誤転用、再調査、不要な発話、前景の初回応答遅延を記録する。競合・権限逸脱・失効後の採用・重複があれば対象の入口を止め、受付と未送信結果を照合して直前の段階へ戻す。
