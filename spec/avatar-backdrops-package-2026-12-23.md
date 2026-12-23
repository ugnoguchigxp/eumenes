# 背景テーマを、分離できる1つのパッケージにする

2026-12-23　**実装済み**（固定試験・消音 Chromium・本番ビルドで確認）。リポジトリは分けていない。

## 1. 依頼

| 利用者の言葉（2026-12-23） | 扱い |
| --- | --- |
| 「別プロジェクト化する用意をもっと行いましょうか。何が必要になりそうか再度評価してみてください」 | 2章 |
| 「まだ別git にしなくていいですが、 フォルダー構成的に分離可能な構造は進めてください」 | **合意と実装の依頼**。3章からを実装した |

[会話背景の部品化](avatar-scenery-parts-2026-12-22.md)の「別プロジェクト化」の章のうち、リポジトリを分けずに行える所を先に行った。[部品を1つずつ選んで使える形に直す計画](avatar-parts-reuse-2026-12-22.md)は、この後でも行える（6章）。

## 2. 評価で分かったこと

- 2026-12-12から23日までに部品を触ったコミットは23件で、21件がテーマも同時に変えていた。部品とテーマは1つのパッケージにする。
- 人物側の12か所がテーマの中身を、テーマ側の6か所が人物側を直接読んでいた。ほかに、宇宙旅行が別ドメインの `disposeObject` を、AI研究室が散歩の歩幅を読んでいた。
- 小さな模型のパッケージで試すと、`node_modules` の中では、名前を組み立てた素材の URL（`./assets/${id}.glb`）が開発時に404になり、4 KB 未満の GLB は配布用ビルドで `data:` に変わってページの決まり（`connect-src 'self'`）で読めなくなった。1つずつ `?no-inline` を付けて書けば、使う側の設定なしに両方で動いた。別スレッドと three.js の共有は、そのままで動いた。

## 3. 構成

| 前 | 後 |
| --- | --- |
| `web/src/domains/avatar/<部品>/`（17）と共通のファイル | `packages/backdrops/src/parts/` |
| `web/src/domains/avatar/<テーマ>/`（7） | `packages/backdrops/src/themes/` |
| `web/src/domains/avatar/bridge.ts` | `packages/backdrops/src/themes/space/bridge.ts` |
| `web/src/domains/avatar/test/` の51本と補助 | `packages/backdrops/test/` |
| `tests/browser/avatar-{parts,birds,corrosion,sky}.*` | `packages/backdrops/browser/{parts,birds,corrosion,sky}.*` |
| `tests/browser/avatar-space.fixture.ts`・`avatar-space-evidence.spec.ts` | `packages/backdrops/browser/space.fixture.ts`・`space.spec.ts` |
| `scripts/bake-ai-lab.{py,ts}` | `packages/backdrops/scripts/` |
| 飛行の `THIRD-PARTY-LICENSES.txt`（雲の部品も対象） | `packages/backdrops/THIRD-PARTY-LICENSES.txt` |

Eumenes の `web/src/domains/avatar/` に残るのは、人物（`glb/`・`framing.ts`・`view.ts`）、光のリボン（感情と声に連動する）、テーマの一覧と入口（`index.ts`）で、約3,300行。操縦席と投影台の GLB（`web/public/avatars/`）は、人物の小道具として人物側が読むので残した。画面の部品は、これまでどおり `domains/avatar` の入口を読む。

パッケージは型検査・固定試験・ブラウザー試験の設定と、`.gitignore`・`LICENSE` を自分で持つ。使い方と入口の一覧は[パッケージの説明](../packages/backdrops/README.md)。

## 4. 切ったつながり

| つながり | 直し方 |
| --- | --- |
| 宇宙旅行 ⇄ 人物の `bridge.ts` | 船の寸法と視点なので宇宙旅行の中へ移し、人物側は入口から読む |
| 散歩 → 人物の `AvatarGait` | 型を散歩側の `CompanionGait` にし、人物側が使う |
| AI研究室 → 散歩の歩幅 | 人物の歩幅と歩調を部品 `parts/steps.ts` に出し、両方が読む。値と計算は同じ |
| 宇宙旅行 → `disposeObject` | `parts/craft/three.ts` の `disposeCraft`（部品の計画 3.4 のコードのまま） |
| 人物 → AI研究室の `view.ts` | カメラの値だけの `ai-lab/camera.ts` に分けた（入口が three.js を先に読まないため） |
| 人物側の試験 → テーマの中身 | `@eumenes/backdrops/testing` にまとめた。海中探索の入口から、試験だけが使う3つを外した |
| Vite の `assetsInlineLimit` | 素材の書き方を直したので消した |

見た目・設定・保存の形・画面の部品は変えていない。

## 5. 守る仕組みと確認

| 仕組み | 見ること |
| --- | --- |
| `packages/backdrops/test/parts-boundary.test.ts` | 部品は部品だけ、テーマは自分と部品だけを読む。外から読むのは three.js だけ。試験と見本もパッケージの外を読まず、使うパッケージは `package.json` にある。公開した入口がある |
| `scripts/boundaries.ts` | ほかの所は `@eumenes/backdrops/…` の名前でだけ読む。読めるのは `scripts/domains.ts` に書いたドメインだけ（いまは `avatar`）。`testing` は試験だけ。`tests/` と `scripts/` も相対パスでは読まない |
| `scripts/domains.ts` | ドメイン `backdrops`（tier 0、依存なし）。`bun run verify -- --domain backdrops` |

| 確かめたこと | 結果 |
| --- | --- |
| 型検査 | Eumenes 全体と、パッケージ単体（Eumenes の設定を使わない）の両方で0件 |
| 固定試験 | パッケージ51本513件、Eumenes の人物・画面側58本363件、検査の道具52件 |
| ブラウザー試験 | パッケージ51件、Eumenes のテーマ・人物の試験25件 |
| 本番ビルド | 前後とも621ファイル、合計の差は約0.2 KB。GLB は56点とも別ファイル |
| 別のアプリからの利用 | リンクで `node_modules` に置き、設定なしの Vite で7テーマを開発時と配布用ビルドの両方で描いた。素材と別スレッドの85ファイルがすべて200。tgz にしての取り込みは試していない |
| 開発環境への反映 | `bun run dev:apply` の後、7テーマのコードと素材が新しい場所から配られることを確かめた |

途中で、`avatar-control.spec.ts` の4件が2026-12-20から落ちていたことが分かった。見本ページを通常の `<script>` の形で組んでいて、テーマが使う `import.meta` が構文エラーになっていた。ほかの試験と同じ形にそろえて直した。

## 6. ほかの計画への影響

[部品を1つずつ選んで使える形に直す計画](avatar-parts-reuse-2026-12-22.md)は `5cd5dfea` の場所で書かれている。3章の表で読み替える。テーマのファイルから部品を読むときは `../climate/…` が `../../parts/climate/…` になる。`disposeCraft` は実装済み。`test/parts-boundary.test.ts` は、部品とテーマの一覧をフォルダから読む形に変わり、手で足すのは three.js を使うファイルの表だけになった。

## 7. リポジトリを分ける前に残ること

| 残ること | 理由 |
| --- | --- |
| テーマの形をそろえる（1つの配列に並べるだけにする） | 海中探索の名前や設定は、今も Eumenes 側の7ファイルにある。設定の保存の形が変わるので、別の設計書で決める |
| 部品を1つずつ使える形に直す | 公開する入口をいまは4つに絞ってある。形が決まってから広げる |
| スノードームの見え方の保存先 | テーマが自分で `localStorage` に保存している |

鳥と海の生き物の作り元は、2026-12-23に web-blender から [`packages/backdrops/scripts/`](../packages/backdrops/scripts/README.md) へ移した。人物と操縦席の作り元は、人物の側なので [`models/avatars/`](../models/avatars/README.md) に置いた。

海中の岩の統一は、同じパッケージの中の話なので、分ける条件から外してよい。
