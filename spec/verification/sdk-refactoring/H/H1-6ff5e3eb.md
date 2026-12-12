# H1　計画用推論の統合受入

2026年12月13日 JST。担当 H、利用側。基準 Eumenes `main` `6ff5e3ebfddf1aba3e7521731cb074f4691092ed`。[開始基準](H0-6ff5e3eb.md)・[H 担当票](../../../sdk-refactoring-2026-12-13/eumenes.md)・[受入条件](../../../sdk-refactoring-2026-12-13/release.md)

## 判定

**初回の推論統合は合格。** 画像・音楽・Excalidraw の計画処理を、確保・実行・採用の3操作に接続した。採用拒否、期限失効、待機中と実行中の取消では、3利用先とも後続 job と生成・図面オープンの外部要求が0件だった。IF1・IF2・CX1・ME1 は全件受領し、対象版を照合した。

## 版と対象差分

- `server-media.ts` で `buildCore` の共有実体が `Required<PlanningInference>` を満たすことをコンパイル時に確認した。画像・音楽・Excalidraw の各計画に同じ実体を渡す。利用側の3操作の任意性は IF2 の公開型で維持する。[共有の組立て](../../../../api/application/server-media.ts)
- H の結合試験は本体の `buildMedia` と `taskMediaPorts` を経由する。合成の子実行を受付済みとし、一時 SQLite、実際の `createInference` と Queue、合成プロバイダーを使用した。Excalidraw は合成 API で保存した図面を開く計画を使う。ASR・TTS を呼ぶと試験は失敗する。[結合試験](../../../../api/application/media/planning-inference-integration.test.ts)
- IF2 の追跡済み差分の SHA-256 は `f9dff6f449ad487b3b3492802b68c656ef78346db2e6f20f94571e85af2ab5e8`。追加試験込み12ファイルのパス順の SHA-256 一覧は `2075057167e40c13eade876a274204f6bf04d957c1c7af485afc950da17a9bb2`。IF2 の最終検証欄と一致した。
- H のアプリ組立て1ファイルと IF の製品コード5ファイルは、Bun の TypeScript 変換後の JavaScript が基準版と各々一致した。H の追跡差分の SHA-256 は `89567815060000da127b4d435f260d71ab86096357a6d775ed13bcf4d3f5fea3`。H と IF の14ファイルは表の版で固定した。SHA-256 一覧は `<sha256><半角空白2字><パス><LF>` をパス順に連結した。

| H のファイルまたは対象 | SHA-256 |
| --- | --- |
| `api/application/server-media.ts` | `240b2f6255cbc45ba2cfae66c6a6cfafde9572292afefe230fa3faf8a9bd65a1` |
| `api/application/media/planning-inference-integration.test.ts` | `452cdedc3d306206d5963e44eb707dd80f4113e585e3a92a547d85a6e30fa94f` |
| H と IF の対象14ファイルの SHA-256 一覧 | `d659edbf42fc38d6e30114947fae8fa4bc1165f7afadd42478c43b702a90b2a2` |

既存の Web Blender・Curiosity の差分は H の編集外。H0 の28ファイルのうち24ファイルが開始時と一致し、`package.json`、`bun.lock`、3D の `Parametric3dViewer.tsx` と `cad-scene.ts` には並行作業の更新があった。固定コピーは基準版、H、IF 最終差分で構成した。境界検査が一部 alias 以外の非相対参照を読み飛ばす点は H0 のとおり。配布入口の追加検査は H4。

## 3利用先の組立てと失効の結果

| 場面 | 画像 | 音楽 | Excalidraw | 採用と後続 |
| --- | --- | --- | --- | --- |
| 有効な計画 | `image.generate` | `music.generate` | `excalidraw.open` | 各1件採用、各1件だけ後続 job を登録 |
| 成功レシートの採用拒否 | `image_plan_invalidated` | `music_plan_invalidated` | `excalidraw_plan_invalidated` | 各1回の採用判定が拒否、採用0件、後続 job 0件 |
| 成功レシートが採用直前に期限失効 | `image_plan_invalidated` | `music_plan_invalidated` | `excalidraw_plan_invalidated` | 期限の境界で各1回の採用判定が拒否、採用0件、後続 job 0件 |
| 計画 job の実行前に取消 | `cancel_requested` | `cancel_requested` | `cancel_requested` | 要求の確保・実行・採用と後続 job は各0件 |
| 合成プロバイダーが回答する前に取消 | `cancel_requested` | `cancel_requested` | `cancel_requested` | 実行は各1件。signal を中断し、遅延応答を棄却。採用と後続 job は各0件 |

異常時は次の queue tick でも生成 POST や図面 lease の要求が0件。音楽生成の計画を開始したときの provider 一覧 GET は従来どおり1件。音楽の再生計画と能力版の失効ケースは IF2 の部分試験でも照合した。

## 検証結果

| 工程 | 固定コピーで確認した結果 |
| --- | --- |
| 基準版 | H が既存の部分試験6ファイル72件と本体組立て15件を実行。失敗0。H の初期版と最終版の組立て試験で期待値と合成応答は共通 |
| 部分 | IF2 の最終差分を反映後、9ファイル121件成功。失敗0 |
| 結合 | H の本体組立て15件成功。失敗0。4領域の型・静的検査が通過し、Bun 80ファイル504件と Web 21ファイル97件が成功。実 HTTP relay 1件を試験名で除外 |
| 通し | 既存の合成 E2E は画像15件、音楽11件、Excalidraw 4件の計30件成功。失敗0、期待値295件 |
| 終了時照合 | 原本とコピーの対象14ファイルが一致。開始、領域検証終了、通し終了の入力 SHA-256 がすべて一致。 `integrityErrors: []` |

領域検証は 07:23 JST 開始。 `report.json` の run ID は `2026-12-12T22-23-49-064Z-917d7de2-d0d7-4d93-8060-3af2bf04f218`。静的検査の既存の対象外警告は9件（境界2、サイズ2、整形4、lint 1）。型診断は0件。DesignSystem は同じ固定コピーで先にビルドし、4領域の検証では入力と出力を照合したビルドを再利用した。ビルド直後から通し終了まで出力の SHA-256 は一致した。

| 実行証跡 | SHA-256 |
| --- | --- |
| 検証入力の開始・終了・通し終了 | `0133b2b5fceb78d195f0cf7e7d1955fb356edebde0fc2a17c26d11a620626bda` |
| DesignSystem 出力 | `42a87cbd21b7f0d374d850cd34bfc3ebf7570ea34803492d8a5e1b4bee2b0afb` |
| 最終 `report.json` | `a745b596c1f7fd4d9eeb6639c1fc6f05c9edc00ed63993ff5d06d7c44fc4f468` |

H 専用の固定コピーの親は `/private/tmp/eumenes-sdk-h.K7T64y/`。 `source/verification-reports/runs/<runId>/report.json` と各工程ログ、`candidate-files-final.sha256`、`baseline-partial.log`、`baseline-h-planning.log`、`candidate-partial.log`、`candidate-h-planning-final.log`、`verify-four.log`、`candidate-e2e.log` に記録した。

## 固定コピーと再現コマンド

[固定コピーの手順](../../../../docs/verification.md#並行作業中の固定コピー)に沿って `git archive 6ff5e3eb` を展開し、コピー内の独立した Git metadata で基準を参照した。既存の検証記録を除き、型検査が読む基準版の `spec/verification/goal-autonomy-2026-11-23/check-readme.ts` だけを補った。インストール済みの依存からルートと各 workspace の依存を複製し、workspace の参照先と DesignSystem 出力はコピー内で解決した。製品 DB、鍵、設定、ログは入力に含めていない。Bun 1.4.4、macOS 27.2.1 arm64。

```sh
# IF2 最終差分と H の2ファイルを反映した固定コピー source/ で実行
bun test --preload ../deny-listen.ts \
  ./api/domains/image/test/service.test.ts ./api/domains/image/test/capacity-wait.test.ts \
  ./api/domains/music/test/service.test.ts ./api/domains/music/test/capacity-wait.test.ts \
  ./api/domains/excalidraw/test/capacity-wait.test.ts ./api/domains/excalidraw/test/planning.test.ts \
  ./api/domains/inference/test/inference.test.ts ./api/domains/inference/test/inference-control.test.ts \
  ./api/domains/inference/test/inference-sessions.test.ts
bun test --preload ../deny-listen.ts ./api/application/media/planning-inference-integration.test.ts
EUMENES_VERIFY_SERIAL_TESTS=1 bun ../verify-no-listener.ts \
  --domain inference --domain image --domain music --domain excalidraw
bun test --preload ../deny-listen.ts ./api/application/media/image-e2e.test.ts \
  ./api/application/media/music-e2e.test.ts ./api/application/media/excalidraw-e2e.test.ts
bun -e 'import { verificationRevision } from "./scripts/verification-inputs"; console.log(verificationRevision(process.cwd()));'
shasum -a 256 -c ../candidate-files-final.sha256
```

4領域の実行には元の `verificationPlan` と `executeVerification` を使用した。当該 Bun 工程に試験名フィルターを付け、ローカル待受を開く `a real HTTP relay preserves the native gateway Host across a different Mac-side port` だけを除いた。preload は想定外の待受をエラーとする。2ファイルは固定コピーの親に置いた。一度目は3領域を正規の `bun run verify -- --domain inference --domain image --domain music` で実行し、共有試験の `fetch` 模擬実装に `preconnect` が欠ける型指摘が出た。試験用の型を修正し、同じ期待値で結合と4領域を再検証した。

## 受領

| 記録 | H が照合した内容 |
| --- | --- |
| [IF1](../IF/IF1-6ff5e3eb.md) | 基準 `6ff5e3eb`。正常、不正出力、操作未提供、採用拒否、能力の失効、取消の固定値とエラーを確認 |
| [IF2](../IF/IF2-6ff5e3eb.md) | 最終欄の12ファイルと SHA-256 が一致。公開型は `PlanningInference`。最初の引き渡し後に試験の型が調整され、H は最終欄の版で実行 |
| [CX1](../CX/CX1-6ff5e3eb.md) | 基準 `6ff5e3eb`。計算本体と追加 fixture の SHA-256 が一致。利用可否の残量8,000／7,999の境界、見積り、切り詰めと会話境界、公開型案を受領。部分37件、結合62件、通し21件は提供記録を参照 |
| [ME1](../../../../../eumenes_memory/spec/reviews/sdk-refactoring/ME1-5bd6454.md) | 提供元 `5bd6454` と参照側 `6ff5e3eb`。参照ファイル9点、試験3点の差分、同梱 core 0.0.6 と Host 0.2.2 の tgz の SHA-256 が一致。全文検索と会話用順位の差、訂正・抑制・忘却の合成例、ME2 の型案を受領 |

## 未実施と切り戻し

ローカル待受を開く Excalidraw の実 HTTP relay 1件、ブラウザー E2E、live、実機器、通常環境の反映、配布受入は未実施。後続の IF3・CX2・ME2 はこの受入の範囲外。切り戻し単位は H の `server-media.ts` の型照合と IF2 の対象差分。追加試験はそれぞれの票に属し、既存の DB・API・イベントに切り戻す差分はない。
