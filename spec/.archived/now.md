# 整理前の「今すぐやる」

2026-12-09 更新。[残件目録](README.md) の95行と目録外の個別文書9本を確認し、[現行仕様の残件](current-reference-gaps.md) と [EUM の全体課題](../project-issues-2026-11-06.md#一覧) も参照した。同じ結果を求める計画は一つの作業にまとめた。

以下は2026年12月9日の再評価前の記録。実装の進捗は [現在の「今すぐやる」](../now.md)、外部依存と受入は [旧残件目録](README.md#待ち条件と保留案) で参照できる。

## 次に着手する

### 会話と仕事の継続

- [ ] 会話で既存の依頼を特定し、変更が稼働中の担当に一度だけ届くことを固定試験で確かめる。既存試験には未着手時の変更拒否がある。 [担当への依頼 §4.4](toolchain-assignment-as-research-2026-11-25.md#44-assignment-ツールwork-を置き換える) · [既存試験](../../api/application/agency/always-on-assignments.test.ts)
- [ ] 独立した二つの依頼、先行結果が必要な二つの依頼、確認質問への返答を現行の担当経路に当て、各作業の受付・質問先・部分結果が追える固定ケースを整える。 [EUM001・002・004・006](../project-issues-2026-11-06.md#一覧) · [会話と Pipeline の改善計画](grok-improvement-plan-1-dialogue-pipeline-2026-11-17.md)
- [ ] 担当の完了や失敗の報告が、元の会話で根拠と成果物リンクを持ち、読込み直しても開ける条件を照合する。調査・画像・音楽のうち現行の固定試験が足りない箇所を記録する。 [Agency 全行動](agency-general-action-design-2026-11-07.md) · [依頼経路の第2段](toolchain-assignment-stage2-implementation-2026-11-25.md)
- [ ] 取消後の採用を調べる。音声入力・専門担当・バックグラウンドごとに、結果を確定する箇所と既存の固定試験を照合し、通常テキスト会話で使う仕組みを適用できる箇所を特定する。 [SQLite での採用と取消](inference-adoption-sqlite-design-2026-12-04.md) · [状態と復旧の改善計画](grok-improvement-plan-2-state-recovery-2026-11-17.md)
- [ ] Claude Code の端末イベントと通常の実行照会を照合する。停止・手動訂正・完了の後に会話へ渡る状態と、温存復旧時の固定試験で未確認の組合せを確認する。 [対話端末のイベント](claude-code-events-for-conversation-agent-design-2026-12-06.md) · [Claude Code 専任担当](claude-code-managed-task-design-2026-11-15.md)
- [ ] Codex SDK の仕事を固定データで復元し、実行 ID・イベント番号・結果の参照が残るかを、現行の公開操作と P5 の期待値で照合する。 [Codex SDK の画面と仕事](codex-sdk-task-artifact-plan-2026-10-14.md) · [EUM014・022](../project-issues-2026-11-06.md#一覧)
- [ ] 会話から失敗記録を調べるとき、CLI・Web・担当への引き継ぎで同じ run の原因と結果に辿れるかを固定データで照合する。 [会話デバッグ診断](conversation-debug-diagnostics-implementation-plan-2026-11-15.md) · [障害の引き継ぎ](conversation-markdown-and-error-handoff-design-2026-11-28.md)

### 目標・記憶

- [ ] Agenda の目標と登録目標に残る条件を照合する。登録枠・許可・質問・再開を公開 API と検証記録で比較し、実際に残る操作を特定する。 [Agenda 目標統合](agenda-goals-integration-2026-11-21.md) · [登録目標の実装手順](registered-goal-autonomy-implementation-2026-11-23.md)
- [ ] 発話が始まったときの待機中推論の停止と、Agenda の取込後に設定変更した場合の予約状態を確認する。実際の読み上げは実機器の受入に引き継ぐ。 [待機中思考の実装記録](../.archived/goal-idle-deliberation-redesign-2026-11-26.md#9-実装の対応2026-11-26) · [Agenda 取込](agency-agenda-integration-2026-11-11.md)
- [ ] 撤回した発言に由来する記憶・文書・目標が、現在の操作口で参照できなくなるかを固定データで確認する。保存された記録と再開後の採用をそれぞれ調べる。 [EUM017](../project-issues-2026-11-06.md#一覧) · [会話から調査メモを探す](agency-note-search-implementation-plan-2026-12-07.md)
- [ ] 長期記憶と World の現行経路で、根拠の取得、訂正の反映、仕事への引き継ぎを評価する固定ケースを揃える。以前の評価結果と現行対応を照合し、基準計測の欠測を明記する。 [記憶の層の再設計](memory-architecture-redesign-2026-11-22.md) · [EUM015・016](../project-issues-2026-11-06.md#一覧)
- [ ] 埋込み索引の移行と検索の標準検証を再確認する。隔離環境で成功した検索と、以前の一括検証で失敗した検査を同じ条件で照合する。 [埋込み索引移行](larm-embedding-index-migration-2026-11-21.md)
- [ ] 自律性改善 P1 の観測を現行の Agency と照合する。P0 の固定結果を基準に、介入回数・待ち時間・欠測を比べられる項目を確定する。 [P0・P1 実装・計測計画](agency-shadow-p0-p1-implementation-request-2026-11-05.md) · [EUM018・030](../project-issues-2026-11-06.md#一覧)

### 音声・アバター

- [ ] 音声の初回再生までの待ちを既存の計測記録で確認する。生成・音声の受信・再生開始のうち計測で確かめられた区間と、次に測る区間を記録する。 [再生報告の遅延と会話体験の再点検](tts-ack-latency-2026-11-15.md)
- [ ] 完了音声が重なる原因を調べる。保存された再生イベントと現在のブラウザーの再生権・自動再生経路を照合し、同一結果が二重に登録または再生される条件を絞る。 [完了音声の重複調査](completion-audio-duplication-2026-10-31.md)
- [ ] 返信の遅延、調査の失敗、再生中の取消を固定条件で照合し、先読みした音声の廃棄と、利用者に届く失敗の説明を確認する。 [TTS の先行再生](tts-async-clause-playback-2026-11-15.md) · [調査失敗と先読み](research-failure-reply-and-readahead-2026-10-17.md)
- [ ] 通常応答の感情とアバター表情を現行の固定データで照合する。発話の途中と終了時に何が適用されるか、既存の試験がカバーする範囲を記録する。 [Agency 感情](agency-emotion-design-2026-10-24.md) · [アバター表情の文脈](avatar-expression-context-design-2026-10-09.md)
- [ ] 日本語音声の発話途中の無音と文字起こしの結合を、既存の固定入力で確認する。分割が発生する条件と、会話への誤送信を防ぐ境界を測る。 [2026年12月9日の判定](../../reports/spec-implementation-todo-review-2026-12-09.md#作業リスト35件の判定)

### 調査・ブラウザー

- [ ] ブラウザーで選んだタブが、撮影・ページ操作・会話での説明まで同じタブに結び付くかを固定データで確認する。接続の改訂後とタブを閉じた場合も扱う。 [ブラウザータブ担当](browser-tabs-toolchain-design-2026-10-18.md) · [画面状態と資源調査](artifact-state-and-resource-research-design-2026-11-15.md)
- [ ] サービス内検索の既存ケースと現行の検索・結果表示を照合する。検索先の操作と採用した結果・出典が繋がっていることを、固定ページで確認する。 [サービス内検索](browser-service-search-design-2026-10-21.md)
- [ ] 短い確認と長考調査の現在の経路を既存記録で比較する。最初の有用な表示、完了までの時間、出典と主張、費用を取れる区間を揃える。 [調査経路の性能](research-routing-performance-2026-11-08.md) · [EUM007〜009](../project-issues-2026-11-06.md#一覧)
- [ ] 調査の取得・再利用と担当選択を現行の経路に照らす。旧計画のうち、重複取得、検証中の失敗、適切な担当を選べない条件が現在も残るかを固定データで切り分ける。 [Web 取得・キャッシュ](web-research-cache-implementation-plan-2026-10-09.md) · [担当検索と選択](toolchain-search-choice-design-2026-10-30.md)
- [ ] Skill レビューとローカルレビュー取込の期限切れを、保存済みの結果と固定試験で切り分ける。入力、レビュー実行、結果の取込のどこまで届いたかを記録する。 [Skill によるレビュー](skill-based-review-design-2026-11-14.md) · [ローカルレビュー取込](local-review-intake-plan-2026-10-30.md)

### 文書・画像・成果物

- [ ] 会話で見つけた調査メモを共同編集へ渡す経路を照合する。元資料への参照と編集する原文が保たれることを、現行の Markdown と Docling の固定データで確認する。 [Markdown 共同編集](markdown-collaboration-full-bundle-design-2026-11-07.md) · [会話からの文書化](conversation-markdown-and-error-handoff-design-2026-11-28.md)
- [ ] 保存した成果物を会話と Artifact から開き直す経路を確認する。旧い固定タブの扱いと、検索・読取り・開く操作の固定試験で未確認の種類を照合する。 [リソース URI](resource-uri-implementation-plan-2026-10-25.md) · [生成画像・音楽の配達](generated-media-delivery-design-2026-11-15.md)
- [ ] 画像添付が対応する推論経路に渡ることと、能力を公開しない接続での既存の扱いを確認する。設定を変えず、既存 fixture での対応表を揃える。 [クラウド画像入力](cloud-image-input-implementation-plan-2026-11-07.md)
- [ ] OCR 補正で文字・数値・指定範囲を保持するケースを現行の出力契約と照合する。過去の失敗例から、実モデルの再評価に使う固定入力と期待値を残す。 [OCR 補正・範囲・QR](ocr-correction-region-qr-design-2026-10-25.md) · [EUM023](../project-issues-2026-11-06.md#一覧)
- [ ] 既存の3D生成で保存した GLB の参照、結果不明からの再照会、取消後の不採用を確認する。実 LARM の完成確認に先立ち、足りない固定ケースを特定する。 [3D 命令の準備](model3d-command-readiness-fix-2026-10-31.md) · [3D モデル生成](instant-3d-model-toolchain-design-2026-10-18.md)
- [ ] Forma の CAD 画面で下書きと保存済みモデルが切り替わる条件を現行試験と照合する。別会話の下書きと混ざる場合に再現する条件を固定データで確かめる。 [Forma の実装結果と残件](forma-parametric3d-toolchain-design-2026-12-06.md#11-実装結果2026-12-06)

### 性能・運用・検証

- [ ] 長い会話、時間を空けた再開、忘却後の要約への反映を、最新の入力仕様と既存の圧縮試験で照合する。過去の追試で失敗したケースを現行の固定入力で再確認する。 [広いコンテキストの設計](wide-conversation-context-design-2026-12-04.md) · [キャッシュと圧縮](conversation-cache-compaction-and-history-design-2026-11-22.md)
- [ ] 通常会話の判断、推論、採用までの所要と入力量を、既存のログ・計測手順から揃える。履歴・ツール・状態の大きさを計測し、次の比較に使う基準を残す。 [会話の性能改善](conversation-agent-performance-improvement-plan-2026-11-21.md) · [トークン効率と負債](conversation-agent-token-efficiency-and-debt-plan-2026-11-22.md)
- [ ] LARM 接続の再利用、キャッシュ、再確保時の音声経路を現行の記録と固定ケースで照合する。従来の実接続で完了した条件と、今の接続で再確認する条件を特定する。 [LARM 接続キャッシュ](larm-connection-cache-design-2026-10-25.md) · [メイン接続再利用](larm-main-reuse-fix-2026-11-01.md)
- [ ] 全 domain の検証で残る警告を現在の作業差分と照合し、対象を固定したうえで再実行する。文書保存、会話担当の切替、依頼経路の全体確認に再利用する。 [Markdown と LARM 文書](markdown-larm-documents-integration-2026-11-07.md) · [Agency の統合計画](agency-always-on-integration-plan-2026-11-08.md)
- [ ] 依存の採用版と実際に利用する経路を照合し、更新判断が残るものを整理する。 [EUM026](../project-issues-2026-11-06.md#一覧)
- [ ] README・仕様索引の古い受入状態を、後続の実装と検証記録に照合する。次に実施する検証や採否判断が追える参照に更新する。 [EUM028・031](../project-issues-2026-11-06.md#一覧) · [旧改善計画の第2版](improvement-plan-2026-10-10-r2.md)

## 完了

- [x] 画像・音楽の空き待ち中も同じ会話の次の発言に応答でき、生成は待機中のまま再送が発生しないことを固定試験で確認した（T7）。 [検証結果](larm-capacity-wait-design-2026-11-01.md#10-画像音楽の-t7t8-固定検証2026-12-09)
- [x] 画像・音楽の空き待ち中に一時 DB を開き直してもジョブと次回時刻が保持され、時刻に達したら一度だけ再送して完了することを固定試験で確認した（T8）。 [検証結果](larm-capacity-wait-design-2026-11-01.md#10-画像音楽の-t7t8-固定検証2026-12-09)
- [x] 登録目標の設計メモの保存・許可経路を照合した。現行の生成処理は新しい ID と本文の digest を記録する。同一 ID への別本文の再登録拒否と、別の設計 ID を指定した許可の拒否を含む既存固定試験 26 件が合格。 [設計メモの生成・保存](../../api/application/agency/goal-design-documents.ts) · [設計メモの版照合](../.archived/goal-memory-tool-integration-design-2026-11-29.md#61-独立レビュー2026-11-291-回)
- [x] 文書保存に関わる `markdown`・`docling` の標準検証を再実行した。初回に失敗した登録試験 2 件は、試験で使う対応担当の一覧に `parametric3d` を加えて解消した。対象の標準検証は backend 128 件、Web 56 件、DesignSystem 56 件が合格。 [初期登録の試験](../../api/application/toolchain/capability-seed.test.ts) · [Markdown と LARM 文書の設計](markdown-larm-documents-integration-2026-11-07.md)
