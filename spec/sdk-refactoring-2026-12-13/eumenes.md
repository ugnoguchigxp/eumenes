# H　Eumenes 本体の統合と旧実装の撤去

[作業分担](sessions.md) ／ [共通契約](contracts.md) ／ [版と切り戻し](release.md)

**目的**　機能の所有者を決め、アプリや担当が必要な操作だけを受け取る構造へ移す。H が依存・起動配線と最終判定を担当し、各 domain の変更は[分担表](sessions.md)の所有者が行う。

## H0　既存動作を固定する

- Eumenes `6ff5e3eb` を調査の起点とし、実装開始時の HEAD、対象ファイルの差分と SHA-256 を保存する。並行するアプリ追加等による `scripts/domains.ts`、`server-app-services.ts`、`dialogue` の変更を先に区別する。
- [入口と Tier](../../scripts/domains.ts)、[境界検査](../../scripts/boundaries.ts)、[組立て](../../api/application/server-core.ts)、[忘却の接続](../../api/application/server-wiring.ts)を読み、公開型、呼出し、試験、配布物を対応付ける。import と型参照、動的 import、再公開、組立て時の引渡しを追う。
- 各担当の変更前試験を同じ固定入力で集める。旧版の失敗、未実施の live、実機器の未受入は別欄に残す。

## H1　推論を最初の実証にする

[IF1・IF2](inference.md)で3操作への縮小を確認する。H は組立て時に既存の推論実体を共有し、試験で無関係な `speak` 等が要求されないこと、取り消した依頼が実行されないことを確認する。既存の任意メソッドを一括必須化しない。

H1 では[境界検査](../../scripts/boundaries.ts#L293)の現状も記録する。現在は一部の禁止 alias を除き、相対パス以外を読み飛ばす。配布パッケージの追加検査は H4 の担当とし、この段階では共有スクリプトと依存を変更しない。

## H2　何を本体から除くか

表の「除く」は**該当する実装の重複や依存**を指す。ファイル全体の削除は、ほかの役割と既存利用がゼロの場合に限る。

| 担当 | 本体から除く対象 | 残す処理 | 撤去の証拠 |
| --- | --- | --- | --- |
| IF | 3利用先の全機能型、試験の `as unknown as InferencePort` | 制御推論の権限・結果採用、各計画の schema | 3操作の代替実装と失効試験 |
| VO・AU | 音声処理への不要な推論操作、互換確認した信号処理の重複 | 発話と run の結合、順序、Live 排他、Web 再生 | 遅延結果・重複・取消と波形の比較 |
| CX・DL | `context-budget.ts` の移管済み計算と旧計算経路 | 互換入口、話題・履歴選択、確定した履歴境界の保存 | 予算、切断位置、入力列、参照の一致 |
| ME | `recall-score.ts` の純粋計算、`recall.ts` の移管済み順位処理 | 公開可否、取得 SQL、短い参照、忘却連動 | 同順位・同引用、再起動後の復活0件 |
| AG | 配布元に移した判断の状態遷移、重ねている判断根拠の再構成 | ジョブ・許可・受付照合・実伝達・採用 | 採用した判断と参照が一意、再送0件 |
| WO | 配布元の規則で置換できた条件・根拠処理 | 認可、原典照合、モード、失効、仕事への接続 | 現行照会と失効時の全結果が一致 |
| PL | `routedStepsAvailable`、`matchesRoutedSteps` の移管済み検査 | カタログと版の取得、子の実行・結果採用 | 入替・欠落・依存違反の拒否が一致 |
| TP・SK・BR | 合成例で同値を確認した入力整形、共通検証、形式変換 | 目標・配付・ブラウザーの許可、製品固有の規則 | 既存呼出しとエラー・再開状態が一致 |
| AR | 実行層に散らばる同一の計画状態計算を集約 | 受付・失効・報告、Queue、ツール実行 | 完了・失敗・再開で後続の起動数が一致 |
| ST・WF・CU | 初回の撤去予定なし | 現行の補足受付、Web 取得、CU の専用計画 | 各計画の互換試験、無効時の差分0件 |

## H3　Queue と Resource を必要な操作に絞る

1. [Queue](../../api/domains/queue/service/index.ts) の登録・受付・照会・取消を分ける。`registerHandler` は組立てに、`enqueueInTransaction` と `findByDedupeInTransaction` は受付に、`getInTransaction` は照会に限定して使える型を公開する。取消は `cancelInTransaction` と commit 後の `flushCancellations` の対を保持する。稼働中ジョブの取消、待機中の取消、再起動後の重複受付を比較する。
2. [Resource](../../api/domains/resources/service/registry.ts) は既存の `ResourceRegistry` から検索・参照解決・読取りを選択する。各 adapter、URI、権限、検索先の一部失敗時の扱いは維持する。利用者が `resolveInTransaction` だけで済む場合は登録や列挙を渡さない。
3. [アプリの公開契約](../../apps/contracts.ts)と [toolchain の接続](../../api/application/toolchain/toolchain-host.ts)を例に、全サービスを注入する箇所を一件ずつ縮小する。すでに必要な型だけを渡す箇所は変更不要。H が共有の生成元を編集し、利用側が対応する型と試験を担当する。

部分試験は `bun test ./api/domains/queue/test/recovery.test.ts ./api/domains/resources/test/registry.test.ts`。結合は `bun run verify -- --domain queue --domain resources --domain agent-runtime --domain dialogue` に変更した利用先を加える。

## H4　接続の切替と完了判定

独立版の受入時は、配布元が宣言した公開先と実際の import を照合する。既存の TypeScript 解析を再利用し、採用対象パッケージの未公開サブパス、隣接ソースへの相対参照、Web から backend 専用入口への依存を検出する試験を設ける。従来の許可された `/sqlite` 等の利用と型専用参照を誤って拒まない。

配布物と本体を[受入手順](release.md)で検査する。新旧の比較は書込みを伴わない合成入力、または別の一時 DB に複製した同じ合成履歴で行う。一つの本番要求を二重実行しない。移行単位ごとに本番経路を一つに切り替え、次を満たしたときだけ旧実装を除く。

- 移管先の公開操作から同じ結果が得られる。比較専用の旧コードが本番の import から到達不能であり、古い経路を使う登録・動的参照・暗黙の代替処理が残っていない。
- 公開 API、DB の既適用 migration、既存の動作と取消・失効条件に差がない。残す互換入口には利用者と終了条件を記す。既存 DB 用の migration は削除しない。
- 撤去後に所有側、利用側、該当の通し試験を再実行し、対象版を記録する。受入前の手順で旧版に戻せる。残件は担当、理由、次に必要な証拠を明記する。
