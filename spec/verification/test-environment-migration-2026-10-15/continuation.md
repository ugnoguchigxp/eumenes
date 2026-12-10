# テスト環境移行の継続検証

本書はSDK終了契約の変更前の記録。利用者承認後の実装と全件検証は[SDK終了処理の検証記録](sdk-lifecycle.md)を正本とする。以下の1件失敗は当時の結果として保持する。


2026-10-15。基準HEADは `2086a25baadbd78354672d085641cfc0b95858f8`。mainの作業ツリーで実施。Bun 1.4.3、macOS arm64。初回の履歴は [README](README.md) に保持し、継続後の状態は本書を正本とする。

## 到達点と未達事項

A・B・Mの実装を維持し、全件検証を妨げていた既存不備を利用者の継続指示に基づいて修正した。検査基準、サイズ上限、試験の除外を変えて合格させる対応は行っていない。affected選択、snapshot隔離、CI job分割は導入していない。

全件合格には別計画の未達要件が残る。`scripts/codex-tasks-p0/orphan.test.ts` は、製品未登録の候補transportから別sessionの子を起動し、親が即時終了した後も子が残る失敗を再現する。[既存計画](../../.archived/codex-sdk-task-artifact-plan-2026-10-14.md) は、この試験を失敗のまま保持し、全daemon子孫の封じ込めを別要件としている。今回も期待値・実行対象を維持する。新しいOS権限や別の監督機構はこの移行に追加しない。

全件の失敗と、個別工程の合格を区別する。全件合格の計測基準と改善率は未取得であり、速度改善を断定しない。

## 修正した内容

- capabilities内部bundleの検査を所有domainへ移動。application側のGoogle Accounts公開契約検査は維持した。
- ブラウザの画像fixtureでBlob取得とバイト列変換を分け、型検査を通した。対象ブラウザ試験はファイル明示・再試行なしで5件成功した。
- 既存の整形・lint不備を修正。制御文字を拒否する正規表現とPlaywright fixture引数には、必要な該当行だけ理由付きのlint例外を記した。JSON bundleは値を変更していない。
- サイズ上限に抵触する処理は既存の責務に沿って切り出した。サーバーの保存済み接続先参照と公開サービス組立、World根拠検証、タイマー通知のquery、楽曲画面の表示・詳細状態が対象。処理内容や権限判断は維持した。
- domain文書を現行定義から再生成し、欠落していたcodex-tasksを追加。サーバー停止順序の試験にも既存のGoogle Accounts停止処理を反映した。
- 会話処理では、機能を呼ばず文章だけを返した場合のLLM再確認を既存機構へ再接続した。利用者の明示承認を得た意味上の変更はこの回復動作。特定の発話や音楽だけを扱う条件分岐は追加していない。再確認にも選択用の利用者発話を渡し、過去のassistantの完了主張を混ぜない。
- 画像付き会話は各ターンの「選択・再確認・回答」の3呼出しすべてで画像順序を検査。調査の試験は選択・最終回答・workerそれぞれの履歴境界を確認する。確認質問、提供していない機能の拒否、一度だけの楽曲生成という期待値は維持した。
- clientの設定fixtureに既存のWorld設定を追加。表示設定試験にはjsdomにないmatchMediaを補い、設定欄と共通保存欄の両方の通知を確認した。製品側を試験環境に合わせて変更していない。

再確認には追加のモデル呼出しが必要になる。機能を選ばず通常回答へ進む場合は、選択→再確認→回答の3回。これは回復動作を維持する費用であり、テスト環境の高速化とは別に扱う。実モデルの応答時間・実機器受入は今回未実施。

## 検証の順序

部分試験で修正を確認し、関係domainと利用側の結合試験、全件検証の順に実施。通し検証の実行中はソースを編集していない。最初の全件実行で2,542成功・8失敗を採取し、既存計画との仕様差と試験前提の差を調査した。Web/client/DSは全件Bun工程の失敗後に未実行になるため、別実行でも確認する。

- [会話・agent-runtime・LARMのdomain検証](continuation-dialogue-report.json)：422 Bun＋17 Web成功、23,144ms。入力とDS出力の前後hash一致。
- [回復・画像・調査・機能登録の部分試験](continuation-recovery.log)：49成功。
- [SDK失敗の報告・拒否ログの部分試験](continuation-log-focused.log)：2成功。
- [表示設定・設定clientの部分試験](continuation-settings-focused.log)：86成功。
- [ブラウザ試験](continuation-browser.log)：object-recognitionとkanban-sdkの2ファイル、5成功、再試行なし。fixtureでの確認でありlive SDK受入ではない。
- [初回の全件失敗レポート](continuation-first-all-report.json)：事前検査・型・DS build成功、Bun工程失敗。後続はnot_runとして保存。

拒否ログの試験は単独・domain実行では成功したが、全件では他のfixtureから遅れて届く `queue.tick_failed` を捕捉して失敗した。event名で原因を特定したうえで、この試験が生成したtaskIdのログだけを照合する形へ修正した。コミットした拒否の1件、ロールバック時0件、stale再処理で増えないことをすべて維持し、秘密の本文がログへ出ないことは捕捉した全ログで検査する。

2回目の全件は2,548成功・2失敗で、残りは上記ログの検査対象と既知の孤児停止。修正後の最終結果は以下のとおり。

## 残る運用条件

共有distを使うdev・ブラウザ試験・別buildを重ねない。入力とdistの前後hashが一致しても、一時変更後の復元や他利用者への影響を防げない。GitHub CIのLinux/macOS実行と準備時間の実測は未実施。ブラウザなしacceptanceとStorybookの扱いは [検証手順](../../../docs/verification.md) に従う。

全件合格へ進む条件は、既存の全子孫停止要件について別途方式を決定し、孤児再現試験そのものを通すこと。今回の実行対象から外すことを解決としない。

## 後続工程の最終確認

[後続工程レポート](continuation-supplement.json) と [実行ログ](continuation-supplement.log)。全件Bun工程の成功を前提にした記録ではなく、同じソースに対する別実行の結果として保存した。

| 工程 | 結果 | 時間 |
| --- | --- | --- |
| Web | 484成功、0失敗 | 16,814ms |
| client | 353成功、0失敗 | 1,633ms |
| DesignSystem unit | 1,197成功、0失敗 | 16,504ms |
| Web build | 成功 | 1,206ms |

Webとclientは合計837件成功。ソースと共有distの前後hashはそれぞれ一致。Web buildの500kB超chunk警告は残るが、buildは成功している。これらの時間に全件Bunを足した値を全件実測時間として扱わない。

ログの対象をこの試験のtaskIdに限定した [agent-runtimeの再検証](continuation-rejection-final.log) は73件成功。秘密の本文を含まないという検査は全捕捉ログを対象に維持している。

差分点検では、処理の切り出しによる挙動維持、試験の期待値と対象の維持、LLM判断を特定発話の条件分岐へ移していないことを確認した。context_compile / compile_eval はこの継続ターン各1回、会話累計各5回。

## 最終全件結果

[全件レポート](continuation-final-report.json)／[全件ログ](continuation-final-all.log)。runId: `2026-10-15T12-28-55-522Z-d3c94771-3d16-452b-825d-be3a982d0887`。

- 全体判定：**fail**。全件合格ではない。
- Bun：2,549成功・1失敗、331ファイル、18,247 assertions。残る失敗は `scripts/codex-tasks-p0/orphan.test.ts` だけ。
- 棚卸し、境界、サイズ、SQL境界、domain文書、format、lint、DS通常型検査、DS build、root型検査は成功。
- 合計336,291ms、うちBun試験の表示時間326.18秒。これは失敗実行の所要時間であり、合格基準や改善率には使わない。
- ソースと共有distの前後hashは一致し、integrityErrorsは空。後続工程の別実行も、この最終実行とソースhashが一致する。
- 全件コマンド内のWeb/client/DS試験とWeb buildはfail-fastによりnot_run。この判定は書き換えず、前掲の別実行の成功記録で確認範囲を補足した。

[最終棚卸し](continuation-inventory.json) は531試験ファイル（通常507、ブラウザ24）。DS Storybookは75生成元を別projectとして記録。所有domainへ移したbundle検査の新規1ファイルにより、初回実装時の530から531になった。

[計測集計](continuation-metrics.json) でも全件合格サンプルは得られていない。CI分割の費用比較・affected採否・高速化率は引き続き保留する。

A/B/Mの実装と、今回対象にできる既存不備の修正・検証はここまで。全件合格の完了条件は未達のまま残す。OSによる全子孫停止の方式決定と受入を別途行い、この1件を解消した後に同じ全件検証を再実行する。ブランチ作成・commit・push・CI起動は行っていない。
