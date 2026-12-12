# PW1〜PW4　コードレビューと再検証

2026年12月13日、セッションC。既存の World 調査で、照会拒否・忘却・権限外の情報が回答や新たな主張に使われないこと、対象外の資料や入力が残ること、時系列の評価を時点ごとに再現できることを確認した。[PW1](PW1.md)・[PW2](PW2.md)・[PW3](PW3.md)・[PW4](PW4.md) と [V1](V1.md) の当時の入力と成績を保持した。旧 [PW3 パッチ](PW-C/PW3-world-report.patch) は当時の証拠用で、今回の再適用は不要。

## 修正内容

| 優先度 | 再現した問題 | 修正後に確認したこと |
| --- | --- | --- |
| 高 | [忘却受付後の登録](../../../api/domains/world/test/lifecycle-forget.test.ts)で、会話と Memory に除外のない原典から、遅着した主張と依存先が1件ずつ保存された | [書込みの検査](../../../api/domains/world/service/world-service.ts)で受付と削除開始の間も登録を拒否。完了後は墓標で拒否し、別の原典なら登録できる。取消で受付も戻る |
| 高 | World の削除後、Memory が確認できない場合と許可を返さない場合に、設定の資料を読めた。中断9地点中5地点で利用可能と表示できた | [受付台帳](../../../api/domains/world/repository/lifecycle.ts)をホストの読取りでは完了まで検査する。9地点すべてで利用不可。確認待ち2条件で資料一覧・本文参照・採用がすべて不可。確認・復旧後は保持した本文を再び読めた。パッケージ側の削除後の拒否理由を維持した |
| 高 | [照会拒否](../../../api/application/world/world-research.test.ts)で操作自体が成功し、結果に not_available があっても not_found が親へ届いた | [報告保存](../../../api/domains/agent-runtime/service/search-report.ts)で現在の操作に失敗がある場合、World の不在報告を evidence_invalidated で拒否。正常な空結果、失敗の説明、根拠付きの通常回答は引き続き伝達できる。一般の検索には適用しない |
| 中 | 他の利用者・案件での忘却受付前後に、権限外の要求に返す理由が変わり、処理中かどうか分かった | 登録済みの利用者と許可範囲を照合してから受付を調べる。範囲外の snapshot・履歴・書込みは両条件で SCOPE_NOT_PERMITTED のまま。許可範囲の通常読取りにも影響なし |
| 中 | [固定応答の検査](../../../api/application/world/world-research.fixture.ts)で投げた例外が推論失敗として処理され、調査失敗を期待する試験が誤って通った | 検査例外を試験に返すと既存22件中1件が失敗。未知の起点は仕様上空の成功なので維持し、許可されない目標を別に照会して拒否を検査した。主張失効時の拒否理由も照合する |
| 中 | [時系列評価](../../../api/domains/world/test/longitudinal-score.fixture.ts)が回答を配列順で採点し、途中の欠測で後続がずれた。平文側だけ時点外の原典を5か所で引用可能としていた | 系列と日付で照合し、欠測を分母に残し、重複・予定外の時点・別系列を拒否する。提示した原文を保持し、採点時だけ有効期間を照合する。[独立再生後](../../../api/application/world/world-longitudinal.test.ts)に両条件の引用可能な原典IDを比較した |
| 中 | [WorldModel の原典選択](../../../../eumenes_world_model/eval/api-quality/longitudinal-retrieval.ts)中に忘却・訂正された本文が戻り、欠けた配列要素が null の根拠になった | 選択の前後で利用できるIDと本文を突き合わせる。3失敗を再現後、すべて拒否。固定4条件、正式評価用データ、公開契約には変更なし |

書込みを一律に止めた中間版では、既に除外された別入力の却下と、主張・依存先が空の処理まで失敗した。忘却対象の抽出入力は受付時に既に消えるため、その後の受付済みイベントは no_input として扱われる。[同じページで撤回と別入力を受信する試験](../../../api/domains/world/test/change-feed.test.ts)と[除外・空入力を整理する試験](../../../api/domains/world/test/curation-settle.test.ts)を追加した。既存の受信・進捗記録と保護処理を保ち、内容を再利用する操作を止めた。

## 検証版

- Eumenes `54dd9c1bece773e6979f598d1d16268246cabfd1`。レビュー前は [21ファイル](PW-C/isolated.sha256) の集約 09563cb45388。今回の [24ファイル](PW-C/review-e.sha256) は 37b0a835a2d0、他担当分を含む[固定コピーの全差分](PW-C/review-tree.sha256) は 575b4cca83e6。共有の [scripts/domains.ts](../../../scripts/domains.ts) では world の integrationTests 6件だけをCが追加した。goals の登録は並行作業分。共有の報告保存では World の処理のみを変更した。
- WorldModel `0cfe91ec6f7465b657a6ed9dc89f4089acb9672d` と [3ファイル](PW-C/review-w.sha256) の集約 549006e089cf。[進捗](../../../../eumenes_world_model/spec/plan/progress.md)にも記録した。集約値はパス順の SHA-256 一覧の SHA-256。Bun 1.4.4、合成データと一時 SQLite を使用した。
- 固定コピーで基準コミットを解決し、ソースを固定、`bun --no-env-file install --frozen-lockfile --ignore-scripts` 後に選択試験を実行。製品DB・設定・秘密の複製、サーバー操作、dev:apply、外部生成、通常環境への切替なし。

## 確認結果

- [集計と失敗の記録](PW-C/review.json)に各段階を分けた。重複する実行は合算しない。初回の WorldModel 検証で欠損配列を作る試験の lint、Eumenes の追加試験で配列要素の型エラーを検出。検査を維持して記述を修正し、対象を再実行した。
- World の部分7ファイル70/70、時系列2ファイル10/10。World 結合・監督の根拠再照合・会話の直接読取りは15ファイル106/106。別実行の [強制終了と旧バックアップ復元](../../../api/application/world/world-process.test.ts) は1/1、64検査。元の時間制限を維持した。
- `bun run verify -- --domain world --domain steward --domain agent-runtime --domain tool-runtime` で Bun 753/753、Web 12/12。前後の revision は `a8ad0621609371fe51187f5c257dd4e8d29eef923a7866254c4d21260eba5dab`、integrityErrors は空。DesignSystem 出力は build 後と利用後の両方で 42a87cbd21b7。選択外に9件の警告が残る（境界2・規模2・整形4・lint 1）。
- Memory・conversation・dialogue・goals を合わせた8領域は [選択処理](../../../scripts/verification-selection.ts)で326ファイル。上記126ファイルと重複しない188ファイルを同じ testCommand で補完し、Bun 1,173/1,173、Web 62/62。計314ファイルが成功。待受・ソケット・実接続を伴う12ファイルは review.json の coverage.excluded に記録した。8領域一括の verify は未実施。追加の [World の表](../../../web/src/domains/toolchain-artifacts/world-table.test.tsx) は jsdom で4/4。Canvas の getContext 未実装の警告があるため実描画は未判定。
- `PW2_METRICS=1 bun test ./api/application/world/world-longitudinal.test.ts` の6系列×2条件は、時間を除く12行が前回と一致。固定回答は off 24/24、on 23/24。忘却受付時の照会不能1件を正答、正しい保留、必要な変更の成功から除外した。旧値の再断定は各0/10、不適切な着手は各0/24。実モデルの効果は判定しない。
- WorldModel は時系列37/37、`bun run verify -- --domain projection` 75/75、全体 `bun run verify` 1,191/1,191（配布 consumer 7件を含む）。続けて `bun run build` に成功した。

## 互換性と未判定

[専用プロセス](../../../api/application/world/world-process.fixture.ts)で、同じ一時DBを基準版 init → 修正版 run → 基準版 resume の順に検査。修正後と復帰後の出力は全項目一致。残す主張2版、現在投影1件、確認1件、墓標1,004件、未完了0件。キー順で比較した内容の SHA-256 は [PW4](PW4.md) と同じ d3605762b91c。WorldModel 0.0.1（2cbdf5a5b960）、Memory 実行版 0.0.6（a16777d3f9d9）、manifest、依存指定、lockfile、migration は維持した。

正式な実抽出の受入と平文対照は別々に未判定。指定モデルの版・対照・費用と停止条件を固定し、P4 の正式受入後に同一実抽出版で両条件を検査する。共有予算台帳を維持し追加の有料要求は0件。独立未見課題、実仕事、ブラウザー E2E、限定試用・通常環境への導入は未実施。[PW5](PW5.md) の新規接続条件と B の最終統合判定は変更しない。
