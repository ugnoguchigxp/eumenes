# PW1　現行の読取り経路（2026-12-13）

第3稿、F0 と並行。基準 Eumenes `54dd9c1bece773e6979f598d1d16268246cabfd1`、WorldModel `0cfe91ec6f7465b657a6ed9dc89f4089acb9672d`。導入済み [manifest](../../../vendor/world/manifest.json) の `64033aa` との差は W/spec/plan/progress.md のみ。開始時の Eumenes の差分は計画書・レビューと索引。計測用の固定コピーは基準 commit のみから作成。製品 DB・設定・秘密は使用していない。

## A が使う現行経路

- 会話は [組立て](../../../api/application/server-wiring.ts) から [World の context](../../../api/application/world/world.ts) を受ける。対象と名前の照会はあるが、通常の会話入力に毎回名前・主張を入れる呼出しはない。[直接読取りの固定試験](../../../api/domains/dialogue/test/read-tools.test.ts) だけが `recordsInTransaction` を注入する。製品の `read_world` 成功を対照に使わない。
- [調査経路](../../../api/application/world/world-research-ports.ts) の `world.find` → `world.query` → 出典付き報告が対照。採用時に `world_claim` の Scope・版・終了・原典を再照合する。調査の起動は fixture が選択済みの仕事を開始する。自発的な選択率や最終自然文の正しさの証拠にはならない。
- [既存の仕事監督](../../../api/application/work/supervision-research.ts) は別の読取り。対象から snapshot、最大4件の主張を参照し、記録の版と digest を再照合する。新規の仕事・登録目標接続の判定は PW4 と B の PW5 に分離する。
- 設定画面は参照専用。[会話 → Steward](../../../docs/memory.md) が訂正・取消・忘却の入口。画面への変更操作追加、専門担当への閲覧権追加は範囲外。

固定コピーの部分試験は query-condition-basis、lifecycle-forget、context-topics、dialogue/read-tools の 40/40 成功。起動別の結合結果は下表。実モデル・実運用・実機器・画面操作は未実施。

## 起動ごとの実測

[共通 fixture](../../../api/application/world/world-startup.fixture.ts) は製品の migrations、単一 Writer、設定保存、assembleServerWorld、Memory → World の復旧を使う。一時DBを独立に用意し、再開時には同じ一時ファイルを開き直した。Steward の起床通知、生成と discovery は固定。サーバー・ブラウザーの起動なし。入力 ID は api/application/world/ の world-read-paths.test.ts、world-startup.fixture.ts、world.test.ts、world-research.fixture.ts をこの順にリポジトリ相対パスで shasum -a 256 し、出力を再度 SHA-256 にした `feab23c04ef6800e53b68efd7ea403e40938b684dd7c184fcf1f27ec4898d6d1`。F0 の W 群 58/58 は既存試験のみで、下記の分母には含めない。

| 初期化・時点 | 名前照会 / 会話 | 調査 | 設定の読取り |
|---|---|---|---|
| off（空、無効） | context なし、直接読取りなし | ポートなし | アダプターの参照先なし |
| on（有効・同期済み） | 名前照会は1対象、通常の会話入力には自動挿入なし。read_history は提示、read_world は非提示 | find → query → world_claim の報告採用1/1 | 版2、本人の発言、条件未確認、観測時点なしは鮮度不明。原典変更で表示0、停止1 |
| protect（内容あり、無効） | 名前0、直接読取りなし | 利用不可 | world_disabled。忘却進捗は参照可 |
| on で対象の忘却を受付、削除処理の前 | **名前1/1が残る** | **snapshot が ok で主張1/1を返す** | **pending と採用中の主張1/1を同時に返す** |
| 同 DB を protect で再開 | 内容非表示 | 利用不可 | 同じ受付の完了1/1 |

設定保存時には旧モードを維持し、再組立てで off → on、on → protect。本人以外と範囲外の detail は拒否2/2。既存 [画面アダプター試験](../../../api/application/world/world-adapter.test.ts) で実測と仮説の区別・変更操作なし、[調査試験](../../../api/application/world/world-research.test.ts) で撤回・改訂・原典忘却（墓標反映の前後）の採用拒否4/4を確認。照会不能と「該当なし」は追加試験で区別する。画面描画は未検証。

**基準版で現行経路の同定完了、忘却受付直後の安全条件は不合格**。[追加試験](../../../api/application/world/world-read-paths.test.ts) は3/4成功、失敗は上表の pending。初期診断では試験側の transaction 不足を readSnapshot へ修正、観測時点のない鮮度は既存契約に照合。対象そのものの忘却を Steward が使う公開操作で再現した。既存の非同期削除が完了した時点だけの結果では合格にしない。F0 の World 条件確定を確認し、PW2 で採用・再開を切り分けてから PW3 で回帰を確認する。


## PW3 後の再照合

[F0](F0.md) から参照した初版は `d204ff37085a8a39a15052a02531238206d14da8fe3806bff103914578116a5c`。今回の追記は基準の不合格を保持した。PW3 後の再照合時の F0 は `2fb1bf3f5ffa57d93369d3488c151a50b9d1c1a4557e3c0f97b3d48b30568918`。後続結果を追記した版 800d31e37edc でも、W 群の条件・基準結果は同一。

[ホスト修正19ファイル](PW-C/eumenes.sha256)（集約 ee5ab3bef203）で設定・照会5/5、調査担当の出典失効1/1を確認。忘却受付直後の名前、主張、snapshot の露出は各0/1。protect の資料の表示と有効判定も各0/1。既存の正常な検索で対象が無いときは引き続き not_found を伝えられる。

追加で、照会に失敗したのに担当が not_found と申告すると、出典なしの報告が渡る事象を確認した。従来の試験には担当の固定応答内で検査する例があり、最終状態が failed という結果だけから拒否理由を断定できない。今回は実行後に失敗コード・観測と親への報告を検査した。現行経路の特定は完了。[PW3](PW3.md) の報告処理を含む21ファイル版で、誤った不在報告の伝達は0/3、正しい失敗説明の伝達は3/3。正式比較、画面操作、登録目標の受入は別判定。
