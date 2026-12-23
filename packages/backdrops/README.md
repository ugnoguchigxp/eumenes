# @eumenes/backdrops

会話背景のテーマ6つと、それを組み立てる three.js 向けの部品です。Eumenes のほかの所を何も読みません。フォルダごと移せば、別のリポジトリになります。

設計と記録は[背景テーマのパッケージ化](../../spec/avatar-backdrops-package-2026-12-23.md)、部品の使い方は[背景テーマの部品](../../docs/avatar-parts.md)、テーマの見え方は[アバター](../../docs/avatar.md#背景テーマ)にあります。

## 構成

| 場所 | 中身 | 読んでよいもの |
| --- | --- | --- |
| `src/parts/` | 部品28種（空・雲・山・火山・水・沢と滝・木・下草・林の床・岩・岩壁・建物・古い造り物・錆と付着・草と花・道・霧・砂丘・魚群・海の生き物・鳥・巨大都市の通り・石造りの古い町・回る輪の町・宇宙船・時刻と天候・雨と雪・ビジョン）と、共通のファイル | 部品、three.js |
| `src/themes/` | テーマ6つ（`ai-lab`・`flight`・`space`・`submarine`・`train`・`walk`） | 自分のフォルダ、部品、three.js |
| `src/testing.ts` | 人物と背景を合わせて試すときに使うもの。画面のコードからは読まない | テーマ、部品 |
| `test/` | 固定試験（`bun test`） | このパッケージの中 |
| `browser/` | 部品とテーマを1つずつ描く見本のページと、そのブラウザー試験 | このパッケージの中 |
| `scripts/` | モデルと絵の[作り元](scripts/README.md)（海の生き物、鳥、AI研究室、巨大都市の通り、石造りの古い町） | このパッケージの中 |

モデルと絵は、使う部品やテーマの `assets/` にあります。境界は `test/parts-boundary.test.ts` と、Eumenes の `scripts/boundaries.ts` が確かめます（読めるのは `scripts/domains.ts` で依存を宣言したドメインだけ。`testing` は試験だけ）。

## 外から読める入口

`package.json` の `exports` にあるものだけです。

| 入口 | 中身 |
| --- | --- |
| `@eumenes/backdrops/themes/<名前>` | テーマを作る関数、選択肢の表と既定値、人物に渡す値の型 |
| `@eumenes/backdrops/parts/climate/choice` | 時刻・季節・天候の選択肢 |
| `@eumenes/backdrops/parts/pixels` | 描く画素数の決め方 |
| `@eumenes/backdrops/parts/compile-ahead` | 描く前のシェーダーの準備 |
| `@eumenes/backdrops/parts/vision/kinds`・`/patterns`・`/boards`・`/three` | ビジョンの名前、模様の式、画面いっぱいに式を描く道具、描き終えた絵を描き替える段（人物を同じ見え方で描くため） |
| `@eumenes/backdrops/parts/making` | 画面を止めずに、時間のかかる物を別スレッドで作る道具（人物の立方体の模型を作るため） |
| `@eumenes/backdrops/parts/backdrop-gl` | three.js なしの WebGL2 の道具（光のリボンが使う） |
| `@eumenes/backdrops/testing`・`/testing/files` | 試験用。後者は、別スレッドと素材を試験のページへ渡す |

```ts
import { createWalk, defaultWalkChoice } from "@eumenes/backdrops/themes/walk";

const walk = createWalk(host); // host の中に canvas を1つ足す。WebGL2 が無ければ null
walk?.render(seconds, false); // 毎コマ。時計は呼ぶ側が持つ
walk?.dispose();
```

Vite で使う側に設定は要りません。`Bun.build` で使う側は、素材と Worker を出力する変換（Eumenes では `scripts/web-build-files.ts` の `neighbourFiles`）を加えます。素材は `new URL("./assets/….glb?no-inline", import.meta.url)` の形で1つずつ書きます。名前を組み立てて書くと、`node_modules` の中では見つからなくなります。

canvas の置き方（親いっぱいに広げ、人物の後ろに置く）は使う側の CSS が決めます。class は `avatar-<テーマ名>` です。

## 確かめ方

```sh
bun run --cwd packages/backdrops typecheck
bun run --cwd packages/backdrops test                                   # 固定試験
bun run --cwd packages/backdrops test:browser browser/parts.spec.ts     # 見本を描く。ファイルを指して1つずつ
bun run verify -- --domain backdrops                                    # Eumenes の検査を通す
```

人物・メニュー・設定と合わせた画面の試験は、Eumenes の `tests/browser/avatar-*.spec.ts` にあります。

## 別のリポジトリへ移すとき

1. このフォルダを移し、`docs/avatar-parts.md` と、背景の設計書（`spec/avatar-*.md`）を一緒に持っていく。整形と lint の決まりは Eumenes の `bunfig.toml`（`[fmt]`・`[lint]`）と `lint.jsonc` にあるので、写す。
2. 絵を出す先は `browser/evidence.ts` の1か所、錆の見本は `browser/corrosion-page.ts` の1か所にある。
3. Eumenes は `package.json` の `workspace:*` を `vendor/` の tgz に替え、`tsconfig.json`・`knip.json`・`scripts/` の `packages/backdrops` の行を消す。読む側のコードは変わらない。
