# PW3　忘却と参照停止（2026-12-13）

対象 Eumenes `54dd9c1b`、[PW2](PW2.md) の入力版 `814db9223a2a`。W `0cfe91e` の配布物は変更しない。根拠は [PW1](PW1.md) と PW2 の不合格、[World の契約](../../../api/domains/world/README.md)・[設定](../../../docs/settings.md)。

| 操作と入口 | 現在の判断から除く対象 | 保持・再開 |
|---|---|---|
| 本人の訂正、会話から Steward の correct | 採用後の旧版、出典の版が変わった主張、これに依存する未採用結果 | 許可された履歴・他の対象。過去時点の許可を自動拡大しない |
| 元発言の撤回（conversation の公開操作、検証用） | 原典とそれに依存する主張・未採用の報告。変更フィードが忘却へ伝播 | 別の原典。発言を削除する利用者向け新入口は作らない。EUM017 の履歴方針は別合意 |
| 会話から Memory を忘却、Steward の除外・削除 | 指定項目・根拠発言と派生参照。World には対象の source を受付 | 除外台帳、処理段階、対象外の情報。Memory と World の journal で復旧 |
| 会話から World の主張・対象を忘却 | Steward の照合した根拠と各版を受付。未完了の同一 Scope は読取りを閉じる | 忘却状態は本人に引き続き公開。保護状態で再開、完了後も無効なら内容非表示。他 Scope は維持 |

再現はホストで受付を永続化してから World の削除操作を適用するまで。既存の受付台帳を同じ読取り transaction で照合する。新しい保存先、判断方式、配布変更なし。保護時の資料の読取りも既存の利用可否を通す。忘却・訂正・復旧・進捗照会は塞がない。

## ホストの修正と証拠

前提は [PW2 の初版](PW2.md) 6caba99c9262、[F0](F0.md) の W 群。B の PW5 が参照した本票の受付時点は f77762a0eb19。ここからは検証後の追記。[19ファイルの識別値](PW-C/eumenes.sha256) は `ee5ab3bef2034130f7230be7418ba138ab7825268ea7b3739e1eaaece68cab32`。各段の入力、失敗した試験名、回数、ログ SHA-256、対象外警告、除外一覧と前後の同一性は [検証記録](PW-C/verification.json) を参照。ログ本文は保存しない。

1. [既存の受付](../../../api/domains/world/repository/lifecycle.ts) の pending と journaled を principal と scope_key の組で引く。[読取り](../../../api/domains/world/service/world-service.ts) は同じ transaction で確認する。World の削除開始後は既存の Scope の保護・確認待ち・再開規則も働く。受付 transaction の取消後は読み取れる。別利用者・別 Scope の受付により本人の有効な読取りは止まらない。
2. 名前候補、world.find、snapshot、履歴、設定上の主張・資料、資料の照会と出典の有効判定を保護する。受付直後の物理行が残ることと、再利用できないことを両方検査した。調査の提供可否を受付時点で一律に切る試作は、既存の失効理由を evidence_invalidated から execution_cancelled に変えたため撤回した。調査中の採用は既存の出典再照合で拒否する。
3. 保護時の資料ページは world_disabled、忘却による一時停止時は world_unavailable と説明を返す。忘却の進捗は公開を続ける。表示テンプレート・訂正導線・公開契約の変更なし。

| 対象 | 修正前 | 修正後の観測 |
|---|---|---|
| [受付と履歴](../../../api/domains/world/test/curation-forget.test.ts)・[手入れ](../../../api/domains/world/test/curation-settle.test.ts) | 追加直後5/7。公開読取りと新規の準備が可能 | 受付直後は snapshot・履歴を拒否、準備も不可。古い結果は忘却世代不一致のまま棄却。処理後は再開 |
| [対象の忘却](../../../api/application/world/world-read-paths.test.ts) | 名前・主張・照会で旧内容が各1/1 | 各0/1。別利用者・範囲外の詳細露出0/2。protect で完了1/1。原典訂正時に根拠旧版を停止1/1 |
| [調査中の主張忘却](../../../api/application/world/world-forget-adoption.test.ts) | 失効した出典で採用1/1 | 採用0/1。主張の撤回・改訂、原典忘却の墓標反映前後の4件も採用0/4 |
| 設定の資料（protect） | 本文表示1/1、有効扱い1/1 | 各0/1、lookup も拒否。on では利用可 |
| [中断と再開](../../../api/domains/world/test/lifecycle-forget.test.ts) | 受付から削除開始まで未保護 | 9か所の中断時に読取り0/9、復旧完了9/9、別原典の主張は各1件残る。別利用者・別案件の受付中にも本人の読取り2/2。受付取消後1/1 |
| [遅着](../../../api/application/world/world-longitudinal.test.ts)・[旧バックアップ](../../../api/application/world/world-process.test.ts) | 固定データでの対照 | 撤回した原典の遅着再登録0/1、復旧時に消した主張の復活0/1。旧DBの導入・復帰は [PW4](PW4.md) |

部分30/30、結合28/28。初回の verify は createWorldService の行数増で停止した。既存の hostChecks と読取り条件を関数へ分離して再検証。最終版で World 結合等13ファイル82/82、プロセス中断試験1/1（23.60秒、64検査）、領域指定に含まれない `bun test ./api/application/world/world-research.test.ts` 単独22/22。重複分は足さない。

固定コピーは基準コミットから構成し、対象の変更だけを重ねて frozen-lockfile で導入した。Bun 1.4.4。同時編集した他担当の変更は含まない。

- `bun run verify -- --domain world --domain steward --domain agent-runtime` は Bun 491/491、Web 12/12。`bun run verify -- --domain tool-runtime` は Bun 205/205。同一の入力・終了 revision `829c600e6b4e7d2b84c098e3c50302f847c266c3b14bef6b9682a4185ddceff7`。両方とも integrityErrors 空、対象外の既存警告10件（境界2・規模3・整形4・lint 1、Memory の整形を含む）。DesignSystem の build 後と利用後は `42a87cbd21b7f0d374d850cd34bfc3ebf7570ea34803492d8a5e1b4bee2b0afb`。
- 8領域の選択317ファイルを照合し、上記で重複を除き120ファイル。残りのうち Memory・conversation・dialogue・goals 関連185ファイルを同じ選択処理と testCommand で個別補完。Bun 1,130/1,130、Web 62/62。サーバー・ソケット待受・live を伴う12ファイルを除き、計305/317ファイルを確認。8領域一括の verify は未実施。追加の world-table.test.tsx は jsdom 4/4、Canvas 未実装の警告あり。画面操作は未実施。許可後に消音して tests/browser/settings-data-driven-p3.spec.ts を単独指定し、protect の非表示と進捗も確認する。

## 追加で再現した出典なし報告と修正後の判定

**19ファイル版で失効データの露出を修正。照会不能を「記録なし」とする報告は、19ファイル版で不合格、21ファイル版で固定試験合格。** world.find・world.query・world.documents で受付直後に world_unavailable を返した後、固定の担当が not_found と報告した3件すべてが partial として親へ渡った。取得失敗の説明は3/3正しく伝わった。空の出典一覧では根拠再照合に至らない。試験内の応答生成中に assertion を置かず、実行後に状態・失敗コード・親への伝達を照合した。

[修正差分と6試験](PW-C/PW3-world-report.patch) は、保存直前の既存の操作記録で World の world_unavailable と not_found の組だけを棄却する。一般の検索や他の種類の回答は変えない。共有の [報告保存処理](../../../api/domains/agent-runtime/service/search-report.ts) を含むため、C は固定コピーで実装・検証し、票にパッチを添付した。その後、12月13日01時22分の照合で、共有 main の作業ツリーに同一の2ファイルが反映されていることを確認。こちらから重ねて適用していない。パッチは証拠用。**確認済みの [対象21ファイル](PW-C/isolated.sha256) の集約は `09563cb45388531932b6d61c35a91dd171f7c7ea25b9bfcbd2ab696be229b52b`**。19ファイル版の結果と区別する。

- 適用前3/6、適用後6/6。誤った不在報告の伝達0/3、正しい失敗説明の伝達3/3。既存の正常な0件を含む調査との結合29/29。適用と逆適用後、対象の各 SHA-256 に一致。
- 隔離版の全結合は88/89。world-process のみ60秒で時間切れ、期限を変えず単独実行して1/1、39.07秒。初回の時間切れを成功に置換しない。4領域（world・steward・agent-runtime・tool-runtime）同時指定 verify は Bun 685/685、Web 12/12、前後 `4f04229bb078136dc60065faf87ab0329d3673b1aee75ddbaafea397343a07cf`、integrityErrors 空、同じ出力ハッシュと対象外警告10件。

21ファイル版で main との一致を確認した後、同じ185ファイルを再検査。Bun 1,130/1,130、Web 62/62、調査単独22/22。8領域のうち実行対象となった305ファイルはすべて成功。選択から漏れる [出典なし報告](../../../api/application/world/world-unavailable-report.test.ts) と [主張の忘却](../../../api/application/world/world-forget-adoption.test.ts) は別に実行。旧DB → 修正版 → 旧版の再試験も一致した。未実施12ファイル、対象外警告、統合版の最終確認は B の V1 で別に扱う。PW3 の修正とその回帰を確認した範囲は、合成データ・一時 SQLite・ホスト結合に限定する。

実モデル・実運用・実機器・限定試用は未実施。サーバー操作、dev:apply、通常環境への切替なし。
