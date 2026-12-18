# 「クレイ」シェーダー（`avatar-shader-clay`）設計書

## 目的

3Dアバター（AIメイドさん・Midnight）向けに、樹脂粘土フィギュアのような手捏ねの凹凸・柔らかい表面下散乱（SSS）・マット〜半艶ワックス光沢を備えた「クレイ（`clay` / 表示名「クレイ」）」シェーダーを追加する。

既存の `avatar-shader-core` や他シェーダー（`standard`・`anime`・`plush`・`manga`・`hologram`）・GLB・UI コンポーネントは変更せず、独立した Tier 1 ドメイン `avatar-shader-clay` のみで完結させる。

## 描画設計

### 1. マテリアル完結の構成と変形前座標基準

- 追加メッシュやオフスクリーン FBO は使わず、各マテリアルの `onBeforeCompile` で `PBR_BLOCK` を置換するマテリアル完結方式とする。
- `maid.glb` / `midnight.glb` ともに UV を持たない部位が多いため、凹凸の模様はすべて変形前のモデル座標 `vBindPos`（mm 単位）から 3D 手続きノイズで生成する。
- `dFdx` / `dFdy` による 2×2 画素単位の粗いバンプは使わず、**C² 連続 5 次補間の 3D 値ノイズと解析的勾配** `clayNoiseGrad(vec3 p)` により滑らかな法線摂動を行う。
- 頂点シェーダーの `#include <skinnormal_vertex>` 直後で `skinMatrix` と `normalMatrix` を使ってバインド空間の X・Y 軸（`vClayAxisX`, `vClayAxisY`）をビュー空間へ変換し、フラグメント側で正規直交化＋外積により 3D 勾配を現在のポーズの法線空間へ写像する（接平面射影＋上限クランプで輪郭の法線反転を防止）。
- 画面上の 1 画素あたりのモデル長 `footprint = max(length(dFdx(vBindPos)), length(dFdy(vBindPos)))` に応じて中高周波の凹凸を自然にフェードし、全身表示でのちらつきを抑える。

### 2. きめ細かい樹脂粘土グレインと穏やかな手捏ね法線

1. **きめ細かいマット粒子（主役）**: `grainA`（`1.15 / mm`）・`grainB`（`2.45 / mm`）の解析的勾配を画面フットプリントでアンチエイリアスフェードしながら法線へ乗せ、衣装や小物に均一で繊細な石粉／樹脂粘土の手触りを与える。
2. **穏やかな手捏ね揺らぎと部分的な指紋**: `knead`（`0.042 / mm`）はごく控えめな法線の揺らぎにのみ使い、色への直接乗算（斑点・汚れに見える明暗ムラ）は行わない。`fpPatch` で局所的に微細な指紋をわずかに添える。
3. **幾何学的凹み強調（クリース）**: 元の頂点補間法線の画面空間発散 `curv` から滑らかな折れ目・谷だけを抽出し（低ポリ角のジャギーを `fwidth(normal)` で抑制）、フリルのひだやリボンの折り目に穏やかな彫りの深さを加える。

### 3. 上寄りスタジオ照明と部位別表現

- **真上寄りソフトボックス照明 ＋ 写真調スタジオトーン**:
  - `keyDir` を上寄り（`vec3(-0.22, 0.78, 0.58)`）へ寄せたスタジオ光 `studioKey` と引き締めた拡散カーブ、`hemiOcc`（下向き面の環境遮蔽）、実シャドウマップを組み合わせ、頬〜顎・胸元・袖・リボンの下側に深い立体陰影を作る。
  - `clayOutput` で穏やかな写真調コントラスト（瞳 `1.04`・その他 `vec3(1.18, 1.20, 1.21)`）を掛ける。
- **部位ごとのメリハリ**:
  - **瞳（`AVATAR_PART_EYE`）**: 法線摂動なし。明度を落ち着いた水準に整え、上まぶたの落ち影グラデーション（`lidShadow`）とシャープなグラスアイ／UV レジン風キャッチライトを加える。
  - **肌（`AVATAR_PART_MAID_SKIN` / `AVATAR_PART_SKIN`）**: 斑点ムラなしのごく微細なマット粒子＋明確な輪郭陰影＋ピーチ〜コーラル色のワックス SSS＋柔らかいサテン光沢・`vNose` 陰影・`uAvatarWarmth`。
  - **肌アクセント（`AVATAR_PART_SKIN_ACCENT`）**: 眉・まつ毛・口・爪。控えめなマット感とスタジオ陰影を合わせる。
  - **髪（`AVATAR_PART_HAIR`）**: テクスチャに焼き込まれた高輝度のアニメ風ハイライト帯を `hairLuma` 基準で圧縮した上で、穏やかな彫刻筋・微細マット粒子・頭頂を撫でる広いワックスサテン光沢で照らす。
  - **金属・宝石・ボタン・靴（`CLAY_ACCENT`）**: 鏡面金属にせず、色付き粘土〜半艶ワックス仕上げとして控えめな丸ハイライトと深い下側陰影を与える。
  - **衣装・布・細部（その他 / `AVATAR_PART_DETAIL`）**: 均一な粘土顔料トーン（白・クリームの白飛び抑制、濃紺の色相維持）にきめ細かいマット粒子・ワックス SSS・広いソフトボックス光沢・暗色寄りベルベットリムを組み合わせる。
- **環境光・感情・接地影**: `ambientTint`・`uAvatarPulse`・`uAvatarWarmth` を反映し、接地影 `footShadow` は展示台のフィギュアらしい温かみのある柔らかい contact shadow とする。

## ドメイン配置

- **新規ドメイン（Tier 1）**: `web/src/domains/avatar-shader-clay/`（依存は `avatar-shader-core` のみ）
  - `index.ts`: `clayAvatarShader`（`id: "clay"`, `label: "クレイ"`）と軸変換注入・材質定義・接地影
  - `shader.ts`: `clayAccent`・`clayNoiseGrad`・部位別クレイ GLSL
  - `test/clay.test.ts`: 材質分類・シェーダー注入・uniform 連動・標準への復元・接地影の単体試験
- **登録・境界・文書・試験**:
  - `web/src/components/domains/conversation/avatarShaderRegistry.ts`
  - `scripts/domains.ts` / `docs/domains.md` / `docs/avatar.md`
  - `web/src/domains/avatar/test/view.test.ts` / `web/src/components/domains/conversation/HiyoriAvatarBackground.test.tsx` / `tests/browser/avatar-view.spec.ts`

## 完了条件

- `scripts/domains.ts` / `scripts/boundaries.ts` / `docs/domains.md` / 型検査 / format / lint / size-budget / deadcode に適合していること。
- `clay.test.ts`・`view.test.ts`・`HiyoriAvatarBackground.test.tsx` に合格すること。
- 消音 Chromium の `tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'` で AIメイドさん・Midnight 両体の「クレイ」切替・背景色反映・動作中/静止時・全身/胸上スクリーンショットの目視確認を行い、`bun run dev:apply` で開発環境へ反映すること。

## 検証結果（2026-12-18・全面刷新後）

- **固定試験・ドメイン検証（fixture / Vitest）**:
  - `bun run verify -- --domain avatar-shader-clay --domain avatar-shader-core`（環境上の `node` 参照のためサンドボックス外で実行）: 合格（2 ファイル 7 テスト全 PASS、boundaries / sql-boundaries / size-budget / fixed-names / domain-docs / format / lint / typecheck の対象範囲エラー 0 件、範囲外の既存警告 5 件）。
  - `bun x --no-install vitest run web/src/components/domains/conversation/HiyoriAvatarBackground.test.tsx web/src/domains/avatar-shader-clay/test/clay.test.ts web/src/domains/avatar/test/view.test.ts`（サンドボックス外で実行）: 合格（3 ファイル 35 テスト全 PASS）。
  - `bun fmt --check web/src/domains/avatar-shader-clay/index.ts web/src/domains/avatar-shader-clay/shader.ts web/src/domains/avatar-shader-clay/test/clay.test.ts`: 合格（`All 3 files are formatted.`）。
- **消音 Chromium E2E**:
  - `bun x playwright test tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'`（Metal ANGLE 使用のためサンドボックス外で実行）: 合格（1 passed / 49.2s）。AIメイドさん・Midnight 両体での「クレイ」切替、背景色 `#0044ff` 反映と復元、全身時の接地影、動作中・静止時の描画、幅 390px モバイル UI のボタン収まりを確認。
  - 別途撮影した両モデルの胸上・全身実描画スクリーンショット（`maid-clay.png` / `maid-clay-full.png` / `midnight-clay.png` / `midnight-clay-full.png`）を元絵（`media_1797564838543_f2aad073.jpg`）と比較目視し、旧版の斑点ムラ・白飛び・アニメ髪ハイライト・浮いた青目・エプロンポリゴン線を解消して、均一で繊細なマット粒子・上寄りスタジオ照明の深い立体陰影・落ち着いた粘土顔料トーン・上まぶた影付きのレジン風瞳が出ていることを確認した。
- **未検証範囲**:
  - 実機器・実ブラウザー画面での表示および音声入力・出力を伴う通し受入は未実施。
