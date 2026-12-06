# Python計算ツールチェーンの廃止と履歴の保全

2026-12-06 JST。利用者と、会話・Pipeline・認証付き API からの新規計算とジョブへの書き込みを終了し、保存済みの履歴を開ける設計で合意した。

## 1. 切替後にできること

- メニューに「計算履歴」を一つ公開する。以前の計算を開き、実行したコード、結果、失敗時の詳細、取得済みのグラフやファイルを確認できる。会話に保存された `eumenes://compute.result/<jobId>` から同じ計算を開ける。過去の通知と作業記録も保全する。[計算画面と成果物](../../docs/compute.md#成果物と取得-api) · [計算結果の参照契約](../../api/domains/compute/service/resource-adapter.ts#L87)
- 新規の会話、担当への直接依頼、Pipeline のステップ候補から `compute.python` を外す。保存済み実行の版・本文・結果は履歴として扱う。Kakudo の連携は別の設計で扱う。[履歴画面の登録](../../api/domains/capabilities/bundles/compute.bundle.json) · [Pipeline の候補解決](../../api/application/pipelines/component-catalog.ts#L11)
- 認証付きの `GET /api/compute/jobs`、`GET /api/compute/jobs/:id`、`GET /api/compute/jobs/:id/artifacts/:artifactId` を履歴用に使う。投入・取消・再照会の `POST` とジョブの `DELETE` を終了する。直接 API から投入できる間は LARM 接続、永続キュー、取消・復旧が必要になるため、これらの廃止を実行系の撤去と同時に行う。[現行の API](../../api/domains/compute/controller/index.ts#L17)

## 2. 保存データと公開版

| 対象 | 切替方法 |
| --- | --- |
| 計算結果とファイル | 既存の `compute_jobs` と `compute_artifacts` をそのまま読取元にする。ジョブ ID、所有者と会話との対応、入力・結果・エラー、取得済みバイナリを保全する。部分取得は保存済みのファイルと取得エラーを表示する。既存の操作受領記録と適用済み migration も元のまま保全する。[保存スキーマ](../../api/domains/compute/repository/index.ts#L11) |
| 過去の会話リンク | `compute.result` と `adapter:compute@1` を使い、既存の閲覧権限で `open`・`read` を解決する。一覧は現行の件数上限を使い、リンク先が一覧にない場合は認証済みの個別取得で ID を解決する。取消・失効・削除済みのデータには既存の状態と公開範囲を適用する。[履歴の一覧](../../api/domains/compute/repository/index.ts) · [認証済みの個別取得](../../api/domains/compute/controller/index.ts#L22) · [画面への案内](../../web/src/domains/toolchain-artifacts/launcher.ts#L82) |
| 「計算履歴」の登録 | `compute.bundle.json` を履歴画面だけの bundle とし、`artifact:compute.workspace@2` に独立した `launcher` を置く。履歴一覧と取得済みファイルのダウンロードは既存の OpenUI 部品・Web adapter を縮小して使う。表示時の取得と明示更新で読み込む。旧版の本文・digest と会話の結果 URI は保全し、旧実行画面の版を直接指定した場合は共通の利用不可表示を使う。[単独公開の先例](../../api/domains/capabilities/bundles/object-recognition-screen.bundle.json) · [公開画面の解決](../../api/domains/capabilities/service/artifacts.ts#L93) |
| 既存環境の公開停止 | 既存環境用の migration で `compute.python` の公開登録、専用 profile・Skill・package・4 tool の有効登録、その検索・埋め込み索引を撤去する。過去の能力 revision、依存記録、binding・Artifact の履歴は保全する。新規環境では履歴用の bundle だけを seed する。再起動・再 seed 後も履歴の入口が一つで、実行候補が復活しないことを照合する。[公開登録の撤去例](../../api/domains/capabilities/repository/index.ts#L127) · [登録と再 seed の契約](../../docs/toolchain-extension.md#11-seedと初期化) |

## 3. 削除する実行管理

| 境界 | 撤去する箇所 |
| --- | --- |
| 実行と外部接続 | `compute.advance` の handler、投入・poll・取消・再照会・遠隔削除、成果物の追加回収、計算専用 LARM client・transport・契約、環境発見、会話への完了通知。起動時の `buildCompute`、終了時の `close`、ホストの実行配線と専用の live スクリプトを取り除く。[旧実行方式の設計](compute-cpu-integration-design-2026-10-21.md) |
| API と adapter | 書き込み route・client・入力 schema を撤去する。`createComputeAdapter` を履歴 source の登録に絞り、command の選択・スナップショット・receipt/projection・親への状態/取消の接続を外す。履歴情報を返す `compute` domain の読取操作、既存の ResourceAdapter、ダウンロード時の認証と MIME の処理を使う。[履歴 adapter](../../api/application/compute/compute-adapter.ts) · [ファイル応答](../../api/domains/compute/controller/index.ts#L33) |
| Web と結合先 | 画面の実行中表示、取消・再照会、環境ステータス、1.5 秒のポーリングを撤去する。動画生成中に新規作業を抑止する対象から廃止済みの `POST /api/compute/jobs` を外し、動画側の抑止試験と live 検証は現役の `/api/runs` などで受付可否を照合する。[履歴画面の取得](../../web/src/domains/compute/toolchain-adapter.tsx) · [動画の受付制御](../../api/application/media/video-admission.ts) · [動画の検証用ルート](../../scripts/video-live.ts#L48) |
| 検証・案内 | 専用の実行試験と計算担当へ振り分ける固定例を整理し、履歴・移行・新規受付の消失を確認する試験へ置き換える。他の担当・Pipeline・動画の回帰は現役の操作で検証する。`docs/compute.md` とツールチェーン登録手順の案内を切替後の状態に更新する。[移行と履歴の試験](../../api/application/compute/compute-history.test.ts) · [検索の固定例](../../scripts/toolchain-embedding-cases.fixture.ts) |

着手前の main（`2a96a763fa44`）では、計算の `commands.ts`・`handlers.ts`・`environment.ts`、`compute-composition.ts`、LARM の `compute-client.ts`・`compute-transport.ts` の6ファイルが合計1,034行。これらは全体撤去の候補。履歴の登録、移行、試験へ使う追加行を含めた差分は実装後に確認する。

## 4. 切替の順序

1. **受付経路と実行状況を棚卸しする。** 開発反映前に認証済みの `/api/jobs?scope=compute&kind=compute.advance` を全ページ確認する。現行の計算一覧には50件の上限があるため、切替の可否は一覧件数だけで判断しない。稼働中の担当、質問から再開できる依頼、確定済みステップを持つ Pipeline、予約、直接 API を利用する運用を確認する。公開中の依存があるときは、その所有者が既存操作で変更・終了してから切り替える。[共通のジョブ照会](../../api/domains/queue/controller/index.ts#L15) · [予約の照会](../../api/domains/scheduler/controller/index.ts) · [Pipeline が保存する範囲](../../api/domains/agent-runtime/repository/executions.ts#L82)
2. **旧版で受付済みの計算を終える。** 切替枠で新規依頼の受付を止め、既存のジョブは完了を待つ。利用者が取り消したものは旧版で停止を確認する。実行中・成果物回収中・停止未確認、または再開可能な実行が残る環境は切替を保留する。期限切れで受付不明のものは、新規投入で調べず、既存の状態と照合可能性を確認して個別に扱う。取得済み成果物は成功・失敗にかかわらず保全する。[旧再照会と期限の契約](compute-cpu-integration-design-2026-10-21.md)
3. **旧ランタイムを外す前に再検査する。** 前項の実行・依存の有無を migration の writer transaction で再確認し、残っていれば公開登録の撤去を確定せず理由を返す。検査対象は計算ジョブ、対応するキュー、進行中または再開可能な親・子と計算を含む確定済み Pipeline、保留中の画面操作、現役の予約・公開依存。対象テーブルを作る migration を `after` に指定する。Canvas 撤去の手順と同じく、切替時にだけ横断確認する。条件を満たせば、公開登録の撤去と履歴用 bundle を一回の反映にまとめる。[横断確認の先例](../../api/application/toolchain/retire-canvas-migration.ts#L36) · [migration の transaction](../../api/infrastructure/sqlite/index.ts#L226)
4. **反映と切戻しを確認する。** 固定試験通過後に `bun run dev:apply` で反映し、既存の認証済み画面と API で確認する。開発反映前に既存の migration バックアップ経路を確認する。切替済みの DB は旧版を直接起動すると未知の migration として拒否されるため、障害時は履歴の読取修正を優先する。旧版への復元が必要な場合は、既存の復元手順で移行前バックアップと反映後に追加されたデータを考慮して判断する。[開発反映手順](../.archived/dev-apply-implementation-plan-2026-11-29.md) · [バックアップからの復元](../../docs/operations.md#バックアップからの復元)

## 5. 検証と完了条件

| 順序 | 成功条件 |
| --- | --- |
| 部分 | `bun run toolchain:bundle -- check api/domains/capabilities/bundles/compute.bundle.json`。空 DB と旧版登録済み DB で、公開する画面は `@2` の一件。旧定義の本文と digest、計算 ID・所有者、結果と取得済みファイルのバイト列を照合する。二度目の seed で旧登録が戻らない。移行直前に実行中・回収中・結果不明・現役依存を入れた fixture は切替を止め、対象の公開登録と保存データを保全する。 |
| 結合 | 会話・直接指名・Pipeline の候補と起動経路から旧担当が消える。終了した書き込み API と旧画面アクションからジョブが作られない。残した GET、検索・結果リンク、所有範囲、PNG のプレビューとデータファイルのダウンロードを LARM に接続せずに確認する。直近一覧外のジョブもリンクで開ける。動画生成中も、現役の入口に対する受付制御と履歴閲覧をそれぞれ確認する。 |
| 回帰 | `bun run verify` の domain 指定で `compute`、`capabilities`、`tool-runtime`、`resources`、`artifact`、`dialogue`、`agent-runtime`、`pipelines`、`larm`、`queue`、`video` を確認する。移行・旧版からの切替・動画受付は対象の application 結合試験を指定する。実行コード・bundle・登録・到達可能な書き込み経路の残存を全差分と参照検索で確認する。 |
| 通し | 計算履歴のブラウザー試験をファイル指定で実行する。旧版の保存データを使い、メニュー、会話内リンク、結果詳細、PNGとファイル取得を同じジョブ ID で照合する。反映後も認証済み画面で保存結果を読み戻し、計算ジョブと LARM 計算の呼び出しが増えないことを確認する。固定試験と稼働環境の結果は別々に記録する。 |

## 6. 実施記録

- 廃止用の `compute/0002-retire-execution` と履歴画面 `@2` を実装。計算の投入・追跡・復旧、LARM 接続、完了通知の配線を撤去し、既存の保存データとダウンロードを読取専用で接続した。当初の撤去対象のソースは [実装開始時点のツリー](#3-削除する実行管理) を基準とする。
- 切替前の開発 API で、一覧の13件が全件完了、計算キュー0件、該当する予約0件を確認した。移行試験では実行中・回収中・結果不明のジョブと実行前の Pipeline ステップを検知し、旧公開登録と保存データを保持した。
- 開発環境の初回反映で、履歴の `resourceKindData.producedBy` を現役の依存として検知し、移行が停止した。旧版の登録を含むデータベースで再現し、生成元の記録だけを依存判定から外した。依存の検知、未完了時の停止、旧版の履歴データの保全を試験してから、`bun run dev:apply` で API と Web の反映を確認した。[移行試験](../../api/application/compute/compute-history.test.ts)
- 開発 API で、履歴13件の応答と取得済みファイル2件（PNG と CSV）の SHA-256 が切替前後で一致した。計算キュー0件、旧画面の版と書き込み4操作は HTTP 404、保存済み結果 URI の解決は HTTP 200。「計算履歴」への移動、PNG の描画、CSV のダウンロードを消音 Chromium で確認した。会話リンクと一覧外の条件はブラウザーの読み取り応答で再現し、URI の解決・個別結果・ファイルは保存済みの実データを使った。
- DesignSystem と Web の製品ビルド、型検査、対象の結合・回帰試験を確認した。11 domain の一括検証は会話指示の固定入力サイズ照合1件が失敗した（run `2026-12-06T13-31-45-959Z-20d657ff-faae-49b9-9f0c-acad6232d433`）。7 domain の検証は Bun 774件、Web 92件、DesignSystem 4件が通過し、検証中の共有作業ツリーの変更により全体判定は無効になった（run `2026-12-06T13-34-04-358Z-045f90cf-9b6c-46ac-8526-a3b180da2834`）。
- `bun run verify -- --domain compute` は、移行・API・結果参照の Bun 9件と Web・DesignSystem 各4件の計17件が通過した（run `2026-12-06T13-36-14-079Z-d24c3843-bc97-4d41-9d6d-ba84d19206ea`）。

## 7. レビュー後の確認

- 履歴の初回取得に失敗した場合も、画面の「更新」で再試行できる。更新失敗時は表示済みの結果とグラフを保つ。PNG は結果を開いたときに取得し、会話リンクは指定の結果が表示されてから成功を返す。[Web の回帰試験](../../web/src/domains/compute/toolchain-adapter.test.tsx)
- `bun run verify -- --domain compute --domain artifact` は Bun 79件、Web 82件、DesignSystem 4件が通過した（run `2026-12-06T13-52-51-736Z-e9906dba-9dff-4fd4-809f-1eade8ed89be`）。共通ホストと取得クライアントの試験も45件が通過した。範囲外では、全体の型検査で端末系テスト2ファイルに型エラーが4件あり、Browser 画面の試験では遅延描画の完了前に要素を探す11件が失敗した。
- 開発反映後の消音 Chromium で、履歴13件、一覧表示中のファイル取得0件、保存済み PNG の描画、CSV のバイト一致を確認した。取得エラーの応答と一覧外への会話リンクはブラウザーの読み取り応答で再現し、同じ画面での再試行、更新失敗後の結果保持と、実データを解決したリンク先の強調表示を確認した。
