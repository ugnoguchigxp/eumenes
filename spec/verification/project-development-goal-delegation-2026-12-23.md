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

## レビューで見つかった調査経路の修正

- Git 作業先は原典の一覧を作ってから、選択したファイルと評価の対象だけを上限付きで読む。Eumenes の `3945eddd` を基準とする作業ツリーでは、対象候補6,113件を索引化し、原典を取得できた。6,001件を含む別の Git 試験先でも確認した。[作業先の索引](../../api/application/projects/preparation-source.ts)・[回帰試験](../../api/application/projects/preparation.test.ts)
- 内部調査では必要なシンボルの周辺を追加で読み、発行済みの範囲に行・シンボル・短い引用があることを照合する。412行目の原典を採用し、同じ行を見ていない回答を未確認に分けることを確認した。計画担当にも事前設計が引用した範囲の読み直しを求める。[内部調査](../../api/application/projects/preparation-investigation.ts)・[計画の採用](../../api/application/projects/prepared-planner.ts)
- 再試行は前回の依頼範囲・担当・検索可否を引き継ぐ。検索禁止のまま必須の一次資料が残る場合、調査を起動せず、理由を保存して計画を保留する。本人が今回の発言で検索を許可した場合だけ、前回の禁止を解除できることを試験した。[会話での再試行](../../api/application/projects/preparation-retry.test.ts)
- 外部検索へ送るのは公開技術・確認できた版・既定の論点。公式ページの同じ節にある引用と版の記載を照合し、別の版・別の節・論点違いの根拠を退ける。必須の論点が複数あれば、それぞれに確認結果が必要で、採用した根拠は最終計画にも参照を残す。[外部資料の照合](../../api/application/projects/preparation-web-evidence.ts)・[必須資料の判定](../../api/application/projects/preparation-external.ts)
- Bun のテキストロックファイルから関連ワークスペースの解決版を確認する。Git の差分とファイルの指紋を比べ、ロックファイルだけの変更でも関連評価を更新する。同一内容で再試行した場合は評価を再利用する。解決版が競合する場合は版を未確認とする。[解決版の判定](../../api/application/projects/preparation-versions.ts)・[評価の差分](../../api/application/projects/preparation-evaluation.ts)
- 事前準備の構造化回答に形式不備がある場合は、該当項目を伝えて同じ担当に一度だけ再提出を求める。採用に必要な要件IDや根拠は再提出後も同じ契約で照合する。[再提出と採用](../../api/application/projects/preparation.ts)・[回帰試験](../../api/application/projects/preparation.test.ts)

固定コピーで `projects` と `web-note` の `bun run verify` が合格した。Bun 138件、Web 2件が合格し、実接続用の既存の試験1件は条件付きでスキップされた。複数の質問を案件の外部調査1件に登録し、一部だけ確認できた場合にも必須根拠の不足で計画を保留する試験を含む。[検証レポート](../../verification-reports/runs/2026-12-23T07-48-13-465Z-6c36d35b-b351-487e-a41d-d30b41dc2472/report.json)

### 一次資料を必須とした実接続

隔離した会話APIへ文章で Bun 1.2.0 のロックファイル移行を依頼した。移行コマンドと既存バイナリが自動で移行されるかを、適用版の公式リリースノートで確認する条件を付けた。CLI には両方の根拠の参照を求め、計画提示後の終了まで検査した。[Bun 1.2 の公式リリースノート](https://bun.sh/blog/bun-v1.2)・[再現スクリプト](../../scripts/project-development-live.ts)

| 担当 | 確認結果 |
| --- | --- |
| Claude Code | 会話で進捗回答。内部調査、差分評価、外部調査、事前設計、計画の各工程が完了。一次資料の2箇所を参照した計画を提示。専用セッション1件を終了し、実装の起動0件、CLI の調査範囲で履歴の一致0件。 |
| Codex | 会話で進捗回答。内部調査から計画提示までの5工程が完了。同じリリースノートの版付きURLで確認した2箇所を計画に引用。専用セッション1件を終了し、実装の起動0件、CLI の調査範囲で履歴の一致0件。 |

試験は公式記事の両方の公開URLを受け入れ、論点と版、引用、計画からの参照を個別に確認した。[両CLIの検証ログ](../../verification-reports/runs/2026-12-23T07-48-13-465Z-6c36d35b-b351-487e-a41d-d30b41dc2472/project-development-live.jsonl)・[版付きリリースノート](https://bun.sh/blog/release-notes/bun-v1.2.0)

### Codexの計画提示前の進捗照会

修正前は、内部調査と進捗質問の分類がLARMの独立補助枠1件を共有していた。文章で開発目標を受け付けて内部調査が進行中の時点で照会すると、進捗質問の推論は接続開始を記録する前に55秒の期限を迎えた。回帰試験では内部調査の応答を保留し、別の接続で進捗を分類できることと、それぞれの接続を終了時に解放することを確認した。 [修正前の実接続ログ](../../verification-reports/reviews/codex-preparation-progress-2026-12-23/before.jsonl)・[回帰試験](../../api/application/projects/consultation.test.ts)

準備担当の推論は既存のサブエージェント枠を使う。会話の分類、モデル、期限、接続の解放は従来の契約に従う。修正後の実接続では、保存済みLARM設定を用いた隔離案件で、照会から17ミリ秒後に進捗質問の接続が始まり、33.245秒後に内部調査が進行中であることを元の会話に表示した。回答は案件台帳の表示と一致し、その時点では計画が未提示で、準備ジョブは1件だった。 [修正後の実接続ログ](../../verification-reports/reviews/codex-preparation-progress-2026-12-23/after.jsonl)・[照会の確認条件](../../scripts/project-development-live.ts)

同じジョブはその後も進み、Codexが移行コマンドと自動移行の有無を一次資料で確認した実装計画を提示した。専用セッション1件の終了を照合し、実装の起動0件、調査したCLI履歴の一致0件を記録した。以前の進捗照会における接続失敗は、当時のログでは推論利用不可の集約分類までが確認できた。

固定コピーで `bun run verify -- --domain projects --domain inference --domain larm` が合格した。Bun 1,110件とWeb 2件の試験が通過した。
