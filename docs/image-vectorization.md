# 画像のSVG変換

添付画像または保存画像1枚から、EumenesにSVGを保存する。会話の画像参照とArtifactの画像選択が同じ操作につながる。完了結果は元画像と並べて確認でき、SVG原本をダウンロードできる。

## 登録と接続

- `toolchain:image.vectorize@2` → `package:image.vectorize@2` → `binding:image.vectorize@1` → `adapter:image-vectorization@1` → `artifact:image-vectorization.workspace@1`。会話担当は依頼と提示済みの参照から対象を決める。指定された画像が1件に定まれば変換し、対象が曖昧なら確認する。
- backendは保存済みLARM設定とControl認証を使い、`GET /v3/agent-profiles?profile=imageVectorization`で対応を確認する。画面の閲覧では起動しない。実行ごとに専用Agent Connectionを作成し、準備完了後にclaimする。変換POSTにはclaimのendpoint・model・短期credentialを使う。
- 受付IDとジョブを既存writerで同時に保存する。実行中の受付は1件。LARMの起動待ちは120秒、推論クライアントは305秒、ジョブは最長480秒または親の期限まで。画面の操作応答は受付時点で返り、進行と終端をポーリングで読む。
- 入力はPNG・JPEG・WebPの静止画1枚。最大4 MiB、4,194,304画素、一辺8192 px。変換後はSVGの静的subsetと応答の契約を検証し、元画像参照・原本・モデル・設定・計測情報と共に保存する。ビューの座標は原本のまま保持する。
- 受付後の推論は一度。取消・異常・成功時に自分のConnectionを独立した通信で解放する。保存した結果はジョブが成功したときに公開する。解放の応答が確認できなかった場合は画面へ通知し、上流の回収に委ねる。プロセス強制終了後も推論を再送しない。

## Artifact

画像生成の一覧と同じサムネイルグリッドをSVG一覧と添付画像の選択に使う。SVG一覧のカードから元画像との比較を開き、保存済みの原本をダウンロードできる。変換途中や失敗した履歴は「処理状況」から開ける。保存画像の選択には既存の画像ピッカーを使う。狭い画面では比較を縦に並べる。SVG一覧のサムネイルは認証済みAPIのSVGを画像として読み込み、比較プレビューでは取得したBlobを画像として表示する。SVG原本は添付として配信する。

## 確認項目

bundle検査、入力とLARM契約の固定試験、Toolと保存・取消・認可の結合試験、Artifactのブラウザ操作を順に確認する。実接続では図形・グラフ・日本語図解を一枚ずつ変換し、それぞれの原本保存、プレビュー、ダウンロード、Connection解放を確認する。

`bun run build:web` の後、`bun scripts/image-vectorization-live.ts --run` で実接続を確認できる。保存済み接続先を読み、隔離Eumenesとブラウザで合成画像を扱う。グラフは検証用にLARMの画像一覧に取り込み、選択・変換を確認した後にその1件を削除する。証跡は `verification-reports/image-vectorization/` に残る。

[LARMの連携契約](https://github.com/ugnoguchigxp/local-LLM-harness/blob/main/specs/eumenes-unlimited-svg-domain-handoff-2026-12-06.html)
