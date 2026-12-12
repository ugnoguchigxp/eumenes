# H1　4担当の成果を合わせた追加検証

2026年12月13日 JST。[H0 の基準](H0-6ff5e3eb.md)・[H1 の担当別受入](H1-6ff5e3eb.md)・[IF2](../IF/IF2-6ff5e3eb.md)・[CX1](../CX/CX1-6ff5e3eb.md)・[ME1](../../../../../eumenes_memory/spec/reviews/sdk-refactoring/ME1-5bd6454.md)

**推論3利用先の移行を受入。** 利用側の型は各49操作から3操作になった。共有実装は3操作をすべて提供し、不足時の既存のエラー経路は利用側で維持する。接続を含む製品コード6ファイルは Bun 1.4.4 の `Bun.Transpiler`（`loader: "ts"`、`target: "bun"`）による変換後の JavaScript が変更前と一致した。Memory と ContextWindow は比較例と公開型案を受領した段階。

## 再検証した範囲

試験専用の一時サーバーの起動・停止について利用者の許可を得た後、[固定コピーの手順](../../../../docs/verification.md#並行作業中の固定コピー)で試験名の除外を外した。基準 `6ff5e3eb` に H・IF の14ファイルと CX の専用試験を載せ、実装と試験15ファイルの内容を `e88534a2` と照合した。後者に同梱された Web Blender と Curiosity 等の差分は今回の合否に含めていない。開発環境への反映は行っていない。

| 範囲 | 結果 |
| --- | --- |
| 変更した domain 試験と CX の新規試験 | 8ファイル131件成功。CX の37件を含む |
| 共有実装の組立て | 15件成功。3利用先それぞれで成功、採用拒否、期限切れ、待機中取消、実行中取消を確認 |
| `inference`・`image`・`music`・`excalidraw` | `verify` 合格。Bun 80ファイル505件、Web 21ファイル97件成功。実 HTTP リレーの試験を含む |
| `larm`・`dialogue`・`agent-runtime` | `verify` 合格。Bun 217ファイル1,532件、Web 4ファイル30件成功 |
| 合成入力での通し試験 | 画像15件・音楽11件・Excalidraw 4件成功。個別実行で期待値計295件 |
| `eumenes_memory` での比較 | 当初の単独2件・比較3件成功。追加レビュー中の4ファイル版でも単独2件・比較5件成功。同点の入力順を変えた例も含む |
| Eumenes の `memory` と自動選択される結合試験 | `test:domain` で238件中237件成功。終了順の1件で失敗。Memory Host のソケット・CLI・MCP 結合は成功 |

件数は各工程の値で、重複する試験を含む。Web は Vitest。ブラウザー E2E、実接続、実機器、配布物の更新は対象外。

## 合格しなかった既存項目

- `larm`・`inference`・`memory`・`dialogue`・`agent-runtime` の一括 `verify` は [context-window.ts](../../../../api/domains/memory/service/context-window.ts) の整形指摘で停止。変更前の固定コピーでも `bun fmt --check api/domains/memory/service/context-window.ts` で再現した。
- `memory` の試験を個別に実行すると、[終了順の期待値](../../../../api/application/server.test.ts#L134)に [実装が閉じる kakudo](../../../../api/application/server-lifecycles.ts#L334) が含まれていなかった。変更前の固定コピーで `bun test ./api/application/server.test.ts` を実行して同じ1件の失敗を確認した。上記3ファイルは変更前・統合版・作業元で一致した。既存項目は今回の移行から分離し、期待値を変更していない。

## 再現と照合

固定コピーには `spec/reference/larm-monitoring-v1/` の公開例と、型検査が参照する `spec/verification/goal-autonomy-2026-11-23/check-readme.ts` を基準版から含める。初回に不足していた監視の例を補い、起動時ログを読むサーバー試験ではログを抑止しない環境で再実行した。複数の Bun プロセスで実行すると既存の画像取り込み試験が5秒を超える場合があった。個別試験で結果を確認し、同じ制限時間と期待値のまま公式の直列実行指定を使った。

```sh
# Eumenes の固定コピーで順に実行
EUMENES_VERIFY_SERIAL_TESTS=1 bun run verify -- --domain inference --domain image --domain music --domain excalidraw
bun run verify -- --domain larm --domain dialogue --domain agent-runtime
bun test ./api/infrastructure/context-budget.cx1.test.ts
bun test ./api/application/media/planning-inference-integration.test.ts
bun test ./api/application/media/image-e2e.test.ts
bun test ./api/application/media/music-e2e.test.ts
bun test ./api/application/media/excalidraw-e2e.test.ts
bun run test:domain -- --domain memory
```

追加レビュー時点の Memory 試験は `eumenes_memory` で `bun test ./test/sdk-refactoring/me1/state-search.test.ts` と `ME1_EUMENES_CHECKOUT="$EUMENES_COPY" bun test ./test/sdk-refactoring/me1/eumenes-recall.test.ts` を実行した。`EUMENES_COPY` は Eumenes の固定コピーの絶対パス。開発元の後続変更については ME1 の最新記録を参照する。

| 照合対象 | 値 |
| --- | --- |
| 4領域 run ID | `2026-12-12T22-30-54-429Z-0a2ac07a-f4b8-49a4-8299-532f54af82c8` |
| 3領域 run ID | `2026-12-12T22-32-31-329Z-1e5a74d7-2866-47e9-8918-e2693e606b78` |
| 両 run の開始・終了・通し終了の入力 SHA-256 | `58fa444113cc85afa9bbd60bf8e6c60019961796396998c91877f07ffbe02207` |
| Eumenes 15ファイルの SHA-256 一覧のハッシュ | `301fa74be3c5f4665c68f993d4559f1038d6a2f284e9e5e8303e5884ce648052` |
| 07:35 JST に `5bd6454` の固定コピーで再検証した ME1 試験4ファイルの SHA-256 一覧のハッシュ | `0d5fb68ffbae77210fef885b54f1dea233c6904d483a070c0c006a43c394f9ee` |

各一覧はリポジトリ相対パス順の `shasum -a 256` 出力。両 run で `integrityErrors` は空、DesignSystem のビルド出力は利用後と一致し、対象外の静的検査警告が各9件あった。
