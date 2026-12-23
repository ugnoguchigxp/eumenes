# Vite をやめ、画面のビルドと開発サーバーを Bun だけにする（2026-12-23）

状態：**実装済み**（2026-12-23。利用者の開発サーバーの起動し直しだけが残る）。利用者の返事（2026-12-23）：「はい。そのまま推奨通りでよいです。じっししてください」

利用者の依頼：「vite もbunで代替できるので削除してしまおうかと」「vite無しでもいいならそうしたい」

数値は「計測」（この文書のために、リポジトリの外に置いた試作で測った）、「計算」（ロックファイルから数えた）、「未確認」を区別して書く。計測は 10 コアの Mac、Bun 1.5.0。ほかの作業が動いている状態で測ったので、時間は目安。

## 0. 結論

| 問い | 答え |
| --- | --- |
| Vite なしで画面を作れるか | **作れる**。試作のビルドを画面なしの Chromium で開き、初期画面の表示、文字の送信、背景を Spatial に替えて模型 15 個を読み込むところまで、ページのエラーも欠けたファイルもなし（計測） |
| 見た目は変わるか | 初期画面・390px・メニューの全項目・設定の 12 区分・`/excalidraw` で、要素の数と実際に効く CSS を Vite 版と比べ、**見た目に出る差は 0**（計測）。違うのは、見えない 3 つの値だけ（6 章） |
| 何が減るか | 直接の依存 5 つと、入れるパッケージ 1,047 個中 138 個（計算）、ディスク約 134 MB。Vite を動かすための Node も不要になる。代わりに `bun-plugin-tailwind`（依存 0 個、26 MB）が 1 つ増える |
| 失うもの | `dev:apply` の画面側が、一瞬から**約 6 秒**になる（計測 5.6〜6.3 秒）。Vite が肩代わりしていた約 60 行分の変換を自分たちで持つ |

勧める理由は、今の使い方が Vite の利点をほとんど使っていないこと。`hmr: false`・`watch: null` で、編集は `dev:apply` まで反映しない決まりになっている。

## 1. いまの構成

| 役目 | 場所 | Vite に頼っていること |
| --- | --- | --- |
| 本番ビルド | `vite.config.ts`、`bun run build:web` | 変換、分割、素材の出力 |
| 開発サーバー | `scripts/dev.ts` が Node で Vite を起動 | 配信、`/api` の中継、CSP、`dev:apply` での読み直し（`scripts/dev-web-apply.ts`） |
| 部品パッケージ | `packages/design-system/vite.config.ts` | ES・CJS の出力、Tailwind、型定義のまとめ |
| 図の書体 | `scripts/excalidraw-assets.ts` | 書体の配信と複写 |
| ブラウザ試験 | `tests/browser/fixture.ts` の `launchWeb` と、直接呼ぶ 7 本（`live-voice`・`othello`・`usage-dashboard`・`run-speech`・`voice-detector`・`local-curation`・`google-accounts`） | 試験用サーバーと小さな画面のビルド |

外す依存：`vite`、`@vitejs/plugin-react`、`vite-plugin-dts`、`@microsoft/api-extractor`、`@tailwindcss/vite`。

## 2. 変えた後の構成

### 2.1 画面のビルド：`scripts/web-build.ts`

`buildWeb({ outDir, mode })` を 1 つ作り、本番・開発・ブラウザ試験が同じものを使う。中身は `Bun.build`（入口 `web/index.html`、`splitting`、内容から付けた名前）と、次の変換。

| 書き方 | 箇所 | Bun 1.5.0 だけの場合（計測） | 対応 |
| --- | --- | --- | --- |
| `new URL("./assets/…?no-inline", import.meta.url)` | 94 | **成功と出るのにファイルが出ない** | 変換で出力し、番地を書き換える |
| `new Worker(new URL("./….ts", import.meta.url))` | 4 | **成功と出るのにファイルが出ない** | 先に Worker だけをビルドし、番地を書き換える |
| `import … from "….ts?worker"`・`?worker&url` | 3 | 解決できず失敗 | 同上 |
| `import … from "….wasm?url"`・`.onnx?url` | 2 | 解決できず失敗 | 変換で出力する |
| `import.meta.glob` | 4 | 動く | 変えない |

- 元のコードの書き方は変えない。`packages/backdrops` は今の書き方のまま、ほかのビルド道具でも使える。
- Worker は本体より**先に**ビルドする。変換の中から別のビルドを始めると、Tailwind の変換と組み合わせたときに終わらなくなった（計測。2 分近く待っても終わらず止めた）。
- 出力が終わったら、JS・CSS・HTML に書かれた `/assets/…` と `/avatars/…` の番地がすべて実在するかを毎回調べ、**1 つでも欠ければビルドを失敗にする**。試作では 1,183 か所で欠け 0。
- `manualChunks` に当たる機能はない。起動時に読む JS は gzip で 316 KB から 749 KB に増える（計測）。同じ端末の中で読むので問題にせず、`scripts/bundle-budget.json` は新しい値で記録し直す。

### 2.2 部品パッケージ：ソースをそのまま読む

`packages/design-system` の `dist` をやめ、`exports` を `src` に向ける。`packages/artifact-ui` と `packages/backdrops` はすでにこの形。

- 型定義のまとめ、CJS の出力、`postinstall` のビルド、`scripts/build-design-system.ts`、検証側の `dist` の世代管理が不要になる。部品を直したあとのビルドし忘れもなくなる。
- 部品の中の別名（`@/`・`@components/`・`@lib/`）は 30 ファイルにある。利用側の型検査は部品側の別名を知らないので、相対パスに書き換える。
- 別名を解決できるようにした型検査では、結果は今と同じだった（計測。1,599 ファイル。エラーは並行作業中の `avatar-shader-vision/wires.ts` の 1 件で、`dist` を読む形でも同じく出る）。
- Tailwind は `bun-plugin-tailwind` で変換する。今の CSS にあるクラス名は全部含まれ、読む範囲が広がる分 105 個増える（計測）。
- `docling.spec.ts` と `docling-startup.spec.ts` は `dist/design-system.css` を直接読むので、`buildWeb` と同じ変換で作った CSS に替える。

### 2.3 開発サーバー：`scripts/web-server.ts`

ビルド済みのファイルだけを返す小さなサーバーを `Bun.serve` で作り、`scripts/dev.ts` が今と同じく子プロセスとして起動する。待ち受け先（`127.0.0.1:5173`）と `bun run dev`・`dev:web`・`dev:apply` の使い方は変えない。

今の動作から**変えないもの**：

- CSP と `X-Frame-Options`（`/excalidraw` だけ自分の画面への埋め込みを許す）。開発用 WebSocket の `ws://` だけは不要になるので外す。
- `localhost` で開いたときの 307 での移動、`/api` の中継、同じ画面からの要求にだけ API 認証を付け、それ以外では `Authorization` を外す規則（`api/infrastructure/dev-proxy.ts` をそのまま使う）。
- `/oauth/google/callback`・`/oauth/google/result` は API 認証を付けずに中継し、失敗の記録に認証コードを残さない。
- 編集は `dev:apply` まで画面に出ない。

**変わるもの**：

- `dev:apply` は、画面のビルドが終わってから `index.html` を差し替える。失敗したら前の画面を出したまま、ビルドのエラーを `dev:apply` の結果に出す。今は、壊れたコードでも成功と出て、画面を開いたときに初めて分かる。画面側の待ち時間の上限は 10 秒から 60 秒に延ばす。
- 前の世代のファイルは次の 1 回分まで残す。開いたままの画面が、あとから読む部品を見つけられるようにするため。それより古いものは消す。
- あとから開く画面の CSS も、最初の 1 枚にまとまる。重なりの順は、部品の CSS の先頭で宣言して Vite 版と同じにする。順が崩れたビルドは失敗にする。
- `bun run dev`・`dev:web` は、知らない引数（Vite の `--open`・`--strictPort` など）をエラーにする。使えるのは `--host`・`--port`・`--entry`・`--built`。
- 画面のコードに 1 つでも壊れたファイルがあると、画面全体のビルドが失敗する。Vite では、その部品を開くまで分からなかった。前の画面は残る。
- リポジトリのファイルを直接返さなくなる。`.env` や DB を返さないための拒否一覧（`server.fs.deny`）は、返す対象に最初から入らないので不要になる。
- 存在しない `/assets/…` には、`index.html` ではなく 404 を返す。

通常の開発起動では、作業ツリーの入力、Bun、依存のインストール状態が前回のビルド開始時と同じなら、前回検証した画面を再利用する。作業ツリーの照合にはファイルと親ディレクトリーの更新情報を使う。入力が変わった場合は、現在の作業ツリーをビルドしてから配信する。`dev:apply` は現在のソースをビルドし、成功した時点で配信先を切り替える。本番ビルドは配布前に実行する。

通常の開発用アプリでは、Tailwind のファイル探索を `web/` から始める。バンドルに含まれる画面やパッケージと、DesignSystem が `@source` で指定するファイルも候補に含める。配布用ビルドと `--entry` で入口を指定した試験用ビルドには既存の探索設定を使う。

実装で見落としやすい点：

- `Bun.serve` は既定で 10 秒間通信がないと接続を切る。会話の逐次表示のため `idleTimeout: 0` にする。
- 中継では圧縮された応答をそのまま渡す（`decompress: false`）。画面側が切断したら API 側も切る。

### 2.4 ブラウザ試験

`launchWeb` を `buildWeb`＋`web-server.ts` に替え、直接呼ぶ 7 本は入口を渡して `buildWeb` を使う。試験と補助スクリプトの `cacheDir` の指定（25 ファイル）は消す。

## 3. 進める順と合格の線

前の段が合格してから次へ進む。どの段も、その段の変更を戻せば元に戻る。

| 段 | すること | 合格の線 |
| --- | --- | --- |
| 1 | `buildWeb` を足し、本番ビルドを切り替える | 欠けた番地 0。初期画面・設定・Excalidraw・背景 7 テーマで、今のビルドと CSS の計算値の差が 0。Worker 6 つがすべて起動する。声の検出の試験 3 件が合格 |
| 2 | 部品パッケージをソース読みにする | 型検査が合格。部品の試験の失敗が増えない。1 段目の見た目の比較をもう一度通す |
| 3 | 開発サーバーを切り替える | `dev.test.ts`・`csp.spec.ts`・`google-accounts.spec.ts` が合格。会話の逐次表示が 10 秒を超える無通信でも切れない。壊れたコードで `dev:apply` すると失敗と出て、前の画面が残る |
| 4 | ブラウザ試験を切り替え、依存 5 つと設定を消す | 対象の試験の失敗が切り替え前より増えない。`vite` を読む場所が 0（`api/domains/prototype/trial.ts` は、利用者の試作品が Vite かどうかを見分けるだけなので残す） |
| 5 | 文書を直す | README・`docs/setup.md`・`docs/verification.md`・`docs/google-accounts.md`・`docs/domains.md`・`docs/nl-acceptance.md`・`packages/backdrops/README.md` |

3 段目の切り替えには開発サーバーの起動し直しが 1 回要る。起動は利用者が行う。

## 4. 確かめたことと、確かめていないこと

確かめたこと（2026-12-23、画面なしの Chromium。結果は固定の応答を返す試験用サーバーでのもの）：

- 背景（会話の背景・アバターの各場面）、声の検出の Worker、Excalidraw、Google アカウント連携、CSP のブラウザ試験が、新しいビルドで合格。
- 1 秒あたりのコマ数は Vite 版 58.3、Bun 版 59.9 で差がない（計測）。
- 試験用の画面（`web/test-fixtures/`）は Vite の開発サーバーが出していたので、切り替えで開けなくなっていた。`tests/browser/workers-ai-settings.fixture.tsx` に移し、試験が自分でビルドする。

確かめていないこと：

- 利用者の開発環境で画面を操作した結果。起動し直した後の `bun run dev` が、画面・JS・CSS・`/api/status` に 200 を返すことだけは確かめた。
- 会話のログや声など、実機器での動作。

ブラウザ試験の注意：画面は実行の最初に 1 度だけビルドする。実行中に設定の形（`api/domains/settings/contracts`）が変わると、後から起動した API と形がずれ、「設定を読み込めません」で失敗する（この日に起きた）。始めからやり直せば直る。

Bun の版を上げたときは、2.1 の表の「失敗する」「ファイルが出ない」が直っていれば変換を減らせる。逆に、`Bun.build` の挙動が変わって壊れた場合は、番地の検査がビルドを止める。

## 5. 判断

`dev:apply` の画面側が約 6 秒になることと、部品パッケージの `dist` をやめることを含めて、利用者が同意した（冒頭の返事）。

## 6. 実装して分かったこと

- **CSS の重なりの順**：タブなどの部品の CSS が Tailwind の宣言より先に来ると、`components` が `base` に負け、タブの余白と枠線が消えた（ビルドは成功と出る）。`Tabs.css` と `RadioButtonGroup.css` の先頭で順を宣言し、`checkBuild` が順の崩れをビルドの失敗にする。
- **見えない 3 つの違い**：`body` の数式番号の初期値（`counter-reset`）と、読み上げ専用の要素の `clip`・`user-select`。あとから読んでいた CSS が最初から当たるために出る。
- **`import.meta.env`**：Vite が置き換えていた値で、`jotai` が本番かどうかをここで見る。`web-build.ts` の `define` で渡す。
- **Host の検査**：Vite は、この端末以外の名前を名乗る要求を断っていた。`web-handler.ts` も、`localhost`・IP アドレス・設定した名前以外を 403 にする。
- **ビルドの重なり**：時間切れになったビルドが後から終わり、新しい画面を古いもので置き換えることがないように、次のビルドが前のものを止める。
- **出力先の保護**：ビルドは、自分が置いた目印（`.eumenes-web-build`）のあるフォルダーと空のフォルダーだけを空にする。
- **ブラウザ試験の遅さ**：Vite とは別に、画面なしの Chromium が背景の 3D を CPU で描き、1 秒に 0.3 コマになっていた（Vite 版も同じ）。Mac では GPU を使う指定を `tests/browser/launch-args.ts` に置き、58 コマになった。
