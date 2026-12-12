# IF2　計画用推論の公開型と3ドメインの確認

2026年12月13日 JST。推論担当、利用側、**コードと部分試験を H に引き渡し済み**。 [担当計画](../../../sdk-refactoring-2026-12-13/inference.md)・[H0 基準](../H/H0-6ff5e3eb.md)・[IF1 現行結果](IF1-6ff5e3eb.md)

## H1 が使う接続

`api/domains/inference/index.ts` の公開型は `PlanningInference`。次の3操作の引数、戻り値、任意性を `InferencePort` から継承する。

- `captureUserControlInTransaction(db, input)` が writer 内で要求を確保する。
- `executeControl(requestId, messages, signal, control?, session?)` が writer の外で実行して `Promise<Receipt>` を返す。
- `acceptInTransaction(db, receipt)` が保存と同じ writer 内で採用可否を返す。

`createImage`、`createMusic`、`registerDrawingOperations` の `deps.inference` がこの型を受け取る。音楽の生成と再生は同じ依存を使う。H は `server-media.ts` および application の fixture で、既存の `createInference` 実体を `Required<PlanningInference>` として検査し、3利用先へ渡せる。例は `const planningInference: Required<PlanningInference> = inference`。利用側が3操作すべてを実装した合成代役で動き、`InferenceService` が3操作を実装することは domain の型試験で確認する。

失効の統合試験では、合成プロバイダーから実体に成功レシートを取得させた後、利用側に返す前に公開の要求取消を fixture の writer から適用できる。ここで要求を取り消すと画像は `image_plan_invalidated`、音楽は `music_plan_invalidated`、Excalidraw は `excalidraw_plan_invalidated` となり、生成 job、オープン job、外部送信が0件になるかを確認できる。音楽再生は採用前にライブラリーを読む既存の順序がある。失効・取消後のプレイリストでは曲の保存0件を照合する。

## 版と差分

- Eumenes `main`、基準 `6ff5e3ebfddf1aba3e7521731cb074f4691092ed`。固定コピーは基準と IF の4ドメインの対象差分で構成した。
- 製品コード5ファイルで公開型と利用側の依存だけを変更した。TypeScript 6.0.2 による型消去後の JavaScript は5ファイルとも基準と一致した。
- 試験7ファイルで推論の強制変換5件と未使用の `captureControlInTransaction` 代役を外した。生成・再生・オープンの4経路で、正常、不正出力、操作未提供、採用拒否、失効、実行中の取消を確認する。`InferencePort` の残存参照は3利用ドメインで0件。
- 追跡済み差分の SHA-256 は `b1b783ca97bad51d3c94b2c1c7053941e30099135d4efe35d6bb6ad521863e45`。追加試験を含む変更12ファイルの SHA-256 一覧をパスで整列して再度ハッシュした値は `39cc12756ad1cba7535b94b3414b355cfc905e8961bccc0b80237ae9404864a5`。引き渡し時に原本と固定コピーの12ファイルが一致した。

## 部分試験

Bun 1.4.4、macOS 27.2.1 arm64。固定コピーで9ファイル121件成功、失敗0。採用前の拒否後に生成・図面オープン job が増えず、合成の遅延応答に対する採用が0件になることを確認した。ログは `/private/tmp/eumenes-if-6ff5e3eb.qvLfRyRT/candidate-partial.log`。

```sh
bun test ./api/domains/image/test/service.test.ts ./api/domains/image/test/capacity-wait.test.ts ./api/domains/music/test/service.test.ts ./api/domains/music/test/capacity-wait.test.ts ./api/domains/excalidraw/test/capacity-wait.test.ts ./api/domains/excalidraw/test/planning.test.ts ./api/domains/inference/test/inference.test.ts ./api/domains/inference/test/inference-control.test.ts ./api/domains/inference/test/inference-sessions.test.ts
```

## 最終検証

**IF2 の実装・固定検証完了。** 初回の結合検証では、画像と Excalidraw の試験が `toEqual` に読み取り専用タプルを渡したため、型検査で TS2769 が2件出た。期待値の要素を同じ順で可変配列に展開し、部分試験から再実行した。引き渡し時の製品コード5ファイルの内容は最終版と一致する。

| 段階 | 結果 |
| --- | --- |
| 部分 | 再実行した9ファイル121件成功、失敗0。操作未提供、採用拒否、失効、取消のエラー・後続 job・送信数を IF1 の結果と照合 |
| 結合 | 4ドメインの `verify` 合格。型検査合格、Bun 79ファイル490件、Web 21ファイル97件成功。対象外の既存警告9件（境界2、サイズ2、整形4、lint 1） |
| 通し | 画像・音楽・Excalidraw の fixture E2E 3ファイル30件成功、失敗0。基準と候補で成功した試験名30件が一致し、期待値295件が通過 |
| 入力照合 | verify 開始時、終了時、通し終了後の入力ハッシュが一致。`integrityErrors` は0件。DesignSystem は固定コピー内でビルドし、ビルド直後と結合終了時の出力ハッシュも一致 |

```sh
bun run verify -- --domain inference --domain image --domain music --domain excalidraw
bun test ./api/application/media/image-e2e.test.ts ./api/application/media/music-e2e.test.ts ./api/application/media/excalidraw-e2e.test.ts
```

- 2026年12月13日 07:19 JST の verify run ID は `2026-12-12T22-19-37-857Z-569ea3d6-e883-4728-b737-90cdd149f059`。入力 SHA-256 は `d21a60725a339ccd7df0a4b7488c952df89888e502abe2f2ca281b04ece12fea`、DesignSystem 出力 SHA-256 は `42a87cbd21b7f0d374d850cd34bfc3ebf7570ea34803492d8a5e1b4bee2b0afb`。
- 固定コピーの親 `/private/tmp/eumenes-if-6ff5e3eb.qvLfRyRT/` に `candidate-partial-final.log`、`candidate-verify-final.log`、`candidate-e2e.log` がある。verify の `report.json` と工程ログは同ディレクトリ内の `baseline/verification-reports/runs/<runId>/` にある。`baseline` は基準を取得した固定コピーのディレクトリ名で、合格した run には下記の候補差分が入っている。
- 元のチェックアウトと固定コピーの対象12ファイルの実バイト、および追跡済み差分の一致を確認した。追跡済み差分は `git diff --no-ext-diff --binary HEAD -- api/domains/{inference,image,music,excalidraw}` の SHA-256 `f9dff6f449ad487b3b3492802b68c656ef78346db2e6f20f94571e85af2ab5e8`。追加試験を含む下表の `<SHA-256><半角空白2字><パス><LF>` をパス順に連結した SHA-256 は `2075057167e40c13eade876a274204f6bf04d957c1c7af485afc950da17a9bb2`。

<details>
<summary>最終版の対象ファイルと SHA-256</summary>

| パス | SHA-256 |
| --- | --- |
| `api/domains/excalidraw/service/operations.ts` | `627ade947f26a2e8cbbf7d120de5b3144ae924cb345a6740ed3537530a40f725` |
| `api/domains/excalidraw/test/capacity-wait.test.ts` | `fab4de952621b2ee8c9319132b2a3f19edfd2889017d32485985f8ebabc702d7` |
| `api/domains/excalidraw/test/planning.test.ts` | `e33a209d5cd70fec8e748b1f7ceca410760ff0c4d55a1af31bee224d69b4386f` |
| `api/domains/image/service/index.ts` | `14072461819c4618e8ff9b9afb8c97432b1b24b38efd11efbe1258621e2b06b1` |
| `api/domains/image/test/capacity-wait.test.ts` | `817c7af7ce2b68aa4089dad09a3938541197a0692abf26f55ffa6a2e20ad6db2` |
| `api/domains/image/test/service.test.ts` | `c58b1b54928006fc986fb99b6d8364d484e5d5ccaf9b0c832d638a402453ec59` |
| `api/domains/inference/contracts/index.ts` | `a8324bb21271152132f67c1df591bf5f4639b5822e391f056cda42e3c569cfe9` |
| `api/domains/inference/index.ts` | `4f8d2f5b5071c9fe172efcb296cf4cb31a7c81b374f20c5c19844af6a4fb8ce2` |
| `api/domains/inference/test/inference-control.test.ts` | `96deffc40e3b2acf27bc8024c208818c2451c7119b22b7a40513c8a27f196840` |
| `api/domains/music/service/index.ts` | `f88acf726e76e05f1a980a8f006798a05de692735633a9ace31276e5d7abcd63` |
| `api/domains/music/test/capacity-wait.test.ts` | `0d37f3afea073cf261304c62fe6d8671ffb113708a155ad35efaa2955a2f1603` |
| `api/domains/music/test/service.test.ts` | `8b16d00643eb91e26ac7ef8669a351e7045f9e6074b26abb4f96ddc028cac4e6` |

</details>

## 担当境界と未実施

共有配線と実体を使った失効の結合受入は H1 が担当する。ここでの検証版は基準と IF 差分を合わせた版で、H の共有差分および先行する Web Blender と Curiosity の作業は含めていない。配布物の更新は不要。切り戻しが必要な場合は、H の共有接続と調整した上で上表の IF 対象差分だけを基準へ戻せる。DB、API、イベントを変更する差分はない。

IF3、ブラウザー E2E、live 接続、実機器、通常環境への反映・サーバー操作は未実施。
