# 「漫画」シェーダー（`avatar-shader-manga`）設計書

## 目的

3Dアバター（AIメイドさん・Midnight）向けの5つ目のシェーダーとして、モノクロ漫画（Gペン線画＋45度網点スクリーントーン＋斜線ハッチング）の「漫画（`manga`）」シェーダーを追加する。差し色は残さない（2026-12-19 改訂）。背景は描画せず、既存の背景色・保存画像・透過合成とそのまま組み合わせられる構成とする。

## ドメイン配置と依存境界

[avatar-shader-domains-2026-12-18.md](./avatar-shader-domains-2026-12-18.md) の Tier 分離に従い、`avatar-shader-core` のみに依存する独立 Tier 1 ドメイン `web/src/domains/avatar-shader-manga/` を追加する。

- 登録箇所は `scripts/domains.ts` と `web/src/components/domains/conversation/avatarShaderRegistry.ts` のみとし、削除時は両箇所の登録とディレクトリを消すだけで他ドメイン・UI・保存復元へ影響が及ばない。
- GLB ファイル（`maid.glb` / `midnight.glb`）や `avatar-shader-core` / `GlbAvatarBackground.tsx` の契約は変更しない。

## 描画設計

1. **モノクロ紙白〜墨インク階調**:
   - リニア空間で紙白（`PAPER`）〜墨黒（`INK`）へ部位別に階調圧縮し、背景色の環境光混色は極小量（0.08〜0.14）に抑えて紙白の清潔感を保つ。
   - 感情・発話に応じた mood（`uAvatarPulse` / `uAvatarWarmth`）は差し色の輝きと頬の斜線チークの強弱へ反映する。
2. **アンカー付き 45 度網点スクリーントーン＆変形前斜線ハッチング**:
   - 軽量トラッカー（`Points` 1頂点・描画ピクセル0）で毎フレーム胸付近の投影位置（`uMangaAnchor`）、フレームバッファ解像度（`uMangaViewport`）、DPR（`uMangaPixelRatio`）、拡大率（`uMangaPixelsPerMm`）を更新し、待機揺れや移動に追従しつつドットの真円度とピッチを保つ。
   - 網点は 0.5 以下で白地黒ドット、0.5 超で黒地白ドットに切り替え、距離縮小時はモアレを防ぐため滑らかに階調へ溶かす。
   - フリル・白布の影や頬のチーク斜線（`///`）は変形前座標 `vBindPos` ベースの平行斜線ハッチングを用いる。
3. **瞳・アクセントも白黒（2026-12-19 改訂。以前の差し色は利用者の指摘で廃止）**:
   - 瞳（`MANGA_IRIS`: standard の `deep_Iris`, `ice`, `Eyes  |`, `36  |  Slate iris`、unlit の `Iris • `）は、モデル上の色に関係なく、白目と同じ紙色を下地に漫画の描き方で描く（`mangaDrawnIris`）。上側に薄い縦線のトーン（被覆 0.34。顔が小さく線が描けない時は網点）を乗せて下へ紙色に抜けるグラデーションとし、モデルが瞳の外周に塗っている暗い輪と瞳孔（知覚明るさ `明るさ^(1/2.2)` が 0.48〜0.56 以下）だけを墨にして縁取りと黒い瞳孔にする。キャッチライトは白。グラデーションの位置は、変形前の姿勢で求めた瞳の高さの範囲（`irisHeightRanges` → `MANGA_IRIS_BOTTOM_MM` / `MANGA_IRIS_TOP_MM`）に対する割合（下から 18% で始まり 70% で最も濃い）で決め、瞳が動いても追従する。線は左右方向の位置だけで引き、瞳の丸みで弧にならないようにする。経緯: 瞳の色の濃さで網点にすると一様な灰色になり怖い印象になったため、利用者が示した見本（上側ベタ・下へ線で抜ける描き方）に倣い、その後「もっと白く、縁取りは残す、上側は今の下側くらいの濃さ、瞳孔は黒」との指摘で現在の濃さにした。星ハイライト（`snow` ほか）は白のまま。
   - 口: batler の口の線（`31  |  Mouth seam`、`MANGA_MOUTH_LINE`）は明るさに関係なくベタの墨で描く。赤みのある色のため明るさで網点にすると点線のように薄く途切れ、しかもこの素材は 1 画素より細い。そこで肌（AIメイドさん以外）の頂点色に塗られた唇（`G/R` が 0.36〜0.46 以下で、明るさ 0.16〜0.28 以下の赤く暗い部分）も墨にし、口をはっきりした線にする。
   - 胸元ブローチ・ネクタイピンの金色の差し色と、そのための共有マテリアルのクローン分離は廃止した。金具は他の部位と同じ網点の経路で描く。
   - 照明の影響を受けない材質（AIメイドさんの瞳・口・まつ毛・眉など `MeshBasicMaterial`）は、漫画選択中だけ `#include <opaque_fragment>` の直前で明るさから墨・網点・紙色に置き換える（瞳は上記の描き方、目に分類されるそれ以外（白目・縁など）は暗い線だけを墨にして紙色、それ以外の描き込みは明るさの網点）。他の部位の漫画描画と同じく `#include <tonemapping_fragment>` を外す（残すと紙色の白がトーンマッピングで灰色に沈み、目だけが濃く見える）。他シェーダーはこれらを触らないので、漫画の `deactivate()` が元の `defines` / `onBeforeCompile` に戻す。
4. **輪郭線と陰影分離**:
   - 肌・髪・衣装のスキンメッシュに `BackSide` 反転法線ハルレイヤー（`Mesh`＋`USE_SKINNING`、目・まつ毛・細線パーツは除外）を追加し、正射影の画面ピクセル幅で均一な G ペン輪郭線を押し出す。`DoubleSide` メッシュの内側反転面を隠すため、本体深度より後ろへ `uDepthBias` 分退避させる。
   - フラグメント側では法線曲率（`dFdx`/`dFdy`）＋内側フレネル＋焼き込み AO でフリル・髪・服の折り目線を描き、濃色衣装の外縁には細い明リムを入れて暗背景や暗いパーツ同士の境界を分離する。
   - 接地影は締まった墨色のグラデーションを用いる。

## 検証・完了条件

- `bun run verify -- --domain avatar-shader-manga --domain avatar-shader-core --domain avatar --domain conversation` に合格すること。
- `web/src/domains/avatar-shader-manga/test/manga.test.ts` で定義・GLSL構成・金具の白黒化・unlit 素材の網点化と復元・輪郭線レイヤーのライフサイクルを検証すること。
- `tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'` で AIメイドさん・Midnight 両体の「漫画」シェーダー切替・背景色反映・動作中/静止時・出力スクリーンショットの目視確認を行い、`bun run dev:apply` で開発環境へ反映すること。

## 検証結果（2026-12-19・差し色の廃止）

- **修正理由**: 新しいメイドモデルで、瞳（照明の影響を受けない材質で漫画の対象外だった）と胸元ブローチだけに色が付き、利用者から違和感があると指摘された。
- **固定試験（fixture / Vitest）**: `bun run verify -- --domain avatar-shader-manga`: 合格（`manga.test.ts` 4 テスト PASS）。
- **消音 Chromium E2E**: `bun x playwright test tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'`: 合格（1 passed）。メイドの胸上で瞳が白地に墨の縁取りと瞳孔・上側の薄い縦線のトーン・白いキャッチライトの漫画の目になり、口・頬・ブローチ・髪留めにも色が残らないこと、batler のネクタイ・ネクタイピンも白黒になることを目視確認した。
