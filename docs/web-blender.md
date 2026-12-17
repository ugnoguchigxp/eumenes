# Web Blender で3Dモデルを作る

同じ端末で Web Blender を起動し、会話画面のアプリ一覧から **Web Blender** を開く。既定は `127.0.0.1:4318`。変更時は両バックエンドに同じ `WB_PORT` を設定する。Web Blender が停止中は接続待ちになり、起動後は自動で再接続する。会話には Eumenes の推論設定を使う。

背板 `rest` を選んで「この背板を 5 度起こして。下端はそのままで台座との接触も保ち、傾斜を実測して」と送る。候補を比較して採用するか、破棄する。手動操作は移動量・回転量・寸法を入力し「適用」で保存する。単位は mm と度。送信時の選択と視点はこの画面に属する。CLI で版が進んだら現在の版から依頼をやり直す。会話の成果物リンクから採用版を開ける。「作業を再開」で現行版に戻る。

## 質感の表示

色のテクスチャーを持つ作品は、単体版のスタジオ照明に合わせ、青い背景で正面から表示します。最初は「陰影」で、寸法、方眼、座標軸を隠しています。輪郭を確かめるときは「稜線」、断面や寸法を調べるときは各表示ボタンを使えます。色のテクスチャーがない作品は、従来どおり等角と稜線で開きます。

照明と背景は表示用です。書き出した GLB や保存版の内容は変わりません。汎用 GLB ビューアも色のテクスチャーを持つモデルに同じスタジオ照明を使います。

## 作品と保存版

- **新規作成**　「80 mm 四方で厚さ 5 mm の台座を新しい作品として作って」のように依頼する。**候補を比較** で形状と検査結果を確認し、**採用** で初めて保存する。空の作品から始める場合は **新規作成** で名前を付ける。
- **切替**　作品一覧で名前、更新日時、外形、四面図を確認し、**最新版で編集を再開** を選ぶ。同名の作品も別々に管理する。編集を再開すると、同じ Web Blender に接続している画面も切り替わる。
- **閲覧と復元**　版を選んで **この版を表示** を押す。**作業を再開** で現行版に戻る。古い状態に戻すにはその作品の編集を再開し、版を選んで **この版に戻す** を確認する。復元前と復元後の両方が残る。**以前の版** で50件より前の履歴に進める。
- **名前変更と削除**　名前を変えても、保存当時の名前と版番号は変わらない。削除前に作品名を確認する。削除すると一覧から外れ、保存版は過去の参照用に残る。編集中の作品を削除する場合は、先に別の作品へ切り替える。
- **実測と出力**　部品の表示と実測で、表示切替、外形、体積、水密性、表面積、三角形数を確認できる。部品を隠しても出力する形状は変わらない。書き出す版を表示し、GLB、四面図（PNG）、STL、3MF、OBJ、STEP、原稿、実測（JSON）から選ぶ。STL は色を含まず、STEP は形状によって平面近似を含む。

## 以前のパラメトリック3D作品を開く

1. Eumenes で **Web Blender → 作品一覧** を開く。保存済みの旧作は最初から表示される。画像のない作品は寸法と部品数で見分ける。未保存の下書きは元の会話から開く。
2. 旧作を選び、**移行前の保存版** で版を指定する。古い会話のリンクも元の作品を開く。Web Blender に接続できない場合も、Eumenes に残る旧原稿と保存時の実測を確認・ダウンロードできる。
3. **再検査して候補を作る** で選んだ原稿を Web Blender の Sculta に渡す。保存時の値と再検査結果を比べ、続ける場合に **採用** する。再検査に失敗した場合や候補を破棄した場合も旧原稿と下書きは残る。
4. 初回の採用後は同じ作品の中に移行前後の履歴が並ぶ。以前の別の版から再開したいときは、その作品を編集中にしてから再検査する。Web Blender 単体の一覧には採用した作品が並ぶ。未取込みの原稿と下書きは Eumenes が管理する。

画像や文章から生成する [インスタント3Dモデル](model3d.md) は従来の **3Dモデル** から使える。

## 登録と保存

[バンドル](../apps/web-blender/web-blender.bundle.json) は起動時に登録される。追加の MCP 設定は不要。外部の MCP クライアントには Web Blender 側の stdio サーバーを使う。

- `toolchain:web-blender.studio@2`、`package:web-blender.studio@2`、`binding:web-blender.studio@2`、`profile:web-blender.studio@2`、`skill:web-blender.studio@2`
- `adapter:web-blender@1`、`artifact:web-blender.workspace@2`、`query:web-blender.scene@1`
- `tool:web-blender.read@1`、`tool:web-blender.propose@2`、`tool:web-blender.inspect@1`、`tool:web-blender.cancel@1`

専門担当が扱うのは読み取り、候補の作成・検査・取消。採用と数値編集は画面に限る。`screenBound` のセッションで、送信時の表示版・部品・視点を固定する。書き込みはホストの操作記録とキューに登録し、Web Blender との通信は SQLite の書き込み処理の外で行う。候補 ID の再送で二重作成を防ぐ。アーティファクトの表示中はサーバー側で SSE を購読し、認証済み API で画面を更新する。

形状・検査・履歴・GLB は Web Blender 側の SQLite に保管する。Eumenes は `blender_work`、`blender_requests`、`blender_saved` で作業・受付・採用版を管理する。`eumenes://webblender.model/{sceneId}-{revision}` は保存版の参照で、表示時に GLB の SHA-256 を照合する。旧作の参照は `eumenes://parametric3d.model/{旧作品ID}` を保持する。`blender_links` はシーンごとの旧作と取込先の対応を、`blender_legacy` は旧作の表示名と削除状態を保持する。環境の移設には両方の DB が必要。学習が有効な場合は Eumenes で確定した保存と削除を作品単位で記憶する。

## 検証

隣接する `../web-blender` で `bun install --frozen-lockfile --ignore-scripts` と `bun run verify` を済ませておく。後者でブラウザ用のビルドも生成する。

```sh
bun run toolchain:bundle -- check apps/web-blender/web-blender.bundle.json
bun run verify -- --domain web-blender --domain parametric3d --domain capabilities --domain dialogue --domain tool-runtime --domain resources --domain memory
bunx playwright test tests/browser/web-blender.spec.ts --workers=1
EUMENES_LIVE_BLENDER=1 bunx playwright test tests/browser/web-blender.spec.ts --workers=1
EUMENES_LIVE_BLENDER=openai bunx playwright test tests/browser/web-blender.spec.ts --workers=1
```

ブラウザ試験は専用一時 DB とローカルの空きポートを使い、終了時に試験用プロセスを停止する。標準は固定応答。`EUMENES_LIVE_BLENDER=1` ではバックエンドが保存済みの LARM 接続情報を読む。実際の利用者の会話は使用しない。

`EUMENES_LIVE_BLENDER=openai` は有料の実モデル試験。環境変数 `OPEN_AI_API_KEY` または `OPENAI_API_KEY` と、`WB_LLM_MODEL` に Chat Completions で使えるモデル ID を指定する。バックエンドがカタログを照合し、一時 DB の設定 API で会話をクラウド専用にして、作例の原稿、実測値、テスト用の発話を OpenAI へ送る。通常の接続設定には影響しない。通常の会話にも同じ接続を使いたい場合は[設定](settings.md)の「AIと接続」で、OpenAI 互換 API を会話用に割り当てる。

## 集約後の検証記録

[移行と画面試験の結果](../spec/verification/web-blender-consolidation-2026-12-13.md) に確認した範囲を記載した。

## 集約前の共同編集の確認記録　2026-12-13

登録された公開関数 `web_blender_studio` から package、binding、adapter を経て [ドメイン](../apps/web-blender/domain/index.ts) と [アーティファクト](../apps/web-blender/web/view.tsx) を使う。登録口は `apps/{server,schemas,views,web}.ts` と `scripts/domains.ts`。ホストの変更はアプリ用 HTTP・リソースの接続、送信画面の情報、告知と成果物の関連付け、既存 3D ビューアの共用。Web Blender のモデル名や推論先をアプリに固定していない。

- bundle の検査、空 DB への登録と再登録、会話からの開始、操作の再送、画面を閉じた場合の取消、SSE の再接続を確認。既存オセロを含む 6 領域の検証で Bun 1,357 件、Web 27 件、Design System 7 件が通過。対象外に境界・整形などの警告あり。
- [固定ブラウザ試験](../tests/browser/web-blender.spec.ts) は両方の画面を開き、MCP の候補を破棄し、会話の候補で背板のみを 15° から 10° に変更。下端座標・面接触を維持した。採用後の数値編集、背面からの右方向、CLI 編集との競合、保存版への復帰、実測と GLB の SHA-256 の一致を確認。
- 初回表示や候補への切り替えでは、3D 描画と画面報告の受理が両方そろってから書き込みを有効化する。報告の応答順が入れ替わる[単体試験](../web/src/workspace/useScreenReporter.test.tsx)と、比較画面の報告を意図的に止めてから再開するブラウザ試験で確認した。
- `EUMENES_BENCH_BLENDER=1` を固定試験に付けると、[両画面の描画時間](../tests/browser/web-blender-measure.ts) を各モデル 30 回測る。変更要求から両方が同じ版を表示するまでの p95 は、穴あき板 758 ms、トレー 470 ms、スタンド 302 ms。ヘッドレス Chromium、消音、ソフトウェア描画。推論時間は含まない。
- 保存済みの LARM では接続と短い JSON 生成に成功したが、共同編集の最初の依頼で出力上限に達し、`chat_stream_incomplete` で終了した。候補や保存版の追加はなかった。
- 標準の OpenAI 互換 API を一時 DB の会話に割り当てた試験では、断面の選び方と測定方向の誤りによる不合格を確認。専門担当への説明とツール定義を修正し、実測 9.9998°、下端の中心と面接触の維持、数値編集、競合、成果物の復帰まで通過。比較ボタンの表示まで背板 3.000 秒、受け 2.969 秒。試験をリポジトリに追加して再実行した回も合格し、各 2.002 秒、1.544 秒だった。画面報告の受理待ちを追加した後も同じ試験が通り、各 3.418 秒、2.032 秒だった。
- 試験専用の推論ポートを OpenAI に接続した場合は、会話での依頼から比較ボタンの表示まで背板が 11.601 秒、受けが 10.136 秒。採用、数値編集、背面からの方向指定、CLI との競合、会話からの保存版の再表示と実測・GLB の照合まで通過した。製品の推論設定や切替動作は変更していない。
