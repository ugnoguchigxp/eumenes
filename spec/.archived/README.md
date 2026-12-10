# 旧残件目録

2026年11月28日に作った残件目録を、2026年12月9日の再評価に伴い保管した。以下の行は整理時点の記録。現行の判断は [実装 Todo の再評価](../../reports/spec-implementation-todo-review-2026-12-09.md) を参照する。

- 音声は固定試験・live・本人機器の受入を分け、実機器3往復までMVP完成としない。
- 外部依頼の文書を置いたことは、別チャットや外部サービスへの送信指示ではない。
- 大きな設計変更や、合意されていない案は、実装前に現行設計と合わせて合意する。

実装の進捗は [今すぐやる](../now.md) に記録する。旧リストは [整理前の「今すぐやる」](now.md)、GitHub Issues は [待ち条件と保留案](#待ち条件と保留案) から参照できる。

## 取り組む順序の推奨

1. 既存の作業が止まる・誤取消しする・結果が届かない問題と、登録目標の受入を優先する。[現行方式で引き継ぐ目的](current-continuity-and-safety.md)・[登録目標](registered-goal-autonomy-2026-11-23.md)
2. 音声の重複・遅延と本人機器での受入、文書保存など既存利用の品質を確認する。[音声の重複](completion-audio-duplication-2026-10-31.md)・[音声MVP](live-voice-design-2026-10-31.md)・[文書保存](markdown-larm-documents-integration-2026-11-07.md)
3. 新しい仕組みや保留案、性能・保守改善は、既存機能の未達と切り分けて検討する。複数の計画が同じ課題を指す場合は一件として扱う。

[やらない旧案と判断根拠](../../reports/spec-triage-2026-11-28.md)

## Agency・目標・記憶

| 計画 | 残ること・制約 |
| --- | --- |
| [会話の着手指示を担当の受付まで進める](conversation-work-execution-reliability-2026-12-06.md) | 合意済み・稼働反映済み。復旧時の重複防止、隔離環境の実装試験、稼働環境の読み取り依頼の完了を確認。 |
| [always-on統合](agency-always-on-integration-plan-2026-11-08.md) | 未完。§10のP5実配送、P6全体検証、P7実モデル受入が残る。 |
| [自律性改善](agency-autonomy-improvement-design-2026-11-05.md) | 一部実施。P0だけ受入済み、P1以降未着手。 |
| [P0・P1実装依頼](agency-shadow-p0-p1-implementation-request-2026-11-05.md) | 一部実施。P1と実モデル計測が未実施。 |
| [Agency会話担当への置換](agency-conversation-agent-design-2026-10-25.md) | 一部実施・後続変更あり。§11.4では多数のdomain fixtureが通過したがapplicationは900件中899件。TODO完了通知などは後続設計で変更され、冒頭は実装中。 |
| [Agency全行動](agency-general-action-design-2026-11-07.md) | 一部実施。固定625件と稼働後の通常会話・判断は成功。ただし最新反映後の新規生成、成果物リンク永続化、調査の報告完了までの全受入は未確認。 |
| [Agenda取込](agency-agenda-integration-2026-11-11.md) | 一部実施。agenda取込みと後続修正を記録する一方、Liveへの発話は受付時に数え実際に話されたか未確認。設定変更で約束が消える制約も残る。 |
| [会話から調査メモを探す](agency-note-search-implementation-plan-2026-12-07.md) | 開発環境に反映済み。旧メモ55件を移行し、同じ会話・別会話での検索と本文読取、Webの文書チップを確認。移行できなかった理由と検証結果は§9。 |
| [Agenda目標統合](agenda-goals-integration-2026-11-21.md) | 一部実施。現行コードに10枠の読取と `agenda-goals` scopeの取扱いがあり、対象scopeを使う固定試験もある。設計・許可・再開など全文書の条件について、この文書に実施結果はなく、後続実装との完全な対応は未確定。 |
| [目標の待機中思考に残る項目](../.archived/goal-idle-deliberation-redesign-2026-11-26.md#9-実装の対応2026-11-26) | 利用者が話し始めたときのクラウド推論の停止などは、表示の新計画とは別に現行方式と照合する。実目標の受入は登録目標のClaude実行で追う。 |
| [記憶の層の再設計](memory-architecture-redesign-2026-11-22.md) | 一部実施・部分的に後続変更。実装・fixtureの記録があるが、睡眠の層は直接curation設計で取り消し。基準計測は途中でサーバー停止し126件が接続失敗。 |
| [登録目標の自律実行](registered-goal-autonomy-2026-11-23.md) | 一部実施。初期の隔離実モデル通しは成功したが、後続補修後の実目標Live2D受入は未完了と検証記録に明記。 |
| [登録目標の実装手順](registered-goal-autonomy-implementation-2026-11-23.md) | 一部実施。段階別固定検証と初期の隔離実モデル通しは成功。後続補修後の実目標受入は検証記録上未完了。 |
| [登録目標の能力選択](registered-goal-capability-selection-2026-11-23.md) | 一部実施。正式検証済みだが補修版の実稼働再受入待ち。 |
| [登録目標のClaude実行](registered-goal-claude-execution-2026-11-26.md) | 一部実施。固定・結合と隔離Live2D検証は成功、稼働環境の独立検証2回は未確認。後続補修の固定検証後、既存目標の実runner受入は未確認。 |
| [登録目標の設計書の版照合](../.archived/goal-memory-tool-integration-design-2026-11-29.md#61-独立レビュー2026-11-291-回) | 2026-12-09に現行経路を調査。設計の生成で新しい ID と本文の digest を記録する。同じ ID への別本文の再登録と、別の設計 ID を指定した許可を拒否する既存固定試験が合格。 [結果](now.md#完了) |

## 音声・アバター

| 計画 | 残ること・制約 |
| --- | --- |
| [Agency感情](agency-emotion-design-2026-10-24.md) | 一部実施。発話・読み上げの感情表現はあるが、通常応答の15種化が未決、設定画面での切替は未追加。 |
| [音声入力セッション](asr-input-session-redesign-2026-11-15.md) | 一部実施。Eumenes側は実機確認済み、LARM逐次セッション契約待ち。 [#4](https://github.com/ugnoguchigxp/eumenes/issues/4) |
| [アバター感情アニメーション](avatar-emotion-animation-2026-11-12.md) | 一部実施。通常の表示・動作は検証済み、Liveの発話単位の感情適用は上流契約待ち。 [#7](https://github.com/ugnoguchigxp/eumenes/issues/7) |
| [アバター表情の文脈](avatar-expression-context-design-2026-10-09.md) | 一部実施。チャンク単位の判断・ヒステリシスは未実装。 |
| [完了音声の重複](completion-audio-duplication-2026-10-31.md) | 未完。TTS対象漏れは補修したが、二重再生の発生元の特定・根本修正・同条件受入は未完了。 |
| [改善計画3：Web・音声・検証](grok-improvement-plan-3-web-voice-verification-2026-11-17.md) | 一部実施。検証記録では初回JSを削減したが当時の上限に未達。複数項目の評価、統合検証、音声実機3往復は未実施。 |
| [ASR逐次契約依頼](larm-asr-streaming-contract-request-2026-11-15.md) | 未実施の外部契約提案。承認済み依頼書で、送信・実装は未実施。 [#4](https://github.com/ugnoguchigxp/eumenes/issues/4) |
| [LARM音声ready依頼文](larm-voice-connection-ready-request-prompt-2026-10-25.md) | 外部依頼資料。Eumenes側ではProvider別ready対応と本番API確認を完了したが、依頼先LARM側の原因調査・修正の完了はこの資料から確認できない。 |
| [Live音声](live-voice-design-2026-10-31.md) | 製品実装と固定検証あり。本人機器での3往復と再生中の割込みを受け入れる。 [#3](https://github.com/ugnoguchigxp/eumenes/issues/3) |
| [TTS初動待ち](tts-ack-latency-2026-11-15.md) | 初回待ちと追加レビューの残件あり。[古い確定回答の取得不具合](../.archived/completed-answer-progress-2026-11-28.md)と[保存通知による画面更新の停止](../.archived/workspace-save-notice-refresh-2026-11-28.md)は修正・検証済み。 |
| [TTS句ごとの先行再生](tts-async-clause-playback-2026-11-15.md) | 一部実施。固定と文字・音声入力の実測済み、遅延改善と本人機器3往復は未完。 |
| [音声の補修](voice-repair-work-record-2026-10-25.md) | 一部実施。関連domainの固定検証済みだが、15秒超のコールド起動成功と実機器3往復は未確認。 |
| [音声応答の次の句の先読み](voice-response-chunk-notification-2026-11-29.md) | 実装済み。消音Chromiumの固定音声で句間1.1 ms、再生権移動後の後続再生0件。実接続の計測と本人機器での3往復が残る。 |

## 検索・ブラウザー・共同作業

| 計画 | 残ること・制約 |
| --- | --- |
| [画面状態と資源調査](artifact-state-and-resource-research-design-2026-11-15.md) | 一部実施。常駐判断への配信、選択区間、調査への観測引継ぎ等が将来範囲。 |
| [ブラウザー進捗画面](browser-script-progress-ui-design-2026-10-20.md) | 未完。固定試験済みだがBrave・実LLM・音声受入は未実施と明記。 |
| [サービス内検索](browser-service-search-design-2026-10-21.md) | 未完。実ブラウザー受入中、追加の修正と結果を検証記録で追う必要あり。 |
| [ブラウザータブ担当](browser-tabs-toolchain-design-2026-10-18.md) | 一部実施・後続追加あり。冒頭は共通核の固定試験済み・S0〜S2実装中と記載。後続の実タブ操作記録はあるが、全段階・受入との対応を確定できない。 |
| [改善計画1：会話・Pipeline](grok-improvement-plan-1-dialogue-pipeline-2026-11-17.md) | 一部実施。検証記録では1-01・1-02を確認し、1-03以降の多くの評価・修正、domain検証、liveが未実施。 |
| [Markdown共同編集フルbundle](markdown-collaboration-full-bundle-design-2026-11-07.md) | 未完。構築中・Docling保存を優先し、受入までを残す。 |
| [Pipeline強化](pipeline-0.1.0-hardening-2026-11-06.md) | 一部実施。実モデル記録ではPipelineに届いた1題材で子2件が完了。一方、通常の複数依頼の選択は未達で、計算した値を会話に届けない問題も残った。 |
| [調査失敗と先読み](research-failure-reply-and-readahead-2026-10-17.md) | 一部実施。fixture済みだが古い登録文面の相違と、調査失敗時の音声読み上げの実機確認が残る。 |
| [調査経路の性能](research-routing-performance-2026-11-08.md) | 一部実施。調査報告の品質と性能改善の確認が残る。[会話からの調査の中止](../.archived/conversation-research-cancellation-2026-11-29.md)は完了。 |
| [Skillによるレビュー](skill-based-review-design-2026-11-14.md) | 一部実施。実モデルの評価は2回とも期限内に完了せず、稼働画面の受入も未確認。 |
| [担当検索と選択](toolchain-search-choice-design-2026-10-30.md) | 一部実施。段階1・2は実装、予約とブラウザー汎用担当・パイプラインの段階3・4は本文で未実装。後続の各機能と元の全条件が同一かは未確定。 |
| [Web取得・キャッシュ](web-research-cache-implementation-plan-2026-10-09.md) | 一部実施。後続の調査経路はあるが、M1/M2等は当時未実装。 |

## 成果物・制作・画像

| 計画 | 残ること・制約 |
| --- | --- |
| [Eumenesの試作環境](instant-project-sandbox-plan-2026-11-28.md) | P0〜P4の実装と隔離検証。独立Gitと共有依存、単体起動、会話からのClaude Code制作、実LARM画像、既存作品の試験導入と資源計測を確認した。正式移行の対象は利用者が選ぶ。[P0](../verification/instant-project-sandbox-2026-11-28/README.md) · [P1](../verification/instant-project-sandbox-p1-2026-11-28/README.md) · [P2](../verification/instant-project-sandbox-p2-2026-11-28/README.md) · [P3](../verification/instant-project-sandbox-p3-2026-11-28/README.md) · [P4](../verification/instant-project-sandbox-p4-2026-11-28/README.md) |
| [Docling Desk接続](docling-desk-integration-design-2026-10-25.md) | 未完。修正済み上流版の配備・実接続再受入と全体gateが未了。 [#6](https://github.com/ugnoguchigxp/eumenes/issues/6) |
| [MarkdownとLARM文書](markdown-larm-documents-integration-2026-11-07.md) | 実LARMの保存・読戻しと、[手元の編集を残す競合解決](../.archived/markdown-save-conflict-local-edit-2026-11-29.md)は確認済み。2026-12-09に `markdown`・`docling` の標準検証が合格。全 domain の一括検証は残る。 [結果](now.md#完了) |
| [3D命令の準備](model3d-command-readiness-fix-2026-10-31.md) | 一部実施。domain検証は成功、実LARM依頼はwaiting_gpuからの完成・GLB取得未確認。 |
| [物体認識の対象・引継ぎ](object-recognition-targets-and-llm-handoff-design-2026-10-18.md) | 一部実施。対象指定は上流対応待ち、§5.3はfixture済み。 [#8](https://github.com/ugnoguchigxp/eumenes/issues/8) |
| [OCR補正・範囲・QR](ocr-correction-region-qr-design-2026-10-25.md) | 一部実施。固定・ブラウザー検証あり、実LLMの補正品質受入は未達。 |
| [リソースURI](resource-uri-implementation-plan-2026-10-25.md) | ArtifactのMarkdown内リンクを既存の起動処理に接続。一部削除・固定タブ登録とP7が残る。 |
| [旧アプリの制作設計](reusable-content-workflows-design-2026-11-09.md) · [見本](web-app-samples-design-2026-11-10.md) · [担当の改善記録](web-app-toolchain-improvement-plan-2026-11-23.md) | [Webアプリ開発の一括廃止](../.archived/app-development-retirement-2026-12-05.md) を反映済み。過去の設計と受入結果を参照できる。 |

## 担当・作業の実行

| 計画 | 残ること・制約 |
| --- | --- |
| [Claude Code専任担当](claude-code-managed-task-design-2026-11-15.md) | 一部実施。主要経路の固定試験済み。複数選択、個別承認、独立package、イベント期限削除、停止未確認後の引継ぎは今後の実装対象で、認証済み隔離環境の受入も未確認。 |
| [対話用 Claude Code 端末の停止・Steer・完了イベントを会話エージェントへ届ける設計](claude-code-events-for-conversation-agent-design-2026-12-06.md) | 2026-12-06の§10に Stage 0〜3 の実装と固定検証を記録。開発環境への反映結果の確認と、実ブラウザー・実 Claude Code での Stage 4 の通し受入が残る。 |
| [Codex SDK仕事・画面](codex-sdk-task-artifact-plan-2026-10-14.md) | 未完。P5と実API復元・通し等の記録が残る。 |
| [Codex再起動後の再開](codex-thread-resume-after-restart-2026-11-17.md) | 未実施の提案。停止中に記録を保持する方針が未決。 |
| [開発監督](development-supervisor-design-2026-11-22.md) | 一部実施。初版の実編集と隔離検証を§7に記録。後続の登録目標・Claude実行設計にも変更があり、最新版の実目標受入は未完了。 |
| [自己改善の反映と再起動後の引き継ぎ](development-apply-recovery-design-2026-12-06.md) | 2026-12-06・設計案。`dev:apply` 後に Claude Code・Codex の同じ実行を照会し、反映後の検証と元の会話への報告一件までを受け入れる。 |
| [KanbanとClaude Code](kanban-claude-code-plan-2026-10-14.md) | 一部実施。P1〜P3は固定検証済み、P4の実LARM自然言語等の受入は未実施。 |
| [依頼を調べものと同じ流れに](toolchain-assignment-as-research-2026-11-25.md) | 一部実施。第1・2段と修復の固定試験済み。全体スイート・独立レビュー、実モデル・実Claude Code・実LARM・画面・実機器の確認は未実施。 |
| [依頼経路の第2段](toolchain-assignment-stage2-implementation-2026-11-25.md) | 一部実施。親設計に第2段の実装・domain別fixtureを記録。全体スイート・独立レビューとlive・実画面・実機器受入は未実施。 |

## 基盤・検証・運用

| 計画 | 残ること・制約 |
| --- | --- |
| [推論結果の採用と取消を SQLite で確定する設計](inference-adoption-sqlite-design-2026-12-04.md) | 2026-12-04・通常のテキスト会話は実装済み・固定試験済み・開発環境で反映確認済み。利用者は前後5組で計測した WAL の増加を許容。後続経路の移行は今後の対象。 [実測結果と反映確認](../verification/inference-adoption-sqlite-2026-12-04.md) |
| [SQLiteの書き込み削減と終了時の保存](sqlite-write-reduction-and-shutdown-plan-2026-11-29.md) | 2026-11-29・P1を検証済み固定コピーから開発環境へ反映。標準検証と内蔵SSDでの模擬ランナー計測を完了。 |
| [クラウド画像入力](cloud-image-input-implementation-plan-2026-11-07.md) | 一部実施。§11では稼働Webからの画像送信・実モデル回答・再読込が成功。一方、能力を公開しない他の接続方式の有効化と全体gateはチェック未完了。 |
| [Python計算ツールチェーンの廃止と履歴の保全](compute-toolchain-retirement-2026-12-06.md) | 2026-12-06・実装と開発反映済み。計算履歴13件とファイル2件の保全、旧書き込み API の廃止を確認。広域回帰の状況は実施記録に掲載。 [旧統合設計](compute-cpu-integration-design-2026-10-21.md) |
| [判断モデル比較](decision-model-benchmark-design.md) | 一部実施。初版CLI・集計はあるが、実時間保持・GPU/NPU・bootstrap等が未実装。 |
| [Eumenes Toolchain MCP](eumenes-toolchain-mcp-plan-2026-11-26.md) | 未実施の計画案。製品実装・固定試験・liveは未実施と明記。 |
| [生成画像・音楽の会話への配達](generated-media-delivery-design-2026-11-15.md) | 一部実施。段階1・2は記録済み、音声ファイルの受口と音の分析（段階3・4）は計画。 |
| [改善計画2：状態・復旧](grok-improvement-plan-2-state-recovery-2026-11-17.md) | 一部実施。検証記録では2-01・02の既存差分を検証し、2-04・10を修正。2-03・07〜09・11・13〜19等は未実施または未実装。 |
| [ハーネスの自己改善](harness-self-improvement-design-2026-10-31.md) | 一部実施・将来案あり。自動起票と台帳は採用せず、依頼時に起動する修正担当を実装・固定試験。実Claude Codeのlive・自然言語受入は未実施。 |
| [旧改善計画 第2版](improvement-plan-2026-10-10-r2.md) | 一部実施。FE-4、VO-16、DT-11等が当時未着手、CIは保留。現在の後続実装と突き合わせる。 |
| [3Dモデル生成](instant-3d-model-toolchain-design-2026-10-18.md) | 一部実施。実装・固定試験済みだが実LARM・実アップロード・Googleフォト取込・実モデル会話受入は未実施。 |
| [ローカルレビュー取込](local-review-intake-plan-2026-10-30.md) | 一部実施。Q1〜Q4の固定検証記録あり、Q5のlive測定と実機は未実施。 |
| [全体課題の第1段](project-issues-first-batch-2026-11-06.md) | 一部実施。EUM001・002・004の意味品質受入が未完、EUM003追加案は撤回。 |
| [評価点改善計画](score-improvement-plan-2026-10-31.md) | 一部実施。音声実機受入・性能live測定等は未実施、再起動継続案は実施しないと決定。 |
| [サブエージェントの接続選択](subagent-selected-llm-fix-2026-10-31.md) | 一部実施。推論経路は実接続で成功したがLive音声出力はなく、追加のブラウザー確認も接続失敗と未確認内容の補完があり成功とは扱えない。 |
| [担当の二つの型](subagent-task-and-session-agents-design-2026-10-18.md) | 一部実施。P0〜P2の固定試験済み、P3とP4は未実装と記載。 |
| [テスト品質の候補](test-quality-improvement-options-2026-10-15.md) | 未導入の将来候補。Replay・property試験・JiTTestなど。 |
| [担当の時間上限](toolchain-time-limits-design-2026-10-18.md) | 実装・fixture済みとある。実接続・実機器の受入が残る。 |
| [一時的なユーザー状態](user-condition-implementation-plan-2026-10-24.md) | 未実施の保留計画。実装・試験は未着手。 |

## 会話・接続・性能

| 計画 | 残ること・制約 |
| --- | --- |
| [会話の性能改善](conversation-agent-performance-improvement-plan-2026-11-21.md) | 一部実施。計測準備とCodex追記の固定試験は実施したが、各工程の同条件比較・速度と判断品質の完了条件は未確認。 |
| [会話のトークン効率・負債](conversation-agent-token-efficiency-and-debt-plan-2026-11-22.md) | 一部実施。複数項目の実装記録がある一方、live計測や設計変更候補が残る。 |
| [会話のキャッシュ・圧縮](conversation-cache-compaction-and-history-design-2026-11-22.md) | 一部実施。Phase 1〜3とCLI liveの記録あり。ただし追試9ターン中2件が失敗し、先行要約の採用と例外詳細は未確認。実機器も未受入。 |
| [1回の入力を 2,000 token 以下にする最適化計画](conversation-input-size-budget-design-2026-11-28.md) | 計画。未実装。今は1呼出し平均 約 11,600。ツールを 17 本から 9 本へ（退避 6・削除 2、利用者の決定済み）、Codex 組込み・system・履歴・`## State`・背景呼び出しの上限と進める順。着手は利用者の指示待ち。 |
| [記憶の更新と思考を1本のセッションに重ねる設計](background-session-design-2026-11-28.md) | 見送り（2026-11-28、利用者の判断）。背景の呼出し（steward の記憶の段、agency の思考）を1本の Codex スレッドに重ねる案。事実確認と評価まで。実装しない。 |
| [会話デバッグ診断](conversation-debug-diagnostics-implementation-plan-2026-11-15.md) | 未実施の計画。導入の実施記録を確認できず、既存診断と同一と判断できない。 |
| [会話と調査メモのMarkdown文書化と障害引き継ぎ](conversation-markdown-and-error-handoff-design-2026-11-28.md) | 共同編集への資料参照、失敗記録からClaude Code分析への引き継ぎ、音声切り替えが残る。[会話からのMarkdown作成・保存・チップ表示](../.archived/conversation-markdown-compose-live-2026-11-29.md)と[回答生成の時間切れの診断](../.archived/conversation-answer-timeout-diagnostic-2026-11-28.md)は完了。 |
| [会話の読取りツール](conversation-read-tools-design-2026-10-31.md) | 一部実施。R1〜R3と履歴担当は固定検証済み。§7.1にR4のWorld読取り口、反映後の検索・live測定が未実施と明記。 |
| [会話サブエージェント整理](conversation-subagent-llm-refactoring-plan-2026-10-17.md) | 一部実施。P2・P3はfixture済み、D項目とP1・P4・P5は未了。 |
| [ツール呼出しの安定化](conversation-toolcall-reliability-design-2026-10-27.md) | 一部実施・一部撤回。P1・P2はfixture済みで、順序案の一部は利用者判断で撤回。会話入力と呼出し方式は後続設計で変更された。 |
| [委任の受入・直接端末の継続・自律調査の受付](../.archived/conversation-work-handoff-design-2026-11-23.md#2-会話から担当へ渡す契約) | 旧計画の§2・§3に残る別件。管理型Claude Codeの質問・回答・同じ作業の再開は [受入済み](../.archived/claude-code-question-answer-resume-2026-11-29.md)。 |
| [LARM後続計画](eumenes-larm-followup-plan-2026-10-24.md) | 一部実施。A〜CとD切分けは完了、通常配置の受入と接続寿命の追加設計が保留。 |
| [LARM空き待ち](larm-capacity-wait-design-2026-11-01.md) | 2026-12-09に画像・音楽の T7・T8 の固定試験が合格。3D 生成中に依頼した画像が空き待ちから完成する実接続での受入は、LARM の容量不足応答の確認待ち。 [検証結果](larm-capacity-wait-design-2026-11-01.md#10-画像音楽の-t7t8-固定検証2026-12-09) · [#5](https://github.com/ugnoguchigxp/eumenes/issues/5) |
| [LARM接続キャッシュ](larm-connection-cache-design-2026-10-25.md) | 一部実施。Q1・Q2は実装済み、Q3は未着手と記載。 |
| [埋込み索引移行](larm-embedding-index-migration-2026-11-21.md) | 一部実施。固定・隔離環境の実LARM検索を検証し5件1位。ただし標準検証は既存の3件失敗等で完了せず、作業範囲は隔離環境までと記載。 |
| [LARMメイン接続再利用](larm-main-reuse-fix-2026-11-01.md) | 一部実施。受入記録で固定検証とASR/TTS実接続を確認。新メインの生成はpending、当時の稼働backendは未反映。 |
| [LARM prompt cache依頼文](larm-prompt-cache-request-prompt-2026-10-22.md) | 外部依頼・一部改善。新版の実接続では約14,000 tokenの対照入力で補助要求後も再利用できた。一方、通常配置では後方systemの欠落と初期判断のcache 0が残り、依頼全体の完了とは判定しない。 |
| [LARM空間監視](larm-spatial-monitoring-integration-design-2026-10-18.md) | 一部実施。本体の固定応答検証済み、本番API公開と実画面が未完。 [#9](https://github.com/ugnoguchigxp/eumenes/issues/9) |

## 現行仕様に残す未完事項

[現行仕様に残す未完事項](current-reference-gaps.md) は仕様の正本を動かさず、未着手の検証・設計判断を追跡する。

## 現行経路で引き継ぐ利用者の目的

[旧方式から引き継ぐ目的](current-continuity-and-safety.md) は、取り下げた旧Router・旧Collaboration・旧CLI監督を復活させずに確認する項目。

## 待ち条件と保留案

2026-12-09 時点。条件の確認と対応は各 GitHub Issue で追う。

### 起票済みの Blocker

- 利用者のマイクとヘッドホンでの音声会話3往復と再生中の割込み。 [#3](https://github.com/ugnoguchigxp/eumenes/issues/3)
- LARM の逐次音声認識セッションの公開契約。 [#4](https://github.com/ugnoguchigxp/eumenes/issues/4)
- 3D 生成中の画像依頼に対する LARM の容量不足応答と、空き待ちから完成までの実接続受入。 [#5](https://github.com/ugnoguchigxp/eumenes/issues/5)
- Docling Desk の修正済み backend・画面資産の配備確認と実ブラウザーでの再受入。 [#6](https://github.com/ugnoguchigxp/eumenes/issues/6)
- Live 音声の発話区間と感情表示の同期に必要な上流契約。 [#7](https://github.com/ugnoguchigxp/eumenes/issues/7)
- 物体認識で対象を指定できる上流契約。 [#8](https://github.com/ugnoguchigxp/eumenes/issues/8)
- LARM の監視 API を利用できる配備先での Spatial 実画面受入。 [#9](https://github.com/ugnoguchigxp/eumenes/issues/9)

### 受入環境の確認が必要な作業

- **ブラウザー操作とサービス内検索。** 利用者の Brave・拡張機能と検証用タブで、接続、撮影、操作、検索の結果を確認する。 [ブラウザーの実装と受入](../../docs/browser.md) · [サービス内検索](browser-service-search-design-2026-10-21.md)
- **Claude Code・Codex・Kanban の実ランナー受入。** 検証用の作業先と利用できるランナーを揃え、質問への回答、停止・訂正、API 復旧後の継続、完了報告まで確認する。 [対話端末 Stage 4](claude-code-events-for-conversation-agent-design-2026-12-06.md#9-段階的な実装順と検証受入計画) · [Codex SDK](codex-sdk-task-artifact-plan-2026-10-14.md) · [Kanban と Claude Code](kanban-claude-code-plan-2026-10-14.md)
- **登録目標の実ランナー。** 稼働環境で、同じ目標の ID と版のまま元の設定に戻すところまで確認し、完了報告が一件になることを記録する。 [登録目標の受入条件](registered-goal-claude-execution-2026-11-26.md#5-実装と受入の順序)
- **成果物・画面の実利用。** リソース URI の音声受入、実 LARM の GLB 取得、Forma の実 LLM 受入は、それぞれ使える接続・入力データを確認して行う。 [リソース URI P7](resource-uri-implementation-plan-2026-10-25.md) · [3D モデル生成](instant-3d-model-toolchain-design-2026-10-18.md) · [Forma](forma-parametric3d-toolchain-design-2026-12-06.md)
- **現行の実モデルでの会話受入。** 複数依頼の選択、調査の引継ぎ、OCR 補正、画面との連携は、隔離した検証データで確認する。先に [今すぐやる](now.md) の固定ケースを整える。 [全体課題 EUM001〜006・020〜025](../project-issues-2026-11-06.md#一覧)

### 採否・実施範囲を決める案

- **仕事の引き継ぎ。** 反映後に Codex と Claude Code の同じ仕事をどこまで継続させるか、既存の端末復旧の範囲と合わせて決める。 [反映と再起動後の引き継ぎ](development-apply-recovery-design-2026-12-06.md) · [Codex 再起動後の再開](codex-thread-resume-after-restart-2026-11-17.md)
- **会話入力と専用エージェント。** 入力の2,000トークン案と現行の広い履歴の適用範囲、記憶を共有する専用担当と画面に結び付く切替の設計を、各文書で決める。 [入力の最適化計画](conversation-input-size-budget-design-2026-11-28.md) · [広い履歴](wide-conversation-context-design-2026-12-04.md) · [専用エージェントの共通基盤](../dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md)
- **会話から育てる人物モデル。** 設計案。普段の会話で質問を動的に作り、本人が確認できる決定木を更新する。初見の場面では本人の回答と比較して再現を検証する。 [人物モデルの設計](person-model-domain-design-2026-12-09.md)
- **新機能の候補。** MCP 公開、一時的な利用者状態、音声ファイルの受け口と分析、通常応答の感情表現の拡張は、それぞれ採用する範囲を決める。 [MCP](eumenes-toolchain-mcp-plan-2026-11-26.md) · [利用者状態](user-condition-implementation-plan-2026-10-24.md) · [生成メディア](generated-media-delivery-design-2026-11-15.md) · [感情表現](agency-emotion-design-2026-10-24.md)
- **評価方法と接続の追加案。** 判断比較の追加指標、テスト方式、接続キャッシュの追加段階は、現行の計測と検証を確認して適用範囲を決める。 [判断モデル比較](decision-model-benchmark-design.md) · [テスト品質の候補](test-quality-improvement-options-2026-10-15.md) · [LARM 後続計画](eumenes-larm-followup-plan-2026-10-24.md)
- **移行・外部展開。** 試作環境へ正式に移す作品は利用者の選択後、第三者導入・配布条件は外部展開の対象決定後に具体化する。 [試作環境](instant-project-sandbox-plan-2026-11-28.md) · [EUM032・033](../project-issues-2026-11-06.md#一覧)
