# spec 索引

着手する実装は [今すぐやる](now.md) で管理します。旧計画と受入の参照先は [旧残件目録](.archived/README.md)、2026年12月9日時点の判定は [実装 Todo の再評価](../reports/spec-implementation-todo-review-2026-12-09.md) にあります。

計画書・設計書・検証記録の一覧です。実装済み・終了した調査と、今後実施しない旧案は [`.archived/`](.archived/) に保管します。

確認用・設計用の画像（スクリーンショット、画像生成した画面案など）はリポジトリに置かず、git 管理外の `verification-reports/images/<記録名>/` に出します。`verification/`・`design/`・`assets/`・`.archived/design/` にあった画像は2026-12-18に履歴ごと削除しました。文書中の画像名はそのとき確認した場面や画面案の名前として残っています。画面案の生成に使った指示文（`*.prompt.txt`）は残しています。試験が入力として読む2枚（`verification/object-recognition-live-2026-10-13/bus.jpg`、`verification/docling-desk-2026-10-25/inputs/acceptance-scan.png`）は残しています。

2026-12-18　実装済み　[通常の音声入力と添付画像の同時送信](voice-chat-images-2026-12-18.md)・[画像の添付方法](../docs/chat-images.md)

2026-12-18　実装済み　[配布済みの移行IDと命名規則の両立](migration-id-compatibility-2026-12-18.md)　旧3Dモデリングの廃止に伴う2件の履歴を保持し、新規適用から正規のIDを使用。

2026-12-18　実装済み　[会話背景の桃瀬ひよりとLive2D専用機能の廃止](avatar-live2d-retirement-2026-12-18.md)　既定はAIメイドさん。MidnightとSpatialの選択も維持。

2026-12-18　比較完了・現行維持　[着手判定と本文の初出力の比較計画](llm-first-output-2026-12-18.md)・[受信イベントと読取率の検証結果](verification/llm-first-output-2026-12-18/README.md)　通常の利用枠で80発言を比較。画面一覧をまとめた版は2回目の読取率と応答速度が悪化し、採用を見送り。

2026-12-18　準備入力の削減を実装　[先行準備の比較計画](llm-codex-prewarm-2026-12-18.md)・[準備入力と初出力の実測](verification/llm-prewarm-2026-12-18/README.md)　判定と本文を合わせた準備の入力報告量を7,764から4へ削減。実生成の速度とキャッシュは別に評価。

2026-12-18　CLI 更新と互換設定を反映　[着手判定のセッション取得後の待ち](verification/llm-intake-wait-2026-12-18/README.md)・[生成要求後の待ちと着手判定の履歴配置](verification/llm-generation-and-prefix-2026-12-18/README.md)　思考段階を保ち、2回目と3〜5回目の本文開始・入力キャッシュを実接続で比較。

2026-12-18　第2稿・レビュー反映　[会話と自発行動を分担する実装計画](dialogue-and-agency-implementation-plan-2026-12-18.md)・[判定時間の再集計と入力整理の固定試験](verification/dialogue-and-agency-2026-12-18/README.md)・[構成案と試算](dialogue-and-agency-proposal-2026-12-18.md)　直列での分業は版照合を先に検証。並行生成の試作・実接続は見送り。

2026-12-18　実装済み　[長文の独立メッセージと次の判定・本文の先行準備](llm-message-frames-2026-12-18.md)・[比較試験と採否](verification/llm-message-frames-2026-12-18/README.md)　思考段階を維持し、2回目以降の本文開始と入力キャッシュを測定。

2026-12-18　実装済み　[会話背景のテーマ「スノードーム」](avatar-snow-globe-2026-12-18.md)・[使い方](../docs/avatar.md#スノードーム)　展望塔と湖の街からドーム全景へ引き、揺らすと四季の粒が舞う。固定試験と消音 Chromium で確認。

2026-12-18　実装済み　[タスクボードの廃止](kanban-retirement-2026-12-18.md)

2026-12-18　実装済み　[3Dアバターの感情表現を絵文字に揃え、他の動きより優先する](avatar-emotion-priority-2026-12-18.md)・[使い方](../docs/avatar.md#3dモデルとモーション)　音声会話でも返答の感情（絵文字）をアバターへ渡し、感情のしぐさを聞き取り・発話より優先して最後まで再生し、「申し訳ない」などに前かがみの姿勢を足す。固定試験と消音 Chromium（AIメイドさん・Midnight の実モデル）で確認、実機器の見え方は未受入。

2026-12-18　試作・実装済み　[会話背景のテーマ「車窓」](avatar-train-theme-2026-12-18.md)・[使い方](../docs/avatar.md#車窓)　高架を走る列車の窓から、その場で作る街・田園・山並みを見るテーマ。街は地区・街区・敷地の順に作り、画面の下を切り落とす。駅・トンネル・鉄橋を通り、空は現地時刻に合う。素材ファイルなしの three.js。背景テーマの4つ目の選択肢。固定試験と消音 Chromium で確認、開発環境の画面と実機器は未確認。
2026-12-18　実装済み　[車窓の環境設定と景観の拡張](avatar-train-landscape-2026-12-18.md)・[使い方](../docs/avatar.md#時刻季節天候)　車窓の時刻・季節・天候を右脇のボタンから選んで保存し、滑らかに切り替える。路線に沿った都市化・起伏・海までの距離・森林・農地の値から、海・山・田園・森林を手続き生成で導く。コードは three.js を含めて約630 KB。固定試験と消音 Chromium で確認、開発環境の画面と実機器は未確認。

2026-12-18　実装済み　[会話背景のテーマ「宇宙旅行」と、背景テーマの選択](avatar-space-theme-2026-12-18.md)・[使い方](../docs/avatar.md#背景テーマ)　人物の後ろを宇宙にするテーマ。星・ガス雲・惑星が見え、ときどきハイパースペースで別の星系へ移る。感情には連動しない。光のリボンとは同時に出さず、「背景テーマ」で「なし」「光のリボン」「宇宙旅行」から1つ選ぶ。

2026-12-18　実装済み　[感情と声の調子に連動する会話背景「光のリボン」](avatar-reactive-backdrop-2026-12-18.md)・[使い方](../docs/avatar.md#光のリボン)　人物の後ろの空間を飛ぶ立体の帯（見本は Airtight Interactive の「Ribbons」）が、感情で色と本数、声の調子で速さと曲がり方、読み上げの音量で太さを変える。背景色・画像とは別枠で強さを選ぶ。固定試験と消音 Chromium で確認、実機器の見え方は未受入。

2026-12-18　[「アニメ」シェーダーの輪郭線とリムライトの改訂](avatar-shader-anime-2026-12-18.md)・[「ぬいぐるみ」シェーダーの毛足の改訂](avatar-shader-plush-2026-12-18.md)・[3Dモデルの表示調整（ズームの基準・上限・胸上）の改訂](avatar-view-framing-2026-12-18.md)・[「ホログラム」シェーダーの投影光への改訂](avatar-shader-hologram-2026-12-18.md)・[「クレイ」シェーダーの追加](avatar-shader-clay-2026-12-18.md)　消音 Chromium で確認、実機器の表示は未受入。

2026-12-17　[LLMの2ターン目以降を速くする実装計画](llm-response-latency-implementation-plan-2026-12-17.md)・[現状調査と合成比較](llm-response-latency-2026-12-17.md)・[実測と採否](verification/llm-response-latency-2026-12-17.md)　会話ログ、圧縮時の先頭要約、短い着手判定を実装。[再評価](verification/llm-response-latency-reevaluation-2026-12-17.md)後は思考の段階と自発行動の機会を維持し、判定と返答の統合を対象外とした。

2026-12-15　[読み上げで言語による切り替えを廃止](single-tts-2026-12-15.md)・[読み上げの区切りと読み方辞書](../docs/larm.md#読み上げの区切りと読み方辞書)。

2026-12-15　[通常音声対話のログ集約](voice-turn-logging-2026-12-15.md)・[運用ログの見方](../docs/logging.md#音声対話の1往復)。

2026-12-15　[通常音声の逐次認識](streaming-asr-2026-12-15.md)・[固定試験と実 LARM の比較](verification/streaming-asr-2026-12-15.md)　実機器の3往復は未受入。

2026-12-13　初回実装済み　[自発行動の改善計画](agency-initiative-improvement-plan-2026-12-13.md)・[実装と受入結果](verification/agency-initiative-implementation-2026-12-13.md)　[初回調査と修正](agency-initiative-2026-12-13.md)・[再レビュー](verification/agency-initiative-review-2026-12-13.md)。調査済みと判定された後の再検討、記憶更新時の再計画、質問待ちと伝達結果の確認。

2026-12-13　[Web Blender への集約の実装計画](web-blender-implementation-plan-2026-12-13.md)・[設計と互換性確認](web-blender-consolidation-2026-12-13.md)　作品管理・旧作と下書きの引継ぎ、実測・書き出し、旧担当の廃止。[実装結果と確認範囲](verification/web-blender-consolidation-2026-12-13.md)。

2026-12-13　設計案　[機能別 SDK 化と独立プロジェクトへの移管](sdk-refactoring-2026-12-13/README.md)　[複数セッションの分担と開始手順](sdk-refactoring-2026-12-13/sessions.md)・[本体から除く処理と残す責務](sdk-refactoring-2026-12-13/eumenes.md)・[受入と切り戻し](sdk-refactoring-2026-12-13/release.md)。各プロジェクトの実装計画は全体計画から参照。

2026-12-13　[知識グラフと行動試験](verification/curiosity/graph.md)・通常環境は無効　[Eumenes Curiosity　空き時間に次の問いを見つける](curiosity-integration-2026-12-13.md)・[本体の実装計画](curiosity-implementation-plan-2026-12-13.md)・[検証記録](verification/curiosity/README.md)　tarball の受入、待機・中断・復旧、合成試験と切り戻し、実資料と WorldModel への接続条件。

アーカイブには完了した計画、旧案、2026年12月9日までの残件資料を保管します。外部依存や機器受入を追う GitHub Issues は [旧残件目録の「待ち条件と保留案」](.archived/README.md#待ち条件と保留案) から参照できます。

人物モデルは、一つの toolchain で起動する専用エージェントとして初版を実装しました。採録、決定木の保存、初見の場面での再現を固定試験で確認し、本人参加の評価手順を整えています。 [人物モデルの設計と検証](.archived/person-model-domain-design-2026-12-09.md#10-初版の実装と受入)

## 実装計画（3セッションで着手）

2026-12-13　第3稿　[複合依頼の完遂・自律実行の継続・Personal World・自己改善の分担表](agent-reliability-implementation-plan-2026-12-12.md)　全16票を3セッションに分け、B が通し受入を集約する。[第2稿のレビュー記録](reviews/agent-reliability-2026-12-13.md)

- [A　複合依頼・3D・自己改善](agent-reliability-a-3d-improvement-2026-12-13.md)　F0、C1、C2、I1〜I3（6票）
- [B　自律実行・複数担当・製品統合](agent-reliability-b-agency-integration-2026-12-13.md)　R1〜R3、C3、PW5、V1（6票）
- [C　Personal World・WorldModel](agent-reliability-c-world-model-2026-12-13.md)　PW1〜PW4（4票）

## 従来の索引（説明は整理前の記録）

| 文書 | 状態 |
| --- | --- |
| [専用エージェントの共通基盤（記憶の共有・画面に結び付いた切替）と3Dモデリング担当の拡張](dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md) | 2026-12-09・第3稿・合意待ち（第2稿で独立レビュー19件を反映）。利用者の決定「専用機能ごとに専用エージェント、記憶は共有」「同じエージェントに見せる（人格の共有）」「専用の作業中の自発行動は提案まで、勝手な改修はしない」「作業の記録は引き継がず、保存した結果は記憶へ記録して会話エージェントが把握する（`recordObservedResultInTransaction`）」。session 中の発言を記憶から外す印をやめ、message 単位の宛先の記録（`dialogue_session_messages`）で会話エージェントの反応だけを外す。読み手ごとの扱いを表で定義。専門担当に出所記録・採用時検査付きの `read_memory`・`read_history`。session の結果は `## State` の担当の作業の行に載せる。`screenBound` の担当は送信時の画面で宛先が決まり（未観測は従来どおり）、宛先の検査に画面の形を足す。1発言だけ会話へ渡す形。3D担当は Forma の接触・断面・浮きの実測行、保存版の履歴と復元、画面の選択の共有、会話ごとの下書き表示 |
| [専門担当が作る前に確認を重ねる問題の改善提案](specialist-over-asking-improvement-2026-12-09.md) | 2026-12-09・実装済み（利用者が4点を承認）。3D担当の実会話で6往復作らず聞き返した事例から。SKILL と共通規則の調整（尋ねる規則を「仮置きして書き、後で値を伝える」に、依頼は下書きを作る許可を含む、と明記）と、設計変更（質問を行動 `ask` にして host が項目で差し戻す、自分で決めた値は question でなく assumption、状態更新だけの不備で操作を捨てない）。Claude Code の代理回答・事前許可の明示を参照 |
| [専門担当の残りの課題の扱い](specialist-remaining-issues-2026-12-10.md) | 2026-12-10・実装済み（利用者が推奨どおりに承認）。拒否した出力の形をログ `shape` に残し文・空の出力に専用の直しの文、空の出力を1回の直しへ、閉じタグを host が除去、渡された発言の返事に別の担当へ依頼しない規則（`rules-passed`）、3D の SKILL `@5`（向きの基準と前後の値）。直しの推論だけへの schema は件数を見てから。ばらつき・「さっきの作業」の取り違えは数えるだけ |
| [3Dモデリング担当の「部品を倒す」操作](parametric3d-tilt-operation-2026-12-10.md) | 2026-12-10・実装済み（固定試験・実会話5回。すでにある部品を倒す依頼は向きが正しい。作る依頼に傾きを含む場合は同じターンで倒せず未解決）。回転の符号と軸を host が決める道具 `parametric3d.tilt-part`。スクリプトの末尾に1行足し、上端・下端の前後の位置を Forma の実測で返す |
| [専門担当のターンが返事なしで失敗したときの知らせ](specialist-silent-failure-notice-2026-12-10.md) | 2026-12-10・実装済み（固定試験。実会話は未確認）。時間切れも同じ失敗の文で知らせる（利用者の決定）。失敗したターンを host の固定文の返事（run は `completed`＋`error`）にして通常の採用の経路で保存・読み上げる。推論は足さない。session と宛先は担当のまま |
| [Eumenes 上で動くアプリを本体から分ける（オセロ・チェス・連鎖ドロップ対戦）](apps-separation-2026-12-06.md) | 2026-12-06・利用者の依頼（「eumenes本体とは一線を引きたい」「chess, オセロも合わせて」）・実装済み・固定試験済み。3アプリを `apps/<app>/`（domain・application・contexts・bundle・components・web）へ移し、本体は `apps/server.ts`・`schemas.ts`・`views.ts`・`web.ts` の登録口だけを参照する。記憶の対局結果は汎用の `recordObservedResultInTransaction` に一般化（namespace・semanticKey は不変）。保存済みの能力の版は変えない。境界検査で本体→アプリ直接参照とアプリ同士の参照を拒む |
| [オセロの画面の状態の随時共有と、会話が対戦相手になる対局](othello-sharing-and-opponent-2026-12-06.md) | 2026-12-06・利用者が推奨案で合意・実装済み・固定試験済み（実モデルでの3往復は未実施）。Web は画面の状態を変化のたびに送り、通知や自発の発話でも今の画面を使う。盤面を読む即時回答 `othello_board`。会話が相手の対局では、仕事が会話のモデルに合法手から選ばせ、domain が版・手番・合法手を確かめて置き、会話へ通知する。決められなければ止めて画面から再試行 |
| [オセロを会話と一緒に遊ぶ](othello-conversation-play-2026-12-06.md) | 2026-12-06・利用者の依頼・実装済み・固定試験済み（実モデルでの通し確認は未実施）。画面の着手を開いている会話へ通知し、会話は即時回答型 `othello_play` で利用者の石を置く。版・手番・合法手は backend が確認する |
| [会話から登録済みの画面を開く](conversation-artifact-open-2026-12-06.md) | 2026-12-06・実装済み。固定試験と、普段の会話で「オセロを開いて」と送って保存済み盤面を表示する通し確認に合格 |
| [会話からの Claude Code の依頼を、画面の端末の Claude Code が引き受ける](claude-code-terminal-supervision-2026-12-05.md) | 2026-12-05・利用者の決定・実装済み・固定試験済み（実画面は未確認）。`claude-code.request@8` で会話からの依頼を「Claude Code」画面の対話用端末へ渡す。登録目標は開発監督と同じく `claude-code.supervised` を使う |
| [「AIと接続」の削除を即時保存にし、区分の並びを縦の一覧にする](.archived/ai-connections-delete-and-navigation-2026-12-04.md) | 2026-12-04・第1稿・実装済み・固定試験済み。接続・モデル・保存済みキーの削除を確認後すぐ保存する（下書きを経由しない）。キー削除のスイッチを行の操作に置き換える。区分の多い設定画面は縦一覧（見出し・2行目・字下げ）にする。認証の表示に環境変数の既定を反映する |
| [調べものの深さを Codex が決める](.archived/web-note-auto-depth-2026-11-28.md) | 2026-11-28・合意済み・実装済み・固定試験済み・live 実施（2026-11-29。「不要」「要」は確認、「詳しく」は出ず）。live で見つかった聞き返しと本人の言葉の取り方を §12 で修正し、固定試験と再確認の live（「詳しく」でリサーチになる）まで済み。深さの指定（依頼文の詳しさ・指示文の3段階）を廃止し、深さの判断・時間・手数は調べもの担当の SystemContext と web-note の host に閉じる（会話エージェントは持たない）。通常は low で調べて Codex が深掘りの要否を判定し、要なら high で1回だけ深掘りする（全体5分）。利用者の言葉が詳しい調査をはっきり求めていれば high で最大15分。計画の細切れ・考察の段・記憶の整理は範囲外 |
| [自発の調べものと重なる依頼は「もう調べている」と答える](.archived/requested-research-first-2026-11-29.md) | 2026-11-29・第3稿・合意済み・実装済み・固定試験済み（live 未実施）。重なりは根拠にした本人の発言で決める（`eumenes-agency` 0.1.18 の `wordsSinceAsked`）。頼まれた依頼が走っている自発の調べものと重なれば新しく始めず、走っている方を頼まれたものに上げて「もう調べています」と返す。自発の調べものには制限を足さない |
| [失敗したrunのエラーレポート](.archived/run-error-report-design-2026-10-17.md) | 2026-11-29にアーカイブ。開発環境でWeb・API・CLIの本文と発生時のビルド・原因を照合済み。 |
| [登録目標の最後の判断と見直し予定](.archived/registered-goal-decision-summary-2026-11-29.md) | 2026-11-29・実装・固定試験済み。検証目標の理由と見直し時刻を実会話・一覧API・キューで照合済み。 |
| [目標の操作を memory に統合する設計](.archived/goal-memory-tool-integration-design-2026-11-29.md) | 実装・固定試験・自然文での登録の受入済み。2026-11-29にアーカイブ。 |
| [音声応答の次の句の先読み](.archived/voice-response-chunk-notification-2026-11-29.md) | 2026-11-29・合意待ち。確定発話の購読と再生権を結び付けて句を先読みする。 |
| [Live音声の設計](.archived/live-voice-design-2026-10-31.md) | 製品実装・固定検証済み。実API接続・本人の機器での3往復受入は未完了。[実装・検証記録](verification/live-voice-2026-10-31/results.md) |
| [共同作業の後続設計](.archived/collaboration-followup-design-2026-11-05.md) | 下書きと子操作連携は実装済み。一般化・通常候補への有効化・稼働受入は別扱い。 |
| [登録目標を「待機中の思考の連続」で進める再設計](.archived/goal-idle-deliberation-redesign-2026-11-26.md) | 2026-11-26・利用者合意（「本家取込を優先しましょう。このシナリオをちゃんとこなせるようにしたい」）・実装済み・固定試験済み・実稼働の確認待ち。`eumenes-thought-plan` 0.2.0 を取り込み、`decideGoalStep` を思考の1周（`goal-deliberation.ts`・`goal-thought-plan.json`）に置き換えた。待機の判定、推論しない経路、同じ方法の禁止、止まった待機の見直し間隔を実装（§9） |
| [担当への依頼を調べものと同じ流れにする（TODO廃止）](.archived/toolchain-assignment-as-research-2026-11-25.md) | 2026-11-25・合意済み（利用者「やってみてください」「そのままtodoを廃止して…」）。**第1段・第2段とも実装済み**（コミット `c2fc0969`）: 担当への依頼を agency の `delegatedTo` 項目（状態の `assignments`）として持ち、起動前の確認なしで利用者の依頼として始め、結果を作業報告メモで返す（agency 0.1.13）。画像・音楽・Excalidraw・command・pipeline・画面のフォーム送信も同じ流れ。TODO・確認 `c<n>`・`work` ツール・TODO通知 API・TODO 画面は廃止し、起動時に開いた TODO を一度だけ閉じる。検証: domain ごとの fixture 試験は通過。全体スイートの一括実行と独立レビューはコミット時点で未了、live（実モデル・実 Claude Code・実 LARM）と実機器は未実施。残りは §12。文書は [assignments.md](../docs/assignments.md) |
| [担当への依頼・第2段の実装設計（TODO・確認の全面廃止）](.archived/toolchain-assignment-stage2-implementation-2026-11-25.md) | 2026-11-25・上の設計の §11 の実装設計。実装済み（コミット `c2fc0969`）。新しい adapter は作らず、既存の起動口（task の持ち主・agent-runtime の選んだ実行・pipeline）へ `startKey` と依頼の詳細（`details`）を足す形にした。検証の状態は上の行と同じ（fixture のみ。live・実機器は未実施）。実施記録は上の設計の §12 |
| [Webアプリ開発の一括廃止](.archived/app-development-retirement-2026-12-05.md) | 2026-12-05・実装・開発環境の受入済み。旧アプリ4件を保全し、Works で会話からの編集と Chrome のプレビューを確認。 [旧制作経路の検証記録](verification/web-app-toolchain-2026-11-23/README.md)。 |
| [Canvasアプリの撤去](.archived/canvas-app-retirement-plan-2026-12-06.md) | 2026-12-06・撤去と開発反映を確認。10作品・17版を保全。[撤去前の取り込み設計](.archived/canvas-app-integration-2026-11-12.md) · [改善・検証の記録](.archived/canvas-app-improvement-plan-2026-11-23.md) |
| [記憶の想起の改善設計](.archived/memory-recall-improvement-2026-11-23.md) | 2026-11-23・推奨はすべて利用者が承認。live 評価の不合格 78 件の失敗の型、件数の上限と常時の区画の枠の考え直し、改善案の優先順 |
| [記憶の想起の改善: 実装設計](.archived/memory-recall-implementation-2026-11-23.md) | 2026-11-23・実装済み・fixture 検証済み。本番の掃除と L1→L2 の移し替えは適用済み、live 評価は行わない（利用者の判断）。coder の並列実装の単位・先に固定する契約・共有ファイル・migration・本番の記憶の掃除の手順・評価の分離・受入の条件 |
| [登録目標を離席中も進める設計と実装計画](.archived/registered-goal-autonomy-2026-11-23.md) | 2026-11-23・7段階を実装。会話から独立した永続キュー、範囲付き実作業、再起動からの復旧、独立検証・報告を接続。追加発話0件の実モデル通し受入に合格。[実装・検証記録](verification/goal-autonomy-2026-11-23/README.md) |
| [会話から依頼した仕事の継続・結果共有と読み上げの実装計画書](.archived/conversation-work-handoff-design-2026-11-23.md) | 2026-11-29にアーカイブ。端末・自律調査の残件と、音声の新計画へのリンクは残件一覧に記載。 |
| [記憶系の作り直し設計（即時の層と睡眠の層）](.archived/memory-architecture-redesign-2026-11-22.md) | 第2稿（独立レビュー反映）・方針と §13 の 9 件は利用者と合意済み（2026-11-22）。実装済み・fixture 検証済み（2026-11-23）。live 評価は初回の全件で基準との差なし（McNemar p=0.58）、不具合修正後の流し直しは途中。実装で決めたことは §16.3。会話中の記憶操作を Agency（即時の層）に、長い範囲の整理を記憶担当（睡眠の層）に分ける。記憶のツールは増やさない（引数は足す）。目標の二区画の一本化は別の設計。根拠は reports/ の調査報告書 |
| [会話エージェントのトークン効率改善と技術的負債解消 実装計画書](.archived/conversation-agent-token-efficiency-and-debt-plan-2026-11-22.md) | 第3稿・方針は利用者と合意済み（決定の一覧は §5）。Phase 0〜2（D5・D1・D3・E1・E2・C6・F1・D4・D2）は実装・fixture 検証済み（§6）。A2 前半は live 比較まで不採用。残りの項目は F1 採用後の live 計測（利用者の開始の指示）待ち。計測の整備3・調整2・確認つき調整3・設計変更14（思考レベルを全体設定にまとめる F1 を追加、C3 は取り下げ）。第1稿の C1・C2 は外した。効果の目標値は Phase 0 の計測後に置く |
| [Eumenes 開発監督の設計案](.archived/development-supervisor-design-2026-11-22.md) | 第4稿・利用者承認済み。実編集と受入、静的読解との並行、再起動・再計画の試験結果を §7 に記録 |
| [always-onのEumenes取り込み実装計画](.archived/agency-always-on-integration-plan-2026-11-08.md) | 2026-11-08、実装・固定検証を実施。独立推論、保存票・原観測、準備・通常応答、busy、排他的切替を接続。[実装・検証記録](verification/agency-always-on-integration-2026-11-08/README.md)。Live実配送の対応、全体検証の阻害、実モデル・利用者受入を区別して残す |
| [MarkdownとLARM常駐文書APIの接続](.archived/markdown-larm-documents-integration-2026-11-07.md) | 実装・固定試験・実LARM・実画面の保存と再読込みを確認。[手元の編集を残す競合解決](.archived/markdown-save-conflict-local-edit-2026-11-29.md)も確認済み。一括検証の再確認が残る。[検証記録](verification/markdown-larm-documents-2026-11-07/README.md) |
| [Markdown共同編集フルbundle・設計](.archived/markdown-collaboration-full-bundle-design-2026-11-07.md) | 2026-11-07、Docling Desk保存を優先したPlate編集・collaborator・Artifactの接続。固定試験済み、実Docling保存の受入待ち。[検証記録](verification/markdown-full-bundle-2026-11-07/README.md) |
| [Markdown共同編集・Plate最小構成の採用検証](verification/markdown-plate-2026-11-07/README.md) | 2026-11-07、隔離検証完了。本番採用保留。Markdown27ケースの保持、Chromiumの日本語composition、AIと未保存入力・保存応答・復元時の競合、SQLite永続化を確認。改行・表配置・リンクtitle等の保持とフル装飾に未達。Artifact内だけの画像案を作成、共同編集はcollaborator切替を前提。最小構成時点の記録。本体構築は上記フルbundle設計で継続 |
| [クラウドLLMの画像入力 調査と実装計画](.archived/cloud-image-input-implementation-plan-2026-11-07.md) | 推奨案D1〜D3で実装。Codexのネイティブ画像入力、経路別能力確認とUI、他クラウドの送信変換を接続。固定試験71件・Web8件・ブラウザー4件・型・ビルド成功。許可後に稼働API・Webへ反映し、Lunaへの実画像送信で図形の色・個数・配置と英数字の認識、回答採用、再読込を確認。能力を公開しない接続の有効化と全体gateの既存課題は残る |
| [全体課題の第1段階と振り分け改善案](.archived/project-issues-first-batch-2026-11-06.md) | 案A不採用、案Bと合意済み取消先選択を実装。現在は契約7/5・指示v8。回答/取消・計画・計算snapshot・厳密出力の接続を修正し、自然依頼の二子実行と同じ親への回答/取消を観測。意味品質・遅延は未受入。EUM005と復元演習EUM013は完了。EUM003の完了報告・通知の追加案は利用者不要のため撤回・対応対象外 |
| [構造解析で取消先を選ぶ追加設計](.archived/router-cancellation-structure-design-2026-11-06.md) | 利用者合意済み。既存仕事の有限参照をLLMが選び、既存の権限・状態検査を通す。全文一致、native schema送受信、取消後の質問閉鎖を実装。品質受入は続行記録で追跡 |
| [Eumenes 全体課題一覧](project-issues-2026-11-06.md) | 2026-11-06の全体評価を修正・調査・受入用の33課題へ整理。事象、発生条件、影響、原因の確度、根拠、関連箇所、依存関係、完了条件を記載。個別機能は8単位で追跡。保守性の別改修と外部展開時の条件付き課題を区別し、CI検証は対象外 |
| [自律基盤の改善調査・設計](.archived/agency-autonomy-improvement-design-2026-11-05.md) / [P0・P1 実装依頼・受入計画](.archived/agency-shadow-p0-p1-implementation-request-2026-11-05.md) | 2026-11-05、調査・文書レビュー済みの設計案。DeepSeek参考実装との差分、P0の基準測定とP1の予約前Shadow、指標・受入条件・採用／不採用／保留を整理。レビュー10分類の指摘を修正し記録。作成時は文書化のみ許可で、実装・測定は未承認・未着手だった。同日、利用者がP0だけをClaude Code／Codex SDKへの委譲実装として承認。P0のfixture計測基盤を実装・受入検証済み（r1→親レビューR1〜R5→r2で受入、正本配置後に最終確認。[P0報告](verification/agency-shadow-p0-p1/p0-report.md)）。コード変更はAgencyの`eval/initiative`だけで、製品runtime・SystemContext・権限・設定・依存・配布物は不変。P1は結果確認待ちで未着手。実モデルの意味評価・holdout・live計量・製品反映は未実施 |
| [agent-roles-and-pursuit-integration-design-2026-11-03.md](.archived/agent-roles-and-pursuit-integration-design-2026-11-03.md) | 設計案・実装前。主人格の会話、目標を預かるPursuit、対話を引き継ぐ作成アシスト、狭い仕事を実施するSubエージェントの責務と連携を整理。既存の単発／session・TODO・Agency・Pipelineとの対応、Pursuitの開始／非同期再開の接続不足、段階導入と受入条件を記載。D-1〜D-8は合意待ち。製品コード・設定・依存・DBは変更していない |
| [toolchain-router-redesign-2026-11-01.md](.archived/toolchain-router-redesign-2026-11-01.md) / [LARM への依頼 Prompt](.archived/larm-router-request-prompt-2026-11-01.md) | 方針は合意（2026-11-01 利用者回答、§11）。R0（評価データの元の書き出し）済み、R1〜R3 の Eumenes 側を実装済み・fixture 検証済み（既定は `router.mode: off`。LARM の Router の profile 待ち、画面の「担当を変える」と R4・R5 は未実装、§12）（2026-11-01 利用者依頼「Toolchainの選択・起動を、より高速・正確・シンプルにするためのアーキテクチャを独立した視点で考案」、追記「Ruriの二値判定も削除候補」）。実測（読み取り専用の集計）: LARM の選ぶ呼出しは中央値 45.3 秒・26回中9回が上限で切断、クラウドは中央値 5.3 秒。Ruri は p50 30 ms、検索は p50 89 ms。選ばれた担当が検索1位だった回は 62%。決め: 検索と種類の枠は残し（担当は増える前提）、Router 向けに枠を広げる。検索で集めた候補と会話・仕事・確認を、LARM の `system-one` の choice（呼出しごとの criteria）で1回に選ぶ。LLM の選ぶ呼出しはなくす（点数の低い回はホストの聞き返し、欄は LARM の choice と抽出。抽出ができるまで1候補の欄埋めだけ残す）。訂正の記憶（明示の訂正だけ、近傍に上限付きの補正）と追加学習。モデルは LARM で動かし、d1-2B を先に、次に CrossEncoder（xsmall-v2・ruri-v3-reranker-310m）を試す。Ruri の意図判定は、統合 Router が劣らないと確かめた段階（R4）で削除。段階 R0〜R5。添付の criteria の一覧（`assets/router-criteria-2026-11-01.json`）。選択記録は30日で消えるため評価データの元は先に書き出す |
| [larm-capacity-wait-design-2026-11-01.md](.archived/larm-capacity-wait-design-2026-11-01.md) | 合意済み・実装済み・fixture検証済み（domain verify 成功。契約は利用者決定の HTTP 503 `resource_exhausted`・resource `memory`）。2026-11-01 利用者依頼「LARMのメモリー解放待ちとして待機状態にし、30秒毎にポーリングチャレンジ」「オンデマンド起動で動く機能全般にこれを入れたい」）。3D生成の実行中に画像生成が503（`larm_http_503`、本文のコードは未記録）で即失敗した。LARMの「空きがない」統一の拒否だけで判定し、失敗にせず `waiting_capacity` にして30秒ごと（`Retry-After` が長ければそれ）に同じ依頼を送り直す。上限は最初の拒否から30分で、処理時間とは別。対象は画像・ジャケット画像・音楽/効果音・3D送信・詳細分析・OCR/物体認識・Excalidraw・Docling。リアルタイム系・サービス試用・computeは外す。結果不明では送り直さない。利用者の追加指示「今回のロジックのみで再リクエストする形にリファクタリング」により、送り直しを larm の共通部品の3規則（空きなし・同じ接続の準備中・同じ Idempotency-Key の応答の喪失）に限り、接続作成の再送・詳細分析の claim 再試行・3D のキュー再実行と429待ち・Excalidraw の独自再接続・待機中の手動再試行を消す（§4.7）。再起動・live・実機器の受入は未実施 |
| [conversation-read-tools-design-2026-10-31.md](.archived/conversation-read-tools-design-2026-10-31.md) | 合意済み（2026-10-31 利用者回答「はい。この方針で良いです。tool chainの検索には入れたいですが、バンドル化は不要なツールですね」）・実装中。利用者（2026-10-31）「記憶と、会話ログ、サブエージェントの会話、実行ログについては、会話エージェントが、サブエージェントに頼まないで利用できる様にしたいです」）。読む道具を5つ、会話の回の道具（talk の呼出しの native tools、1回まで）にして判定に関係なく使えるようにする: `read_memory`（query 任意）・`read_history`（会話ログ）・`read_runs`（回の判定・担当・結果・運用ログの理由）・`read_agents`（担当の依頼・道具・結果・報告）・`read_world`（World の主張と収集資料）。ホストが読み、同じ回の2回目の呼出しが話す（サブエージェント・TODO なし）。選ぶ呼出しの `memory.recall` は外し、読む道具は bundle なしで担当の検索の索引に入れる（候補の execution `read`）。同日の `memory_check` は消した。調査型の `conversation_history` は古い会話まで遡る詳しい調査の担当として bundle で残す（操作8・モデル11、日時で絞った走査）。`world_query` は残す。ContextStill は接続後。段階 R1〜R4 |
| [local-choice-top-candidate-design-2026-10-31.md](.archived/local-choice-top-candidate-design-2026-10-31.md) | 案・合意待ち（2026-10-31 利用者依頼「ある程度迷ったら検索一位をつかって見る」）。選ぶ呼出しに「候補は検索で近い順、担当に迷ったらいちばん上」の決まりを足し、ask は対象が決まらないときだけ。選ぶ呼出しが出力の上限で切れたら、会話の回へ回さず、検索1位の担当（即答・パイプライン以外）に発言をそのまま依頼文にして頼む。上限・推論の設定は変えない。次の段（§5、設計のみ）は蓄積で迷わない: 成功で終わった過去の選択を「正解」とし、測って決めた類似度の線を越えれば候補に印、複数回同じなら選ぶ呼出しを待たずに頼む |
| [local-review-intake-plan-2026-10-30.md](.archived/local-review-intake-plan-2026-10-30.md) | 合意済み（2026-10-30 利用者回答「実装開始しましょう」）・Q1〜Q4 は実装済み・fixture 検証済み・独立レビューの指摘を修正済み（作業ブランチ `local-review-intake`、未コミット）。Q5（live の受入）は利用者の合図の後。local ハーネスの外部レビュー4件の取り込み。R1 確認に対象（`target`）を保存・復元し、確認の文に対象の名前（不具合の修正）。R4 `followup` で仕事があれば依頼の回へ、`t<n>` の check（終わった仕事を含む）を選べる枝。R2 選ぶ呼出しに `## Earlier`（前の利用者の発言）と `## Memory`（記憶は担当に参照で渡っていなかった）。R3 製品の回・判定・検索・検査を通す通しの受入（`--lane accept`）と、欠陥を捉えることの fixture 試験。点数は使わない |
| [toolchain-search-choice-design-2026-10-30.md](.archived/toolchain-search-choice-design-2026-10-30.md) | 合意済み（2026-10-30 利用者回答「はい。このまま実施してください」）。段階1・2は実装済み・fixture 検証済み（再起動後の検索の確認は未実施）。担当を専用・パイプライン・汎用（定義の `general`）に分け、候補を種類ごとの枠（専用3、パイプライン2・汎用2は1位との差 0.05 以内）で作る。選ぶ側に優先順位の決まり（全体をこなすパイプライン、専用が汎用より先）。検索ワードの役割を種類で分け、Web検索・作曲・画像・パイプライン制作の文を直す。過去の発言で順位を確かめる API と CLI。予約（`when`）とブラウザの汎用の担当は設計のみ |
| [local-harness-rebuild-plan-2026-10-30.md](.archived/local-harness-rebuild-plan-2026-10-30.md) | 合意済み（2026-10-30 利用者指示「Local-llm向けのハーネスを１から作り直す」）・P0〜P2 と切り替え（P4）は実装済み・fixture 検証済み・独立レビューの指摘を修正済み。live の初回で見つかった不具合（答えのない回の音声が `permission_revoked` になる、など）と、本物の依頼の状態で追い直した見直しを修正済み（§11.5）。live の2回目で見つかった引き渡しの失敗（`refs` が自由な欄、選び直しが上限で切れる）を修正済み（§11.6、修正後の live は未実施）。選ぶ呼出しが上限で切れた場合の選び直しを廃止し、会話の回へ渡す修正と、制作の細部を担当に任せる決まりを実装（§11.7）。fixture 検証済み（dialogue・inference の verify 成功、音声89件・評価用60件成功、アプリ全体は変更前後とも961件成功で既知の失敗のみ）。保存済みのしきい値 0.6→0.5 は利用者の確認待ちで未変更。反映の再起動と修正後の live・実機確認は未実施。測定（P3）の道具は作成済みで、測定は利用者の合図の後。cloud ハーネスは変えず、local を作り直す。回の振り分けはホスト（Ruri の2択と保留中の項目）。会話の回はツールなしの呼出し1回。依頼の回はホストが発言で担当を探し、LLM は候補から作った JSON schema に沿って1回だけ選ぶ（引数の欠落が形の上で起きない）。影響の大きさ・確認の文・即答の答え・失敗の一言はホスト。話す口を1つにし、話した文をそのまま記録とチャット欄に残す（両方のハーネス）。測定で今の local を上回ったら切り替え、今の local の分岐と `local-turn.ts` を消す |
| [local-context-budget-design-2026-10-29.md](.archived/local-context-budget-design-2026-10-29.md) | ツールの履歴と知らせの行を外す部分（§4.3）は合意・実装済み（2026-10-29、fixture 検証済み）。残りは案・合意待ち。local ハーネス（LARM、LFM）で会話履歴を除いた入力を 5,000 token 以下にし、足すのは会話履歴（発言と返事の文）だけにする。ツールの履歴と知らせの行は入れない。記憶の tool を即答型の担当2つ（`memory.recall`・`memory.request`）に移し、tool を3本にする（両方のハーネス）。local は自分の文を持ち、担当の名前の一覧・agency の共通の4行・重なる案内を削り、State の印の3行を1行にする。固定の入力は概算 5,108→約4,150 token。LFM での計測（`empty` の形の token と14手の点）は合図の後 |
| [conversation-harness-design-2026-10-28.md](.archived/conversation-harness-design-2026-10-28.md) | 合意済み（2026-10-28）・実装中。会話の失敗は実装ではなくモデルの力の差だった（同じ連続依頼で強いクラウドのモデルは今の形 11〜12/12、LARM のモデルは 7〜9/12）。今の入力・ツール・関門の形を cloud ハーネスとして変えずに残し、LARM 向けの local ハーネスを別に作って、ローカルの正答率の調整はそちらだけで行う。会話の経路は既存の設定（`routes.llm` と会話モデルの資源）で選び、接続の種別でハーネスが決まる（run の中で切り替えない）。local の初期値は今の形＋reasoning medium の明示＋出力の上限 4096。調整は測定（`scripts/context-eval/harness.ts`）で点が上がったものだけを採る |
| [conversation-toolcall-reliability-design-2026-10-27.md](.archived/conversation-toolcall-reliability-design-2026-10-27.md) | 決定・実装済み（fixture 検証済み、本番は次の再起動で入る）。作る依頼でツールを呼ばない返事が続いた原因は、最近の会話の自分の文の真似。文だけの履歴は「ツールを呼ばずに答える」見本になる（失敗の後 0/18）。依頼の回の `find_toolchain`・`delegate` のやり取りを最近の会話にネイティブの形で残す（P1、失敗の後 13/18）。文脈係は strict schema で縛り、評価まで State に書かない（P2）。system の節の順は Role の直後に Toolchains・Tools（10/18→16〜18/18。最上部はかえって下がる）。最近の会話を入れない形（C）は同日に取りやめ。出力の暴走は P3 で測る |
| [rest-unified-standard-2026-10-27.md](.archived/rest-unified-standard-2026-10-27.md) | 案・合意待ち。REST の各 endpoint を domain の `contracts/endpoints.ts` に一度だけ定義する。server は `route(app, def, handler)` で登録し、入力の検証、本文の上限、成功の応答の `Cache-Control` を共通で行う。client は `request(t, def, input)` で呼び、応答を種類どおりに読む（JSON の検証、バイナリ、SSE、status つき、timeout）。エラーは表だけで status を決め、本文は `error`・`message`・`issues` に限る。route の直書き・入力の直読み・client の path の直書きを `scripts/rest-standard.ts` で禁止する。P0（共通部分）→ P1〜P4（domain の4群を並行）→ P5（検査を失敗の扱いにし、公開を絞る） |
| [conversation-input-spec-2026-10-26.md](conversation-input-spec-2026-10-26.md) | 実装済み（fixture 検証済み。P0 の live 測定・評価の再実行と実機器の受入は未実施）。Q1〜Q14 決定済み。会話の入力（ContextWindow）の新しい形。入力の位置を優先度で決める：先頭に SystemContext、中盤に長期記憶の趣向・傾向（固定、300 token、出所と日付付き）と最近の会話の文（自分からの話しかけも含む。区切りまで後ろに足すだけにしてキャッシュを効かせ、上限・話題の変わり目・30分の間で区切って短くし直す）、末尾の1つの user message に常に1つの「会話の状態」（State）と今の入力（利用者の発言かホストの知らせ）を見出しで分けて置く。ツールの行・調べた結果は次の回へ持ち越さず、全部は SQLite に残して担当で読む。記憶の詳しい中身と WorldModel は回ごとには入れず、要るときにツールで読む。ContextWindow の維持は背景の「文脈係」が担い、主会話と同じ先頭で State の手入れ・関係する記憶と World の注入（ホストが集めた候補から3件まで）・古い会話の区切りを行う。最近の会話は利用者と自分の発言の文だけで、ツールの行と知らせは入れない。State はホストの欄（今・仕事・提示中）と LLM が差分で更新する欄（話題・決まったこと・未解決）からなり、事実・出典・URL を書かない。指示は system にだけ置き（SystemContext は `## Role`〜`## Results` の8節、使う条件は system・ツールの働きと引数はツールの説明に分ける）、記憶・結果・会話はデータとして扱う。書式は4つの決まった markdown の見出しだけで、XML・JSON は入れない。区画と描き直し、episode の要約と窓の再構成を廃止。研究（42件）との対応を §16 にまとめた。v1・時系列の全部・本書・区切りなし・最近の会話なしを評価で比べ、本番は S1（SystemContext の組直し）・S2（純粋な会話と State のホストの欄）・S3（文脈係）の3段で切り替える。文脈係はエージェントの発言が届き終わった後に毎ターン試み、話し始めたら取り消す。旧版はブランチ `snapshot/context-window-v1-2026-10-25` |
| [larm-voice-connection-ready-request-prompt-2026-10-25.md](.archived/larm-voice-connection-ready-request-prompt-2026-10-25.md) | LARM への調査依頼 Prompt。LLM・ASR・TTS を含む接続が ready まで 6〜22 秒かかり、2026-10-25 21:22 には 2 分以上 ready にも失敗にもならなかった（その間 ASR は 15 秒で打ち切り、クラウドへ切替）。LARM 側の回答・修正待ち |
| [docling-desk-integration-design-2026-10-25.md](.archived/docling-desk-integration-design-2026-10-25.md) | 別タブの入口、Word/PDF OCR・停止・文書とログイン保持は以前の実接続確認済み。Eumenes側3件は修正済み。Docling側の解説事前判定・汎用warnings表示はコード修正・隔離fixture検証済みとの報告。配備・配信資産更新・実接続再受入は未実施。通信間隔案・ocr-host連携は別対応。全体gateも未完了。[受入記録](verification/docling-desk-2026-10-25/acceptance.md) |
| [resource-uri-implementation-plan-2026-10-25.md](.archived/resource-uri-implementation-plan-2026-10-25.md) | 合意済み・P0〜P6 実装・固定試験済み（§13）。live・実機器の受入（P7）とサーバー反映は未実施。Eumenes内のリソース（生成物・TODO・会話の出来事）を `eumenes://<kind>/<id>` で指し、種類の登録＋ResourceAdapter（データドリブン）で開く・再生する・読む・探す。TODOの報告にリンク（`links_json`）を付けて完了報告の吹き出しにチップを出し、agency の `HostTodo` に担当名と `nextActions` を渡す。サブエージェントに `RESOURCES` 区画と説明文、`delegate` の `refs`、結果の `links` の検査。会話エージェントは番号 `a<n>` と即答の担当 `resources`（find・open・play・read）、画面への指示 `screen_commands`。run `f4764696`・`a3c89c6e` の対策 |
| [ocr-correction-region-qr-design-2026-10-25.md](.archived/ocr-correction-region-qr-design-2026-10-25.md) | 合意済み。拡大・既存OCR行の矩形選択・QR復号を実装し、固定試験とブラウザ確認を実施。補正指示の新版は実LLMの品質受入未達。実カメラ・稼働サーバー反映は未確認 |
| [agency-conversation-agent-design-2026-10-25.md](.archived/agency-conversation-agent-design-2026-10-25.md) | 合意済み・実装中（§11.4）。現行の会話担当（dialogue の生成）を削除し、agency を唯一の会話エージェントにする。返事・自発発話・TODOの完了の報告はすべて agency が行い、会話の流れで必要なら担当（toolchain）を呼んでサブエージェントに渡す（agency 側は `ToolPort` の mock）。記憶は直接のツールのまま。伝え終えたTODOは `heard: full` で `archived`。分類と根拠の検査を廃止し、TODOの結果の検査に置き換える会話が返答なしで失敗した run `6839d520`・`5145885e` の対策 |
| [user-condition-implementation-plan-2026-10-24.md](.archived/user-condition-implementation-plan-2026-10-24.md) | 計画のみ・保留・未実装。Memory・WorldModel・ContextWindowの大改修後に再確認。本人が明言した一時的な状態を既存の短期記憶で保持し、少量を文脈に提示する案を比較検証する |
| [larm-connection-cache-design-2026-10-25.md](.archived/larm-connection-cache-design-2026-10-25.md) | Q1・Q2を合意・実装済み（§8）、Q3未着手。LARMの入力キャッシュは接続に結び付くため、主会話の接続を稼働中ずっと保ち、再起動をまたいで同じclientで取り戻す。補助は先頭ごとの最大2本の接続へ送る。liveで再起動後も11,628token再利用を確認 |
| [code-review-2026-10-24.md](verification/code-review-2026-10-24.md) | 未commit差分全体のレビューと修正・隔離検証。完了確認失敗の波及、保留報告の解除、schema変換を修正。LARM live受入と全体gateの既存違反は未完了 |
| [context-window-spec-2026-10-24.md](context-window-spec-2026-10-24.md) | 仕様・利用者合意済み・実装済み（fixture検証済み。live・実機器の受入は未実施。結果600 tokenの検査・tool結果の縮約・キャッシュ割合による再構成の判定・Agencyの自発発話の配信記録は未実装）。文脈の組立て（§5・§7・§12・§15）は[会話の入力仕様](conversation-input-spec-2026-10-26.md)に置き換え済み。会話エージェントのContextWindowの正本（文脈の組立てのほか）。出所・権限ラベル付きのJSON、出来事の流れ、計画窓80%と作業領域の確保、準備と再構成によるキャッシュの維持、固定4種のtool、TODOへの一本化と確認結果の枠、想起、評価基盤（context-eval）。生成の分析・発話の契約・依頼前の予告・構造の修正・実行の確認と、根拠となる観測（§22）も集約。旧ContextWindow設計・構造と評価・キャッシュ案・使用済みtoolchainの保持・再設計案・応答時間の改善計画・2段の初期判断・委譲前の一時回答・記憶と一時ソースの調査は削除済み |
| [context-window-layout-spec-2026-10-25.md](context-window-layout-spec-2026-10-25.md) | 置き換え済み（[会話の入力仕様](conversation-input-spec-2026-10-26.md)に全体を置き換え、実装も削除）。ContextWindow の構成仕様（ContextWindow仕様の§5・区画の置き場所と表記・§12.1・§12.4・自動想起・§15を置き換える）。共有の先頭（system・tools・タグ4区画 `<memory>`・`<history>`・`<state>`・`<log>`、1行1項目）と役割の末尾（主会話は `<now>`＋発言、背景は `<task>`）。log は追記だけ、短い番号で参照、今と過去を区画と「再開」の行で分ける。キャッシュされるもの・されないものの表、背景の呼出しも主会話の接続で先頭を共有。自動想起・会話の写しのメモを廃止 |
| [response-latency-implementation-2026-10-24.md](verification/response-latency-implementation-2026-10-24.md) | 実装・fixture・liveの記録。採否とProvider入力互換性、未受入項目を区別 |
| [larm-prompt-cache-request-prompt-2026-10-22.md](.archived/larm-prompt-cache-request-prompt-2026-10-22.md) | LARM への prompt キャッシュ（KV prefix 再利用）修正依頼 Prompt。同一 Connection・同一要求でも `cache_n` 0 を確認（2026-10-22）。LARM 側の回答・修正待ち |
| [browser-service-search-design-2026-10-21.md](.archived/browser-service-search-design-2026-10-21.md) | 自己評価を反映した設計案・実装前。共通子実行を再利用し、指定サイトの検索不能時は既存外部検索で補完。候補refと本文根拠の別契約、部分採取、330秒worker内の補完150秒予約、既存入口での早期観測→最小結合→複数サイト受入を定義 |
| [everyday-task-agent-implementation-plan-2026-10-21.md](.archived/everyday-task-agent-implementation-plan-2026-10-21.md) | 実装・固定検証済み、実モデル受入未達で無効を維持。合意済みの進行契約改訂を含む。task実行型、会話からの委譲/作業操作、必要時の能力探索、既存実行型との接続、原文とMemory等の参照、非同期完了・質問・訂正・取消、親子の予算、P0〜P6の検証・公開条件を定義。Pursuit/Harness2の取込は対象外 |
| [browser-tabs-toolchain-design-2026-10-18.md](.archived/browser-tabs-toolchain-design-2026-10-18.md) | 合意済み・S0〜S2実装中。利用者の普段のBraveをPlaywright MCP Bridge拡張機能とbackendの子プロセス`@playwright/mcp`で操作・撮影する（Eumenes自身のタブ、Eumenesが開いたタブ・リンクから開いたタブを含む）。品質75固定WebP、各辺2,500px超過の拒否。S1接続とローカル撮影、S2操作ループ、S3 LARM送信（保留）。実機でBraveへの接続・スナップショット・撮影・タブの捕捉を確認済み。専用Chromium案（archive）を置換え |
| [instant-3d-model-toolchain-design-2026-10-18.md](.archived/instant-3d-model-toolchain-design-2026-10-18.md) | 合意済み・実装・固定試験済み（§15）。モデルGrid・枠内詳細・共通画像選択（§8.5）も実装・fixture試験済み。端末画像の本番取込・一覧・content・断線回復・削除後非復活を確認済み。Google写真取込は実装・fixture済み、本人同意と稼働画面の受入は未実施。インスタント3Dモデル（LARM 3D API、catalogの `media.mesh.generate`）を単発型commandで登録する。生成はキューのジョブで受付・進捗・取消、保存済みの検索・表示・名前とタグの変更・削除、three.jsでの表示、完了の会話通知。LARM確定仕様と実装契約は§14 |
| [subagent-task-and-session-agents-design-2026-10-18.md](.archived/subagent-task-and-session-agents-design-2026-10-18.md) | 合意済み。P0〜P2は実装・固定試験済み（§17）。単発型・協働型の整理、共通のエージェント核（参考資料の囲みと現在の依頼、`reply`付きinvoke、ツールごとのやり直し）、セッション記録（失敗・中断も記憶）、作業文書の部分編集（`doc.edit`/`doc.write`）、UI自由制作の移行とソースの手直し。P3（共有・非同期ツール）は詳細設計の追記待ち、P4は未着手。ブラウザE2E・live・実機器は未実施 |
| [object-recognition-custom-training-concept-2026-10-18.md](.archived/object-recognition-custom-training-concept-2026-10-18.md) | コンセプト、着手予定なし。判別機（YOLO26）の追加学習で家の決まった物を検出する。学習はRTX 3080（Windows）が第1候補。10種類×300枚で人の作業7〜12時間の見積もり。ターンテーブル・ロボットアームによる撮影と枠付けの自動化ができたら再検討 |
| [object-recognition-targets-and-llm-handoff-design-2026-10-18.md](.archived/object-recognition-targets-and-llm-handoff-design-2026-10-18.md) | 物体認識で探す物を名前で指定（上流をYOLOE-26へ、上流への依頼が必要）。カメラ・画面キャプチャの静止画1枚と検出結果のメタ情報JSONを、「会話に追加」でチャット欄へ添付、または音声（見せるモード案・viewing＋ask）で会話LLMへ渡す。OCR連携はしない。合意済み（Q3・Q6は上流対応後）、実装中 |
| [spatial-model-catalog-2026-10-18.md](spatial-model-catalog-2026-10-18.md) | 案・合意待ち。Spatial監視銀河の全17体（Eumenes 13・LARM 4）の形と動きの目録。ChatGPTへのモデリング依頼仕様を兼ねる。使用率では色を変えず、溜まりと出来事で異常を出す。LARMに届かないときは星系ごと消す。将来のContextStill（5〜8体）は別の星系として見込む。要合意事項M1〜M8 |
| [toolchain-time-limits-design-2026-10-18.md](.archived/toolchain-time-limits-design-2026-10-18.md) | 合意済み・実装済み（fixture試験済み、live・実機は未了）。打ち切り時間（run・専門担当の1ターン・推論1回）をsession bindingの`timeLimits`で設定する。UI自由制作は run 20分・1ターン15分・推論10分 |
| [conversation-subagent-llm-refactoring-plan-2026-10-17.md](.archived/conversation-subagent-llm-refactoring-plan-2026-10-17.md) | 合意済み。Dに依存しないP2/P3はfixture済み（§8）。P0の前提差分は後続コミットでコードに入った。D1〜D13の結論とP1・P4・P5は未了 |
| [research-failure-reply-and-readahead-2026-10-17.md](.archived/research-failure-reply-and-readahead-2026-10-17.md) | 実装・fixture済み（音声経路を含む）。readAhead修正後の天気調査はlive成功。失敗時の読み上げのliveは未確認 |
| [codex-sdk-task-artifact-plan-2026-10-14.md](.archived/codex-sdk-task-artifact-plan-2026-10-14.md) | 共通KanbanとCodex SDK。P1〜P3とP4の隔離commit/pushは記録済み。改訂7の終了確認は実装し、ブラウザなし全件検証はpass。全子孫停止は未保証。P5は継続 |
| [kanban-claude-code-plan-2026-10-14.md](.archived/kanban-claude-code-plan-2026-10-14.md) | Claude Code実行。P1〜P3は実装・固定試験済み。実 `claude` のフック確認は記録済み。実 LARM の自然言語受入は未実施 |
| [web-research-cache-implementation-plan-2026-10-09.md](.archived/web-research-cache-implementation-plan-2026-10-09.md) | 第15〜17章のキャッシュとToolchain接続は記録済み。調査メモは未実装。公開Webは後続のguidedが正本 |
| [delegated-coding-implementation-2026-10-09/](.archived/delegated-coding-implementation-2026-10-09/README.md) | 01のタスク基盤は archive 済み。02の実CLI隔離と03のlive（Codex CLI を直接起動する runner と coding-supervision）は 2026-10-31 に中止し、コードを削除（[unreferenced-code-cleanup-plan-2026-10-31.md](.archived/unreferenced-code-cleanup-plan-2026-10-31.md) C6）。Codex は SDK 版で動く。04の会話配送、05のモーダル、07は未完了。06はfixture範囲のみ |
| [improvement-plan-2026-10-10.md](.archived/improvement-plan-2026-10-10.md) | 改善手順の初版。延期項目は第2版へ移管済み。残件は第2版の再確認節 |
| [improvement-plan-2026-10-10-r2.md](.archived/improvement-plan-2026-10-10-r2.md) | 第2版。2026-10-17再確認で FE-15 の bundle budget は入っていた。FE-4、VO-16、DT-11、DT-13のpeer、CI保留は残る。FE-9の対象画面は置換済み |
| [test-quality-improvement-options-2026-10-15.md](.archived/test-quality-improvement-options-2026-10-15.md) | Replay・JiTTest等の評価候補。2026-10-16時点でも未導入 |
| [external-apps-artifacts-implementation-plan-2026-10-09.md](.archived/external-apps-artifacts-implementation-plan-2026-10-09.md) | 外部アプリの汎用契約。実装前。個別アーティファクトは別計画で実装済み |
| [avatar-expression-context-design-2026-10-09.md](.archived/avatar-expression-context-design-2026-10-09.md) | 表情とTTS感情の設計。接続済みのLaya判断は別計画。チャンク判断とヒステリシスは未実装 |
| [decision-model-benchmark-design.md](.archived/decision-model-benchmark-design.md) | 初版スクリプトは実装済み（[scripts/decision-bench/README.md](../scripts/decision-bench/README.md)）。実時間保持とGPU/NPU利用率は未実装。製品経路には未接続 |

## archive 済み(spec/.archived/)

| 文書 | 備考 |
| --- | --- |
| [用途別サブエージェントと任意のEvaluator](.archived/specialist-evaluator-design-2026-11-13.md) | 2026-12-06。Evaluator は開発停止中。Eumenes 本体への統合案を取り下げた。 |
| [agency-integration-2026-11-07.md](.archived/agency-integration-2026-11-07.md) | Agency 0.1.5の本流統合。Memory 0.0.4・既存バンドル/サブエージェント・自動発話を出典契約で接続。固定検証と稼働反映・live受入を区別 |
| [collaboration-state-integration-2026-11-07.md](.archived/collaboration-state-integration-2026-11-07.md) | 出所付き条件状態の実装・固定検証・実モデルと実Webを記録。副シナリオは完全消去成功ではない。 |
| [spatial-monitoring-eumenes-design-2026-10-18.md](.archived/spatial-monitoring-eumenes-design-2026-10-18.md) | 合意済み・実装・fixture済み（§10）。ブラウザE2E・liveは未実施。設定画面の背景説明文（bundle）は未更新。Spatial背景の12対象へEumenes側の実測（推論記録・画像/楽曲ジョブ・LARM状態・ホスト計測）を接続する。LARM側APIは後続。§12（2026-10-24合意）で接続断をfaultと同じ赤・減光なしにし、LAN外でのLARM不達はunknownにする |
| [conversation-first-toolchain-2026-11-21.md](.archived/conversation-first-toolchain-2026-11-21.md) | 会話主導の担当検索・旧Router撤去は後続計測記録で確認。確認・TODOの旧契約は依頼項目への後続設計で変更。 |
| [会話 ContextWindow のライブ閲覧](.archived/context-window-inspector-design-2026-11-17.md) | 実装済み・固定試験合格。デバッグモード中に送信時点の入力を一時保持し、会話画面右上のライブ追従と過去の返答からの参照を同じパネルで行う。実接続の検証は未実施 |
| [spatial-monitor-galaxy-adoption-2026-10-18.md](.archived/spatial-monitor-galaxy-adoption-2026-10-18.md) | 色表現の実装と固定検証、途中版の実画面確認済み。追加の明るさ変更後の実画面確認は未実施。 |
| [tts-sql-stall-and-streaming-design-2026-10-27.md](.archived/tts-sql-stall-and-streaming-design-2026-10-27.md) | SQL修正・ストリーミング実装と部分・結合固定試験済み。稼働環境のSQL適用、実音声比較、実機器3往復は未実施。 |
| [Codex 経路の入力キャッシュ構造の是正](.archived/codex-input-cache-structure-2026-11-12.md) | 2026-11-12、P1〜P4 を実装。fixture と捕捉（実 Codex CLI・通信なし）で検証済み、live は未実施。呼出しごとの新規スレッドでキャッシュの鍵が毎回変わること、本文の前に呼出しごとに変わる環境情報が入ること、利用者個人の Codex 設定が混入することを実物の要求で確認。専用ホーム・常駐プロセス・固定スレッドの巻き戻しで直す |
| [bun-security-update-preparation-2026-10-26.md](.archived/bun-security-update-preparation-2026-10-26.md) | Bun 本体・プロジェクト指定・CI を 1.4.4 に更新済み。postinstall・型検査・LARM 347件／推論191件／SQLite13件・Web build 成功。全体チェック6項目の失敗は旧版でも再現。サーバー操作・全体試験・CI実行は未実施 |
| [spatial-polling-frequency-fix-2026-10-31.md](.archived/spatial-polling-frequency-fix-2026-10-31.md) | 取得周期と重複ログを修正しdomain固定検証済み。稼働環境の確認と別件の音声二重再生は未確認。 |
| [memory-conversation-correction-2026-11-15.md](.archived/memory-conversation-correction-2026-11-15.md) | 指示・受付の調整と固定70件を検証。実会話・実LLMの訂正受入は未実施。 |
| [一時ファイル（scratch）の設計](.archived/server-scratch-cache-design-2026-11-07.md) | 2026-11-07、合意済み（利用者回答「実装してください」）・P1〜P5 実装済み・fixture 検証済み。live（実 LARM での添付→3D、書出し→別担当の読取り）・サーバー反映・実機器は未実施。会話の前後で引用ID（台帳 `a<n>`）を付けてエージェント間で共有する、サーバー稼働中だけの置き場 `scratch` domain（`eumenes://scratch/<uuid>`、`<dataDir>/scratch/<bootId>/`、索引はメモリー、合計2 GiB・空き5 GiB未満でLRUにより1.5 GiBまで掃除）。前: 添付・2,000字超の貼り付け・画像以外のファイル（`fileIds`）を `attached` で台帳へ。中・後: 全担当にホストが付ける `scratch.write` と `resource.read@3` の `offset`（UTF-8 のバイト位置）、`finish.links`、adapter の結果に入れた一時ファイルの URI。State に「共有中」（6件）。添付画像はLARM画像ライブラリへ取り込んでから3D化。Web はファイル添付・チップ・閲覧ダイアログ。調整は §15、漏れの確認と文書（`docs/scratch.md`）は §15.7 |
| [unreferenced-code-cleanup-plan-2026-10-31.md](.archived/unreferenced-code-cleanup-plan-2026-10-31.md) | 合意済み（2026-10-31 利用者依頼「参照されていないコード等を整理削除するタスクを依頼したいです。詳しく調査してください。保守領域は小さく保ってほしいです」、回答「消して良さそうな物ばかりなので消してください」）・C1〜C6 と追補（独立レビューの指摘、verify の既存違反、残りの未使用 export）実装済み・fixture 検証済み（bun 4,295/4,310、残る失敗は別セッションの R2 と作業中の分）・未コミット（§8）。本番の起動点から届かないコード、テスト・スクリプトだけが使うコード、終わった一回限りのスクリプト、置き換え済みの旧版を消す。段階 C1（未使用のシンボル・export・CSS）、C2（データ駆動へ移った画面の、テストだけが呼ぶ約45ルートと `client/` メソッド）、C3（スクリプト60ファイル・約9,000行）、C4（capability・toolchain の旧版）、C5（dots の legacy 実行・learned route の残り）、C6（Codex CLI を直接起動する旧ランナー約11,000行。Claude Code と Codex の SDK 版は残す）。利用者の判断は D1（旧ランナーの削除と計画02・03の中止）と D2（2026-10-10 より前の形式のDBが他に残っているか）。再発防止に `knip.json` を本番の起動点からの検出へ置き換える |
| [tts-single-lane-design-2026-11-01.md](.archived/tts-single-lane-design-2026-11-01.md) | 合意済み・S1〜S3 実装済み・fixture 検証済み（再起動後の2画面での実機受入は未実施）（2026-11-01 利用者依頼「TTSはシングルスレッドで、未生成のTTSは重複チェックし排除…そもそも二重でリクエストされる状態にしたくない」）。二重再生は複数画面がそれぞれ自動読み上げすること（ログで1〜2ms差の2要求）、別ボイスは同時TTSへの LARM 429 → クラウド代替。発話は会話エージェントか切替中の専門担当だけ、音を出す画面を1つに決めて対象を backend で一回だけ確保、画面の再生は発話・通知の2系統のキュー（同時に鳴らさない・重複させない）、TTS は inference の1本のレーンで未生成の同一要求を統合し、失敗した句は発話しない（再試行・クラウド代替なし）。段階 S1〜S3。独立レビューの指摘（high 0・medium 2・low 6）は修正済み |
| [ml-voice-activity-detection-design-2026-10-25.md](.archived/ml-voice-activity-detection-design-2026-10-25.md) | 合意済み（2026-10-25）・P0〜P2 実装・固定試験済み。P3（実機の録音による受入）は未実施。音声入力の発話検出を、音量比較から学習済みモデル（Silero VAD v5 を onnxruntime-web で実行）へ置き換え、キーボード音・物音を発話として検出しないようにする。再生中のエコー対策の規則、話し始めの欠け対策（確定前の音を1.0秒保持）、読み込み失敗時はフォールバックしない案、実機での受入基準を定義 |
| [conversation-review-fixes-2026-10-29.md](.archived/conversation-review-fixes-2026-10-29.md) | 利用者指示（2026-10-29「全部なおしてください」）・実装済み・fixture 検証済み（live 未実施）。21:36〜21:38 の失敗を受けた Agency〜記憶のレビューの修正。推測の記憶を「推測」と出し（「本人の発言」と分ける）、依頼や指摘を好みとして保存しない。拒否もツール回数に数える問題・上限後のツール定義なしの呼出し・ログ用の拒否文を直す。会話の呼出しで本文もツールも無い正常終了は返事なしで完了。自発発話に実行の約束をさせず、割り込まれた背景の呼出しを再試行しない。担当名を写しの検査から外し、30分以上空いた後は古い発言を残さない（ほかの区切りの理由より先に判定）。LFM が書かない `delegate` の `impact` はホストが補う（対象付きは確認に回す） |
| [review-remediation-plan-2026-10-31.md](.archived/review-remediation-plan-2026-10-31.md) | 合意されたA1〜A7・B1〜B7を実施し個別検証。全体verifyと稼働反映は当時未実施。 |
| [background-play-mode-design-2026-10-29.md](.archived/background-play-mode-design-2026-10-29.md) | 合意済み（2026-10-29）・実装済み・fixture検証済み（実画面は未確認）。右上（通知・アーティファクトの左）に「チャットを隠す」ボタンを置き、隠した間（背景モード）だけ背景が操作を受け付ける。音声の会話・字幕・通知は続け、チャット欄は `visibility: hidden` で中身を保つ。Spatial はオブジェクトをクリックすると右側に詳細（状態・出所・活動・利用率・観測時刻・監視の注記）を出し、カメラが寄る。光の妖精は頭・体をクリックすると新しい群 `reaction` の動作 `touched`（撫でられて目を細める／身をよじる／連打で跳ねる）を再生する（Web 専用、API の動作一覧には足さない）。spatial 統合設計 §6.3 の「常駐ボタンを足さない」の例外 |
| [専任担当が動かす Claude Code の経過を端末アーティファクトで見守る](.archived/claude-code-task-terminal-view-2026-11-25.md) | 2026-11-25の導入記録。2026-11-29の利用者決定で、画面を対話用端末1つの表示に戻した。固定試験と稼働画面で確認済み |
| [cli-toolchain-design-2026-10-24.md](.archived/cli-toolchain-design-2026-10-24.md) | 合意済み（§13）・P0〜P3実装・固定試験済み。ブラウザ・実LLM受入は未実施。Claude Code 画面のPTY基盤を共通化し、新domain `shell` でログインシェルの画面「CLI」と、会話からのCLIコマンド実行（`cli_command`、一件ごとのPTY・実行台帳・完了通知、承認なし）を追加する |
| [specialist-close-retry-design-2026-11-16.md](.archived/specialist-close-retry-design-2026-11-16.md) | 停止・再試行の実装と合成データによる結合検証済み。稼働中の2件への適用・確認は別作業。 |
| [Markdown文書の一覧・編集ビューとSSD一時保存](.archived/markdown-file-browser-ui-design-2026-11-07.md) | 画像案作成後に実装。フォルダ・パンくず・検索付き一覧と編集切替、SaveIconButton、既存scratchルールによるcache自動保存。固定試験・既存SSD APIの読戻し・再起動後の実画面を確認。一括verifyの保管コピー問題は残る。[検証記録](verification/markdown-file-browser-2026-11-07/README.md) |
| [LARM文書ライブラリ拡張への対応](.archived/markdown-library-api-design-2026-11-07.md) | 実装・固定試験・接続仕様更新済み。旧GET/PUT互換、文書/空フォルダー管理、複数選択・配下操作、固定要求の永続化とGET照合。再起動後の公開API・Artifact @4・既存一覧/編集/cache表示を確認済み。拡張配備後の実機受入は未実施。[検証記録](verification/markdown-library-api-2026-11-07/README.md) |
| [記憶: 睡眠の層を外し、steward の直接の書き込みに戻す](.archived/memory-direct-curation-2026-11-23.md) | 2026-11-23・方針は利用者と合意、実装済み・fixture 検証済み。深い整理が本番でほぼ成功しないため、推し量りを steward の curate-memory の直接の書き込みに戻し、睡眠の層・`## Recall`・似た記録を消す。検証は fixture と本番の実行記録の数え上げだけ |
| [ツールチェーンの実行サービスを初回利用時に起動する設計](.archived/toolchain-on-demand-startup-design-2026-11-26.md) | 2026-11-26・Canvas、Compute、天気、株価の初回利用時の読み込みと、ブラウザーの復旧・保守の分離を実装。一時DB・代替APIでの検証結果を記載 |
| [spatial-readiness-and-status-colors-2026-10-31.md](.archived/spatial-readiness-and-status-colors-2026-10-31.md) | 現行の準備状態・状態色・描画の固定試験を再実行して成功。実画面受入は未確認。 |
| [spatial-status-display-fix-2026-10-31.md](.archived/spatial-status-display-fix-2026-10-31.md) | 現行の時刻・stale・詳細表示の固定試験を再実行して成功。実画面受入は未確認。 |
| [Live2Dの後ろに保存画像を敷く](.archived/avatar-backdrop-image-2026-11-23.md) | 利用者と合意（2026-11-23）。実装済み・fixture検証済み。最初の画像の設定と実画面の確認はbackend再起動後。桃瀬ひよりの後ろに画像一覧の保存画像を表示する。画像IDは設定（SQLite）に保存し、選択は「モデルの表示調整」の「背景」欄で行う |
| [claude-code-completion-improvement-2026-11-23.md](.archived/claude-code-completion-improvement-2026-11-23.md) | 実装・固定試験済み。実CLI・実モデル・実ブラウザーでの通し受入は未実施。 |
| [music-audio-output-boundary-2026-10-31.md](.archived/music-audio-output-boundary-2026-10-31.md) | 調査と作業規則への記録は完了。原因不明の音の発生源は引き続き未特定。 |
| [登録目標の結果を、担当への依頼と同じ経路で伝える](.archived/goal-results-as-assignments-2026-11-26.md) | 2026-11-26・利用者合意・実装済み・固定試験済み・実稼働の確認待ち。自発行動中の目標を `assignments` に担当「登録目標」の項目として出し、質問・上限の知らせは `question`、完了は作業報告メモにして会話エージェントが自分の言葉で伝える。回答・取消・改訂は `assignment` で受ける。ホストの会話への書き足しを廃止 |
| [登録目標の思考に上限を設ける](.archived/goal-thought-budget-2026-11-26.md) | 2026-11-26・利用者決定・実装済み・固定試験済み・実稼働の確認待ち。1回の自発行動でモデルを呼ぶ思考プランは4回まで。上限と答えの決まった周はモデルを呼ばずに一度だけ知らせ、本人の回答で再開。完了後は考えない（振り返りは1回まで、現在は行わない）。台帳にトークン数を残す |
| [登録目標の思考を1つのセッションで進める](.archived/goal-thought-session-2026-11-26.md) | 2026-11-26・利用者決定・実装済み・固定試験済み・実稼働の確認待ち。1回の自発行動＝パッケージ同梱の `goal-pursuit` の1回の実行＝1つのセッション。最初のラウンドで振り返り・判断・手順化、手順はホストが推論なしで実行し、外れたときだけ同じセッションの次のラウンドで考える。本家専用のプランと、ループ前提の歯止め（止まり続けの判定・同じ方法の禁止・検査の版）を削除 |
| [restart-continuation-design-2026-10-31.md](.archived/restart-continuation-design-2026-10-31.md) | 2026-10-31に利用者が本案を実施しないと決定。後日の目標別再開設計とは分けて履歴に保管。 |
| [kanban-implementation-assignments-2026-10-14.md](.archived/kanban-implementation-assignments-2026-10-14.md) | 上記の分担と固定契約。P1〜P3は実装済み。P4は実 `claude` のフックまで。自然言語受入は計画側に残る |
| [agency-integration-spike-design-2026-10-22.md](.archived/agency-integration-spike-design-2026-10-22.md) | 初期案は後続の会話エージェント設計に置換。 |
| [subproject-dead-code-audit-2026-11-03.md](.archived/subproject-dead-code-audit-2026-11-03.md) | 調査は完了。A1〜A5とB1・B2は後続実装記録で実施と検証を確認。 |
| [登録目標が待機中に止まったまま動かない問題の補修](.archived/goal-idle-stall-repair-2026-11-26.md) | 2026-11-26・実目標（Live2D背景色）が `goal_worker_unavailable` の構成待ちで停止した原因を実データで特定。文書照合の実行不能を不合格の結果に変える修正と停止ログを実装・固定試験済み。§3.1（読取ポリシーをコミットで失効させない）と §3.2（読んだ作業先の登録検査を成否によらず出す）は再設計とともに実装・固定試験済み。§3.3〜§3.5 は再設計書へ統合 |
| [dots-permanent-delegation-design-and-plan-2026-10-25.md](.archived/dots-permanent-delegation-design-and-plan-2026-10-25.md) | 旧常設relay計画は利用者判断で撤回し、no-relay方針へ置換。停止中の結果の自動回収は別途判断。 |
| [intent-gate-design-2026-10-29.md](.archived/intent-gate-design-2026-10-29.md) | 旧方式の履歴。後続のlocalハーネス再構築で旧ループと5分類の使い方を置換し、固定試験を実施。 |
| [prompt-edit-design-2026-10-24.md](.archived/prompt-edit-design-2026-10-24.md) | 実装済み（fixture 検証済み、2026-10-24 合意）。直前の利用者の発言だけを、行動が確定する前に止めて編集・再送信する。メッセージの訂正（ContextWindow §13）と未処理の発言の run の作り直しで実現し、Web に「止めて編集」・吹き出しの編集・編集の状態を足す |
| [steward-input-dedup-2026-11-08.md](.archived/steward-input-dedup-2026-11-08.md) | 入力の重複削減を比較。品質条件未達で不採用・原状復帰。検証記録を保持。 |
| [steward-input-repeat-2026-11-08.md](.archived/steward-input-repeat-2026-11-08.md) | 上記候補の反復比較。利用者確認のうえ不採用・追加実装しないと決定。 |
| [memory-activity-indicator-design-2026-10-25.md](.archived/memory-activity-indicator-design-2026-10-25.md) | 合意済み・実装済み（fixture 検証済み、live 未確認）。会話画面の経路表示の右端に独立チップ「メモリー整理」を置き、表示中の会話で steward の unit のジョブが実行中（running）のときだけ点灯する。失敗中（`larm_preempted` の譲りは飛ばして判定）は赤い点と小さな ⚠ アイコンボタンを出し、既存のエラーレポートModal（LLM貼り付け用）を開く。`GET /api/steward/activity`・`/error-report` と既存の change 購読で更新 |
| [OCR画面の再設計と画像資料](.archived/design/ocr-2026-10-17-redesign/README.md) | 画像案を実装し、固定・配布ビルド・ブラウザー・稼働画面を確認。[検証記録](verification/ocr-redesign-2026-10-17/README.md)。 |
| [旧TODO画面の表示改善](.archived/design/todo-artifact-2026-10-24/implementation.md) | 旧TODO画面の実装・固定試験とデザイン資料。後続の依頼項目設計でTODO画面は廃止。 |
| [旧Pipelineの受渡しモーダル](.archived/design/pipeline-studio-2026-10-22/handoff-modal-design.md) | 実装・固定・ブラウザー受入を記録。旧Pipeline制作方式は後続で置換。 |
| [agency-note-input-retention-2026-11-15.md](.archived/agency-note-input-retention-2026-11-15.md) | 調査メモの根拠保持と確定通知。部分・結合と再起動後の公開API実測まで確認。 |
| [memory-cli-mcp-runtime-2026-11-07.md](.archived/memory-cli-mcp-runtime-2026-11-07.md) | 通常起動でのMemory CLI/MCP接続。固定・対象domain・稼働環境の読取り受入を確認。 |
| [larm-context-capacity-contract-fix-2026-11-01.md](.archived/larm-context-capacity-contract-fix-2026-11-01.md) | LARM広告容量と実確保容量の照合修正。個別検証と配備後のclaimを確認、後続のProvider準備は別課題。 |
| [camera-image-larm-save-design-2026-10-27.md](.archived/camera-image-larm-save-design-2026-10-27.md) | 撮影画像のライブラリ保存。現行の部分・queue結合10件と画面hook3件を再確認。実LARMと実カメラは未確認。 |
| [weather-instant-toolchain-design-2026-10-18.md](.archived/weather-instant-toolchain-design-2026-10-18.md) | 天気の即時回答。地名解決・対象選択・失敗などの現在の固定試験と過去の実API確認を記録。旧Routerの記述は当時の設計。 |
| [stock-instant-toolchain-design-2026-10-18.md](.archived/stock-instant-toolchain-design-2026-10-18.md) | 株価の即時回答。名前解決・価格・対象選択を現在の固定試験で確認。失敗時にWeb検索へ切り替える旧案は現行実装と異なる。 |
| [unused-code-consolidation-design-2026-11-03.md](.archived/unused-code-consolidation-design-2026-11-03.md) | 未使用コード削除と重複の共通化。14domain・レビュー済み。対象外のlive・実機器は未実施。 |
| [usage-dashboard-design-2026-10-31.md](.archived/usage-dashboard-design-2026-10-31.md) | 利用状況画面。実装と対象6領域の検証、複数画面幅のブラウザーfixtureを記録。課金を伴う試験・稼働反映は未実施。 |
| [video-generation-2026-11-14.md](.archived/video-generation-2026-11-14.md) | 動画生成・保存と画面改訂。固定・ブラウザーと実LARM生成を確認。改訂後の追加実生成は未実施。 |
| [visual-perception-subsystem-design-2026-10-25.md](.archived/visual-perception-subsystem-design-2026-10-25.md) | 合意済み・実装済み。OCR・物体認識の「詳細分析」を既存画面へ追加。対象domain検証、実LARMの説明・検索・マスク、実画面の実行・保存結果・マスク切替、無通信60秒での接続解放と取消・再取得を確認。起動待ちtimeoutの試行と、通常YOLO上流・モデル停止の未確認事項は[受入記録](verification/visual-perception-2026-10-25/README.md)に区別 |
| [Codex の検索による調べもの（web.note）](.archived/web-note-codex-search-2026-11-11.md) | 2026-11-11、利用者の決定に基づき実装・固定試験済み（fake の Codex）。`web.search` は残すが選択から外し（`selectable:false`）、Codex SDK + Luna のライブ検索による `web.note` を単発の調べものと agency の調べものの標準にした。実 Codex での確認は未実施 |
| [Pursuit調査結果のMarkdown保存](.archived/web-research-markdown-design-2026-11-08.md) | 2026-11-08、合意済み・実装・固定検証済み。担当を切り替えずタイトル付きMarkdownを既存scratchと利用可能なDoclingの `eumenes/research/` へ保存。関連1,558件と最終シナリオ37件、型・buildが成功。一括verifyの既存inventory問題と実接続受入は残る。[検証記録](verification/web-research-markdown-2026-11-08/README.md) |
| [world-evidence-integration-2026-10-31.md](.archived/world-evidence-integration-2026-10-31.md) | World Slice・出典接続の対象改修。固定domain検証済み、意味品質・運用受入は別。 |
| [world-package-adoption-2026-11-07.md](.archived/world-package-adoption-2026-11-07.md) | World配布物取込。利用側6領域・移行・読み取りAPIを確認。新規書込み・意味品質は対象外。 |
| [ui-studio-expressive-parts-implementation-plan-2026-10-17.md](.archived/ui-studio-expressive-parts-implementation-plan-2026-10-17.md) | 実装・固定試験・ブラウザE2E（§11、13件pass）済み。UI自由制作の表現力拡張（見せる部品とテーマ別picsum画像・紙芝居、状態と式・数式・電卓、図解）。live（実モデル）・実機器は未実施 |
| [ui-studio-history-focus-design-2026-10-18.md](.archived/ui-studio-history-focus-design-2026-10-18.md) | 実装・固定試験済み。UI自由制作で、閲覧中は削除ボタンで保存作品を削除（§2）、専門担当のアクティブ中に履歴で選んだ作品を編集対象にする（§3、未保存は確認）。ブラウザE2E・live・実機器は未実施 |
| [ui-studio-one-shot-draft-design-2026-10-18.md](.archived/ui-studio-one-shot-draft-design-2026-10-18.md) | サブエージェントの二つの型の設計 §12 に統合して実装・固定試験済み。fixer（`composition-fixer.ts`）、`reply`付きの反映で1ターン1推論、自動の作り直しは無し（`doc.write`は再試行0回）、反映できなかった案の表示と手直し。live・実機は未実施 |
| [subproject-dead-code-cleanup-2026-11-03.md](.archived/subproject-dead-code-cleanup-2026-11-03.md) | 未参照コード整理。対象10domain・部分結合・差分点検を完了。対象外の未使用型は別。 |
| [task-pipeline-design-2026-10-22.md](.archived/task-pipeline-design-2026-10-22.md) | 旧方式の履歴。2026-11-05のp0-3取込み仕様へ移行。保存済み履歴と適用済みmigrationのみ保持 |
| [todo-completion-notice-design-2026-10-29.md](.archived/todo-completion-notice-design-2026-10-29.md) | **2026-11-25 に廃止**（TODO と通知 API・画面は [担当への依頼](.archived/toolchain-assignment-as-research-2026-11-25.md) で置き換えた。以下は当時の記録）。合意済み（2026-10-29）・実装済み・fixture検証済み（実機器の受入と、担当外の既存違反・並行作業による verify の停止は未解消）。TODOの完了を読み上げず、完了の取引で `archived` にして Web の通知センターに未読の通知（バナー・未読数・短い通知音・作った物を開く）を出す。会話エージェントは完了を拾わない（agency に `done` を渡さず報告枠を廃止、主会話の Host notice に結果を載せない、State は「通知済み」の一行だけ）。サブエージェントの質問は従来どおり会話で尋ねる。音声再生完了によるアーカイブ確定（replay の played を含む）を削除。TODO画面の進行中の行に「アーカイブ」ボタン（実行中は確認して止めてからアーカイブ） |
| [todo-report-and-archive-work-record-2026-10-27.md](.archived/todo-report-and-archive-work-record-2026-10-27.md) | 旧TODOの報告・履歴の記録。後続通知設計と依頼項目設計で置換。 |
| [todo-spoken-report-delivery-design-2026-10-27.md](.archived/todo-spoken-report-delivery-design-2026-10-27.md) | 旧TODO読み上げ・配信確定案。2026-10-29に廃止、旧経路は削除済み。 |
| [route-context-design-2026-10-29.md](.archived/route-context-design-2026-10-29.md) | local ハーネスの作り直しの計画（2026-10-30）に置き換えた（§2.1 の `## Intent` も消した）。案・合意待ち（2026-10-29 利用者指示）。Ruri の意図判定で、その回の文脈を「会話」「ツール」「今の形」から選ぶ（local・利用者の発言の回だけ）。会話の文脈には担当とツールのことを一切入れず、ツール定義も送らない（固定部分 約2,300 token）。ツールの文脈はサブエージェントのようにツール利用に絞り、会話の履歴・`## Memory`・記憶のツールを入れない（直前の返事を1行だけ State に。固定部分 約3,000 token）。`followup`・閾値未満・判定なしは今の形。記憶の操作は担当にする（ローカル文脈の予算の設計書 §4.1）。LFM が書かない予告はホストが補い（D8）、返事なしの回はホストが一言話す（B） |
| [single-harness-plan-2026-10-31.md](.archived/single-harness-plan-2026-10-31.md) | 合意済み（2026-10-31 利用者回答「はいその方針で構いません。coderを使って分担してください。また、レビューも行って改善も行ってください」）。会話のモデルが LARM でもクラウドでも routed の回（Ruri の判定・会話の回・選ぶ呼出し）にする。cloud のハーネス・道具を自分で呼ぶループ・`full` の system・agency の `respond`・評価の cloud 用の組み立てを消し、cloud 前提の試験（約30ファイル・約320件）を選ぶ呼出しの台本に書き直す。段階 U1〜U4 |
| [pipeline-p0-3-integration-2026-11-05.md](.archived/pipeline-p0-3-integration-2026-11-05.md) | 現行。検証済み配布物を取り込み、依頼ごとのrequest/steps/outputと既存親子実行へ接続。旧制作・公開・入力展開・extractの経路は撤去。固定試験・残る実環境確認は本文参照 |
| [pursuit-productive-integration-2026-11-10.md](.archived/pursuit-productive-integration-2026-11-10.md) | Pursuit productive接続。domain・利用側固定試験と実会話・Markdown保存を確認。 |
| [pursuit-web-research-integration-2026-11-06.md](.archived/pursuit-web-research-integration-2026-11-06.md) | Pursuit Web調査統合。実Web・APIと通常会話の追加受入を記録。 |
| [品質ガードレール適正化・軽量化・運用持続可能性 改善計画書](.archived/quality-guardrails-and-sustainability-plan-2026-11-22.md) | 第3稿・利用者合意済み・合意範囲すべて実装・fixture 検証済み（§8）。`G1`〜`G6`・`R1`〜`R3`・`S1`/`S1x`/`S2`（全超過 0＋`size-budget.json` 引き下げ更新）・`M3` 再計測・`O2`（`verify:prune --apply` 185.9 MB 回収）・`P1`（19 本撤去・`derivedFrom` 1 本保持）・`P2`・`B0`〜`B3`（`initialGzip` 299,799 B・EUM010 完了）を完了。残りは個別設計書へ分離した 6 項目のみ |
| [memory-world-default-set-proposal-2026-11-07.md](.archived/memory-world-default-set-proposal-2026-11-07.md) | MemoryとWorldの利用状態の整理。対象domainの固定検証・承認済みの稼働API反映を確認。 |
| [music-autoplay-work-record-2026-10-31.md](.archived/music-autoplay-work-record-2026-10-31.md) | 楽曲の自動再生。部分・結合・domain・ブラウザーfixtureを検証。稼働画面は未確認。 |
| [music-prompt-retention-work-record-2026-10-27.md](.archived/music-prompt-retention-work-record-2026-10-27.md) | 楽曲生成promptの保持・リセット。部分・結合・固定ブラウザーを検証。実生成は未実施。 |
| [notification-history-archive-2026-10-30.md](.archived/notification-history-archive-2026-10-30.md) | 通知履歴クリア。API・UI実装と部分・結合試験。ブラウザーE2Eは未実施。 |
| [notification-sounds-2026-10-31.md](.archived/notification-sounds-2026-10-31.md) | 通知SEと完了音声の設定。固定検証と利用者の聴取確認を記録。実画面への反映は未確認。 |
| [Markdown文書の削除](.archived/markdown-document-delete-design-2026-11-07.md) | 後続の利用者提示仕様により、上記ライブラリ拡張へ統合。単件削除案の事前調査を保持。[調査記録](verification/markdown-document-delete-2026-11-07/README.md) |
| [memory-cli-mcp-package-adoption-2026-11-07.md](.archived/memory-cli-mcp-package-adoption-2026-11-07.md) | Memory配布物とCLI/MCPの接続。検証記録の標準domain・結合はpass。稼働済みプロセスへの反映は別。 |
| [memory-integration-2026-11-05.md](.archived/memory-integration-2026-11-05.md) | Memory本流統合。対象7領域と実会話で保存・取得・訂正・忘却・再起動後の状態を確認。 |
| [larm-provider-readiness-design-2026-10-25.md](.archived/larm-provider-readiness-design-2026-10-25.md) | Provider別準備・部分claim。domain・実接続・稼働APIで検証。音声実機3往復は別。 |
| [Live音声の実装前レビュー](.archived/live-voice-design-review-2026-10-31.md) | 実装前の指摘・必要な契約・受入条件の記録。[現行設計](.archived/live-voice-design-2026-10-31.md)では製品実装・固定検証済み、本人の機器での3往復は未完了。 |
| [maintenance-refactoring-2026-11-06.md](.archived/maintenance-refactoring-2026-11-06.md) | 保守リファクタリング。対象domainと描画比較・差分レビューを記録。本人機器・Provider受入は範囲外。 |
| [image-model-selection-work-record-2026-10-31.md](.archived/image-model-selection-work-record-2026-10-31.md) | 画像生成画面のモデル選択とプロンプト保持。domain・実画面・実生成を確認。外部未配備モデルの生成は対象外。 |
| [inspect-source-codex-sdk-design-2026-11-15.md](.archived/inspect-source-codex-sdk-design-2026-11-15.md) | Codex SDKによるソース調査。固定・実SDK・ブラウザー検証済み。実機音声は未実施。 |
| [larm-agent-capacity-design-2026-11-01.md](.archived/larm-agent-capacity-design-2026-11-01.md) | 会話・エージェント別の接続管理。対象domainと実LARM初回を記録し、追加の503・稼働反映未確認を区別。 |
| [conversation-text-stream-design-2026-11-15.md](.archived/conversation-text-stream-design-2026-11-15.md) | 会話本文の生成中表示。固定・ブラウザー・公開API liveを記録。音声実機受入は対象外。 |
| [docling-artifact-on-demand-2026-10-27.md](.archived/docling-artifact-on-demand-2026-10-27.md) | Docling画面のオンデマンド準備。固定・domain・ブラウザーfixtureを検証。実接続は未実施。 |
| [dots-messaging-design-and-plan-2026-10-25.md](.archived/dots-messaging-design-and-plan-2026-10-25.md) | 合意済み。P0〜P4の機能実装と固定試験・画面試験を実施。既存OAuth・Eventsでメッセージ送信と返答・連携後の要約を受け取る。P5 の実dots受入は試験用の認証で3往復と追加1往復を確認（2026-10-25、§15・[記録](verification/dots-messaging-2026-10-25/live-acceptance.md)）。全体gateは保留 |
| [dots-no-relay-cleanup-2026-10-25.md](.archived/dots-no-relay-cleanup-2026-10-25.md) | 独自relay・未実装同期の撤去。部分・結合・画面と稼働API反映を記録。実dotsは本作業では送信せず。 |
| [conversation-delegation-continuity-2026-11-22.md](.archived/conversation-delegation-continuity-2026-11-22.md) | 担当候補・訂正・承認の引継ぎ。固定と実モデル通しを検証。実端末起動・稼働反映は対象外。 |
| [conversation-self-diagnostics-design-2026-11-12.md](.archived/conversation-self-diagnostics-design-2026-11-12.md) | 予約の診断と承認後の端末依頼。固定・実会話モデル・隔離Claude Codeで検証。稼働反映は対象外。 |
| [collaboration-task-availability-design-2026-11-12.md](.archived/collaboration-task-availability-design-2026-11-12.md) | 汎用Collaborationの旧設計。2026-11-21に公開終了・旧セッション移行し、固定試験と稼働APIを確認。 |
| [compute-toolchain-design-2026-10-20.md](.archived/compute-toolchain-design-2026-10-20.md) | 案・合意待ち（§12 Q1〜Q9）。即時計算 `calculate`（mathjs、instant）と、LARM 計算サービス（capability `compute.python.execute`、SciPy・scikit-learn・PyTorch 等）でジョブ実行する計算担当 `compute_python`（command）の2段。LARM 側 API は依頼仕様の案（§4）で未構築 |
| [chat-scroll-optimization-2026-11-15.md](.archived/chat-scroll-optimization-2026-11-15.md) | チャット表示とスクロールの改善。部分・Web結合・消音ブラウザーを検証。共通検証の既存違反を別記。 |
| [browser-history-replay-design-2026-10-27.md](.archived/browser-history-replay-design-2026-10-27.md) | 合意済み・実装済み・固定試験済み（実際の Brave でのリプレイは未実施）。履歴の詳細モーダルの「リプレイ」で、保存済みのPlaywrightコードを実際のBraveの新しいタブで実行する（LLMを介さない）。host がコードを字句で検査してから Playwright MCP の `browser_run_code_unsafe` で実行し、変数は入力欄の値を埋める。LLMには出さない（安全境界 §4.4 の例外）。実行は `browser_replays` に記録し、履歴の回数を更新する |
| [browser-run-history-design-2026-10-27.md](.archived/browser-run-history-design-2026-10-27.md) | 合意済み・実装済み・固定試験済み（実Brave・実LLMの受入は未実施）。完了したブラウザ作業を手順・操作・MCPが返すPlaywrightコード付きで履歴に保存する。依頼や趣向で変わる値（検索語など）は変数として保存し値は残さない。ブラウザ担当はREFERENCEの目録（最大12件）から合う履歴を読み出して優先して使い（Scriptに `historyId` と今回の変数の値を宣言）、許可が要る操作を含まない履歴の変数は同じサイト・同じ用途なら確認なしで入力する。ブラウザ画面に「履歴」タブ（一覧・詳細モーダルでPlaywrightソースの表示・コピー・削除）。ツールチェーン登録によるリプレイは後続 |
| [browser-interact-integration-2026-11-05.md](.archived/browser-interact-integration-2026-11-05.md) | 検証用入口へのbrowser interact導入。固定・対象domainと隔離Chrome・HTTPで受入。通常会話への有効化は対象外。 |
| [共同作業サブエージェントの本流導入](.archived/collaboration-integration-2026-11-05.md) | 対象10領域と実会話・画面を検証。[検証記録](verification/collaboration-integration-2026-11-06/summary.json)。後続の[接続案](.archived/collaboration-followup-design-2026-11-05.md)は別に追跡。 |
| [agency-autonomy-integration-2026-11-02.md](.archived/agency-autonomy-integration-2026-11-02.md) | 実装・tarball再配置・固定モデル結合検証済み。自律調査、結果回収、通常会話への状態提示、保存復元と忘却。最新版で自律調査2件の完了・会話利用・停止指示の反映まで実モデルで確認。発話頻度や長期品質は未測定 |
| [agency-host-system-context-integration-2026-10-31.md](.archived/agency-host-system-context-integration-2026-10-31.md) | Agencyへの指示・接続を実装。個別96件と型を検証し、対象外の広域試験失敗を記録。実モデルは未実施。 |
| [agency-interest-growth-integration-2026-11-01.md](.archived/agency-interest-growth-integration-2026-11-01.md) | 関心・問いと既存ホストの接続。固定・domain検証と実接続を記録。行動品質の比較と実機器は未実施。 |
| [app-managed-sqlite-design-2026-11-09.md](.archived/app-managed-sqlite-design-2026-11-09.md) | アプリ専用SQLiteの管理・削除。固定・ブラウザー・実モデルと実画面の保存／削除を記録。 |
| [audio-routing-work-record-2026-10-20.md](.archived/audio-routing-work-record-2026-10-20.md) | 音楽・効果音の3用途と再生・保存。対象domain、ブラウザー、実LARMを検証。実聴取等は未確認。 |
| [avatar-audio-control-2026-11-03.md](.archived/avatar-audio-control-2026-11-03.md) | Live2Dと音声入力の連動。部分・結合・domain・消音ブラウザー検証を記録。実Provider・実機器は未実施。 |
| [avatar-motion-adjustment-2026-11-07.md](.archived/avatar-motion-adjustment-2026-11-07.md) | Live2Dの動き・足元調整。部分・結合と実モデル描画比較を記録。稼働中画面への反映は未実施。 |
| [avatar-view-adjustment-2026-11-07.md](.archived/avatar-view-adjustment-2026-11-07.md) | Live2Dの表示調整と背景色。固定・domain・消音ブラウザー検証を記録。 |
| [larm-connection-retention-design-2026-10-18.md](.archived/larm-connection-retention-design-2026-10-18.md) | 画面表示中の既存Profile利用依頼POSTを実装。backend403件・Web48件成功。同じConnectionを実接続で6分保持・停止後300秒で解放。利用者の再起動後に稼働反映と実画面の接続済みを確認（§12）。認証・自動解放設定は変更なし |
| [artifact-form-direct-toolchain-design-2026-10-23.md](.archived/artifact-form-direct-toolchain-design-2026-10-23.md) | 合意済み・実装・固定試験済み（§8）。ブラウザE2E・live・実機器は未実施。画像・楽曲の画面フォームからの送信に担当IDを付け、メインエージェントの担当選択を通さず、その担当の専門エージェントへ依頼文を直接渡す。画像の画面で曲が作られた障害（run `5b08cd43`）の対策 |
| [サーバー先行起動の設計](.archived/server-listen-first-startup-design-2026-11-07.md) | 2026-11-07、合意済み（利用者回答「はい。」）・L1〜L3 実装済み・fixture 検証済み（bun 529件・vitest 92件、型0件）。実機の再起動確認は未実施。HTTP を最初に listen し、復旧・開始の間は「起動中」（token 付き status は 200 `phase:"starting"`、他は 503 `server_starting`）だけを返す。準備完了で `server.reload` により本来のアプリへ差し替える。復旧・開始の順序と fail-closed は不変。Web は ready まで起動中の表示、CLI は 503 を受けたら最大60秒待って同じ要求を送り直す |
| [cli-chat-mode-design-2026-10-31.md](.archived/cli-chat-mode-design-2026-10-31.md) | CLI対話モード。固定・結合試験とCLI実接続2往復を記録。実ブラウザ・実LLM制作は未実施。 |
| [pursuit-eumenes-live-routing-2026-11-06.md](.archived/pursuit-eumenes-live-routing-2026-11-06.md) | 調査担当の振り分けと報告表示。個別試験・実会話・消音ブラウザーで確認。 |
| [research-note-levels-and-okf-design-2026-11-15.md](.archived/research-note-levels-and-okf-design-2026-11-15.md) | 調査メモの段階と全文保存。固定・実モデル・ブラウザー検証を記録。全体試験の阻害は別途記録。 |
| [01-tasks-and-queue.md](.archived/01-tasks-and-queue.md) | 委任タスクの永続台帳。実装とfixture、レビュー再試験を本文に記録。会話配送・モーダル・実CLIは後続計画 |
| [ocr-larm-connectivity-request-2026-10-17.md](.archived/ocr-larm-connectivity-request-2026-10-17.md) | OCRの正式入口の依頼。Macからの設定保存と画像・動画・取消の受入は [検証記録](verification/ocr-mac-gateway-2026-10-17/README.md) |
| [request-url-boundary-design-2026-10-17.md](.archived/request-url-boundary-design-2026-10-17.md) | 依頼文のURLは「、」「。」で区切る（U2）。`request-urls.test.ts` で確認。助詞直結（U1）は対応しない |
| [toolchain-specialist-dialogue-implementation-plan-2026-10-17.md](.archived/toolchain-specialist-dialogue-implementation-plan-2026-10-17.md) | 専門担当への共通切替とUI自由制作の対話編集。実装と固定試験を§15に記録。ブラウザE2E・実モデル・実機器は未実施 |
| [toolchain-specialist-dialogue-p0-contract-2026-10-17.md](.archived/toolchain-specialist-dialogue-p0-contract-2026-10-17.md) | 上記の型契約。コードで固定済み。実モデルの容量測定は未実施 |
| [kanban-planning-ui-2026-10-17.md](.archived/kanban-planning-ui-2026-10-17.md) | 未着手＋Planning、担当ロゴ、横並び。domain試験と静的描画を記録。稼働中画面のE2Eはサーバー未許可のため未実施 |
| [notification-banner-collapse-2026-10-17.md](.archived/notification-banner-collapse-2026-10-17.md) | 通知カードは8秒でバーへ収納。部品試験が期限・バッジ・既読副作用なしを固定している。ブラウザE2Eは未実施 |
| [image-larm-connection-2026-10-17.md](.archived/image-larm-connection-2026-10-17.md) | 画像生成は接続応答の pending／probing／ready から開始。Providerのready待ちはProvider経路だけ。固定試験と実モデルの通しを記録 |
| [improvement-plan-2026-10-09.md](.archived/improvement-plan-2026-10-09.md) | 前回の改善実装計画。全 WP 完了、`verify:all` 成功を実施記録に記載 |
| [settings-screen-implementation-plan.md](.archived/settings-screen-implementation-plan.md) | 設定画面とクラウド自動フォールバック。実装・統合検証済み。実クラウドと実機器の受入は [検証記録](verification/settings/README.md) のとおり未実施 |
| [project-evaluation-2026-10-09.md](.archived/project-evaluation-2026-10-09.md) | プロジェクト評価(2026-10-09) |
| [toolchain-web-research-implementation-plan-2026-10-09.md](.archived/toolchain-web-research-implementation-plan-2026-10-09.md) | 会話からの調査 toolchain の実装計画 |
| [queue-scheduler-implementation-plan.md](.archived/queue-scheduler-implementation-plan.md) | queue・scheduler の実装計画 |
| [queue-scheduler-progress.md](.archived/queue-scheduler-progress.md) | 同進捗 |
| [continuity-bookmarks-preimplementation-plan.md](.archived/continuity-bookmarks-preimplementation-plan.md) | continuity ブックマークの実装前計画 |
| [excalidraw-artifact-2026-10-14.md](.archived/excalidraw-artifact-2026-10-14.md) | Excalidraw の iframe 編集。実装・`verify --domain excalidraw --domain artifact` 通過・正式接続の live 記録（[artifact-2026-10-14.json](verification/excalidraw-live/artifact-2026-10-14.json)）あり |
| [larm-multimodal-contract-inquiry-prompt-2026-10-13.md](.archived/larm-multimodal-contract-inquiry-prompt-2026-10-13.md) | LARM 画像入力契約の問い合わせ Prompt。回答を受けた契約（MIME・入力予算）を `larm/contracts/chat-input.ts` に実装済み |
| [ruri-sentence-language-tts-implementation-plan-2026-10-12.md](.archived/ruri-sentence-language-tts-implementation-plan-2026-10-12.md) | 廃案（2026-10-16）。Ruriの文章全体ja/en二分類は [正規表現判定](.archived/regex-speech-language-routing-plan-2026-10-16.md) に置換。接続記録は検証記録に残す |
| [openui-artifact-free-creation-implementation-plan-2026-10-14.md](.archived/openui-artifact-free-creation-implementation-plan-2026-10-14.md) | 旧UI自由制作の実装・検証記録。一回生成方式は2026-10-17に廃案とし、[専門担当との対話編集計画](.archived/toolchain-specialist-dialogue-implementation-plan-2026-10-17.md)で置換済み（旧コードは削除） |
| [music-playback-work-record-2026-10-11.md](.archived/music-playback-work-record-2026-10-11.md) | 保存曲の検索・再生。実装・固定試験・live・`verify:all` を記録し、残作業なし。実スピーカーの聴取は対象外 |
| [music-toolchain-work-record-2026-10-11.md](.archived/music-toolchain-work-record-2026-10-11.md) | 楽曲生成 toolchain。作業単位10で Opus・実生成・全体回帰まで記録。再生分離は playback 記録 |
| [music-generation-ui-work-record-2026-10-11.md](.archived/music-generation-ui-work-record-2026-10-11.md) | 生成UI。個別検証完了。全体gateは担当外のログ試験 |
| [music-desktop-work-record-2026-10-11.md](.archived/music-desktop-work-record-2026-10-11.md) | デスクトップ配置。部品・結合・保存音声の画面確認まで記録 |
| [singleton-music-artifact-work-record-2026-10-12.md](.archived/singleton-music-artifact-work-record-2026-10-12.md) | 生成と playlist の固定2画面。個別検証完了。全体gateは担当外の書式 |
| [chat-image-attachments-implementation-plan-2026-10-13.md](.archived/chat-image-attachments-implementation-plan-2026-10-13.md) | チャット画像添付。実装と部分・ブラウザ・実LARMを記録 |
| [chat-image-attachments-work-record-2026-10-13.md](.archived/chat-image-attachments-work-record-2026-10-13.md) | 上記の実装記録 |
| [image-toolchain-work-record-2026-10-13.md](.archived/image-toolchain-work-record-2026-10-13.md) | 画像生成 toolchain。固定試験・実LARM・UI受入を記録 |
| [image-ui-design-implementation-2026-10-13.md](.archived/image-ui-design-implementation-2026-10-13.md) | 承認デザインの画像UI。部分・結合・ブラウザ・保存画像表示を記録 |
| [image-embedded-implementation-2026-10-13.md](.archived/image-embedded-implementation-2026-10-13.md) | アーティファクト枠内表示。画面確認まで記録 |
| [image-delete-implementation-2026-10-13.md](.archived/image-delete-implementation-2026-10-13.md) | 画像削除。固定試験とブラウザ確認を記録 |
| [ocr-artifact-design-2026-10-14.md](.archived/ocr-artifact-design-2026-10-14.md) | OCR画面。実装と固定試験を記録。実gatewayと物理カメラは検証記録で未検証 |
| [ocr-llm-correction-design-2026-10-14.md](.archived/ocr-llm-correction-design-2026-10-14.md) | OCR補正案。実装と固定試験を記録。実LARMの品質受入は未実施 |
| [object-recognition-work-record-2026-10-13.md](.archived/object-recognition-work-record-2026-10-13.md) | 物体認識。固定試験と正式gatewayの実接続を記録。実カメラは未実施 |
| [excalidraw-work-record-2026-10-13.md](.archived/excalidraw-work-record-2026-10-13.md) | Excalidraw作業記録。実接続・MacBook・実LLMの受入を記録 |
| [timer-artifact-implementation-plan-2026-10-09.md](.archived/timer-artifact-implementation-plan-2026-10-09.md) | 会話タイマーの着手前手順。製品実装は後続の timer / clock 記録が正本 |
| [timer-ui-redesign-2026-10-12.md](.archived/timer-ui-redesign-2026-10-12.md) | 時計UI。個別検証完了。全体gateは担当外の size 制限 |
| [timer-launcher-work-record-2026-10-12.md](.archived/timer-launcher-work-record-2026-10-12.md) | タイマー入口の常設。個別検証と全体gateを記録 |
| [clock-workspace-compact-2026-10-13.md](.archived/clock-workspace-compact-2026-10-13.md) | コンパクト配置・ストップウォッチ・一時停止。個別検証を記録 |
| [settings-voice-input-implementation-2026-10-13.md](.archived/settings-voice-input-implementation-2026-10-13.md) | 音声と入力の設定移行。部分・結合・ブラウザ確認を記録 |
| [google-account-settings-2026-10-14.md](.archived/google-account-settings-2026-10-14.md) | Google接続・解除。固定試験とブラウザ確認を記録。実同意画面は未実施 |
| [light-spirit-skeletal-animation-plan-2026-10-14.md](.archived/light-spirit-skeletal-animation-plan-2026-10-14.md) | 光のアバターの骨格アニメーション。実装と fixture 検証を記録。実機GPUの目視は未実施 |
| [memory-steward-implementation-plan-2026-10-14.md](.archived/memory-steward-implementation-plan-2026-10-14.md) | 記憶担当。実装、fixture、live の主要シナリオを記録。製品DBを戻す復元など一部 live は fixture のみ |
| [memory-package-adoption-2026-10-16.md](.archived/memory-package-adoption-2026-10-16.md) | Memoryパッケージの Seed 接続。実装、固定試験、本体への28件登録を記録 |
| [memory-activation-implementation-plan-2026-10-13.md](.archived/memory-activation-implementation-plan-2026-10-13.md) | 記憶担当計画が置換。着手前の「未実装」は archive 注記のとおり |
| [world-reference-integration-2026-10-16.md](.archived/world-reference-integration-2026-10-16.md) | 収集資料台帳。隔離検証と本体 Seed 984件の投入を記録。通常起動を止めていた Web ツール版競合は別作業 |
| [research-route-learning-implementation-plan-2026-10-09.md](.archived/research-route-learning-implementation-plan-2026-10-09.md) | 廃止（2026-10-12）。`research-routes` を削除し toolchain-history へ置換 |
| [research-route-learning-implementation-tasks-2026-10-09.md](.archived/research-route-learning-implementation-tasks-2026-10-09.md) | 上記のチェックリスト。経路削除につき廃止 |
| [web-search-target-2026-10-11.md](.archived/web-search-target-2026-10-11.md) | 旧目標（quick@2 / search@1）。公開中は guided の recipe@4 / search@4 |
| [web-search-repair-implementation-plan-2026-10-11.md](.archived/web-search-repair-implementation-plan-2026-10-11.md) | 旧契約の A〜D。コードは入り、単発 live は失敗。経路は guided へ置換 |
| [toolchain-set-routing-design-2026-10-12.md](.archived/toolchain-set-routing-design-2026-10-12.md) | 定形セット P0〜P4 は実装済み。その後 guided へ進んだ |
| [conversation-and-research-simplification-plan-2026-10-10.md](.archived/conversation-and-research-simplification-plan-2026-10-10.md) | 調査の親子関係と Luna 接続は実装済み。live を含む P5 は未完了 |
| [research-and-history-tools-implementation-plan-2026-10-10.md](.archived/research-and-history-tools-implementation-plan-2026-10-10.md) | P0〜P5 と全体検証は通過。実モデル再受入は記録上未完了 |
| [world-steward-implementation-plan-2026-10-14.md](.archived/world-steward-implementation-plan-2026-10-14.md) | World と steward の接続。fixture 通過。live は一部 |
| [world-research-subagent-2026-10-15.md](.archived/world-research-subagent-2026-10-15.md) | World 照会を調査担当へ移した設計。fixture 通過。live は修正後に2問合格 |
| [regex-speech-language-routing-plan-2026-10-16.md](.archived/regex-speech-language-routing-plan-2026-10-16.md) | 日英区間の振り分けは[2026-12-15 に廃止](single-tts-2026-12-15.md) |
| [settings-openui-redesign-2026-10-12.md](.archived/settings-openui-redesign-2026-10-12.md) | 設定入口の全体設計。旧 `SettingsPage` は削除済み |
| [settings-openui-definition-storage-2026-10-12.md](.archived/settings-openui-definition-storage-2026-10-12.md) | 設定項目の保存先設計。データドリブン設定が後続の実装 |
| [settings-data-driven-design-2026-10-14.md](.archived/settings-data-driven-design-2026-10-14.md) | P1〜P4 の実装記録あり。実 LARM の接続確認は未実施 |
| [timer-data-driven-ui-acceptance-design-2026-10-13.md](.archived/timer-data-driven-ui-acceptance-design-2026-10-13.md) | タイマーのデータドリブン設計。実装は契約書側 |
| [timer-data-driven-implementation-contracts-2026-10-13.md](.archived/timer-data-driven-implementation-contracts-2026-10-13.md) | 固定契約は実装済み。自然言語 pilot は 12 run 中 success 0（旧 UI も 0/3） |
| [openui-artifact-foundation-plan-2026-10-09.md](.archived/openui-artifact-foundation-plan-2026-10-09.md) | P0/P1 ショーケース。P2 以降は後続アーティファクトで製品に入った |
| [provider-playground-design-2026-10-09.md](.archived/provider-playground-design-2026-10-09.md) | サービス試用の設計。実装と `verify:all` は検証記録 |
| [provider-playground-image-prompt-2026-10-09.txt](.archived/provider-playground-image-prompt-2026-10-09.txt) | 設計画像の生成プロンプト |
| [claude-agent-sdk-session-plan-2026-10-15.md](.archived/claude-agent-sdk-session-plan-2026-10-15.md) | セッション継続と課金経路。コードに接続済み。live のキャッシュ受入は文書に無い |
| [llm-native-implementation-plan-2026-10-10.md](.archived/llm-native-implementation-plan-2026-10-10.md) | S1〜S7 は実装。通し試験は記録済み。live は未合格 |
| [llm-native-remaining-domains-implementation-plan-2026-10-10.md](.archived/llm-native-remaining-domains-implementation-plan-2026-10-10.md) | Goals と World の対象修正。fixture と `verify:all` は通過。live は未実施 |
| [dots-script-mvp-implementation-plan-2026-10-10.md](.archived/dots-script-mvp-implementation-plan-2026-10-10.md) | 単体スクリプトは実 dots で成功。OAuth と製品統合は別計画 |
| [dots-toolchain-agent-skill-implementation-plan-2026-10-10.md](.archived/dots-toolchain-agent-skill-implementation-plan-2026-10-10.md) | 製品側の実装と隔離試験は実施。実 dots の製品受入は未実施 |
| [laya-voicevox-avatar-plan.md](.archived/laya-voicevox-avatar-plan.md) | 接続した範囲の話し方とアバター同期は実装済み。拡張案は未実装 |
| [memory-system-incremental-adoption-concept.md](.archived/memory-system-incremental-adoption-concept.md) | 初期の接続構想。記憶担当と Seed 接続が後続 |
| [test-environment-migration-plan-2026-10-14.md](.archived/test-environment-migration-plan-2026-10-14.md) | 初回範囲 A・B・M は検証記録どおり。snapshot と affected は後続 |

## 検証記録・レビュー・資料

| 場所 | 内容 |
| --- | --- |
| [verification/](verification/) | 機能ごとの検証記録(fixture、live、実機器を分けて記録)と画面キャプチャ |
| [reviews/](reviews/) | コードレビューの記録 |
| [design/](design/) | 設計画像 |
