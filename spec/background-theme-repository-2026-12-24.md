# 背景テーマを別リポジトリ `eumenes_background_theme` へ移す（計画書）

2026-12-24　**実装済み**（同日、独立レビューの指摘8件を反映した後に進めるよう指示があった）。開発環境への反映と実機器は未確認。結果は[10章](#10-結果)。`packages/backdrops` を `../eumenes_background_theme` へ移し、Eumenes は `vendor/` の tgz で取り込む。[背景テーマのパッケージ化](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/spec/avatar-backdrops-package-2026-12-23.md)の続きで、[会話背景の部品化](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/spec/avatar-scenery-parts-2026-12-22.md)の「別プロジェクト化」の章を置き換える。

## 1. 依頼と決定

| 利用者の言葉（2026-12-24） | 扱い |
| --- | --- |
| 「アバターや背景、視覚効果などは、全部（中略）別プロジェクトに移動したい」 | 最初の案。次の行で変更した |
| 「avatarであるモデルはeumenesに残す方が合理的でしょうか？　その場合、eumenes_background_themeになるかも」 | 人物を残す案を勧めた |
| 「わかりましたeumenes_background_theme 方針転換しましょう。その想定で境界線を引き直して計画書を作ってください。../eumenes_background_themeを作って必要な物を移す計画です」 | この文書 |

**移しても見た目、設定、保存の形、操作は変えない。** 変わるのは置き場所と取り込み方だけ。

## 2. 境界線

**決まり：会話に反応する物と人物は Eumenes、景色は `eumenes_background_theme`。** 依存は「Eumenes → 背景」の一方向だけ。

### 2.1 どちらに置くか

| 物 | 今の場所 | 移った後 |
| --- | --- | --- |
| テーマ5つ（宇宙旅行・車窓・海中探索・散歩・飛行） | `packages/backdrops/src/themes/` | 背景 |
| 部品28種、背景側のシェーダー（ビジョン）、共通の道具 | `packages/backdrops/src/parts/` | 背景 |
| 背景のモデル181点と海草の絵、その作り元 | `packages/backdrops/src/**/assets/`、`scripts/` | 背景 |
| 固定試験84本、見本とブラウザー試験10本 | `packages/backdrops/{test,browser}/` | 背景 |
| 海中探索の景色だけを見るブラウザー試験4件 | `tests/browser/avatar-submarine.spec.ts` | 背景（3.3） |
| 光のリボン | `web/src/domains/avatar/ribbons/` | Eumenes。感情と声の調子で動くため |
| 人物の GLB・動き・口、操縦席と投影台 | `web/public/avatars/`、`web/src/domains/avatar/glb/` | Eumenes |
| 人物のシェーダー8ドメイン | `web/src/domains/avatar-shader-*` | Eumenes。人物の材質に合わせて作ってあるため |
| 人物の作り元 | `models/avatars/` | Eumenes |
| 舞台、メニュー、アイコン、CSS | `web/src/components/domains/conversation/` | Eumenes |
| 選択肢の保存（`general.trainTime` など） | `api/domains/settings/` | Eumenes |

### 2.2 境界を通る物

| 向き | 通る物 |
| --- | --- |
| Eumenes → テーマ | 置き場所の要素、選択肢、ビジョンの名前、毎コマの時刻、動きを減らす設定 |
| テーマ → Eumenes | canvas 1枚、人物を置くための値（宇宙旅行の `FlightFrame` と `solveBridge`、散歩の `CompanionGait` と `gaits`）、描画領域を失った知らせ |
| 通さない物 | 会話、感情、声、設定の読み書き、API、React の部品、人物の GLB。テーマは音を出さない |

公開する入口は今の `package.json` の `exports` 16個のまま。名前も `@eumenes/backdrops` のままにするので、読む側の import は1行も変わらない。

| 入口 | 読んでよい所 |
| --- | --- |
| `./themes/*`、`./parts/…` | ドメイン `avatar` と `avatar-shader-vision` |
| `./testing`、`./testing/files` | 試験と、試験の見本だけ |

### 2.3 選択肢が2か所にあることの扱い

時刻、景色、エリアの名前は、背景側の選択肢の表と、Eumenes の `api/domains/settings/contracts/avatar-themes.ts` の両方にある。今回は統一しない（設定の保存に関わるので別の設計にする）。ずれたときは Eumenes の型検査で落とす。両方の型が出合うのは `web/src/workspace/ConversationPanel.tsx` が `AvatarStage` の `theme` を渡す所で、値（設定 → 背景）と `on…`（背景 → 設定）の両向きがある。

ただし `onFlight` だけは関数をそのまま渡しているため、背景側だけに飛行の国を足しても型検査を通り、選んだときに保存が拒否される。ほかと同じく `(next) => void avatarTheme.selectFlight(next)` の形に直す（段1）。両方向で効くことは、取り込みの段で飛行を含む全テーマについてわざとずらして確かめる。

## 3. 調べて分かった、先に直す所

2026-12-24、`c02c8ec0` で確かめた。tgz は作業用フォルダで実際に作り、Eumenes と同じ隔離リンク方式で入れた。

### 3.1 今のビルドは、tgz で入れた背景の素材を黙って落とす

`scripts/web-build-files.ts` の `neighbourFiles` と `threadSources` が、パスに `/node_modules/` を含むファイルを対象外にしている。

| | 今のビルド | 直した試作 |
| --- | --- | --- |
| ビルドの結果 | 成功 | 成功 |
| 出力された GLB | **0** | 181 |
| 出力された絵 | **0** | 1 |
| 出力された Worker | **0** | 6 |
| 直されずに残った相対 URL | **188** | 0 |
| `checkBuild` | 合格（気付かない） | 合格 |
| three.js の数 | 1 | 1 |

直し方は2つ。

1. 対象のフォルダに、背景パッケージの実際の場所を足し、「対象フォルダの**中の** `node_modules`」だけを外す。

```ts
// scripts/web-build.ts
/** Packages that carry files and threads of their own; where they really lie, whether linked or unpacked. */
const carried = ["@eumenes/backdrops"].map((name) =>
	join(realpathSync(join(root, "node_modules", name)), "src"),
);
const folders = [...["web", "packages", "apps", "tests"].map((path) => join(root, path)), ...carried];
const threadFolders = [...["web/src", "apps"].map((path) => join(root, path)), ...carried];
```

```ts
// scripts/web-build-files.ts（threadSources と neighbourFiles の両方が使う）
const within = (folder: string, path: string) =>
	path.startsWith(`${folder}/`) &&
	!path.slice(folder.length).includes("/node_modules/");
```

2. `checkBuild` が、出力に残った `new URL("./…", import.meta.url)` を見つけたら失敗にする。今の開発用ビルドの348個の JS には1つも無いので、誤検知しない（onnxruntime-web の書き方は `./` が付かず、当たらない）。

`realpathSync` は、今のワークスペースでは `packages/backdrops` を、tgz では `node_modules/.bun/…` を指す。**移す前に入れて、移した後もそのまま使える。**

### 3.2 固定試験が1か所、人物側の GLB を読んでいる

`packages/backdrops/test/craft.test.ts:311` が `web/public/avatars/{cockpit,hologram-base}.glb` の大きさを足して、宇宙旅行の素材が合計 500,000 バイト以内かを見ている。Eumenes 側には、この2点が合計 50,000 バイト以内であることの試験がすでにある（`web/src/domains/avatar/test/flight.test.ts:55`）。背景側は「自分の素材が 450,000 バイト以内」に変える。合わせた上限は同じになる。

### 3.3 景色だけの試験が Eumenes にある

`tests/browser/avatar-submarine.spec.ts` の5件のうち4件（見どころ、魚群、海底、動物）は、メニューも人物も見ていない。残すと、海の景色を変えるたびに Eumenes の試験を直すことになる。背景側に見本 `browser/submarine.fixture.ts` を作り、`createSubmarine` を直接呼ぶ形で移す。調べる内容としきい値は変えない。

残す1件（メニュー、深さ、動きを減らす設定）と、ほかの `tests/browser/avatar-*` は、舞台や人物と組み合わせた試験なので Eumenes に置く。これが取り込みの受入試験になる。

### 3.4 そのほか

| 分かったこと | 扱い |
| --- | --- |
| `scripts/ai-lab/README.md` の手順が、Eumenes に残る `models/avatars/tools/blender.ts` を呼んでいる | 見張り役の小さな道具なので、同じ物を `scripts/blender.ts` として新しい側にも置く。どちらも `Blender` という名前の動作中の処理を待つので、2つのリポジトリをまたいでも同時に1つしか動かない |
| `packages/backdrops/` に、git に入っていない物がある。作り元の途中の物 `verification-reports/models/`（12 MB）と、迷い込んだ API の鍵 `data/keys/api.token` | 前者は段5で動かす。鍵は**動かさず、読まず、消さない**（扱いは利用者が決める）。新しい `.gitignore` に `data/` を書き、最初のコミットは git が追跡している物だけから作る |
| 新しい所で `bun install` すると、`@types/bun 1.5.0` が「公開から7日」の制限で止まる（公開は2026-12-19、解けるのは12-26） | Eumenes の `bun.lock` を写してから入れる。同じ版のまま102件に絞られることを確かめた。制限の設定は緩めない |
| tgz は 3.65 MB。同じ中身からは同じハッシュになる | ハッシュを名前に入れる。中身が同じなら取り込みを省ける |
| 背景の `src` は2日間で22回コミットされ、うち9回は設定の選択肢も一緒に変えていた | 取り込みを1つの命令にする（5章）。tgz を git に入れるのは区切りだけにする |
| 確認用の絵4枚（12.4 MB）が `packages/backdrops/shots/` にコミットされている | 移さない。決まりに反するので Eumenes からも消える |
| tgz の中の TypeScript は、Eumenes の設定で型検査を通る | そのまま配る。コンパイルした物は作らない |

## 4. 新しいリポジトリ

```text
../eumenes_background_theme/
├── AGENTS.md               背景を作るときの決まり（4.2）
├── README.md               今の packages/backdrops/README.md を直した物
├── LICENSE  THIRD-PARTY-LICENSES.txt
├── package.json            名前は @eumenes/backdrops、版は 0.1.0 から
├── bun.lock  bunfig.toml  lint.jsonc  knip.json
├── tsconfig.json  playwright.config.ts  .gitignore
├── src/{parts,themes,testing.ts}
├── test/                   固定試験
├── browser/                見本とブラウザー試験
├── scripts/                モデルと絵の作り元
├── docs/avatar-parts.md    部品の使い方
├── docs/themes.md          テーマごとの見え方（docs/avatar.md から移す）
└── spec/                   設計書47本、索引、.archived/
```

最初のコミットは1つにまとめ、移した元を `ugnoguchigxp/eumenes@<コミット>` と本文に書く。履歴は持っていかない。経緯は Eumenes の git でたどれる。

### 4.1 変える所

| ファイル | 変更 |
| --- | --- |
| `package.json` | `scripts` に `check`（整形・lint・型検査・固定試験・使われていないコードの順に走らせ、最初の失敗で止まる）を足す |
| `browser/evidence.ts` | 絵の出し先を `../../../verification-reports/images` から `../verification-reports/images` に |
| `bunfig.toml`・`lint.jsonc` | Eumenes から写し、React と画面部品だけの決まりと、`[test] preload`（Eumenes の道具）を外す |
| `knip.json` | Eumenes の `packages/backdrops` の設定を写し、`devDependencies` に knip を足す |
| `test/size.test.ts`（新） | 1ファイル800行、試験1,000行、関数300行の上限（今は Eumenes の `scripts/size-budget.ts` が見ている） |
| `scripts/**` の説明文、`README.md` | `packages/backdrops/…` で始まる命令を、リポジトリの根から書き直す |
| 文書のリンク | 一緒に移る文書へは相対、Eumenes に残る文書へは GitHub の URL |

`src/` の中身は変えない。

### 4.2 `AGENTS.md` に書く決まり

背景についての決まりは、いま Eumenes の `AGENTS.md`、設計書、Eumenes に結び付いた作業メモリーに分かれている。メモリーは新しいリポジトリでは読まれないので、利用者が決めたことを文書に移す。

| 決まり | 出どころ |
| --- | --- |
| 速さは Full HD・24コマ/秒を、シェーダー「標準」で満たせばよい。それ以上は軽くしない | 2026-12-24 |
| モデルは見た目に影響が無ければ頂点を減らす。絵は全部 WebP | 2026-12-24 |
| 車や通行人など、作り始めるときりがない物は入れない。川の船はよい | 2026-12-23 |
| 看板や標識の文字は、読めない記号にする | 2026-12-23 |
| 造り物は物理に反しない。道が渡る物は、人が本当に歩ける物にする | 2026-12-23、24 |
| 原色に近い色を使わない。灰色を4割ほど混ぜた落ち着いた色にする | 2026-12-18 |
| Blender は同時に1つだけ。サブエージェントの分も合わせて数える | 2026-12-23 |
| 確認用の絵と途中の物は git に入れない | 2026-12-18、23 |
| 部品はテーマを知らず、テーマは他のテーマを知らない。外から読むのは three.js だけ | 今の境界 |
| 音を出さない。試験のブラウザーは消音 | Eumenes の `AGENTS.md` |
| main で作業し、頼まれたときだけコミットする。設計を変えるときは先に `spec/` に書いて合意を得る | 同上 |

### 4.3 文書の分け方

`spec/avatar-*.md` 70本は、47本を移し、23本を残す。ファイル名は変えない。

| 残す23本 | |
| --- | --- |
| 人物 | `ai-lab-maid` `emotion-priority` `glb-background` `japanese-vowels` `live2d-retirement` `maid-outfits` `space-cockpit` `view-framing` `walk-companion` `walk-direction-and-arms` `walk-footing` |
| 人物のシェーダー | `shader-anime` `shader-clay` `shader-domains` `shader-hologram` `shader-manga` `shader-plush` `shader-split` |
| 光のリボン | `reactive-backdrop` `ribbons-vision` |
| 人物と背景の両方 | `lighting-shadow-refinement` `vision` `manga-vision` |

残りの47本と `spec/.archived/avatar-trees-2026-12-20.md` を移す。未実装の計画（部品を1つずつ選べる形にする、小人の散歩、整備ドックの動く物、宇宙ステーションの段4、スチームパンクの2・3組目）も一緒に移り、新しいリポジトリで続ける。この計画書は Eumenes に残す。

`docs/avatar.md` のテーマの章は、次のように分ける。

| 残す（使い方） | 移す（`docs/themes.md`） |
| --- | --- |
| メニューの並び、テーマごとの設定の欄と選択肢の表、初期値、保存先、人物との関係（操縦席、一緒に歩く、台座）、シェーダー、光のリボン | 5テーマの景色の説明（何が、どこに、どう見えるか）と、それを確かめる試験 |

## 5. 取り込み方

新しいリポジトリで直し、Eumenes で次の命令を走らせる。

```console
$ bun run vendor:backdrops
@eumenes/backdrops 0.1.0  4c72baedf7f2 → 9e01c3aa57d4
source  ../eumenes_background_theme @ 1a2b3c4（コミットしていない変更あり）
vendor/backdrops/eumenes-backdrops-0.1.0-9e01c3aa57d4.tgz  3.65 MB
$ bun run dev:apply -- --web
```

`scripts/vendor-backdrops.ts`（新）が行うこと：

1. 隣のリポジトリで `bun pm pack` を走らせ、SHA-256 を取る。今の物と同じなら「変更なし」で終わる。
2. tgz、`.sha256`、`manifest.json` を `vendor/backdrops/` に置き、`package.json` の1行を書き換えて `bun install` を走らせる。
3. 成功したら前の tgz と、`node_modules/.bun/` に残る前の展開物を消す（bun は消さず、1回に約10 MB 溜まる）。
4. 失敗したら `package.json`、`bun.lock`、`manifest.json` を元に戻し、新しい tgz を消し、もう一度 `bun install` を走らせる。

2026-12-25 に、利用者の承認を得て `bun run vendor:backdrops -- --committed` を足した。隣のリポジトリで複数の作業が同時に進み、未コミットの変更が無い時が来ないため。今のコミットのうち tgz に入る物だけを一時フォルダーに書き出し（`git archive`）、そこで梱包して、すぐ消す。中身はコミットと同じなので `dirty` は `false` になる。隣のリポジトリのファイルと git の状態は変えない。

`api/application/vendor.test.ts` に、ほかの取り込みと同じ確認（tgz・manifest・`package.json`・`bun.lock`・展開した物が一致する）と、`dirty` が `false` であること、tgz が求める three.js の版が Eumenes の版と同じことを足す。`dirty` のまま、または版がずれたままのコミットはここで落ちる。

```json
{
	"package": "@eumenes/backdrops",
	"version": "0.1.0",
	"artifact": "eumenes-backdrops-0.1.0-9e01c3aa57d4.tgz",
	"sha256": "9e01c3aa57d4…",
	"sizeBytes": 3647734,
	"gitSha": "1a2b3c4…",
	"dirty": false,
	"source": "https://github.com/ugnoguchigxp/eumenes_background_theme"
}
```

| 決まり | 理由 |
| --- | --- |
| 手元で見るための取り込みは何度でもよい。**git に入れるのは作業の区切りだけ**で、`dirty` が `false` の物 | 1回に 3.65 MB ずつ、公開リポジトリの履歴が増える（圧縮済みなので git の差分は効かない） |
| 選択肢や公開した入口を変えたときは、区切りでなくても tgz を一緒にコミットする | 型検査が両方の一致を求めるため。直近2日の22コミットに当てはめると9〜15回、33〜55 MB になる。**同じ仕事の中の変更は1回にまとめる** |
| `vendor/backdrops/` に置く tgz は1つだけ | 前の物は git に残る |
| 版は、区切りで git に入れるときに最後の桁だけ上げる | ほかの取り込みと同じ |

両方を変える仕事の順番：

| 仕事 | 背景側 | Eumenes 側（1つのコミット） |
| --- | --- | --- |
| 景色を直す | 直す、試験、コミット | 取り込む |
| テーマやエリアを足す | 選択肢の表と描画を足す、コミット | 取り込む、`avatar-themes.ts`、メニューとアイコン、`docs/avatar.md` |
| 人物と背景に同じ見え方を足す | `parts/vision/` に足す、コミット | 取り込む、`avatar-shader-vision`、設定、メニュー |

## 6. Eumenes から消す物と、直す物

| 場所 | 変更 |
| --- | --- |
| `packages/backdrops/` | 1,100ファイルを消す |
| `package.json` | `workspace:*` を `file:vendor/backdrops/…tgz` に。`vendor:backdrops` を足す |
| `scripts/domains.ts` | ドメイン `backdrops` と、特別扱いの2行を消す。`avatar` と `avatar-shader-vision` の依存からも外す |
| `scripts/boundaries.ts`・同試験 | フォルダを見る決まりを消し、「名前で読めるのは `avatar` と `avatar-shader-vision` だけ、`testing` は試験だけ」を残す。今は `scripts/domains.ts` の依存の欄から読んでいる2つの名前を、`boundaries.ts` の定数にする |
| `api/application/agency/goal-checkout-tests.ts`・`goal-claude-execution.test.ts` | 試験の名前を読み替える正規表現と、その例から `backdrops` を外す |
| `web/src/workspace/ConversationPanel.tsx` | `onFlight` の渡し方（2.3。先に入れる） |
| `scripts/verification-selection.ts`・`test-inventory.ts`・`verify.ts` | 試験の種類 `backdrops` と、除外の行を消す |
| `scripts/web-build.ts`・`web-build-files.ts`・同試験 | 3.1（先に入れる） |
| `knip.json`・`tsconfig.json` | `packages/backdrops` の行を消す |
| `tests/browser/avatar-submarine.spec.ts`・`avatar-ribbons.fixture.tsx` | 4件を消し、見本の海中用の口のうち、使う試験が無くなる物を消す（3.3） |
| `docs/avatar-parts.md`、`spec/` の48本 | 消し、索引と文書のリンクを GitHub の URL に替える |
| `docs/avatar.md`・`docs/domains.md`・`docs/verification.md`・`docs/README.md`・`README.md`・`models/avatars/README.md` | 置き場所と確かめ方を直す |
| `AGENTS.md` | 「背景は `../eumenes_background_theme` で直し、`bun run vendor:backdrops` で取り込む」を1行足す |

Eumenes の作業ツリーは約 24 MB 減り、tgz の 3.65 MB が増える。履歴は書き換えないので、clone の大きさは減らない。

## 7. 順番と合格の線

どの段も、Eumenes の main が動く状態で終わる。段ごとにコミットし、push する。

| 段 | すること | 合格の線 |
| --- | --- | --- |
| 1 | Eumenes のビルドを直す（3.1） | 新しい試験（`node_modules` の中の素材と Worker が出る。相対 URL が残ったら失敗する）が、直す前に落ち、後で通る。本番ビルドのファイル一覧が前と同じ。`bun run dev:apply` で5テーマの素材が 200 で返る |
| 2 | 背景パッケージの外への依存を無くす（3.2、3.3） | 固定試験と、移した4件が通る。`packages/backdrops` の中から外を指す相対パスは、文書のリンク、`evidence.ts`、段3で直す `scripts/ai-lab/README.md` の1行だけ |
| 3 | 新しいリポジトリを作る（4章） | `bun run check` が通る。固定試験の件数が、移す直前の Eumenes と同じ（行数の試験の分だけ増える）。ブラウザー試験は `parts`・`birds`・`submarine` の3本が通る（残りの8本は、コードが同じなので新しい場所では走らせない）。文書の相対リンクの切れが0。git に入る物に鍵、絶対パス、確認用の絵が無い。GitHub に公開で作って push する。**この段から段4が終わるまで、Eumenes の `packages/backdrops` を変えない** |
| 4 | Eumenes に取り込み、元を消す（5、6章） | 下の表 |
| 5 | 手元に残る物を片付ける | `packages/backdrops/` が残っていない。ただし3.4の鍵は残す。背景の確認用の絵と試作の控えを新しいリポジトリの同じ場所へ動かす。動かすのは、`packages/backdrops/verification-reports/` の全部と、Eumenes の `verification-reports/` のうち、移した設計書か景色の試験が名前を挙げ、残る文書とコードが挙げていないフォルダ。どちらにも挙がる物と、どちらにも挙がらない物は動かさず、一覧で報告する。写さずに動かすので、ディスクは増えない |

段4の合格の線：

| 確かめること | 合格 |
| --- | --- |
| tgz の中の `src/` | 消す直前の `packages/backdrops/src/` と `diff -r` で差が無い |
| 本番ビルドの GLB と絵 | 名前が前と全部同じ（名前に中身のハッシュが入っているので、同じなら中身も同じ） |
| Worker 6本 | 前と同じ。違えば、差がファイルの場所だけによることを確かめる |
| three.js | 1つだけ |
| 型検査 | 0件。選択肢をわざと片方だけに足すと、5テーマとビジョンのどれでも、どちら向きでも落ちる |
| 文書 | Eumenes の `README.md`・`docs/`・`spec/` の相対リンクと見出しへのリンクの切れが、移す前より増えていない |
| `bun run verify -- --domain avatar --domain avatar-shader-vision --domain settings` | 合格 |
| `scripts/` の直した試験、`vendor:check`、`deadcode`、`docs:domains` | 合格 |
| ブラウザー試験 `avatar-view`・`avatar-ribbons`・`avatar-space-cockpit`・`avatar-submarine`・`avatar-vision` | 合格（1本ずつ） |
| 開発環境 | `bun run dev:apply` の後、5テーマのコードと素材が 200 で返る。開いているタブは読み直しが要る |
| 取り込みの命令 | 2回続けて走らせると、2回目は「変更なし」。途中で失敗させると、元の状態に戻る |

**戻し方：** 段4は1つのコミットなので、それを取り消して `bun install` を走らせれば、ワークスペースの形に戻る。段5で動かした git の外の物は、これでは戻らないので、手で戻す。

**開発サーバー：** 止めない、起動し直さない。段4の間は作業ツリーが途中の状態になるので、消すことと `bun install` を続けて行い、終わるまで `dev:apply` を走らせない。

## 8. この計画に入れない物

| 物 | 理由 |
| --- | --- |
| 選択肢の表の統一 | 設定の保存に関わる。別の設計にする |
| [部品を1つずつ選べる形にする計画](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/spec/avatar-parts-reuse-2026-12-22.md) | 移した後に新しいリポジトリで行う |
| 人物、シェーダー、光のリボンの分離 | Eumenes に残すと決めた |
| npm への公開、GitHub の自動検査 | 使う側は Eumenes だけ。ほかの取り込みも行っていない |
| 見た目や速さの変更 | 移したことによる違いと区別できなくなる |

## 9. 合意で決まったこと

2026-12-24、「レビューの指摘を反映したら、計画どおり進めてください」により、次の3つも合わせて行う。

1. GitHub に `ugnoguchigxp/eumenes_background_theme` を**公開**で作り、push する（ほかの `eumenes_*` と同じ）。
2. Eumenes から `packages/backdrops/` と、移した文書48本と `docs/avatar-parts.md` を消す（git の履歴には残る）。
3. 背景の確認用の絵を、Eumenes の `verification-reports/` から新しいリポジトリへ動かす。

## 10. 結果

2026-12-24に5段すべてを行った。

| 段 | コミット |
| --- | --- |
| 1 | `d11244fe` |
| 2 | `831ff5a5`。使われていない export 5つの削除 `e519b301`（移した元） |
| 3 | `eumenes_background_theme@b4a81cf4` |
| 4 | `bf445812`。取り込んだのは `eumenes_background_theme@1e63c384`、3,645,529 バイト |
| 5 | git の外の物だけなので、コミットは無い |

### 確かめたこと

| 確かめること | 結果 |
| --- | --- |
| tgz の中の `src/` | 消す直前と差が無い |
| 本番ビルド | 前後とも798ファイル。GLB 181点と絵、背景の Worker は名前まで同じ。素材や Worker への参照1,841か所に切れは無い。three.js を含むファイルの数は前後とも3 |
| 背景の固定試験 | 883件合格（移す前の882件と、行数の試験1件） |
| 背景のブラウザー試験 | `parts` 23件、`birds` 12件、`submarine` 4件が合格。残りの8本は新しい場所では走らせていない |
| 選択肢をわざとずらす | 15種を両向き、30通りすべてで型検査が落ちる |
| `bun run verify`（`avatar`・`avatar-shader-vision`・`settings`） | 合格 |
| Eumenes のブラウザー試験 | 計画の5本（`avatar-view`・`avatar-ribbons`・`avatar-space-cockpit`・`avatar-submarine`・`avatar-vision`）と、背景が映るほかの4本（`avatar-flight`・`avatar-projector`・`avatar-ribbons-vision`・`avatar-outfit`）が合格 |
| 文書のリンク | 切れは440件から438件。新しいリポジトリの側は0件 |
| 取り込みの命令 | 2回目は「変更なし」。失敗させると元に戻る（`scripts/vendor-backdrops.test.ts`） |
| 開発環境 | **未確認。** 段1の後は全素材が 200 で返った。段4の後は開発サーバーが動いていなかったので、代わりに本番ビルドの参照を調べた |

### 計画に無かったこと

| 分かったこと | したこと |
| --- | --- |
| Playwright は Node で動き、Node は `node_modules` の中の TypeScript を読まない。`testing/files` を読む試験が全部止まった | この入口だけを素の JavaScript（型は `.d.ts`）にした。背景側の試験が拡張子を見張る |
| `verify` が、移行と無関係な `cubes.ts` の関数の長さ（426行）で止まった | 中の4つの仕事を別の関数に出した。人物40体分の出力が1ビットも変わらないことを確かめた |
| `avatar-ribbons` の宇宙旅行の試験が1度落ちた。宇宙の準備が終わる前の明るい背景色でも、待つ条件が成り立っていた | 暗くなるまで待つようにした。しきい値は変えていない。落ちたときの絵は残っておらず、原因はこの穴と見ている |

### 動かさなかった物

確認用の絵と試作は、30個（2,342ファイル）と `packages/backdrops/verification-reports/models`（68ファイル）を動かした。次は Eumenes の `verification-reports/` に残した。

| 物 | 理由 |
| --- | --- |
| `images/avatar-walk-tiny-2026-12-24` | 移した設計書だけが挙げているが、別の作業が書き込んでいる最中だった |
| `images/` の `avatar-flight`・`avatar-view`・`avatar-train-landscape-2026-12-18`・`avatar-space-overhaul-2026-12-22`・`avatar-undersea-2026-12-22`、`batler` | 両方が挙げている。Eumenes の試験が今も書き出す物を含む |
| `images/` の `shipboard-*` 36個（268 MB）、`ai-lab`・`ai-lab-glass`・`ai-lab-pack`、`avatar-undersea-life-2026-12-22`（77 MB）、`avatar-blocks-2026-12-23`・`avatar-dev-check`・`avatar-snow-globe`・`avatar-stones`・`avatar-train-study-2026-12-24`・`avatar-undersea-corals-2026-12-23`・`avatar-vision-eyes`・`backdrop-dot-marks-2026-12-24` | どちらもフォルダとしては挙げていない。多くは景色の試作に見える |

迷い込んだ鍵 `packages/backdrops/data/keys/api.token` は、同じ日に利用者の了承を得て、中身を読まずに消した。`packages/backdrops/` はもう無い。
