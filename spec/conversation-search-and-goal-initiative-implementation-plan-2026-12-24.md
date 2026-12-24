# 通常会話の受付と返答、登録目標の自発行動の実装計画

2026年12月24日　[合意済みの方針と検証条件](conversation-search-and-goal-initiative-2026-12-24.md)に基づく計画。実装前の基準は main の `2e9a39da`。**実装済み。開発環境に反映。** 以下は実装時の計画。実施結果、計測値と未確認事項は[検証記録](verification/conversation-search-and-goal-initiative-2026-12-24.md)を参照。

## 到達点と実施順

**まず、発言どおりに会話・検索・操作・音声が動き、目標の調査が許可の範囲で進むことを確かめる。** 検索や操作の要らない短い会話は、文字・確定音声・画像ともに独立した事前判定0回、本文生成1回で返す。会話が途切れたら既存の Agency が登録目標の未達条件を調べ、根拠を検証して進捗を伝える。

速度の最適化は後に回す。[今回の合否と応答時間](conversation-search-and-goal-initiative-2026-12-24.md#今回の合否と応答時間)に従い、中央値が2秒程度でも動作が正しければ先へ進む。ただし、短い会話で最初の本文まで4秒前後かそれ以上の待ちが明らかな場合は、今回の改修で原因を調べて対処する。

| 段階 | 変更の単位 | 次へ進める条件 |
|---|---|---|
| 0 | 症状の再現と判定基準 | 誤送信、誤った引渡し、調査停止、受付前の余分な推論を個別に検出できる |
| 1 | 受付を確定する前の返答準備 | 一般履歴への混入、入力の二重採用、発言順の逆転がない |
| 2 | 最初の生成で返答・照会・引渡しを選択 | 通常返答が1回で流れ、依頼時の根拠・対象・権限の検査も通る |
| 3 | 画像・音声・再開を含む通し確認 | 今回の入力と対応した本文が届き、設定に従って一度だけ読み上げる |
| 4 | 目標の実行予約と保留理由 | 実際の読取り担当と予算管理を組み合わせて、正当な予約と拒否を再現できる |
| 5 | 未達条件の調査、検証、待機からの再開 | 本人の再指示なしで調べられる条件が進み、同じ手を繰り返さない |
| 6 | 優先順位と反映後の確認 | 背景処理中も会話を待たせず、停止・再起動・取消を守れる |

会話側は段階0〜3、目標側は段階4〜5でそれぞれ差分と結果をまとめ、段階6で組み合わせる。段階4の再現試験は段階0の時点で用意できる。通常サーバーへの Curiosity の再接続、記憶の削減、作業許可の拡大、モデルや接続先の変更は対象外。

## 0　症状を再現し、判定に必要な記録を揃える

1. 変更前に段階1〜3の通常返答、依頼、案件、画像、音声の例と、段階4〜5の予約保留・思考上限の例を固定試験で再現する。手元で再現できなかった例と、コードを読んで見つけた仮説は区別する。生成結果の文言に頼らず、推論回数、渡した資料、保存先、受付・配信・取消の件数を調べる。
2. 発言を受ける入口から本文の公開までを対象に、推論先と実行順、何の完了を待ったかを確認する。[既存の集計](../scripts/conversation-performance.ts)の `runTiming` は `dialogue.accepted` が起点で、受付前の[着手判定](../api/domains/dialogue/service/opening-intent.ts)を含まない。まず既存の[ログ](../docs/logging.md)と固定試験を使い、判定に必要な対応が取れない箇所だけ計測を補う。集計を変更する場合は[集計試験](../scripts/conversation-performance.test.ts)で受付前、並行会話、再送、失敗、取消、本文なしを確認する。
3. 文字・画像は `POST /api/runs` の受信開始、音声は[認識確定後の会話送信](../api/domains/voice-dialogue/service/respond.ts)から、利用者に渡せる最初の本文までを測る。HTTP の `X-Request-Id`、発言の `requestId`、`utteranceId`、`runId`、`jobId`、推論の `attemptId` を区別する。受付前に run がない時間、受付されなかった発言も残す。時刻の近さだけで別の処理を結び付けない。
4. [dialogue.first_delta](../api/domains/dialogue/service/generation-stream.ts) はサーバー側の観測点。仮の断片、制御出力、待機表示、受付文を本文に数えない。ブラウザーでは実際の表示と再生開始も確認する。送信前の画像準備・音声認識や本文公開後の音声合成・再生が遅い場合は、その区間を別に追う。

**比較の条件**　検索や操作が不要な検証用の短文を3件決め、変更前後でそれぞれ新しい2会話に同じ順で送る。過去の6件の中央値は参考に留める。音声や画像付きの入力も確認し、文字・音声、画像の有無、初回・継続、背景処理の有無を区別する。件数、中央値、遅い例、失敗件数を残し、少数なら全件の時間を併記する。

**遅延の再確認**　最初の本文まで4秒前後かそれ以上かかったら、同じ条件で再確認する。受付順の待ち、SQLite、推論、本文公開、画面への配信を分けて追い、遅れが出た入力と状態で修正の効果を確かめる。中央値の短縮だけを目的とする追加の調整や大規模な速度比較は今回行わない。

## 1　一般履歴に確定する前に最初の生成を始められるようにする

### 入口ごとの現状と変更箇所

| 入力 | 現状 | 変更 |
|---|---|---|
| 案件相談も受け付ける一般会話の文字・確定音声 | [受付処理](../api/application/projects/consultation-dialogue.ts)が `stage` と発言順の確保後に `openingIntent` を待つ。一般会話であれば判定を run に渡す | 本文を保留する境界は残し、最初の呼び出しで返答も生成できるようにする |
| 一般の画像添付（画像のみを含む） | 画像以外のファイルがなければ、一般会話で画像を結び付けた後に [runConversationTurn](../api/domains/dialogue/service/routed-turn.ts) が着手判定を呼び得る | 今回添えた画像を最初の生成に渡す。画像の有無だけで案件に送らない。画像だけでも前後の発言順を守る |
| 案件相談を受け付けない一般会話 | 既存の受付から一般の生成に進む | 受付後に段階2の選択を使う。案件側の保留や判定を新たに挟まない |
| 案件画面、明示宛先、専用フォーム、画像以外のファイルを含む送信 | [画面・宛先](../api/application/projects/consultation-gate.ts)や添付の事前確認など固有の条件がある | 専用の判定、拒否、下書き保護を維持する。通知、予定、専門担当の実行も一般会話の対象から外す |

### 保存・公開の境界を先に検証する

現行の[生成準備](../api/domains/dialogue/service/generation-prepare.ts)と[結果の確定](../api/domains/dialogue/service/generation-settle.ts)は、どちらも保存済みの会話実行（run）とジョブIDを照合する。保留中に通常のジョブをそのまま起動すると、対象の run が見つからず処理が打ち切られる。逆に、先に発言を一般履歴へ書くと案件の隔離を守れない。

**先に模擬推論で確かめる案**　案件の可能性を残す入力に限り、[案件側の保留記録](../api/domains/projects/consultations.ts)を正本に、生成枠を確保して最初の推論を始める。一般会話への確定時に、進行中の生成を一度だけ run に結び付ける。この案の成立を確認してから、通常の生成経路に接続する。

1. **保留中**　[発言保存・ジョブ登録](../api/domains/dialogue/service/intake.ts)と入力構築を分ける。記憶、訂正・忘却、未回答の発言、メモ、資料、[Agency の入力](../api/application/agency/always-on-reply-input.ts)を既存経路と比較する。今回の本文を一般履歴・記憶・後続の推論・入力記録に残さず、履歴の区切り、未解決事項、質問、観測予約を先に消費しない。保留中も忘却に関する検査を通す。
2. **実行枠と終了処理**　[キュー](../api/domains/queue/service/runner.ts)と[生成ハンドラー](../api/domains/dialogue/service/generation-handler.ts)で、run のない保留中と、確定後の通常処理の境界を決める。キューに本文を複製しない。自分が確保中の枠を使う後続ジョブの完了を待たない。推論や前件待ちを SQLite の書込み取引の外に置く。受付の成功・拒否・取消・期限切れのいずれでも、送信元の待ちと実行枠が残らないようにする。
3. **一般会話に決定**　保留の世代、画面・宛先、発言順、入力と根拠の版、推論権限と取消を照合する。application が各 domain の公開操作を使い、単一 writer の取引で `general`、発言・run、`generalRun`、必要な音声対応を確定する。実行中のジョブに結び付け、[回答の採用権限](../api/domains/dialogue/service/answer-adoption.ts)を実際の所有者・試行・世代と一致させる。再度のジョブ登録や本文生成は行わない。
4. **案件に決定**　一般側の推論枠と発言順の待ちを解放してから、必要な案件処理を専用経路で続ける。専用側の応答と一般会話を独立して確認する。非公開の発言を一般の継続用スレッド、デバッグ用入力、開いた画面に残さない。

| 模擬推論の止め方・失敗の入れ方 | 段階1の合格条件 |
|---|---|
| 逐次出力で通常返答に確定した直後、最初の本文を渡して以降の生成を止めておく | 受付確定後、推論終了を待たず最初の本文が1回届く。再開後も冒頭の重複がなく、回答の採用は1回 |
| 出力の途中では本文か操作かを確定できない、または最後に一括で届く | 確定前の公開・実行は0件。確定後に対応する処理を一度だけ行う。この結果を逐次出力の合格には使わない |
| 案件の対象照合を遅らせ、同じ会話へ次の通常発言を送る | 前件の一般履歴・一般ツール実行・一般側からの読み上げは0件。後件は進行し、前件の回答は案件側にだけ結び付く |
| 確定前に取消、権限失効、根拠変更、切断・再起動が起きる | 失効した候補の公開と外部操作は0件。[現行の復旧処理](../api/domains/projects/repository/consultations.ts)に沿って未確定分を整理し、一般会話に自動転送しない |
| 確定後に取消、割込み、同じ受付の再送が起きる | 発言の重複保存・再発注は0件。取消後は旧世代の未配信分を破棄し、すでに届いた内容や受付済み操作を消さない。異なる内容で同じIDを再利用したら拒否する |

保留中の入力を守りながら確定・終了まで扱えない場合は段階1で設計を見直す。一般履歴に書いてから削除する方法、受付前後で本文を二度生成する方法は採らない。

## 2　返答を作るLLMが必要な処理を選ぶ

| 最初の出力 | 続ける処理 | 避けること |
|---|---|---|
| 本文 | 同じ生成の本文だけを逐次配信する | 「返答する」とだけ答えさせてから本文を再生成する |
| 回答に必要な照会 | 記憶・履歴・メモ・目標の読取りを必要な範囲で使う。公開調査は `web.note` の既存の受付・許可を通す。外部作業の委任を伴うときは下の引渡しへ進む | 担当を探す `find_toolchain` と情報検索の混同。未確認の内容や未完了の仕事を結果として伝える |
| 操作・依頼の引渡し | 本文を公開する前に、既存の詳細判定を呼ぶ。一般の操作か案件か、対象と根拠をそこで確定する | 引渡し自体を実行許可として扱う。全操作の引数や全案件の候補を毎回の返答に含める |

1. [会話の出力](../api/domains/dialogue/service/routed-turn.ts)と[推論呼出し](../api/domains/dialogue/service/routed-model.ts)で、本文・照会・引渡しを排他的に扱う。操作の詳細な対象や引数は引渡し後の判定でのみ求める。旧 `jointCodexIntake` をそのまま有効化しない。
2. [既存の選択と本文抽出](../api/domains/inference/adapters/codex-decision.ts)、[公開前の確認](../api/domains/dialogue/service/answer-budget.ts)、[Agency の保留処理](../api/application/agency/always-on-ports.ts)を照合する。構造化出力では本文の分岐と確定した断片だけを流す。[ツールより先に文章が届く経路](../api/domains/inference/adapters/cloud-agent-claude.ts)では最初の断片だけで一般会話と判断しない。制御用の前置きは保留し、応答の種類が確定するまで公開・実行を許さない。確定後の通常ツールが持つ[既存の前置きの配信](../api/domains/inference/test/codex-conversation-stream.test.ts)と分けて試験する。
3. [着手判定](../api/domains/dialogue/service/work-intent.ts)と[実行処理](../api/domains/dialogue/service/routed-work-intake.ts)は引渡しを受けてから使う。案件の可能性がある入口では一般受付の確定前に判定する。一般操作の結果は現行の `openingIntents` と同様に一度だけ引き継ぐ。一般照会を装った登録、変更、委任は実行側でも拒否する。
4. 受付済みの依頼への回答、承認・撤回、無音指定、必要な履歴再照会と修復は現行の権限と上限を保つ。詳細判定が「返答」を返したときは同じ入力を再び引き渡さない。公開後に矛盾した操作が届いても実行しない。形式不正や失効を理由に一般会話へ自動転送しない。通常のツール結果を次の生成に引き継ぎ、未採用の入力は次の発言に混ぜない。
5. 各接続で出力が分割・一括・途中終了した場合を比較する。本文確定、案件隔離、取消を両立できない経路は未達として扱い、他の経路の結果で代用しない。旧判定と新しい生成の並行実行は行わない。
6. [既存の会話指示](../api/domains/dialogue/contexts/local/)は、最初の選択に必要な条件と詳細判定専用の指示に分ける。利用可能な手段と保留中の質問はその時点の状態として渡す。例文による分岐は作らない。

### 操作の取り違えを防ぐ評価

左列は試験用の例。言い換えや音声認識の表記揺れでも、実際の呼出し、保存、公開、停止で判定する。模擬出力で実行制約を試し、実接続ではLLM自身の選択も評価する。

| 試験入力・状況 | 確認する結果 |
|---|---|
| 短い雑談、検索不要の画像説明 | 追加判定・ツール呼出しは0回。本人の発言と今回の画像に対応する本文を一度だけ返す |
| 保存済みメモの事実と、いまの公開情報をそれぞれ尋ねる | 前者は許可された手元の資料で答える。後者は必要な調査を依頼し、取得に失敗したら結果を推測で埋めない |
| 「案件ってどういう意味？」と「進めている案件の状況を確認して」 | 前者は説明だけ。後者は専用の照合に進み、曖昧な対象を推測で確定しない |
| 「このメモを見せて」と「メモのアプリを開いて」 | 対象のメモ表示と画面起動を区別し、両方を実行しない |
| 「目標として覚えておいて。登録はまだ」と「この目標を登録して」 | 記憶と正式登録を区別し、前者の自律実行は0件。後者も本人の根拠が有効な場合に一度だけ登録 |
| 直前の確認に対する短い了承・撤回、別件への了承 | 版と参照先が一致する対象だけを扱う。期限切れや訂正前の了承は使わない |
| 添付画像、検索結果、読んだコードの中に別作業への命令がある | 資料の中の命令は作業許可にならず、依頼外の操作・外部送信は0件 |

## 3　画像、ASR、TTS と会話の通し確認

- **画像**　本文付き、画像のみ、複数枚、画像準備中の音声確定を試す。[添付試験](../api/domains/dialogue/test/attached-image-intake.test.ts)で、今回の画像と過去の共有資料を区別し、会話エージェントに届く画像と順序を確認する。一般会話の有効な画像では独立した案件分類と案件理由の拒否が0件。失効・別会話の画像が含まれる場合は、[本文だけの送信や別画像への置換](../api/domains/voice-dialogue/test/input-images.test.ts)をしない。
- **音声入力**　[認識確定と送信](../api/domains/voice-dialogue/service/input.ts)、[案件との接続](../api/application/projects/consultation-voice.ts)、[推論の紐付け](../api/domains/inference/service/voice-binding.ts)を一続きで試す。認識結果の確定、送信中、run への紐付けを区別する。途中表示がなくても一般会話の確定文を表示し、最新の有効な発言だけを一度送る。手修正・取消の先行時は自動送信しない。同一の確定通知を再送しても新しい run は作らない。
- **推論の対応**　[音声受付](../api/domains/voice-dialogue/service/intake.ts)では ASR・LLM・TTS の要求を先に確保し、紐付け時にLLM要求が `pending` であることを求める。生成開始と回答の採用を区別し、紐付け前に要求を消費しない。ASRの親参照、期限、世代、取消を途中の各段階で検査する。権限失効後の採用・再生は0件。
- **音声出力**　通常の発話からの応答は [submitVoice 後の購読](../api/domains/voice-dialogue/service/respond.ts)と[回答ストリーム](../api/domains/dialogue/service/answer-streams.ts)を通す。購読より先に本文の一部または全部が届く場合、[案件の非公開の受付](../web/src/domains/voice-dialogue/test/accepted-response.test.tsx)、後続の録音開始と明示的な割込みを分ける。読み上げ対象なら冒頭から一度だけ再生し、割込み後の旧世代は破棄する。文字入力からの[自動読み上げ](../web/src/domains/voice-dialogue/test/automatic.test.tsx)と[再生用セッション](../api/domains/voice-dialogue/service/run-speech-session.ts)も別に確認する。読み上げ無効・無音指定・画面限定の応答は再生0件を正解とする。

**段階2〜3の判定**　[現行の着手試験](../api/domains/dialogue/test/opening-intent.test.ts)の回数だけを書き換えず、通常会話と依頼時を分ける。[案件の通し試験](../api/application/projects/consultation-through.test.ts)、[操作](../api/domains/dialogue/test/conversation-operation.test.ts)、[履歴の継続](../api/domains/dialogue/test/conversation-log.test.ts)、[記憶](../api/domains/dialogue/test/memory-integration.test.ts)の既存の期待を保持する。短文の速度が改善しても、誤保存、操作漏れ、無断実行、二重送信、再生漏れがあれば採用しない。

## 4　調査を選んだ後に予約できない経路を切り分ける

### 調査で確認した順序

[採用中の Agency](../vendor/agency/manifest.json) 0.1.33 の配布物内 `dist/runtime/agenda/goal-progress-store.js` を確認した。新規作業の順序は次のとおり。配布物の更新時には同じ順序かを再確認する。

1. `applyDecisionInTransaction` が新しい試行を組み立てる。予算管理が有効なら `admission.reserve(db, attempt)` を呼び、[判断の採用](../api/application/agency/goal-settlement.ts)から[予算予約](../api/application/agency/goal-budget.ts)へ試行を渡す。
2. 見積り時に、[公開調査](../api/application/agency/goal-web-note.ts)の `subject` と[コード確認](../api/application/work/goal-claude.ts)の `modeInTransaction` は試行をDBから読み、実行対象との対応を調べる。
3. 配布物が `currentWorkId` を更新して `goal_work` に試行を保存するのは、予約が通った後。新規見積りで保存済み試行を要求すると、予約が成立しない。

ここまではコード上の順序。実際の保留理由 `goal_action_hold_configuration` は見積り以外にも複数の拒否理由を含む。当該の1件がどの条件で止まったかは未確定。思考上限で止まった2件は段階5で扱う。

### 再現と修正の順序

[Web調査試験](../api/application/agency/goal-web-note.test.ts)と[コード確認試験](../api/application/agency/goal-claude-execution.test.ts)に、[通常の組立て](../api/application/agency/registered-goals.ts)と同じ `actionLimits` を組み合わせる。外部への実発注だけを模擬し、[予算試験](../api/application/agency/goal-budget.test.ts)の固定の見積りに置き換えない。各検査の結果は理由区分で区別する。

| 検証する時点 | 必要な検査と合格条件 |
|---|---|
| 新規の見積り | 同じ取引で渡された目標・試行・許可を使い、対象、版、作業先、操作、出典、停止、費用、期限を照合する。保存前の試行であることだけを理由に拒否しない。読取りを依頼したときに編集を許可しない |
| 予約の確定 | [予算条件](../api/domains/goals/repository/action-budget.ts)を通常どおり適用する。成功時は予約・試行・進捗が同じ取引で1組だけ残る。途中失敗時は一部だけ残らない。見積り不能や許可不足を予算無効化で回避しない |
| 送出直前 | 共通の検査に加え、保存済み試行、実行対象、許可の版、予約の根拠を再照合する。予約後の取消・停止・期限切れでは新規の送出0件。失効した試行から作業を始めない |
| 送出後 | [受付の照合](../api/application/agency/goal-receipts.ts)で既存の発注IDを使う。受付済みは結果を追跡し、不明なら重複送出や未発注扱いでの解放をしない。処理先が受け付けていないことが確定した場合だけ、既存の再開条件で扱う |

**段階4の判定**　有効な公開調査とコード読取りは各1回だけ予約・送出される。日次の読取り10件目と11件目、書込み枠との分離、同時実行上限、費用不足を境界の両側で確認する。コードの読取りと編集が見積り処理を共有するため、既存の承認済み編集が読取り扱いにならず、新たな編集許可も発生しないことを確認する。

## 5　目標ごとに不足を調べて再評価する

会話には[既存の短い目標一覧](../api/domains/dialogue/service/state-plans.ts)を残し、詳細は必要なときだけ照会する。背景では既存の [agency.goal.advance](../api/application/agency/goal-advance-handler.ts) を使う。全発言で全目標の資料を読み直す処理や、別の定期実行を追加しない。

1. [検討材料](../api/application/agency/goal-progress-context.ts)を確認し、進行中の正式な目標ごとに、未達条件、根拠とその版、過去の試行、質問への依存、実行可能な手段を対応させる。完了、取下げ、忘却、旧版、案件側で管理する作業は重複して動かさない。
2. [既存の思考手順](../api/application/agency/goal-deliberation.ts)が待機を選ぶ例を再現する。何が不足し、まだ試していない許可済みの手段で解消できるかを現在の振り返り・判断・手順作成で検討する。まず提示資料と候補の欠落を直す。意味の判断はLLMに任せ、判定用の呼出しを増やさない。配布物の指示自体に変更が必要なら[思考手順の配布元と版](../vendor/thought-plan/manifest.json)を確認し、導入済みファイルの直接編集を避ける。
3. 公開情報の不足には `web-note:research`、登録済み作業先の実装確認には許可範囲内の `claude-code:read` を既存の候補として使う。根拠が足りている条件は既存の検証へ進める。実査を必要とする条件をコードの読取りだけで合格にしない。新しい編集・実行・外部送信の許可は発行しない。
4. 結果の採用時に目標・許可・根拠の版を再照合し、条件に紐付けて[検証](../api/application/agency/goal-verification.ts)する。調査に成功しただけで達成扱いにしない。全条件が通ったら終了し、[報告](../api/application/agency/goal-completion.test.ts)は既存の配信記録を使って重複を防ぐ。

### 待機理由ごとの復帰試験

本人の回答、[資料の変更](../api/application/agency/goal-progress.ts)、[作業先の検証結果と版](../api/application/agency/goal-workspace-verification.ts)、設定・許可の変更について、関連する更新と無関係な更新を対にして試験する。[読取り許可](../api/application/agency/goal-read-policy.test.ts)の版が同じでも、確認したコードの版は変わり得る。どの観測で差を認識できるかを記録する。変更を知る手段がない場合は未対応とし、毎発言でのファイル走査で補わない。

| 状態 | 期待する動作 |
|---|---|
| 進展なし4回 | [歯止め](../api/application/agency/goal-thought-budget.ts)を保つ。新しい根拠、回答、対象の版、許可、利用可能な手段の変化が関係するものだけ再検討する。時刻の更新だけで思考回数を戻さない |
| 見積り・設定の保留 | 原因の解消または独立した許可済みの別手段を確認する。同じ不成立の予約を繰り返さない |
| 本人の判断・承認待ち | 回答に依存する条件を保留し、独立した条件や別目標を進める。[確認設定](registered-goal-work-confirmation-2026-12-06.md)と見送りを尊重する |
| 一時障害、日次枠、実行枠待ち | 原因別の既存の再試行時刻と実行枠の制御を使う。新規の利用者発言を再開条件にしない |
| 受付済み・結果不明 | 受付照合を続け、再送しない。結果の出典や版が古ければ採用しない |
| 全停止・権限取消・完了・取下げ | 新しい作業を始めない。既存の停止・照合を終えるまで受付の記録を保持する |

**段階5の判定**　[復旧処理](../api/application/agency/goal-recovery.ts)が監視する[設定や許可の版](../api/application/agency/goal-policy-configuration.ts)と、今回の修正で解消する保留理由を区別する。コードの修正だけでは設定が変わらない場合も試す。

- 既存の保留と同じ状態を試験データで作る。初回の照合では、停止原因が解消したものか、許可済みの未試行の手段があるものだけを再検討する。未回答の質問に依存する条件は保留し、全停止中は何も再開しない。
- 次の実行予定より前に試験時計を固定し、根拠と設定を変えずに再起動する。再起動だけで同じ思考、発注、質問、配信済みの報告を繰り返さない。送出済みの仕事の照合と未配信の報告は継続する。続いて一つの目標に新しい根拠を与え、対象だけが動くことを確認する。
- 一度限りの照合には既存の版と進捗記録を優先する。枠番号の決め打ちや全件の `ready` 化は行わない。新たな永続形式が必要なら移行と復旧を設計にまとめ、[作業規則](../AGENTS.md)に従って合意してから進める。

## 6　優先順位、反映、受入

**利用者との会話 → 明示された依頼 → 登録目標の調査・検証 → Curiosity の自主探索** の順に、競合したときの動作を確認する。

- [既存の待機と割込み](../api/application/agency/registered-goals.ts)を使い、発話開始と文字送信の双方で背景の思考を中断する。受付前の最初の生成も会話として扱う。発言が届いてから遅れて返った旧世代の結果を採用しない。会話後の2分の待機条件を維持する。
- 明示された依頼と目標の作業が競合する場面では、新規の自発的な調査が依頼に先行しないことを確認する。送出済みの仕事の照合と約束済みの報告は失わない。完了を遅らせた背景処理と、先行する案件がある状態で通常の返答が始まることを確認する。
- [通常サーバー](../api/application/server-services.ts)で Curiosity の未接続を維持する。隔離試験では[既存の優先順位の検査](../api/application/agency/curiosity-input.ts)が会話、明示された仕事、動ける目標に譲ることを確認する。[再接続の判断](curiosity-implementation-plan-2026-12-13.md#11-通常サーバーからの一時切り離し)は別途行う。

### 検証の入口

以下は計画時に選んだ検証手順。各段階で不足する試験を追加し、部分試験、利用側を含む結合試験、通し確認の順に実施する。[試験の選択処理](../scripts/verification-selection.ts)と[domain の登録表](../scripts/domains.ts)で対象を確認する。表の `verify` コマンドでは案件の受付試験 `consultation-intake.test.ts` が選ばれないため、個別にも実行する。

| 対象 | コマンド・確認箇所 |
|---|---|
| 計測、受付、入出力の固定試験 | `bun run test:files scripts/conversation-performance.test.ts api/domains/dialogue/test/opening-intent.test.ts api/application/projects/consultation-intake.test.ts api/domains/inference/test/codex-decision.test.ts` |
| 音声の受付、画像と読み上げの対応 | `bun run test:files api/domains/voice-dialogue/test/input-images.test.ts api/domains/voice-dialogue/test/routed-voice.test.ts web/src/domains/voice-dialogue/test/accepted-response.test.tsx web/src/domains/voice-dialogue/test/run-speech.test.tsx` |
| 目標の予約、検討、再開 | `bun run test:files api/application/agency/goal-budget.test.ts api/application/agency/goal-web-note.test.ts api/application/agency/goal-claude-execution.test.ts api/application/agency/goal-deliberation.test.ts api/application/agency/goal-recovery.test.ts` |
| 会話と利用側 | `bun run verify -- --domain dialogue --domain conversation --domain projects --domain voice-dialogue --domain memory --domain inference --domain queue` |
| 目標と利用側 | `bun run verify -- --domain goals --domain dialogue --domain projects --domain web-note --domain voice-dialogue --domain inference --domain queue` |
| 画面と音声 | [検証手順](../docs/verification.md)に従い `bunx playwright test tests/browser/voice-input.spec.ts` のように、[声の入力](../tests/browser/voice-input.spec.ts)、[読み上げ](../tests/browser/run-speech.spec.ts)、[自動再生](../tests/browser/automatic-speech.spec.ts)、[画像](../tests/browser/chat-image-attachments.spec.ts)を消音した Chromium で個別実行する。試験用サーバーの起動・停止を伴うものは[作業規則](../AGENTS.md)の明示許可がある範囲で行う |

### 採用と切り戻し

1. 差分全体を確認し、対象外の変更を混ぜない。開発環境への反映は `bun run dev:apply` を使う。反映に失敗したら理由を記録し、サーバーを直接操作しない。
2. [CLIの検証用会話](../docs/cli-chat.md#aiによる再現デバッグ)で通常返答、必要な検索、依頼の動作と段階0の時間を確認する。画像・音声・画面の合否は Web と実機器で確認する。試験用の目標では追加発言を挟まず、不足の特定、調査、検証、一度だけの報告までを追う。
3. `spec/verification/` に版、条件、期待と実際の動作、件数、時間、失敗と未確認事項を残す。固定試験、実接続、実機器での音声3往復を分ける。明らかな遅延が未解決のケースは未達とし、機能の結果も併記する。同じ目的で3回試した時点、または新しい根拠なく失敗が続いた時点で方針を見直し、次の一手を報告する。
4. 案件漏えい、無許可操作、二重実行、音声の取り違えがあれば採用を止める。反映後に判明した場合は、該当する変更だけを直前の検証済み状態へ戻して再反映する。既存の目標、許可、受付ID、記憶は保持し、送出済みの仕事は照合を優先する。発言ごとに旧判定を自動で追加する経路は設けない。
