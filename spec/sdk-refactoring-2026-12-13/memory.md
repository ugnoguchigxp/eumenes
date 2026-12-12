# ME　Memory と Memory Host の担当拡大

[分担](sessions.md) ／ [CX の見積もり](context.md) ／ [DL の利用](dialogue.md) ／ [配布](release.md)

**移管先**　`eumenes_memory` の本体ライブラリ。`eumenes-memory-host` は同じ開発元の利用者。既存の [Memory 導入手順](../../../eumenes_memory/docs/host-guide.md)に従い、core はモデルを呼ばず、DB 接続・writer・journal 媒体をホストから借りる。製品の記憶と CLI・MCP の記憶を別々に作らない。

## ME1　検索処理を固定する

[検索の採点](../../api/domains/memory/service/recall-score.ts)、[順位決定](../../api/domains/memory/service/recall.ts)、[入出力](../../api/domains/memory/contracts/recall.ts)、[検索設計](../.archived/memory-recall-implementation-2026-11-23.md)を照合する。開発元の既存検索・全文索引との違いを確認し、会話用の順位を別方式へ暗黙に切り替えない。

| 合成条件 | 一致させる結果 |
| --- | --- |
| 全角・半角、大小、語の切れ目、単字、ひらがな、200文字の境界 | 正規化、検索語、得点。空の検索と、語が残らない入力は区別 |
| 空の検索、同点、同時刻、傾向と事実 | 順位、ID、版。空検索時の傾向の位置も一致 |
| `shown`、`omitShown`、`minScore` と同点、上限1・21と範囲外 | 件数 `total` と `matched`、返却順、`inProfile`、閾値の境界 |
| 訂正、学習停止、機微・他者の印、抑制、忘却 | 用途別の公開可否と印、根拠、推測の区別。読取りで状態を変えない |

## ME2　検索と選別の公開口を足す

1. 開発元の `src/domains/` 内で既存の所有者と統合する。モデル不要の記憶検索関数を `src/index.ts` から公開する。入力は照会と、ホストが現在の用途で許可した候補の ID・版・検索用文字列・種別・新しさ。出力は順位付きの ID・版・得点と件数。候補に無い値を返さず、本文や DB をライブラリ内に保持しない。
2. [profile.ts](../../api/domains/memory/service/profile.ts) の `publishedOrder` と `keepOrder` は役割が異なる。現在の順序、属性、残す量を明示すれば再現できる計算だけを次に移す。常時区画の対象、東京日付、機微情報の扱い、予算設定は本体が渡す。新しい選別基準を導入しない。
3. Memory Host が同じ core を同梱し、既存の検索と CLI・MCP の契約が維持されることを測る。変更不要の面を無理に共通化しない。`bun run verify`、`bun run verify:package`、`bun run verify:host` と配布物だけの利用試験を開発元で行う。依存するテスト環境は開発元の手順に従う。

## ME3　Eumenes 側を縮める

- [context-window.ts](../../api/domains/memory/service/context-window.ts) で現行候補と版を読み、公開計算を呼ぶ。`recall.ts` は結果を元の項目へ対応付ける。`explicit.ts` は `flattenText` を使うため、重複確認の挙動が一致するまで移管元ファイルを丸ごと消さない。
- 読取り、会話に渡す記憶、成果記録、明示操作、Steward の整理、忘却・復旧で、渡す公開型を分ける。[Steward の既存の型](../../api/domains/steward/service/types.ts#L23)と [アプリの成果記録](../../apps/contracts.ts)を再利用する。会話が参照する型は DL が切り替える。
- [共有ホスト](../../api/domains/memory/service/shared-host.ts)の接続、除外台帳、`forget_seq`、journal の追記・復旧、`registerForgetPurge` による推論・World・仕事への波及は Eumenes に残す。記憶を切った場合も既存の忘却制約を守る。`memory-host` の認証情報や MCP 接続を SDK に渡さない。

### 受入と削除

`bun test ./api/domains/memory/test/recall.test.ts ./api/domains/memory/test/context-window.test.ts` → `bun test ./api/application/memory-package-integration.test.ts ./api/application/memory-host-integration.test.ts ./api/application/agent-attempt-purge.test.ts` → `bun run verify -- --domain memory --domain steward --domain dialogue --domain world --domain goals`。合成履歴で保存 → 別会話から取得 → 訂正 → 参照中の忘却 → 再開を比較する。旧版復活0、古い回答の採用0を確認する。H は core・host と既存 schema の互換を組で確認し、旧計算を消す。復帰時も忘却 journal は保つ。
