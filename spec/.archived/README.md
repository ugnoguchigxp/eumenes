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
- **会話入力と専用エージェント。** 入力の2,000トークン案と現行の広い履歴の適用範囲、記憶を共有する専用担当と画面に結び付く切替の設計を、各文書で決める。 [入力の最適化計画](conversation-input-size-budget-design-2026-11-28.md) · [広い履歴](wide-conversation-context-design-2026-12-04.md) · [専用エージェントの共通基盤](dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md)
- **会話から育てる人物モデル。** 設計案。普段の会話で質問を動的に作り、本人が確認できる決定木を更新する。初見の場面では本人の回答と比較して再現を検証する。 [人物モデルの設計](person-model-domain-design-2026-12-09.md)
- **新機能の候補。** MCP 公開、一時的な利用者状態、音声ファイルの受け口と分析、通常応答の感情表現の拡張は、それぞれ採用する範囲を決める。 [MCP](eumenes-toolchain-mcp-plan-2026-11-26.md) · [利用者状態](user-condition-implementation-plan-2026-10-24.md) · [生成メディア](generated-media-delivery-design-2026-11-15.md) · [感情表現](agency-emotion-design-2026-10-24.md)
- **評価方法と接続の追加案。** 判断比較の追加指標、テスト方式、接続キャッシュの追加段階は、現行の計測と検証を確認して適用範囲を決める。 [判断モデル比較](decision-model-benchmark-design.md) · [テスト品質の候補](test-quality-improvement-options-2026-10-15.md) · [LARM 後続計画](eumenes-larm-followup-plan-2026-10-24.md)
- **移行・外部展開。** 試作環境へ正式に移す作品は利用者の選択後、第三者導入・配布条件は外部展開の対象決定後に具体化する。 [試作環境](instant-project-sandbox-plan-2026-11-28.md) · [EUM032・033](../project-issues-2026-11-06.md#一覧)

## アーカイブ済み文書一覧（2026-12-19 に spec/README.md から移動）

| 文書 | 備考 |
| --- | --- |
| [用途別サブエージェントと任意のEvaluator](specialist-evaluator-design-2026-11-13.md) | 2026-12-06。Evaluator は開発停止中。Eumenes 本体への統合案を取り下げた。手順の共同編集の評価（`workflow-review`）も[2026-12-19 に廃止](../retire-web-blender-person-model-pipeline-collaboration-2026-12-19.md)。 |
| [agency-integration-2026-11-07.md](agency-integration-2026-11-07.md) | Agency 0.1.5の本流統合。Memory 0.0.4・既存バンドル/サブエージェント・自動発話を出典契約で接続。固定検証と稼働反映・live受入を区別 |
| [collaboration-state-integration-2026-11-07.md](collaboration-state-integration-2026-11-07.md) | 出所付き条件状態の実装・固定検証・実モデルと実Webを記録。副シナリオは完全消去成功ではない。 |
| [spatial-monitoring-eumenes-design-2026-10-18.md](spatial-monitoring-eumenes-design-2026-10-18.md) | 合意済み・実装・fixture済み（§10）。ブラウザE2E・liveは未実施。設定画面の背景説明文（bundle）は未更新。Spatial背景の12対象へEumenes側の実測（推論記録・画像/楽曲ジョブ・LARM状態・ホスト計測）を接続する。LARM側APIは後続。§12（2026-10-24合意）で接続断をfaultと同じ赤・減光なしにし、LAN外でのLARM不達はunknownにする |
| [conversation-first-toolchain-2026-11-21.md](conversation-first-toolchain-2026-11-21.md) | 会話主導の担当検索・旧Router撤去は後続計測記録で確認。確認・TODOの旧契約は依頼項目への後続設計で変更。 |
| [会話 ContextWindow のライブ閲覧](context-window-inspector-design-2026-11-17.md) | 実装済み・固定試験合格。デバッグモード中に送信時点の入力を一時保持し、会話画面右上のライブ追従と過去の返答からの参照を同じパネルで行う。実接続の検証は未実施 |
| [spatial-monitor-galaxy-adoption-2026-10-18.md](spatial-monitor-galaxy-adoption-2026-10-18.md) | 色表現の実装と固定検証、途中版の実画面確認済み。追加の明るさ変更後の実画面確認は未実施。 |
| [tts-sql-stall-and-streaming-design-2026-10-27.md](tts-sql-stall-and-streaming-design-2026-10-27.md) | SQL修正・ストリーミング実装と部分・結合固定試験済み。稼働環境のSQL適用、実音声比較、実機器3往復は未実施。 |
| [Codex 経路の入力キャッシュ構造の是正](codex-input-cache-structure-2026-11-12.md) | 2026-11-12、P1〜P4 を実装。fixture と捕捉（実 Codex CLI・通信なし）で検証済み、live は未実施。呼出しごとの新規スレッドでキャッシュの鍵が毎回変わること、本文の前に呼出しごとに変わる環境情報が入ること、利用者個人の Codex 設定が混入することを実物の要求で確認。専用ホーム・常駐プロセス・固定スレッドの巻き戻しで直す |
| [bun-security-update-preparation-2026-10-26.md](bun-security-update-preparation-2026-10-26.md) | Bun 本体・プロジェクト指定・CI を 1.4.4 に更新済み。postinstall・型検査・LARM 347件／推論191件／SQLite13件・Web build 成功。全体チェック6項目の失敗は旧版でも再現。サーバー操作・全体試験・CI実行は未実施 |
| [spatial-polling-frequency-fix-2026-10-31.md](spatial-polling-frequency-fix-2026-10-31.md) | 取得周期と重複ログを修正しdomain固定検証済み。稼働環境の確認と別件の音声二重再生は未確認。 |
| [memory-conversation-correction-2026-11-15.md](memory-conversation-correction-2026-11-15.md) | 指示・受付の調整と固定70件を検証。実会話・実LLMの訂正受入は未実施。 |
| [一時ファイル（scratch）の設計](server-scratch-cache-design-2026-11-07.md) | 2026-11-07、合意済み（利用者回答「実装してください」）・P1〜P5 実装済み・fixture 検証済み。live（実 LARM での添付→3D、書出し→別担当の読取り）・サーバー反映・実機器は未実施。会話の前後で引用ID（台帳 `a<n>`）を付けてエージェント間で共有する、サーバー稼働中だけの置き場 `scratch` domain（`eumenes://scratch/<uuid>`、`<dataDir>/scratch/<bootId>/`、索引はメモリー、合計2 GiB・空き5 GiB未満でLRUにより1.5 GiBまで掃除）。前: 添付・2,000字超の貼り付け・画像以外のファイル（`fileIds`）を `attached` で台帳へ。中・後: 全担当にホストが付ける `scratch.write` と `resource.read@3` の `offset`（UTF-8 のバイト位置）、`finish.links`、adapter の結果に入れた一時ファイルの URI。State に「共有中」（6件）。添付画像はLARM画像ライブラリへ取り込んでから3D化。Web はファイル添付・チップ・閲覧ダイアログ。調整は §15、漏れの確認と文書（`docs/scratch.md`）は §15.7 |
| [unreferenced-code-cleanup-plan-2026-10-31.md](unreferenced-code-cleanup-plan-2026-10-31.md) | 合意済み（2026-10-31 利用者依頼「参照されていないコード等を整理削除するタスクを依頼したいです。詳しく調査してください。保守領域は小さく保ってほしいです」、回答「消して良さそうな物ばかりなので消してください」）・C1〜C6 と追補（独立レビューの指摘、verify の既存違反、残りの未使用 export）実装済み・fixture 検証済み（bun 4,295/4,310、残る失敗は別セッションの R2 と作業中の分）・未コミット（§8）。本番の起動点から届かないコード、テスト・スクリプトだけが使うコード、終わった一回限りのスクリプト、置き換え済みの旧版を消す。段階 C1（未使用のシンボル・export・CSS）、C2（データ駆動へ移った画面の、テストだけが呼ぶ約45ルートと `client/` メソッド）、C3（スクリプト60ファイル・約9,000行）、C4（capability・toolchain の旧版）、C5（dots の legacy 実行・learned route の残り）、C6（Codex CLI を直接起動する旧ランナー約11,000行。Claude Code と Codex の SDK 版は残す）。利用者の判断は D1（旧ランナーの削除と計画02・03の中止）と D2（2026-10-10 より前の形式のDBが他に残っているか）。再発防止に `knip.json` を本番の起動点からの検出へ置き換える |
| [tts-single-lane-design-2026-11-01.md](tts-single-lane-design-2026-11-01.md) | 合意済み・S1〜S3 実装済み・fixture 検証済み（再起動後の2画面での実機受入は未実施）（2026-11-01 利用者依頼「TTSはシングルスレッドで、未生成のTTSは重複チェックし排除…そもそも二重でリクエストされる状態にしたくない」）。二重再生は複数画面がそれぞれ自動読み上げすること（ログで1〜2ms差の2要求）、別ボイスは同時TTSへの LARM 429 → クラウド代替。発話は会話エージェントか切替中の専門担当だけ、音を出す画面を1つに決めて対象を backend で一回だけ確保、画面の再生は発話・通知の2系統のキュー（同時に鳴らさない・重複させない）、TTS は inference の1本のレーンで未生成の同一要求を統合し、失敗した句は発話しない（再試行・クラウド代替なし）。段階 S1〜S3。独立レビューの指摘（high 0・medium 2・low 6）は修正済み |
| [ml-voice-activity-detection-design-2026-10-25.md](ml-voice-activity-detection-design-2026-10-25.md) | 合意済み（2026-10-25）・P0〜P2 実装・固定試験済み。P3（実機の録音による受入）は未実施。音声入力の発話検出を、音量比較から学習済みモデル（Silero VAD v5 を onnxruntime-web で実行）へ置き換え、キーボード音・物音を発話として検出しないようにする。再生中のエコー対策の規則、話し始めの欠け対策（確定前の音を1.0秒保持）、読み込み失敗時はフォールバックしない案、実機での受入基準を定義 |
| [conversation-review-fixes-2026-10-29.md](conversation-review-fixes-2026-10-29.md) | 利用者指示（2026-10-29「全部なおしてください」）・実装済み・fixture 検証済み（live 未実施）。21:36〜21:38 の失敗を受けた Agency〜記憶のレビューの修正。推測の記憶を「推測」と出し（「本人の発言」と分ける）、依頼や指摘を好みとして保存しない。拒否もツール回数に数える問題・上限後のツール定義なしの呼出し・ログ用の拒否文を直す。会話の呼出しで本文もツールも無い正常終了は返事なしで完了。自発発話に実行の約束をさせず、割り込まれた背景の呼出しを再試行しない。担当名を写しの検査から外し、30分以上空いた後は古い発言を残さない（ほかの区切りの理由より先に判定）。LFM が書かない `delegate` の `impact` はホストが補う（対象付きは確認に回す） |
| [review-remediation-plan-2026-10-31.md](review-remediation-plan-2026-10-31.md) | 合意されたA1〜A7・B1〜B7を実施し個別検証。全体verifyと稼働反映は当時未実施。 |
| [background-play-mode-design-2026-10-29.md](background-play-mode-design-2026-10-29.md) | 合意済み（2026-10-29）・実装済み・fixture検証済み（実画面は未確認）。右上（通知・アーティファクトの左）に「チャットを隠す」ボタンを置き、隠した間（背景モード）だけ背景が操作を受け付ける。音声の会話・字幕・通知は続け、チャット欄は `visibility: hidden` で中身を保つ。Spatial はオブジェクトをクリックすると右側に詳細（状態・出所・活動・利用率・観測時刻・監視の注記）を出し、カメラが寄る。光の妖精は頭・体をクリックすると新しい群 `reaction` の動作 `touched`（撫でられて目を細める／身をよじる／連打で跳ねる）を再生する（Web 専用、API の動作一覧には足さない）。spatial 統合設計 §6.3 の「常駐ボタンを足さない」の例外 |
| [専任担当が動かす Claude Code の経過を端末アーティファクトで見守る](claude-code-task-terminal-view-2026-11-25.md) | 2026-11-25の導入記録。2026-11-29の利用者決定で、画面を対話用端末1つの表示に戻した。固定試験と稼働画面で確認済み |
| [cli-toolchain-design-2026-10-24.md](cli-toolchain-design-2026-10-24.md) | 合意済み（§13）・P0〜P3実装・固定試験済み。ブラウザ・実LLM受入は未実施。Claude Code 画面のPTY基盤を共通化し、新domain `shell` でログインシェルの画面「CLI」と、会話からのCLIコマンド実行（`cli_command`、一件ごとのPTY・実行台帳・完了通知、承認なし）を追加する |
| [specialist-close-retry-design-2026-11-16.md](specialist-close-retry-design-2026-11-16.md) | 停止・再試行の実装と合成データによる結合検証済み。稼働中の2件への適用・確認は別作業。 |
| [Markdown文書の一覧・編集ビューとSSD一時保存](markdown-file-browser-ui-design-2026-11-07.md) | 画像案作成後に実装。フォルダ・パンくず・検索付き一覧と編集切替、SaveIconButton、既存scratchルールによるcache自動保存。固定試験・既存SSD APIの読戻し・再起動後の実画面を確認。一括verifyの保管コピー問題は残る。[検証記録](../verification/markdown-file-browser-2026-11-07/README.md) |
| [LARM文書ライブラリ拡張への対応](markdown-library-api-design-2026-11-07.md) | 実装・固定試験・接続仕様更新済み。旧GET/PUT互換、文書/空フォルダー管理、複数選択・配下操作、固定要求の永続化とGET照合。再起動後の公開API・Artifact @4・既存一覧/編集/cache表示を確認済み。拡張配備後の実機受入は未実施。[検証記録](../verification/markdown-library-api-2026-11-07/README.md) |
| [記憶: 睡眠の層を外し、steward の直接の書き込みに戻す](memory-direct-curation-2026-11-23.md) | 2026-11-23・方針は利用者と合意、実装済み・fixture 検証済み。深い整理が本番でほぼ成功しないため、推し量りを steward の curate-memory の直接の書き込みに戻し、睡眠の層・`## Recall`・似た記録を消す。検証は fixture と本番の実行記録の数え上げだけ |
| [ツールチェーンの実行サービスを初回利用時に起動する設計](toolchain-on-demand-startup-design-2026-11-26.md) | 2026-11-26・Canvas、Compute、天気、株価の初回利用時の読み込みと、ブラウザーの復旧・保守の分離を実装。一時DB・代替APIでの検証結果を記載 |
| [spatial-readiness-and-status-colors-2026-10-31.md](spatial-readiness-and-status-colors-2026-10-31.md) | 現行の準備状態・状態色・描画の固定試験を再実行して成功。実画面受入は未確認。 |
| [spatial-status-display-fix-2026-10-31.md](spatial-status-display-fix-2026-10-31.md) | 現行の時刻・stale・詳細表示の固定試験を再実行して成功。実画面受入は未確認。 |
| [Live2Dの後ろに保存画像を敷く](avatar-backdrop-image-2026-11-23.md) | 利用者と合意（2026-11-23）。実装済み・fixture検証済み。最初の画像の設定と実画面の確認はbackend再起動後。桃瀬ひよりの後ろに画像一覧の保存画像を表示する。画像IDは設定（SQLite）に保存し、選択は「モデルの表示調整」の「背景」欄で行う |
| [claude-code-completion-improvement-2026-11-23.md](claude-code-completion-improvement-2026-11-23.md) | 実装・固定試験済み。実CLI・実モデル・実ブラウザーでの通し受入は未実施。 |
| [music-audio-output-boundary-2026-10-31.md](music-audio-output-boundary-2026-10-31.md) | 調査と作業規則への記録は完了。原因不明の音の発生源は引き続き未特定。 |
| [登録目標の結果を、担当への依頼と同じ経路で伝える](goal-results-as-assignments-2026-11-26.md) | 2026-11-26・利用者合意・実装済み・固定試験済み・実稼働の確認待ち。自発行動中の目標を `assignments` に担当「登録目標」の項目として出し、質問・上限の知らせは `question`、完了は作業報告メモにして会話エージェントが自分の言葉で伝える。回答・取消・改訂は `assignment` で受ける。ホストの会話への書き足しを廃止 |
| [登録目標の思考に上限を設ける](goal-thought-budget-2026-11-26.md) | 2026-11-26・利用者決定・実装済み・固定試験済み・実稼働の確認待ち。1回の自発行動でモデルを呼ぶ思考プランは4回まで。上限と答えの決まった周はモデルを呼ばずに一度だけ知らせ、本人の回答で再開。完了後は考えない（振り返りは1回まで、現在は行わない）。台帳にトークン数を残す |
| [登録目標の思考を1つのセッションで進める](goal-thought-session-2026-11-26.md) | 2026-11-26・利用者決定・実装済み・固定試験済み・実稼働の確認待ち。1回の自発行動＝パッケージ同梱の `goal-pursuit` の1回の実行＝1つのセッション。最初のラウンドで振り返り・判断・手順化、手順はホストが推論なしで実行し、外れたときだけ同じセッションの次のラウンドで考える。本家専用のプランと、ループ前提の歯止め（止まり続けの判定・同じ方法の禁止・検査の版）を削除 |
| [restart-continuation-design-2026-10-31.md](restart-continuation-design-2026-10-31.md) | 2026-10-31に利用者が本案を実施しないと決定。後日の目標別再開設計とは分けて履歴に保管。 |
| [kanban-implementation-assignments-2026-10-14.md](kanban-implementation-assignments-2026-10-14.md) | 上記の分担と固定契約。P1〜P3は実装済み。P4は実 `claude` のフックまで。自然言語受入は計画側に残る |
| [agency-integration-spike-design-2026-10-22.md](agency-integration-spike-design-2026-10-22.md) | 初期案は後続の会話エージェント設計に置換。 |
| [subproject-dead-code-audit-2026-11-03.md](subproject-dead-code-audit-2026-11-03.md) | 調査は完了。A1〜A5とB1・B2は後続実装記録で実施と検証を確認。 |
| [登録目標が待機中に止まったまま動かない問題の補修](goal-idle-stall-repair-2026-11-26.md) | 2026-11-26・実目標（Live2D背景色）が `goal_worker_unavailable` の構成待ちで停止した原因を実データで特定。文書照合の実行不能を不合格の結果に変える修正と停止ログを実装・固定試験済み。§3.1（読取ポリシーをコミットで失効させない）と §3.2（読んだ作業先の登録検査を成否によらず出す）は再設計とともに実装・固定試験済み。§3.3〜§3.5 は再設計書へ統合 |
| [dots-permanent-delegation-design-and-plan-2026-10-25.md](dots-permanent-delegation-design-and-plan-2026-10-25.md) | 旧常設relay計画は利用者判断で撤回し、no-relay方針へ置換。停止中の結果の自動回収は別途判断。 |
| [intent-gate-design-2026-10-29.md](intent-gate-design-2026-10-29.md) | 旧方式の履歴。後続のlocalハーネス再構築で旧ループと5分類の使い方を置換し、固定試験を実施。 |
| [prompt-edit-design-2026-10-24.md](prompt-edit-design-2026-10-24.md) | 実装済み（fixture 検証済み、2026-10-24 合意）。直前の利用者の発言だけを、行動が確定する前に止めて編集・再送信する。メッセージの訂正（ContextWindow §13）と未処理の発言の run の作り直しで実現し、Web に「止めて編集」・吹き出しの編集・編集の状態を足す |
| [steward-input-dedup-2026-11-08.md](steward-input-dedup-2026-11-08.md) | 入力の重複削減を比較。品質条件未達で不採用・原状復帰。検証記録を保持。 |
| [steward-input-repeat-2026-11-08.md](steward-input-repeat-2026-11-08.md) | 上記候補の反復比較。利用者確認のうえ不採用・追加実装しないと決定。 |
| [memory-activity-indicator-design-2026-10-25.md](memory-activity-indicator-design-2026-10-25.md) | 合意済み・実装済み（fixture 検証済み、live 未確認）。会話画面の経路表示の右端に独立チップ「メモリー整理」を置き、表示中の会話で steward の unit のジョブが実行中（running）のときだけ点灯する。失敗中（`larm_preempted` の譲りは飛ばして判定）は赤い点と小さな ⚠ アイコンボタンを出し、既存のエラーレポートModal（LLM貼り付け用）を開く。`GET /api/steward/activity`・`/error-report` と既存の change 購読で更新 |
| [OCR画面の再設計と画像資料](design/ocr-2026-10-17-redesign/README.md) | 画像案を実装し、固定・配布ビルド・ブラウザー・稼働画面を確認。[検証記録](../verification/ocr-redesign-2026-10-17/README.md)。 |
| [旧TODO画面の表示改善](design/todo-artifact-2026-10-24/implementation.md) | 旧TODO画面の実装・固定試験とデザイン資料。後続の依頼項目設計でTODO画面は廃止。 |
| [旧Pipelineの受渡しモーダル](design/pipeline-studio-2026-10-22/handoff-modal-design.md) | 実装・固定・ブラウザー受入を記録。旧Pipeline制作方式は後続で置換。 |
| [agency-note-input-retention-2026-11-15.md](agency-note-input-retention-2026-11-15.md) | 調査メモの根拠保持と確定通知。部分・結合と再起動後の公開API実測まで確認。 |
| [memory-cli-mcp-runtime-2026-11-07.md](memory-cli-mcp-runtime-2026-11-07.md) | 通常起動でのMemory CLI/MCP接続。固定・対象domain・稼働環境の読取り受入を確認。 |
| [larm-context-capacity-contract-fix-2026-11-01.md](larm-context-capacity-contract-fix-2026-11-01.md) | LARM広告容量と実確保容量の照合修正。個別検証と配備後のclaimを確認、後続のProvider準備は別課題。 |
| [camera-image-larm-save-design-2026-10-27.md](camera-image-larm-save-design-2026-10-27.md) | 撮影画像のライブラリ保存。現行の部分・queue結合10件と画面hook3件を再確認。実LARMと実カメラは未確認。 |
| [weather-instant-toolchain-design-2026-10-18.md](weather-instant-toolchain-design-2026-10-18.md) | 天気の即時回答。地名解決・対象選択・失敗などの現在の固定試験と過去の実API確認を記録。旧Routerの記述は当時の設計。 |
| [stock-instant-toolchain-design-2026-10-18.md](stock-instant-toolchain-design-2026-10-18.md) | 株価の即時回答。名前解決・価格・対象選択を現在の固定試験で確認。失敗時にWeb検索へ切り替える旧案は現行実装と異なる。 |
| [unused-code-consolidation-design-2026-11-03.md](unused-code-consolidation-design-2026-11-03.md) | 未使用コード削除と重複の共通化。14domain・レビュー済み。対象外のlive・実機器は未実施。 |
| [usage-dashboard-design-2026-10-31.md](usage-dashboard-design-2026-10-31.md) | 利用状況画面。実装と対象6領域の検証、複数画面幅のブラウザーfixtureを記録。課金を伴う試験・稼働反映は未実施。 |
| [video-generation-2026-11-14.md](video-generation-2026-11-14.md) | 動画生成・保存と画面改訂。固定・ブラウザーと実LARM生成を確認。改訂後の追加実生成は未実施。 |
| [visual-perception-subsystem-design-2026-10-25.md](visual-perception-subsystem-design-2026-10-25.md) | 合意済み・実装済み。OCR・物体認識の「詳細分析」を既存画面へ追加。対象domain検証、実LARMの説明・検索・マスク、実画面の実行・保存結果・マスク切替、無通信60秒での接続解放と取消・再取得を確認。起動待ちtimeoutの試行と、通常YOLO上流・モデル停止の未確認事項は[受入記録](../verification/visual-perception-2026-10-25/README.md)に区別 |
| [Codex の検索による調べもの（web.note）](web-note-codex-search-2026-11-11.md) | 2026-11-11、利用者の決定に基づき実装・固定試験済み（fake の Codex）。`web.search` は残すが選択から外し（`selectable:false`）、Codex SDK + Luna のライブ検索による `web.note` を単発の調べものと agency の調べものの標準にした。実 Codex での確認は未実施 |
| [Pursuit調査結果のMarkdown保存](web-research-markdown-design-2026-11-08.md) | 2026-11-08、合意済み・実装・固定検証済み。担当を切り替えずタイトル付きMarkdownを既存scratchと利用可能なDoclingの `eumenes/research/` へ保存。関連1,558件と最終シナリオ37件、型・buildが成功。一括verifyの既存inventory問題と実接続受入は残る。[検証記録](../verification/web-research-markdown-2026-11-08/README.md) |
| [world-evidence-integration-2026-10-31.md](world-evidence-integration-2026-10-31.md) | World Slice・出典接続の対象改修。固定domain検証済み、意味品質・運用受入は別。 |
| [world-package-adoption-2026-11-07.md](world-package-adoption-2026-11-07.md) | World配布物取込。利用側6領域・移行・読み取りAPIを確認。新規書込み・意味品質は対象外。 |
| [ui-studio-expressive-parts-implementation-plan-2026-10-17.md](ui-studio-expressive-parts-implementation-plan-2026-10-17.md) | 実装・固定試験・ブラウザE2E（§11、13件pass）済み。UI自由制作の表現力拡張（見せる部品とテーマ別picsum画像・紙芝居、状態と式・数式・電卓、図解）。live（実モデル）・実機器は未実施 |
| [ui-studio-history-focus-design-2026-10-18.md](ui-studio-history-focus-design-2026-10-18.md) | 実装・固定試験済み。UI自由制作で、閲覧中は削除ボタンで保存作品を削除（§2）、専門担当のアクティブ中に履歴で選んだ作品を編集対象にする（§3、未保存は確認）。ブラウザE2E・live・実機器は未実施 |
| [ui-studio-one-shot-draft-design-2026-10-18.md](ui-studio-one-shot-draft-design-2026-10-18.md) | サブエージェントの二つの型の設計 §12 に統合して実装・固定試験済み。fixer（`composition-fixer.ts`）、`reply`付きの反映で1ターン1推論、自動の作り直しは無し（`doc.write`は再試行0回）、反映できなかった案の表示と手直し。live・実機は未実施 |
| [subproject-dead-code-cleanup-2026-11-03.md](subproject-dead-code-cleanup-2026-11-03.md) | 未参照コード整理。対象10domain・部分結合・差分点検を完了。対象外の未使用型は別。 |
| [task-pipeline-design-2026-10-22.md](task-pipeline-design-2026-10-22.md) | 旧方式の履歴。2026-11-05のp0-3取込み仕様へ移行。保存済み履歴と適用済みmigrationのみ保持 |
| [todo-completion-notice-design-2026-10-29.md](todo-completion-notice-design-2026-10-29.md) | **2026-11-25 に廃止**（TODO と通知 API・画面は [担当への依頼](toolchain-assignment-as-research-2026-11-25.md) で置き換えた。以下は当時の記録）。合意済み（2026-10-29）・実装済み・fixture検証済み（実機器の受入と、担当外の既存違反・並行作業による verify の停止は未解消）。TODOの完了を読み上げず、完了の取引で `archived` にして Web の通知センターに未読の通知（バナー・未読数・短い通知音・作った物を開く）を出す。会話エージェントは完了を拾わない（agency に `done` を渡さず報告枠を廃止、主会話の Host notice に結果を載せない、State は「通知済み」の一行だけ）。サブエージェントの質問は従来どおり会話で尋ねる。音声再生完了によるアーカイブ確定（replay の played を含む）を削除。TODO画面の進行中の行に「アーカイブ」ボタン（実行中は確認して止めてからアーカイブ） |
| [todo-report-and-archive-work-record-2026-10-27.md](todo-report-and-archive-work-record-2026-10-27.md) | 旧TODOの報告・履歴の記録。後続通知設計と依頼項目設計で置換。 |
| [todo-spoken-report-delivery-design-2026-10-27.md](todo-spoken-report-delivery-design-2026-10-27.md) | 旧TODO読み上げ・配信確定案。2026-10-29に廃止、旧経路は削除済み。 |
| [route-context-design-2026-10-29.md](route-context-design-2026-10-29.md) | local ハーネスの作り直しの計画（2026-10-30）に置き換えた（§2.1 の `## Intent` も消した）。案・合意待ち（2026-10-29 利用者指示）。Ruri の意図判定で、その回の文脈を「会話」「ツール」「今の形」から選ぶ（local・利用者の発言の回だけ）。会話の文脈には担当とツールのことを一切入れず、ツール定義も送らない（固定部分 約2,300 token）。ツールの文脈はサブエージェントのようにツール利用に絞り、会話の履歴・`## Memory`・記憶のツールを入れない（直前の返事を1行だけ State に。固定部分 約3,000 token）。`followup`・閾値未満・判定なしは今の形。記憶の操作は担当にする（ローカル文脈の予算の設計書 §4.1）。LFM が書かない予告はホストが補い（D8）、返事なしの回はホストが一言話す（B） |
| [single-harness-plan-2026-10-31.md](single-harness-plan-2026-10-31.md) | 合意済み（2026-10-31 利用者回答「はいその方針で構いません。coderを使って分担してください。また、レビューも行って改善も行ってください」）。会話のモデルが LARM でもクラウドでも routed の回（Ruri の判定・会話の回・選ぶ呼出し）にする。cloud のハーネス・道具を自分で呼ぶループ・`full` の system・agency の `respond`・評価の cloud 用の組み立てを消し、cloud 前提の試験（約30ファイル・約320件）を選ぶ呼出しの台本に書き直す。段階 U1〜U4 |
| [pipeline-p0-3-integration-2026-11-05.md](pipeline-p0-3-integration-2026-11-05.md) | 現行。検証済み配布物を取り込み、依頼ごとのrequest/steps/outputと既存親子実行へ接続。旧制作・公開・入力展開・extractの経路は撤去。固定試験・残る実環境確認は本文参照 |
| [pursuit-productive-integration-2026-11-10.md](pursuit-productive-integration-2026-11-10.md) | Pursuit productive接続。domain・利用側固定試験と実会話・Markdown保存を確認。 |
| [pursuit-web-research-integration-2026-11-06.md](pursuit-web-research-integration-2026-11-06.md) | Pursuit Web調査統合。実Web・APIと通常会話の追加受入を記録。 |
| [品質ガードレール適正化・軽量化・運用持続可能性 改善計画書](quality-guardrails-and-sustainability-plan-2026-11-22.md) | 第3稿・利用者合意済み・合意範囲すべて実装・fixture 検証済み（§8）。`G1`〜`G6`・`R1`〜`R3`・`S1`/`S1x`/`S2`（全超過 0＋`size-budget.json` 引き下げ更新）・`M3` 再計測・`O2`（`verify:prune --apply` 185.9 MB 回収）・`P1`（19 本撤去・`derivedFrom` 1 本保持）・`P2`・`B0`〜`B3`（`initialGzip` 299,799 B・EUM010 完了）を完了。残りは個別設計書へ分離した 6 項目のみ |
| [memory-world-default-set-proposal-2026-11-07.md](memory-world-default-set-proposal-2026-11-07.md) | MemoryとWorldの利用状態の整理。対象domainの固定検証・承認済みの稼働API反映を確認。 |
| [music-autoplay-work-record-2026-10-31.md](music-autoplay-work-record-2026-10-31.md) | 楽曲の自動再生。部分・結合・domain・ブラウザーfixtureを検証。稼働画面は未確認。 |
| [music-prompt-retention-work-record-2026-10-27.md](music-prompt-retention-work-record-2026-10-27.md) | 楽曲生成promptの保持・リセット。部分・結合・固定ブラウザーを検証。実生成は未実施。 |
| [notification-history-archive-2026-10-30.md](notification-history-archive-2026-10-30.md) | 通知履歴クリア。API・UI実装と部分・結合試験。ブラウザーE2Eは未実施。 |
| [notification-sounds-2026-10-31.md](notification-sounds-2026-10-31.md) | 通知SEと完了音声の設定。固定検証と利用者の聴取確認を記録。実画面への反映は未確認。 |
| [Markdown文書の削除](markdown-document-delete-design-2026-11-07.md) | 後続の利用者提示仕様により、上記ライブラリ拡張へ統合。単件削除案の事前調査を保持。[調査記録](../verification/markdown-document-delete-2026-11-07/README.md) |
| [memory-cli-mcp-package-adoption-2026-11-07.md](memory-cli-mcp-package-adoption-2026-11-07.md) | Memory配布物とCLI/MCPの接続。検証記録の標準domain・結合はpass。稼働済みプロセスへの反映は別。 |
| [memory-integration-2026-11-05.md](memory-integration-2026-11-05.md) | Memory本流統合。対象7領域と実会話で保存・取得・訂正・忘却・再起動後の状態を確認。 |
| [larm-provider-readiness-design-2026-10-25.md](larm-provider-readiness-design-2026-10-25.md) | Provider別準備・部分claim。domain・実接続・稼働APIで検証。音声実機3往復は別。 |
| [Live音声の実装前レビュー](live-voice-design-review-2026-10-31.md) | 実装前の指摘・必要な契約・受入条件の記録。[現行設計](live-voice-design-2026-10-31.md)では製品実装・固定検証済み、本人の機器での3往復は未完了。 |
| [maintenance-refactoring-2026-11-06.md](maintenance-refactoring-2026-11-06.md) | 保守リファクタリング。対象domainと描画比較・差分レビューを記録。本人機器・Provider受入は範囲外。 |
| [image-model-selection-work-record-2026-10-31.md](image-model-selection-work-record-2026-10-31.md) | 画像生成画面のモデル選択とプロンプト保持。domain・実画面・実生成を確認。外部未配備モデルの生成は対象外。 |
| [inspect-source-codex-sdk-design-2026-11-15.md](inspect-source-codex-sdk-design-2026-11-15.md) | Codex SDKによるソース調査。固定・実SDK・ブラウザー検証済み。実機音声は未実施。 |
| [larm-agent-capacity-design-2026-11-01.md](larm-agent-capacity-design-2026-11-01.md) | 会話・エージェント別の接続管理。対象domainと実LARM初回を記録し、追加の503・稼働反映未確認を区別。 |
| [conversation-text-stream-design-2026-11-15.md](conversation-text-stream-design-2026-11-15.md) | 会話本文の生成中表示。固定・ブラウザー・公開API liveを記録。音声実機受入は対象外。 |
| [docling-artifact-on-demand-2026-10-27.md](docling-artifact-on-demand-2026-10-27.md) | Docling画面のオンデマンド準備。固定・domain・ブラウザーfixtureを検証。実接続は未実施。 |
| [dots-messaging-design-and-plan-2026-10-25.md](dots-messaging-design-and-plan-2026-10-25.md) | 合意済み。P0〜P4の機能実装と固定試験・画面試験を実施。既存OAuth・Eventsでメッセージ送信と返答・連携後の要約を受け取る。P5 の実dots受入は試験用の認証で3往復と追加1往復を確認（2026-10-25、§15・[記録](../verification/dots-messaging-2026-10-25/live-acceptance.md)）。全体gateは保留 |
| [dots-no-relay-cleanup-2026-10-25.md](dots-no-relay-cleanup-2026-10-25.md) | 独自relay・未実装同期の撤去。部分・結合・画面と稼働API反映を記録。実dotsは本作業では送信せず。 |
| [conversation-delegation-continuity-2026-11-22.md](conversation-delegation-continuity-2026-11-22.md) | 担当候補・訂正・承認の引継ぎ。固定と実モデル通しを検証。実端末起動・稼働反映は対象外。 |
| [conversation-self-diagnostics-design-2026-11-12.md](conversation-self-diagnostics-design-2026-11-12.md) | 予約の診断と承認後の端末依頼。固定・実会話モデル・隔離Claude Codeで検証。稼働反映は対象外。 |
| [collaboration-task-availability-design-2026-11-12.md](collaboration-task-availability-design-2026-11-12.md) | 汎用Collaborationの旧設計。2026-11-21に公開終了・旧セッション移行し、固定試験と稼働APIを確認。 |
| [compute-toolchain-design-2026-10-20.md](compute-toolchain-design-2026-10-20.md) | 案・合意待ち（§12 Q1〜Q9）。即時計算 `calculate`（mathjs、instant）と、LARM 計算サービス（capability `compute.python.execute`、SciPy・scikit-learn・PyTorch 等）でジョブ実行する計算担当 `compute_python`（command）の2段。LARM 側 API は依頼仕様の案（§4）で未構築 |
| [chat-scroll-optimization-2026-11-15.md](chat-scroll-optimization-2026-11-15.md) | チャット表示とスクロールの改善。部分・Web結合・消音ブラウザーを検証。共通検証の既存違反を別記。 |
| [browser-history-replay-design-2026-10-27.md](browser-history-replay-design-2026-10-27.md) | 合意済み・実装済み・固定試験済み（実際の Brave でのリプレイは未実施）。履歴の詳細モーダルの「リプレイ」で、保存済みのPlaywrightコードを実際のBraveの新しいタブで実行する（LLMを介さない）。host がコードを字句で検査してから Playwright MCP の `browser_run_code_unsafe` で実行し、変数は入力欄の値を埋める。LLMには出さない（安全境界 §4.4 の例外）。実行は `browser_replays` に記録し、履歴の回数を更新する |
| [browser-run-history-design-2026-10-27.md](browser-run-history-design-2026-10-27.md) | 合意済み・実装済み・固定試験済み（実Brave・実LLMの受入は未実施）。完了したブラウザ作業を手順・操作・MCPが返すPlaywrightコード付きで履歴に保存する。依頼や趣向で変わる値（検索語など）は変数として保存し値は残さない。ブラウザ担当はREFERENCEの目録（最大12件）から合う履歴を読み出して優先して使い（Scriptに `historyId` と今回の変数の値を宣言）、許可が要る操作を含まない履歴の変数は同じサイト・同じ用途なら確認なしで入力する。ブラウザ画面に「履歴」タブ（一覧・詳細モーダルでPlaywrightソースの表示・コピー・削除）。ツールチェーン登録によるリプレイは後続 |
| [browser-interact-integration-2026-11-05.md](browser-interact-integration-2026-11-05.md) | 検証用入口へのbrowser interact導入。固定・対象domainと隔離Chrome・HTTPで受入。通常会話への有効化は対象外。 |
| [共同作業サブエージェントの本流導入](collaboration-integration-2026-11-05.md) | 対象10領域と実会話・画面を検証。[検証記録](../verification/collaboration-integration-2026-11-06/summary.json)。後続の[接続案](collaboration-followup-design-2026-11-05.md)は別に追跡。 |
| [agency-autonomy-integration-2026-11-02.md](agency-autonomy-integration-2026-11-02.md) | 実装・tarball再配置・固定モデル結合検証済み。自律調査、結果回収、通常会話への状態提示、保存復元と忘却。最新版で自律調査2件の完了・会話利用・停止指示の反映まで実モデルで確認。発話頻度や長期品質は未測定 |
| [agency-host-system-context-integration-2026-10-31.md](agency-host-system-context-integration-2026-10-31.md) | Agencyへの指示・接続を実装。個別96件と型を検証し、対象外の広域試験失敗を記録。実モデルは未実施。 |
| [agency-interest-growth-integration-2026-11-01.md](agency-interest-growth-integration-2026-11-01.md) | 関心・問いと既存ホストの接続。固定・domain検証と実接続を記録。行動品質の比較と実機器は未実施。 |
| [app-managed-sqlite-design-2026-11-09.md](app-managed-sqlite-design-2026-11-09.md) | アプリ専用SQLiteの管理・削除。固定・ブラウザー・実モデルと実画面の保存／削除を記録。 |
| [audio-routing-work-record-2026-10-20.md](audio-routing-work-record-2026-10-20.md) | 音楽・効果音の3用途と再生・保存。対象domain、ブラウザー、実LARMを検証。実聴取等は未確認。 |
| [avatar-audio-control-2026-11-03.md](avatar-audio-control-2026-11-03.md) | Live2Dと音声入力の連動。部分・結合・domain・消音ブラウザー検証を記録。実Provider・実機器は未実施。 |
| [avatar-motion-adjustment-2026-11-07.md](avatar-motion-adjustment-2026-11-07.md) | Live2Dの動き・足元調整。部分・結合と実モデル描画比較を記録。稼働中画面への反映は未実施。 |
| [avatar-view-adjustment-2026-11-07.md](avatar-view-adjustment-2026-11-07.md) | Live2Dの表示調整と背景色。固定・domain・消音ブラウザー検証を記録。 |
| [larm-connection-retention-design-2026-10-18.md](larm-connection-retention-design-2026-10-18.md) | 画面表示中の既存Profile利用依頼POSTを実装。backend403件・Web48件成功。同じConnectionを実接続で6分保持・停止後300秒で解放。利用者の再起動後に稼働反映と実画面の接続済みを確認（§12）。認証・自動解放設定は変更なし |
| [artifact-form-direct-toolchain-design-2026-10-23.md](artifact-form-direct-toolchain-design-2026-10-23.md) | 合意済み・実装・固定試験済み（§8）。ブラウザE2E・live・実機器は未実施。画像・楽曲の画面フォームからの送信に担当IDを付け、メインエージェントの担当選択を通さず、その担当の専門エージェントへ依頼文を直接渡す。画像の画面で曲が作られた障害（run `5b08cd43`）の対策 |
| [サーバー先行起動の設計](server-listen-first-startup-design-2026-11-07.md) | 2026-11-07、合意済み（利用者回答「はい。」）・L1〜L3 実装済み・fixture 検証済み（bun 529件・vitest 92件、型0件）。実機の再起動確認は未実施。HTTP を最初に listen し、復旧・開始の間は「起動中」（token 付き status は 200 `phase:"starting"`、他は 503 `server_starting`）だけを返す。準備完了で `server.reload` により本来のアプリへ差し替える。復旧・開始の順序と fail-closed は不変。Web は ready まで起動中の表示、CLI は 503 を受けたら最大60秒待って同じ要求を送り直す |
| [cli-chat-mode-design-2026-10-31.md](cli-chat-mode-design-2026-10-31.md) | CLI対話モード。固定・結合試験とCLI実接続2往復を記録。実ブラウザ・実LLM制作は未実施。 |
| [pursuit-eumenes-live-routing-2026-11-06.md](pursuit-eumenes-live-routing-2026-11-06.md) | 調査担当の振り分けと報告表示。個別試験・実会話・消音ブラウザーで確認。 |
| [research-note-levels-and-okf-design-2026-11-15.md](research-note-levels-and-okf-design-2026-11-15.md) | 調査メモの段階と全文保存。固定・実モデル・ブラウザー検証を記録。全体試験の阻害は別途記録。 |
| [01-tasks-and-queue.md](01-tasks-and-queue.md) | 委任タスクの永続台帳。実装とfixture、レビュー再試験を本文に記録。会話配送・モーダル・実CLIは後続計画 |
| [ocr-larm-connectivity-request-2026-10-17.md](ocr-larm-connectivity-request-2026-10-17.md) | OCRの正式入口の依頼。Macからの設定保存と画像・動画・取消の受入は [検証記録](../verification/ocr-mac-gateway-2026-10-17/README.md) |
| [request-url-boundary-design-2026-10-17.md](request-url-boundary-design-2026-10-17.md) | 依頼文のURLは「、」「。」で区切る（U2）。`request-urls.test.ts` で確認。助詞直結（U1）は対応しない |
| [toolchain-specialist-dialogue-implementation-plan-2026-10-17.md](toolchain-specialist-dialogue-implementation-plan-2026-10-17.md) | 専門担当への共通切替とUI自由制作の対話編集。実装と固定試験を§15に記録。ブラウザE2E・実モデル・実機器は未実施 |
| [toolchain-specialist-dialogue-p0-contract-2026-10-17.md](toolchain-specialist-dialogue-p0-contract-2026-10-17.md) | 上記の型契約。コードで固定済み。実モデルの容量測定は未実施 |
| [kanban-planning-ui-2026-10-17.md](kanban-planning-ui-2026-10-17.md) | 未着手＋Planning、担当ロゴ、横並び。domain試験と静的描画を記録。稼働中画面のE2Eはサーバー未許可のため未実施 |
| [notification-banner-collapse-2026-10-17.md](notification-banner-collapse-2026-10-17.md) | 通知カードは8秒でバーへ収納。部品試験が期限・バッジ・既読副作用なしを固定している。ブラウザE2Eは未実施 |
| [image-larm-connection-2026-10-17.md](image-larm-connection-2026-10-17.md) | 画像生成は接続応答の pending／probing／ready から開始。Providerのready待ちはProvider経路だけ。固定試験と実モデルの通しを記録 |
| [improvement-plan-2026-10-09.md](improvement-plan-2026-10-09.md) | 前回の改善実装計画。全 WP 完了、`verify:all` 成功を実施記録に記載 |
| [settings-screen-implementation-plan.md](settings-screen-implementation-plan.md) | 設定画面とクラウド自動フォールバック。実装・統合検証済み。実クラウドと実機器の受入は [検証記録](../verification/settings/README.md) のとおり未実施 |
| [project-evaluation-2026-10-09.md](project-evaluation-2026-10-09.md) | プロジェクト評価(2026-10-09) |
| [toolchain-web-research-implementation-plan-2026-10-09.md](toolchain-web-research-implementation-plan-2026-10-09.md) | 会話からの調査 toolchain の実装計画 |
| [queue-scheduler-implementation-plan.md](queue-scheduler-implementation-plan.md) | queue・scheduler の実装計画 |
| [queue-scheduler-progress.md](queue-scheduler-progress.md) | 同進捗 |
| [continuity-bookmarks-preimplementation-plan.md](continuity-bookmarks-preimplementation-plan.md) | continuity ブックマークの実装前計画 |
| [excalidraw-artifact-2026-10-14.md](excalidraw-artifact-2026-10-14.md) | Excalidraw の iframe 編集。実装・`verify --domain excalidraw --domain artifact` 通過・正式接続の live 記録（[artifact-2026-10-14.json](../verification/excalidraw-live/artifact-2026-10-14.json)）あり |
| [larm-multimodal-contract-inquiry-prompt-2026-10-13.md](larm-multimodal-contract-inquiry-prompt-2026-10-13.md) | LARM 画像入力契約の問い合わせ Prompt。回答を受けた契約（MIME・入力予算）を `larm/contracts/chat-input.ts` に実装済み |
| [ruri-sentence-language-tts-implementation-plan-2026-10-12.md](ruri-sentence-language-tts-implementation-plan-2026-10-12.md) | 廃案（2026-10-16）。Ruriの文章全体ja/en二分類は [正規表現判定](regex-speech-language-routing-plan-2026-10-16.md) に置換。接続記録は検証記録に残す |
| [openui-artifact-free-creation-implementation-plan-2026-10-14.md](openui-artifact-free-creation-implementation-plan-2026-10-14.md) | 旧UI自由制作の実装・検証記録。一回生成方式は2026-10-17に廃案とし、[専門担当との対話編集計画](toolchain-specialist-dialogue-implementation-plan-2026-10-17.md)で置換済み（旧コードは削除） |
| [music-playback-work-record-2026-10-11.md](music-playback-work-record-2026-10-11.md) | 保存曲の検索・再生。実装・固定試験・live・`verify:all` を記録し、残作業なし。実スピーカーの聴取は対象外 |
| [music-toolchain-work-record-2026-10-11.md](music-toolchain-work-record-2026-10-11.md) | 楽曲生成 toolchain。作業単位10で Opus・実生成・全体回帰まで記録。再生分離は playback 記録 |
| [music-generation-ui-work-record-2026-10-11.md](music-generation-ui-work-record-2026-10-11.md) | 生成UI。個別検証完了。全体gateは担当外のログ試験 |
| [music-desktop-work-record-2026-10-11.md](music-desktop-work-record-2026-10-11.md) | デスクトップ配置。部品・結合・保存音声の画面確認まで記録 |
| [singleton-music-artifact-work-record-2026-10-12.md](singleton-music-artifact-work-record-2026-10-12.md) | 生成と playlist の固定2画面。個別検証完了。全体gateは担当外の書式 |
| [chat-image-attachments-implementation-plan-2026-10-13.md](chat-image-attachments-implementation-plan-2026-10-13.md) | チャット画像添付。実装と部分・ブラウザ・実LARMを記録 |
| [chat-image-attachments-work-record-2026-10-13.md](chat-image-attachments-work-record-2026-10-13.md) | 上記の実装記録 |
| [image-toolchain-work-record-2026-10-13.md](image-toolchain-work-record-2026-10-13.md) | 画像生成 toolchain。固定試験・実LARM・UI受入を記録 |
| [image-ui-design-implementation-2026-10-13.md](image-ui-design-implementation-2026-10-13.md) | 承認デザインの画像UI。部分・結合・ブラウザ・保存画像表示を記録 |
| [image-embedded-implementation-2026-10-13.md](image-embedded-implementation-2026-10-13.md) | アーティファクト枠内表示。画面確認まで記録 |
| [image-delete-implementation-2026-10-13.md](image-delete-implementation-2026-10-13.md) | 画像削除。固定試験とブラウザ確認を記録 |
| [ocr-artifact-design-2026-10-14.md](ocr-artifact-design-2026-10-14.md) | OCR画面。実装と固定試験を記録。実gatewayと物理カメラは検証記録で未検証 |
| [ocr-llm-correction-design-2026-10-14.md](ocr-llm-correction-design-2026-10-14.md) | OCR補正案。実装と固定試験を記録。実LARMの品質受入は未実施 |
| [object-recognition-work-record-2026-10-13.md](object-recognition-work-record-2026-10-13.md) | 物体認識。固定試験と正式gatewayの実接続を記録。実カメラは未実施 |
| [excalidraw-work-record-2026-10-13.md](excalidraw-work-record-2026-10-13.md) | Excalidraw作業記録。実接続・MacBook・実LLMの受入を記録 |
| [timer-artifact-implementation-plan-2026-10-09.md](timer-artifact-implementation-plan-2026-10-09.md) | 会話タイマーの着手前手順。製品実装は後続の timer / clock 記録が正本 |
| [timer-ui-redesign-2026-10-12.md](timer-ui-redesign-2026-10-12.md) | 時計UI。個別検証完了。全体gateは担当外の size 制限 |
| [timer-launcher-work-record-2026-10-12.md](timer-launcher-work-record-2026-10-12.md) | タイマー入口の常設。個別検証と全体gateを記録 |
| [clock-workspace-compact-2026-10-13.md](clock-workspace-compact-2026-10-13.md) | コンパクト配置・ストップウォッチ・一時停止。個別検証を記録 |
| [settings-voice-input-implementation-2026-10-13.md](settings-voice-input-implementation-2026-10-13.md) | 音声と入力の設定移行。部分・結合・ブラウザ確認を記録 |
| [google-account-settings-2026-10-14.md](google-account-settings-2026-10-14.md) | Google接続・解除。固定試験とブラウザ確認を記録。実同意画面は未実施 |
| [light-spirit-skeletal-animation-plan-2026-10-14.md](light-spirit-skeletal-animation-plan-2026-10-14.md) | 光のアバターの骨格アニメーション。実装と fixture 検証を記録。実機GPUの目視は未実施 |
| [memory-steward-implementation-plan-2026-10-14.md](memory-steward-implementation-plan-2026-10-14.md) | 記憶担当。実装、fixture、live の主要シナリオを記録。製品DBを戻す復元など一部 live は fixture のみ |
| [memory-package-adoption-2026-10-16.md](memory-package-adoption-2026-10-16.md) | Memoryパッケージの Seed 接続。実装、固定試験、本体への28件登録を記録 |
| [memory-activation-implementation-plan-2026-10-13.md](memory-activation-implementation-plan-2026-10-13.md) | 記憶担当計画が置換。着手前の「未実装」は archive 注記のとおり |
| [world-reference-integration-2026-10-16.md](world-reference-integration-2026-10-16.md) | 収集資料台帳。隔離検証と本体 Seed 984件の投入を記録。通常起動を止めていた Web ツール版競合は別作業 |
| [research-route-learning-implementation-plan-2026-10-09.md](research-route-learning-implementation-plan-2026-10-09.md) | 廃止（2026-10-12）。`research-routes` を削除し toolchain-history へ置換 |
| [research-route-learning-implementation-tasks-2026-10-09.md](research-route-learning-implementation-tasks-2026-10-09.md) | 上記のチェックリスト。経路削除につき廃止 |
| [web-search-target-2026-10-11.md](web-search-target-2026-10-11.md) | 旧目標（quick@2 / search@1）。公開中は guided の recipe@4 / search@4 |
| [web-search-repair-implementation-plan-2026-10-11.md](web-search-repair-implementation-plan-2026-10-11.md) | 旧契約の A〜D。コードは入り、単発 live は失敗。経路は guided へ置換 |
| [toolchain-set-routing-design-2026-10-12.md](toolchain-set-routing-design-2026-10-12.md) | 定形セット P0〜P4 は実装済み。その後 guided へ進んだ |
| [conversation-and-research-simplification-plan-2026-10-10.md](conversation-and-research-simplification-plan-2026-10-10.md) | 調査の親子関係と Luna 接続は実装済み。live を含む P5 は未完了 |
| [research-and-history-tools-implementation-plan-2026-10-10.md](research-and-history-tools-implementation-plan-2026-10-10.md) | P0〜P5 と全体検証は通過。実モデル再受入は記録上未完了 |
| [world-steward-implementation-plan-2026-10-14.md](world-steward-implementation-plan-2026-10-14.md) | World と steward の接続。fixture 通過。live は一部 |
| [world-research-subagent-2026-10-15.md](world-research-subagent-2026-10-15.md) | World 照会を調査担当へ移した設計。fixture 通過。live は修正後に2問合格 |
| [regex-speech-language-routing-plan-2026-10-16.md](regex-speech-language-routing-plan-2026-10-16.md) | 日英区間の振り分けは[2026-12-15 に廃止](../single-tts-2026-12-15.md) |
| [settings-openui-redesign-2026-10-12.md](settings-openui-redesign-2026-10-12.md) | 設定入口の全体設計。旧 `SettingsPage` は削除済み |
| [settings-openui-definition-storage-2026-10-12.md](settings-openui-definition-storage-2026-10-12.md) | 設定項目の保存先設計。データドリブン設定が後続の実装 |
| [settings-data-driven-design-2026-10-14.md](settings-data-driven-design-2026-10-14.md) | P1〜P4 の実装記録あり。実 LARM の接続確認は未実施 |
| [timer-data-driven-ui-acceptance-design-2026-10-13.md](timer-data-driven-ui-acceptance-design-2026-10-13.md) | タイマーのデータドリブン設計。実装は契約書側 |
| [timer-data-driven-implementation-contracts-2026-10-13.md](timer-data-driven-implementation-contracts-2026-10-13.md) | 固定契約は実装済み。自然言語 pilot は 12 run 中 success 0（旧 UI も 0/3） |
| [openui-artifact-foundation-plan-2026-10-09.md](openui-artifact-foundation-plan-2026-10-09.md) | P0/P1 ショーケース。P2 以降は後続アーティファクトで製品に入った |
| [provider-playground-design-2026-10-09.md](provider-playground-design-2026-10-09.md) | サービス試用の設計。実装と `verify:all` は検証記録 |
| [provider-playground-image-prompt-2026-10-09.txt](provider-playground-image-prompt-2026-10-09.txt) | 設計画像の生成プロンプト |
| [claude-agent-sdk-session-plan-2026-10-15.md](claude-agent-sdk-session-plan-2026-10-15.md) | セッション継続と課金経路。コードに接続済み。live のキャッシュ受入は文書に無い |
| [llm-native-implementation-plan-2026-10-10.md](llm-native-implementation-plan-2026-10-10.md) | S1〜S7 は実装。通し試験は記録済み。live は未合格 |
| [llm-native-remaining-domains-implementation-plan-2026-10-10.md](llm-native-remaining-domains-implementation-plan-2026-10-10.md) | Goals と World の対象修正。fixture と `verify:all` は通過。live は未実施 |
| [dots-script-mvp-implementation-plan-2026-10-10.md](dots-script-mvp-implementation-plan-2026-10-10.md) | 単体スクリプトは実 dots で成功。OAuth と製品統合は別計画 |
| [dots-toolchain-agent-skill-implementation-plan-2026-10-10.md](dots-toolchain-agent-skill-implementation-plan-2026-10-10.md) | 製品側の実装と隔離試験は実施。実 dots の製品受入は未実施 |
| [laya-voicevox-avatar-plan.md](laya-voicevox-avatar-plan.md) | 接続した範囲の話し方とアバター同期は実装済み。拡張案は未実装 |
| [memory-system-incremental-adoption-concept.md](memory-system-incremental-adoption-concept.md) | 初期の接続構想。記憶担当と Seed 接続が後続 |
| [test-environment-migration-plan-2026-10-14.md](test-environment-migration-plan-2026-10-14.md) | 初回範囲 A・B・M は検証記録どおり。snapshot と affected は後続 |
