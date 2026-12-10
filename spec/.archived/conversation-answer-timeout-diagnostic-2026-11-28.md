# 会話の回答生成が時間切れになったときの診断

2026年11月28日 JST。回答生成が `local_timeout` になり、案内文を保存して会話の実行が `completed` で終わった場合も、その応答の「エラーの詳細」から失敗した段階と理由を確認できるようにした。

稼働中の会話では、実行 `61877c38-fc17-40e2-8555-c5faa26d67d1` のログに `local_timeout` がある一方、診断APIは `409 error_report_not_applicable` を返した。固定試験でも、会話サービスが案内文を保存した直後、同じ `409` と画面の詳細ボタンの欠落を再現した。

修正後は、案内文の採用と同じトランザクションで実行に理由コードを保存する。診断APIは、ログを参照できない場合も、保存済みの理由から失敗段階「会話の回答生成」と `local_timeout` を返す。

- APIの固定試験では、最初の回答呼出しと、読み取りツールの結果を受けた後の回答呼出しの両方で時間切れを起こし、診断が取れることを確認した。後続の正常な会話の診断APIは `409` だった。
- 消音Chromiumでは、会話画面からタイムアウトする質問と正常な質問を順に送った。時間切れの案内文はページ再読込み後も残り、その応答だけの「エラーの詳細」から実際の診断APIを呼び出せた。ダイアログに「会話の回答生成」と `local_timeout` が表示された。会話APIとその保存先を隔離し、モデル境界で時間切れを与えた試験。
- 固定コピーで `dialogue`・`voice-dialogue`・`conversation` の標準検証が通過した。Bun 883件、Web 192件が合格した。

[診断API](../../api/domains/dialogue/service/error-report.ts) · [APIの回帰試験](../../api/domains/dialogue/test/read-tools.test.ts) · [画面の回帰試験](../../web/src/App.smoke.test.tsx) · [障害引き継ぎの残件](../.archived/conversation-markdown-and-error-handoff-design-2026-11-28.md)
