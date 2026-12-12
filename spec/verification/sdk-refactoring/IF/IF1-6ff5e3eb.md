# IF1　計画用推論の現行契約と結果

2026年12月13日 JST。推論担当、利用側、**基準確認済み**。画像生成、音楽生成・再生計画、Excalidraw の確保・実行・採用と、採用後に起動する処理を比較対象にした。 [担当計画](../../../sdk-refactoring-2026-12-13/inference.md)・[H0 基準](../H/H0-6ff5e3eb.md)

## 版と対象差分

- Eumenes `main`、`6ff5e3ebfddf1aba3e7521731cb074f4691092ed`。H0 の担当対象・fixture・計画の37ファイルを作業ツリーと照合し、固定コピーでは対象ソース・fixture の SHA-256 の一致を確認した。
- IF の4ドメインは開始時点で基準と一致した。対象の `git diff --no-ext-diff --binary HEAD` の SHA-256 は `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`。対象追跡ファイルのパス順付き SHA-256 一覧を再度ハッシュした値は `f17fdf98b185d13985536b03205bbd2bbe2f93bcadde20d88aae6791de71fd0a`。
- 固定コピーには基準コミットの追跡ファイルとインストール済み依存を使った。Web Blender、Curiosity、ほかの担当の未コミット差分を比較入力から外した。コピー内の `@eumenes/*` はコピー側 workspace を指す。Bun 1.4.4、macOS 27.2.1 arm64、一時 DB・合成応答。比較用の追加試験は固定コピーの試験ファイルだけに置いた。

## 呼出しと代役の照合

TypeScript の構文木では `InferencePort` は49操作、うち44操作が任意。必須の5操作は `status`、`answer`、`transcribe`、`speak`、`close`。

| 利用箇所 | 引数・転送と呼出し |
| --- | --- |
| `image/service/index.ts` → `handlers.ts` | `createImage` の依存を展開して登録。handler 内で `inference` を分割代入。画像の計画 job が確保・実行・採用 |
| `music/service/index.ts` → `handlers.ts`・`playback.ts` | `createMusic` の依存を各 handler へ転送。生成と再生の計画 job がそれぞれ確保・実行・採用 |
| `excalidraw/service/operations.ts` | `registerDrawingOperations` の依存から分割代入。計画 job が確保・実行・採用。`createExcalidraw` は図面のセッション管理を担う |
| application | `server-media.ts` と `toolchain.fixture.ts` は同じ推論実体を3利用先へ渡す |

4経路のいずれも準備時に `captureUserControlInTransaction` と `executeControl` を確認し、確保を writer 内、実行を writer の外、`acceptInTransaction?.` を保存と同じ writer 内で呼ぶ。画像・音楽の生成、Excalidraw のオープンは採用後の別 job。音楽再生は実行中にタグとトラックを読み、採用後にプレイリストと選択を保存する。

画像・音楽の `service.test.ts` と `capacity-wait.test.ts` に `as unknown as InferencePort` が各2件、計4件。音楽のサービス試験には対象経路が使わない `captureControlInTransaction` が1件ある。Excalidraw の容量待ち試験は `starting` から開始し、推論への `{} as never` が1件ある。

## 基準で観測した結果

| 場面 | 画像生成 | 音楽生成 | 音楽再生 | Excalidraw のオープン |
| --- | --- | --- | --- | --- |
| 有効な計画 | 採用1、生成1 | 採用1、生成1 | 採用1、検索1、プレイリスト確定 | 採用1、オープン job 1、lease 要求1 |
| 不正な出力 | `image_plan_invalid_json`、`image_plan_invalid_contract`、`image_prompt_empty` | `music_plan_invalid_json`、`music_plan_invalid_contract` | `music_playback_invalid_json`、`music_playback_invalid_contract` | `excalidraw_plan_failed`、queue は `handler_failed` |
| 確保・実行のいずれかが未提供 | `prepare_failed` | `prepare_failed` | `prepare_failed` | `excalidraw_plan_failed`、queue は `prepare_failed` |
| 採用が未提供・採用拒否 | `image_plan_invalidated` | `music_plan_invalidated` | `playlist_invalidated`。先行検索1、曲の保存0 | `excalidraw_plan_invalidated` |
| 計画実行中の能力失効 | `capability_revoked` | `capability_revoked` | 同じ採用前の能力照合、固定例は採用拒否まで | `excalidraw_plan_failed`、queue は `settle_failed` |
| 計画実行中の取消 | `cancel_requested` | `cancel_requested` | 固定例は採用拒否まで | `cancel_requested` |

画像・音楽生成・Excalidraw は各異常系で後続の送信0。新たな未提供・失効・取消例では後続 job も0。計画中の取消では signal の中断を確認してから成功の応答を返し、採用呼出し0と終端状態を確認した。既存の推論試験の取消・失効・採用拒否も通過した。

## 再現コマンドと実測

固定コピー内で実行した。既存の部分試験は8ファイル99件、旧版の通しは3ファイル30件、追加の入出力固定は3ファイル49件。いずれも失敗0。通しには Excalidraw の合成 E2E も含めた。

```sh
bun test ./api/domains/image/test/service.test.ts ./api/domains/image/test/capacity-wait.test.ts ./api/domains/music/test/service.test.ts ./api/domains/music/test/capacity-wait.test.ts ./api/domains/excalidraw/test/capacity-wait.test.ts ./api/domains/inference/test/inference.test.ts ./api/domains/inference/test/inference-control.test.ts ./api/domains/inference/test/inference-sessions.test.ts
bun test ./api/application/media/image-e2e.test.ts ./api/application/media/music-e2e.test.ts ./api/application/media/excalidraw-e2e.test.ts
bun test ./api/domains/image/test/service.test.ts ./api/domains/music/test/service.test.ts ./api/domains/excalidraw/test/planning.test.ts
```

最後のコマンドは IF2 で使う入出力の固定例を試験だけに適用して実行した。旧型で試験を受け渡す比較用ファイルの SHA-256 は順に `cc3fda07988b757f5ec1b7b78c34cb040a8be114fe0465f50f5841c43a0ae791`、`7b46b3fbd750aaf68ffabb16a3f3609ec3db9af0222ed9e3ca489b6c5733bb34`、`9f9bf32c65356ba0e91c8e29145174370c58e726d4a279a01e94e36e5bd20665`。製品コードの差分の SHA-256 は実行前後とも空差分の値だった。初回の追加試験では図面セッションの合成 ID が UUID の形式に合わず8件が失敗した。固定 UUID を使った再実行の結果を採用した。

ローカルの証跡は `/private/tmp/eumenes-if-6ff5e3eb.qvLfRyRT/` の `baseline-current-tests.log`、`baseline-e2e.log`、`baseline-characterization-final.log`。4ドメインの結合 verify は IF2 で実施する。live、ブラウザー、実機器は未実施。

### 音楽再生の追加照合

基準の製品コードで、IF2 の再生計画中の能力失効と要求中の取消も確認した。2件成功、失敗0。失効は `capability_revoked`、取消は `cancel_requested`。いずれも採用呼出し0、保存した曲0、生成 job 0。固定コピーの `baseline-playback.log` に記録した。

```sh
bun test ./api/domains/music/test/service.test.ts -t 'playback planning|running playback plan'
```
