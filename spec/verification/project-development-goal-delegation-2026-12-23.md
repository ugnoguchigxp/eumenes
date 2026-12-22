# 案件画面を開かない開発依頼の実装と検証

[実装計画](../project-development-goal-delegation-2026-12-23.md)に基づき、通常の文章と確定済みの音声認識結果を、一般会話に保存する前に案件の受付で判断する。開発目標を受け付けたら前景の返信を完了し、案件ジョブが内部調査、差分評価、必要に応じた外部調査、事前設計を担当ごとに実行する。最終計画は選択済みの CLI に渡す。[会話受付](../../api/application/projects/consultation-dialogue.ts)・[役割の記録](../../api/domains/projects/repository/preparation-progress.ts)

案件の進捗照会では返答時の現行状態を読み、準備ジョブや CLI を増やさない。計画は元の会話に一度提示し、文書への参照を付ける。正式登録を明示した場合と既存の登録目標を指定した場合は目標の版を案件の依頼に結び、登録目標の自動着手を止める。実装を含む目標では、現行計画の提示時点で目標を終了扱いにしない。[計画の提示](../../api/domains/projects/consultation-plan.ts)・[登録目標との連携](../../api/application/agency/project-goals.ts)

## 実接続

隔離した一時 DB と作業先を使用した。LARM 設定は保存済みのものを backend で読み、合成した日本語音声を通常の確定 ASR 受付へ渡した。試験中の返答は WAV と文単位の本文を照合し、音声は端末のスピーカーへ出していない。各試行で受付は案件画面・案件文書・直接発注を経由せず、計画作成は同じ会話で依頼した。試験中の CLI の起動許可は隔離先に限定した。[再現スクリプト](../../scripts/project-development-live.ts)

| 入力 | 担当 | 結果 |
| --- | --- | --- |
| 文章 | Claude Code | 内部調査中の進捗回答、内部調査・差分評価・事前設計の完了、計画提示と専用セッションの終了を確認。 |
| 文章 | Codex | 内部調査中の進捗回答、内部調査・差分評価・事前設計の完了、計画提示と専用セッションの終了を確認。 |
| 音声 | Claude Code | 目標の受付、調査中の進捗質問、計画提示後の照会の3往復で、確定ASRと返答音声を確認。事前準備の役割と会話の計画提示を照合した。 |
| 音声 | Codex | 同じ3往復で確定ASRと返答音声を確認。調査中の回答、事前準備の役割、実際の計画提示を照合した。 |

4試行とも、外部検索は依頼どおり省略した。役割別の実行 ID、選んだ CLI セッション各1件、計画提示、元の会話への通知を照合した。実装と検証用コマンドの起動は0件で、調べた CLI の保管領域で依頼内容やネイティブセッション ID が一致した履歴は0件だった。

進捗の判定と調査が重なった試行では、LARM の受付が時間切れになるケースがあった。試行を直列にし、役割と進捗の対象を明示した上で改めて確認した。音声の対象は発話を確定して送る通常モード。別機能の Live 音声会話、実機のマイク・スピーカー、実案件の作業フォルダー別の CLI 起動許可は未検証。[公開条件](../project-development-goal-delegation-2026-12-23.md#6-受入条件と検証)

## 固定試験と回帰

- 固定コピーで `projects`、`dialogue`、`voice-dialogue`、`capabilities`、`development-supervision`、`coding` の `bun run verify` が合格した。Bun 1,735件、Web 147件が合格し、Bun の3件は既存条件でスキップされた。検証の前後で入力の指紋が一致した。[検証レポート](../../verification-reports/runs/2026-12-22T22-47-24-341Z-40a82cad-8872-47d2-b7e0-cb2379aa6ad1/report.json)
- 案件画面なしの結合試験で、バックグラウンド準備中に前景の進捗照会を返し、同じ計画と通知を再発行しないことを確認した。作業先が未登録の段階では準備を起動せず、登録済み作業先の回答後に一件だけ起動する。正式な登録目標から別案件への重複開始も拒否する。[結合試験](../../api/application/projects/consultation-reliability.test.ts)
- Chromium で既存の案件画面からの相談、計画、了承と通常会話への復帰を確認した。[Chromium 試験](../../tests/browser/projects.spec.ts)
- 案件ツールチェーンの第4版は bundle 検査に合格し、空の試験DBで初回登録できた。管理下の開発環境は `bun run dev:apply` で API と Web の反映を確認した。[案件 bundle](../../api/domains/capabilities/bundles/projects.bundle.json)
- 目標ドメインを含む検証では既存の作業時間上限の試験が残る。試験は90,001 msの設定を拒否すると期待し、現在の登録スキーマは1,800,000 msまでを許容する。単独実行でも再現した。[該当試験](../../api/application/agency/goal-capability-selection.test.ts#L74)・[現行スキーマ](../../api/application/agency/goal-workspaces.ts#L29)

この回の実接続は計画提示まで。明示了承後の両CLIにおける実装・不合格検出・修正・再検査の記録は前段にある。外部調査が必須の場合と、通常会話の分類精度・待ち時間の改修前後比較は今回の4試行の対象外。[前段の実接続](project-development-preparation-2026-12-22/implementation.md)
