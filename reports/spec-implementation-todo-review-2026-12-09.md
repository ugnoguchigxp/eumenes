# Eumenes の実装 Todo 再評価

2026-12-09。コミット `f33fa447` を基点とする作業ツリーで、[今すぐやる](../spec/.archived/now.md#次に着手する) の35件と [起票済みの Blocker](../spec/.archived/README.md#起票済みの-blocker) の7件を評価した。要件と実装の差が具体的に確認できるものを実装 Todo とした。上流契約の公開・配備と本人機器の状態は、既存の受入記録時点の情報を使った。

## 判定の内訳

| 対象 | 判定 | 件数 |
| --- | --- | ---: |
| 今すぐやる | 実装が残る | 2 |
| 今すぐやる | 実装が残る・設計合意待ち | 1 |
| 今すぐやる | 検証・受入 | 18 |
| 今すぐやる | 再現・計測 | 6 |
| 今すぐやる | 対応済み・方式置換 | 3 |
| 今すぐやる | 保守・評価の採否確認 | 5 |
| GitHub Issues | 上流契約の確認後に実装 | 3 |
| GitHub Issues | 配備・実接続・実機受入 | 4 |

## 現行の実装に差がある3件

1. **推論結果の採用と取消を SQLite で確定する。** 通常のテキスト回答に採用根拠を保存する仕組みが入っている。音声入力や専門担当にも採用・取消の検査はあるが、ASR や専門担当の結果は既存のレシート検査を通り、同じ保存方式には移行していない。実装の残りは、ASR、専門担当、背景制御それぞれについて状態と採用条件を確定し、既存の Writer で扱える経路から移行すること。 [合意済みの範囲と残り](../spec/.archived/inference-adoption-sqlite-design-2026-12-04.md) · [通常テキストの対象条件](../api/domains/dialogue/service/answer-adoption.ts#L10) · [ASR の採用](../api/domains/voice-dialogue/service/input.ts#L134) · [専門担当の採用](../api/domains/dialogue/service/specialist-settle.ts#L200)
2. **利用者の発話に合わせ、実行中のクラウドの目標思考を止める。** 前景で推論が走っている間は新しい思考を始めず、LARM 側には前景に譲る中断がある。クラウドについては、待機時刻の監視と中断結果の処理はあるが、前景開始から実行中の思考を止める接続が残る。検証では中断後に古い判断を採用せず、一区切りを次の待機へ返す条件を確認する。 [合意と残りの条件](../spec/.archived/goal-idle-deliberation-redesign-2026-11-26.md#9-実装の対応2026-11-26) · [待機時刻の監視](../api/application/agency/registered-goals.ts#L91) · [LARM の前景への譲渡](../api/domains/larm/service/conversation-yield.ts) · [思考の中断処理](../api/application/agency/goal-thought-port.ts#L30)
3. **Forma CAD の下書きを表示中のセッションに結び付ける。** 作業の保存にはセッション ID があり、画面の読取りは共通 scope の最新作業を選ぶ。同じ利用者が複数のセッションを開くと、表示中のセッションとは別の下書きが選ばれ得る。表示と操作の対象を揃える方式は、共通基盤の第2稿の合意後に確定する。 [作業の保存](../api/domains/parametric3d/service/index.ts#L48) · [画面の読取り](../api/domains/parametric3d/service/index.ts#L192) · [最新作業の選択](../api/domains/parametric3d/repository/index.ts#L117) · [専用エージェントの共通基盤](../spec/.archived/dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md)

## 作業リスト35件の判定

| 作業リスト | 対象 | 判定 | 現行の根拠と残る作業 |
| --- | --- | --- | --- |
| [11行](../spec/.archived/now.md#L11) | 稼働中の依頼の条件変更 | 検証・受入 | `amend` は依頼の担当へ渡す経路がある。開始前の拒否と回答・取消は固定試験にあり、稼働中の条件変更が一度だけ届くケースを補う。[依頼の制御](../api/application/agency/always-on-assignments.ts) · [固定試験](../api/application/agency/always-on-assignments.test.ts) |
| [12行](../spec/.archived/now.md#L12) | 複数依頼と確認質問の返答 | 検証・受入 | 一発言から画像と音楽の二件を始めるケース、担当の質問に返答して完了するケースが合格。依存のある複数依頼の判断は、現行の担当で評価する。[依頼の結合試験](../api/application/agency/assignment-kinds.test.ts) |
| [13行](../spec/.archived/now.md#L13) | 完了・失敗の報告と成果物 | 検証・受入 | 元会話への一回の報告、画像・音楽の参照、失効した結果の不採用は固定試験にある。成果物の種類ごとの再読込みと実画面の受入が残る。[依頼の通し試験](../api/application/agency/assignment-lifecycle.test.ts) · [音楽と成果物](../api/application/media/music-e2e.test.ts) |
| [14行](../spec/.archived/now.md#L14) | SQLite による採用・取消の後続移行 | 実装が残る | 普通の文字会話で採用根拠を保存する方式は実装済み。ASR の採用と専門担当の応答は個別の照合を使う。保存型への移行は状態・取消条件を経路ごとに確定して進める。[採用設計](../spec/.archived/inference-adoption-sqlite-design-2026-12-04.md) · [ASR 採用](../api/domains/voice-dialogue/service/input.ts) · [専門担当の採用](../api/domains/dialogue/service/specialist-settle.ts) |
| [15行](../spec/.archived/now.md#L15) | Claude Code の端末イベントと温存復旧 | 検証・受入 | 停止・手動訂正・完了の台帳、会話への投影、温存復旧は Stage 0〜3 で実装済み。実端末での Stage 4 が残る。[実装・検証記録](../spec/.archived/claude-code-events-for-conversation-agent-design-2026-12-06.md#10-実装検証記録2026-12-06) |
| [16行](../spec/.archived/now.md#L16) | Codex SDK の仕事の復元 | 検証・受入 | 接続を切ってつなぎ直し、同じ実行とスレッドから一件の通知を採用する固定試験が合格。製品 API を入れ替える通し受入が残る。[ランナーの固定試験](../api/application/work/codex-task-runner.test.ts) · [実 API 復旧の計画](../spec/.archived/codex-sdk-task-artifact-plan-2026-10-14.md) |
| [17行](../spec/.archived/now.md#L17) | 失敗記録から CLI・Web・担当への引き継ぎ | 対応済み | 同じ run のエラーを CLI と Web で読む経路があり、Claude Code への診断引き継ぎは稼働確認の記録がある。現在の文書引き継ぎ試験も合格。[CLI](../docs/cli-chat.md#aiによる再現デバッグ) · [引き継ぎの実績](../spec/.archived/conversation-markdown-and-error-handoff-design-2026-11-28.md#9-実装と検証の記録) |
| [21行](../spec/.archived/now.md#L21) | Agenda と登録目標の枠・許可・再開 | 検証・受入 | 10枠、許可、質問への返答、再開の入口と固定試験がある。後続補修を含む既存目標の実ランナー受入を追う。[目標の枠](../api/application/agency/goal-agenda.test.ts) · [許可と再開](../api/application/agency/goal-work-confirmation.test.ts) |
| [22行](../spec/.archived/now.md#L22) | 前景開始時の目標思考の中断と Agenda の予約 | 実装が残る | 待機入りの判定とローカル推論の中断に対し、進行中のクラウド推論に前景開始を伝える経路が残る。Agenda の予約は、利用者からの依頼が設定変更後も続く固定試験があり、旧記録で消えた対象を絞って照合する。[目標の待機設計](../spec/.archived/goal-idle-deliberation-redesign-2026-11-26.md#9-実装の対応2026-11-26) · [依頼の継続試験](../api/application/agency/assignment-lifecycle.test.ts) |
| [23行](../spec/.archived/now.md#L23) | 撤回後の記憶・文書・目標 | 検証・受入 | 忘却後の参照失効と再起動後の再検索を固定試験で確認する経路がある。EUM017 の残りは、現行の利用者操作から派生物までを通す受入。[忘却の全体課題](../spec/project-issues-2026-11-06.md#一覧) · [調査メモの試験](../api/application/agency/note-search.test.ts) |
| [24行](../spec/.archived/now.md#L24) | 長期記憶・World の根拠と意味品質 | 検証・受入 | `read_world` は実装済みで、会話からの直接読取りの固定試験が合格。旧来の睡眠層は直接書込みへ変更済み。長期の意味品質は現行方式の評価に残す。[World の読取り試験](../api/domains/dialogue/test/read-tools.test.ts) · [記憶の現行構成](../docs/memory.md) |
| [25行](../spec/.archived/now.md#L25) | 埋込み索引の移行と検索 | 検証・受入 | 移行と隔離環境の検索には結果がある。以前の一括検証の失敗を今の作業版で照合する。[索引移行の検証記録](../spec/.archived/larm-embedding-index-migration-2026-11-21.md) |
| [26行](../spec/.archived/now.md#L26) | 自律性改善 P1 の観測 | 採否確認 | P0 の受入は完了。P1 は評価用の観測枝で、対象・指標・実環境入力の条件を決めてから着手する。製品の自律行動の変更は別の判断になる。[P1 の設計と条件](../spec/.archived/agency-shadow-p0-p1-implementation-request-2026-11-05.md) |
| [30行](../spec/.archived/now.md#L30) | 初回音声までの待ち | 再現・計測 | 診断と一部改善の記録がある。現版で受付・推論・取得・再生の各時刻を揃えてから、修正する区間を決める。[遅延の検証記録](../spec/.archived/tts-ack-latency-2026-11-15.md) |
| [31行](../spec/.archived/now.md#L31) | 完了音声の二重再生 | 再現・計測 | 旧記録で直したのは自動 TTS の対象漏れ。二重再生の発生元は未特定で、後続の再生権・旧句破棄を含めて現版で同じ症状を捕まえる。[重複調査](../spec/.archived/completion-audio-duplication-2026-10-31.md) · [先読みの検証](../spec/.archived/voice-response-chunk-notification-2026-11-29.md) |
| [32行](../spec/.archived/now.md#L32) | 先読み音声の破棄と失敗の説明 | 検証・受入 | 取消、音声世代の変更、再起動後の旧句破棄には固定試験がある。調査の失敗から実機の読み上げまでを受け入れる。[再生の固定試験](../tests/browser/voice-response-prefetch.spec.ts) · [調査失敗の受入](../spec/.archived/research-failure-reply-and-readahead-2026-10-17.md) |
| [33行](../spec/.archived/now.md#L33) | 通常応答の感情・アバター表情 | 検証・受入 | 通常の表情と口の動きは実装済み。既存の発話ケースの適用範囲を確認する。感情の種類拡張と Live 同期は別の条件を持つ。[表情の固定試験](../web/src/domains/avatar/test/face.test.ts) · [Live の設計条件](../spec/.archived/avatar-emotion-animation-2026-11-12.md) |
| [34行](../spec/.archived/now.md#L34) | 発話途中の無音と文字起こしの結合 | 採否確認 | 現行には認識区間を結合する処理がある。作業リストが参照する比較メモは作業ツリーから外れているため、比較を続ける条件を確認する。[現行の入力処理](../api/domains/voice-dialogue/service/input.ts) |
| [38行](../spec/.archived/now.md#L38) | ブラウザーでのタブの引き継ぎ | 検証・受入 | 固定のタブ参照で撮影・ページ操作へ渡す経路があり、固定試験も合格。Brave と実モデルの受入が残る。[現行の実装範囲](../docs/browser.md) · [固定試験](../api/application/browser/browser-toolchain.test.ts) |
| [39行](../spec/.archived/now.md#L39) | サービス内検索と出典の表示 | 検証・受入 | 現行の `web-service-search` bundle とブラウザー操作の接続がある。実サイトで採用した根拠と結果表示を照合する。[現行 bundle](../api/domains/capabilities/bundles/web-service-search.bundle.json) |
| [40行](../spec/.archived/now.md#L40) | 短い検索と長考調査の性能 | 再現・計測 | 公開情報調査は現在 `web.note` で行う。過去の経路の時間を現版へ流用せず、現在の出典・所要・費用の基準を揃える。[外部情報検索の現行経路](../docs/web-research.md) · [性能予算](../docs/performance.md) |
| [41行](../spec/.archived/now.md#L41) | 旧 Web 取得・キャッシュと担当選択 | 方式置換 | 従来の取得・キャッシュの段階は現行の公開情報調査の経路に合わせる。今の重複取得や選択の評価は、調査の性能・品質の項目にまとめる。[旧計画](../spec/.archived/web-research-cache-implementation-plan-2026-10-09.md) · [現行の調査](../docs/web-research.md) |
| [42行](../spec/.archived/now.md#L42) | Skill レビューとローカルレビューの期限 | 再現・計測 | Skill 側には出力方式の後続修正があり、ローカルレビューは Q1〜Q4 が固定検証済み。現在使うレビュー入口で残る遅延を測る。旧 Web アプリ開発の受入は廃止済みの経路を含む。[Skill レビュー](../spec/.archived/skill-based-review-design-2026-11-14.md) · [ローカルレビュー](../spec/.archived/local-review-intake-plan-2026-10-30.md) · [旧制作経路の廃止](../spec/.archived/app-development-retirement-2026-12-05.md) |
| [46行](../spec/.archived/now.md#L46) | 調査メモを共同編集に引き継ぐ | 対応済み | 参照本文の取得、共同編集の版更新、保存後の読み戻しに検証記録がある。旧版の登録衝突も修正後に実接続で確認した。現在の固定試験も合格。[実装と検証](../spec/.archived/conversation-markdown-and-error-handoff-design-2026-11-28.md#9-実装と検証の記録) · [固定試験](../api/application/markdown/conversation-markdown-handoff.test.ts) |
| [47行](../spec/.archived/now.md#L47) | 成果物の検索・読取り・再表示 | 検証・受入 | 参照の登録・解決は実装済み。作品の種類ごとの実会話での再表示や音声操作は P7 の受入に残る。[資源の現行契約](../docs/resources.md) · [リソース URI](../spec/.archived/resource-uri-implementation-plan-2026-10-25.md) |
| [48行](../spec/.archived/now.md#L48) | 画像添付を推論へ渡す経路 | 検証・受入 | 保存したクラウド経路で実際の添付バイトが受付・推論・採用まで渡る固定試験が合格。能力を公開しない接続を追加するには、その接続の対応条件を確認する。[画像の固定試験](../api/application/toolchain/chat-cloud-images.test.ts) |
| [49行](../spec/.archived/now.md#L49) | OCR 補正の文字・数値・範囲の保持 | 再現・計測 | 範囲、文書の版、採用と取消の固定検査がある。旧実モデルでの品質差は、現在の出力契約と同じ題材で再評価する。[補正の固定試験](../api/domains/ocr/test/correction.test.ts) · [EUM023](../spec/project-issues-2026-11-06.md#一覧) |
| [50行](../spec/.archived/now.md#L50) | 3D 生成の GLB・再照会・取消 | 検証・受入 | GLB の資源参照、同じ依頼の再照会、取消後の結果破棄に固定試験がある。実 LARM で生成から取得までの受入を追う。[再照会と取消](../api/domains/model3d/test/model3d.test.ts) · [成果物の固定試験](../api/domains/model3d/test/resource-adapter.test.ts) |
| [51行](../spec/.archived/now.md#L51) | Forma CAD の下書きをセッションに対応付ける | 実装が残る・設計合意待ち | 作業の保存にはセッション ID があるが、画面は共通の scope の最新作業を読む。複数セッションを対象にする表示方式は後続設計の合意を待つ。[画面の状態取得](../api/domains/parametric3d/service/index.ts#L192) · [後続設計](../spec/.archived/dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md) |
| [55行](../spec/.archived/now.md#L55) | 長い会話・時間を空けた再開・忘却 | 検証・受入 | 12月の広い履歴へ移行し、既知・未知の容量、訂正・忘却の試験が合格。大容量付近の実推論と実時間を空けた会話を現行方式で確認する。[後続の実装記録](../spec/.archived/wide-conversation-context-design-2026-12-04.md) · [圧縮の固定試験](../api/domains/dialogue/test/compaction-lifecycle.test.ts) |
| [56行](../spec/.archived/now.md#L56) | 会話の所要時間と入力量 | 再現・計測 | ログと計測手順がある。同条件で現在の応答と入力量を測ってから、改修対象を選ぶ。[性能予算と計測](../docs/performance.md) |
| [57行](../spec/.archived/now.md#L57) | LARM 接続の再利用・キャッシュ・音声 | 検証・受入 | 接続の再利用、期限、取消の対応に固定検証がある。主会話中の別処理制限は別途決める案で、現行配置で残るのは実接続の再確認。[接続キャッシュ](../spec/.archived/larm-connection-cache-design-2026-10-25.md) · [メイン接続再利用](../spec/.archived/larm-main-reuse-fix-2026-11-01.md) |
| [58行](../spec/.archived/now.md#L58) | 全 domain の検証 | 保守 | 対象 domain の成功と全体検証を分けて追う。対象を固定し、対象範囲外の警告と今回の要件を切り分ける。[検証手順](../docs/verification.md) |
| [59行](../spec/.archived/now.md#L59) | 依存の採用版と更新判断 | 保守 | 利用中の依存・版・到達経路を揃える調査。更新する版を決めた時点で保守の変更になる。[EUM026](../spec/project-issues-2026-11-06.md#一覧) |
| [60行](../spec/.archived/now.md#L60) | README と仕様索引の古い状態 | 保守 | 後続実装と根拠を記録し直す文書変更。廃止・置換済みの機能を再実装する根拠にはしない。[EUM028・031](../spec/project-issues-2026-11-06.md#一覧) |

## GitHub Issues 7件の判定

| Issue | 判定 | 根拠と残る作業 |
| --- | --- | --- |
| [#3 本人機器での音声受入](https://github.com/ugnoguchigxp/eumenes/issues/3) | 実機受入 | 音声会話と割込みの仕組み、固定検証がある。本人の機器での3往復と割込みを確認する。[音声受入記録](../docs/acceptance.md) |
| [#4 逐次音声認識](https://github.com/ugnoguchigxp/eumenes/issues/4) | 上流契約の確認後に実装 | 発話単位の認識と区間の結合が動く。録音中に音声を追記し途中結果を受け取る機能は残る。保存済み接続先で逐次セッションの契約を確認してから接続する。[音声入力設計](../spec/.archived/asr-input-session-redesign-2026-11-15.md) · [現行入力処理](../api/domains/voice-dialogue/service/input.ts#L134) |
| [#5 LARM 容量不足時の画像生成](https://github.com/ugnoguchigxp/eumenes/issues/5) | 実接続受入 | 合意済みの容量不足応答を待機させる処理、待機中の会話、復旧の固定検証がある。前回の実接続で起きた異なる応答を、LARM 側の契約と照合する。[前回の実接続](../spec/.archived/larm-capacity-wait-design-2026-11-01.md#91-実接続live) |
| [#6 Docling Desk の修正版](https://github.com/ugnoguchigxp/eumenes/issues/6) | 配備確認・再受入 | 上流側の解説判定と警告表示は修正と隔離検証の報告がある。同じ修正版の API と画面で再受入する。[Docling の受入記録](../spec/verification/docling-desk-2026-10-25/acceptance.md) |
| [#7 Live 音声と感情表示の同期](https://github.com/ugnoguchigxp/eumenes/issues/7) | 上流契約の確認後に実装 | 現行の Eumenes は音声を番号と PCM で扱い、字幕は区間時刻で扱う。両方に共通する発話の識別情報と出力取消を上流で取得できるか確認してから、発話ごとの感情を接続する。[現行の受信処理](../api/domains/live-voice/service/receiver.ts#L128) · [感情適用の設計](../spec/.archived/avatar-emotion-animation-2026-11-12.md) |
| [#8 物体認識の対象指定](https://github.com/ugnoguchigxp/eumenes/issues/8) | 上流契約の確認後に実装 | 現行の送信は画像ファイルを渡す。対象を渡す項目と応答の契約を確認した後、対象指定を接続する。[画像送信](../api/infrastructure/media-gateway.ts#L71) · [対象指定の設計](../spec/.archived/object-recognition-targets-and-llm-handoff-design-2026-10-18.md) |
| [#9 LARM 監視の実画面](https://github.com/ugnoguchigxp/eumenes/issues/9) | 配備確認・実画面受入 | Eumenes の監視応答と LARM を統合する固定試験が合格。配備済みの監視 API と既存認証で4体の表示を受け入れる。[製品側の固定試験](../api/application/monitoring.test.ts) · [監視の接続設計](../spec/.archived/larm-spatial-monitoring-integration-design-2026-10-18.md) |

## 目録と現行実装が食い違う箇所

- **World の読取り口。** 旧計画の「R4 未実施」の後に、現在の `read_world` が入っている。実装 Todo として扱う単位は、直接読取りを作る作業から、根拠と意味品質の評価へ移っている。[旧計画の記録](../spec/.archived/conversation-read-tools-design-2026-10-31.md) · [現行の実行経路](../api/domains/dialogue/service/executor-read.ts#L504)
- **ブラウザー撮影の LARM 保存。** S3 は現行の案内でも未実装。共通の画像取込 API は利用されているので、現在の契約で撮影済み WebP を保持できる条件と、ブラウザー撮影を保存対象とする合意を照合する。35件にあるタブ操作の検証から独立した実装候補として扱う。[ブラウザーの実装範囲](../docs/browser.md) · [S3 の保留条件](../spec/.archived/browser-tabs-toolchain-design-2026-10-18.md#7-larmへの保存s3保留) · [画像取込の現行契約](../docs/larm.md#L134)
- **会話の入力サイズ。** 2,000トークン計画は、元の目録にある「計画・未実装」より後に承認済みの段を実装している。広い履歴の後続設計も実装されているため、現行の通常入力を測定し、未合意の追加案と分けて扱う。[入力サイズ計画の状態](../spec/.archived/conversation-input-size-budget-design-2026-11-28.md) · [広い履歴の後続実装と計測](../spec/.archived/wide-conversation-context-design-2026-12-04.md)

## 固定試験の確認範囲

| 対象 | 今回の結果 |
| --- | --- |
| 依頼の制御・複数依頼・完了報告、目標の許可と再開、会話の圧縮 | 5ファイルで49件が合格。 |
| 調査資料からの文書作成と障害の引き継ぎ | 1ファイルで2件が合格。 |
| ブラウザーの担当、Codex SDK の復元、会話の読取り、3D 資源、画像入力、監視 | 6ファイルで37件が合格。 |

各ファイルを指定した `bun test` で確認した。実機・実接続は上記の受入記録に基づく判定とした。
