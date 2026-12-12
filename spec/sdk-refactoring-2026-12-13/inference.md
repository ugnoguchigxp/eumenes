# IF　制御推論・会話推論・ASR・TTS の SDK

[分担](sessions.md) ／ [型と採用の契約](contracts.md) ／ [音声の利用側](voice.md)

本体内で完結する最初の移行。`api/domains/inference` の既存の service が実体を持ち、用途別の型を公開する。`LarmPort`、クラウドの接続、接続設定の取得、台帳、合成の直列化をそれぞれ作り直す必要はない。

## IF1　必要な操作を測る

[InferencePort](../../api/domains/inference/contracts/index.ts#L241) は調査時49操作で44個が任意。必須の5個に `transcribe` と `speak` を含む。[画像](../../api/domains/image/service/handlers.ts)、[音楽](../../api/domains/music/service/handlers.ts)と[再生計画](../../api/domains/music/service/playback.ts)、[Excalidraw](../../api/domains/excalidraw/service/operations.ts) が直接使うのは同じ3操作。実装時に再集計する。

- 提供側の公開操作、利用先の引数・別名・転送・分割代入・任意呼出し、テスト代役を一覧にする。単純な参照数だけで未使用と決めない。
- 計画が正常、出力が不正、機能が未提供、権限が失効、採用が拒否、要求中の取消を固定する。現在の各エラーと後続処理の起動数を記録する。

## IF2　3操作で3ドメインを通す

[型の例](contracts.md)を `inference` の公開入口から提供する。`createImage`、`createMusic` と Excalidraw の依存型を縮める。`captureUserControlInTransaction` → `executeControl` → `acceptInTransaction` を分けたまま、計画の検証と保存を各 domain に残す。受付と採用の間に他の作業で権限が失効し得る。

[画像の試験](../../api/domains/image/test/service.test.ts#L107)、[音楽の試験](../../api/domains/music/test/service.test.ts#L142)、各 `capacity-wait.test.ts` で対象の強制変換を取り除く。型検査で無関係な音声操作を要求せず、存在しない操作の呼出しも通らないことを確かめる。試験の通常経路では3操作すべてを実装した代役を使う。機能未提供の異常系を残す。

IF2 の完了時点で、末尾の部分・結合・通しのうち3利用先に該当する試験を実行する。IF1 の記録と照合し、公開型、代役の例、共有の組立てに必要な差分を H に渡す。

## IF3　実行基盤を共有したまま公開口を分ける

| 利用先 | まとめる操作 | 残す差異 |
| --- | --- | --- |
| OCR・担当の制御 | 3操作、必要な入力能力確認・要求取消・照会 | [OCR](../../api/domains/ocr/service/correction-handler.ts) の画像対応確認、取消後の通知 |
| 会話・専門担当 | 設定の確保、生成・ストリーム、採用、破棄 | 手番と回答の親子関係、設定失効、最終保存は DL |
| ASR | 認識要求取得、音声入力の実行、採用根拠 | 単発の `transcribe` と手番付きの `executeRequest` を区別 |
| TTS | 句の要求、合成、配信情報、採用 | `speak`、`speakWithDelivery`、手番に属する句の要求を別々に扱う |
| 実行管理 | 使用量、接続、終了、画面の所有権、設定変更 | 必要な所有者にのみ渡す。接続の終了は H |

[要求操作](../../api/domains/inference/service/request-operations.ts)、[共有レーン](../../api/domains/inference/service/speech-lane.ts)、[同一要求の合流](../../api/domains/inference/service/voice-access.ts)を維持する。IF が公開型を確定し、H が同じ `createInference` の実体で配線する。VO・DL・AR はその型が届くまで現行の入出力を固定できる。

## IF4　残存利用と検証

`claude-code`、`development-supervision`、`person-model`、`application` 下の残存利用を所有者と照合する。`steward/contracts` の同名型や Pipeline の型は別契約。全利用・移行用の試験・再公開を確認するまで元の `InferencePort` 全体を削除しない。当初の完了条件は3利用先の全機能型への依存と、その依存を隠す型変換が各0件になること。

- 部分　`bun test ./api/domains/image/test/service.test.ts ./api/domains/music/test/service.test.ts ./api/domains/excalidraw/test/capacity-wait.test.ts`。採用拒否で `image_plan_invalidated` と `music_plan_invalidated` が保たれる。
- 結合　`bun run verify -- --domain inference --domain image --domain music --domain excalidraw`。IF3 は `ocr`、`voice-dialogue`、`dialogue`、`agent-runtime`、`service-tests` 等の変更先を追加する。
- 通し　`bun test ./api/application/media/image-e2e.test.ts ./api/application/media/music-e2e.test.ts`。画面への影響がある場合は `tests/browser/image.spec.ts` と `tests/browser/excalidraw.spec.ts` を別々に実行する。差があれば該当利用先の型・配線だけを戻す。
