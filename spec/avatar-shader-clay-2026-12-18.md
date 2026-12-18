# 「クレイ」シェーダー（`avatar-shader-clay`）設計書

## 目的

3Dアバター（AIメイドさん・Midnight）向けに、樹脂粘土フィギュアのような滑らかなワックス質感・きめ細かいマット粒子・パーツ貼り合わせ部の深い接触影を備えた「クレイ（`clay` / 表示名「クレイ」）」シェーダーを追加する。

既存の `avatar-shader-core` や他シェーダー（`standard`・`anime`・`plush`・`manga`・`hologram`）・GLB・UI コンポーネントは変更せず、独立した Tier 1 ドメイン `avatar-shader-clay` のみで完結させる。

## 描画設計

### 1. マテリアルパス ＋ 専用 FBO 接触影パス（`post.ts`）

- クレイは `shader.ts` によるリニア色空間のマテリアル描画に加え、クレイ選択時のみ遅延確保する専用オフスクリーン FBO 後処理（`post.ts`：`scene` フル解像度 MSAA + `DepthTexture`、`aoRaw` / `aoBlurA` / `aoBlurB` 1/2 解像度）を実行し、`dispose()` 時にすべて解放する。
- `maid.glb` / `midnight.glb` ともに UV を持たない部位が多いため、表面の模様はすべて変形前のモデル座標 `vBindPos`（mm 単位）から 3D 手続きノイズで生成する。
- `dFdx` / `dFdy` による 2×2 画素単位の粗いバンプは使わず、**C² 連続 5 次補間の 3D 値ノイズと解析的勾配** `clayNoiseGrad(vec3 p)` により滑らかな法線摂動を行う。
- 頂点シェーダーの `#include <skinnormal_vertex>` 直後で `skinMatrix` と `normalMatrix` を使ってバインド空間の X・Y 軸（`vClayAxisX`, `vClayAxisY`）をビュー空間へ変換し、フラグメント側で正規直交化＋外積により 3D 勾配を現在のポーズの法線空間へ写像する（接平面射影＋上限クランプで輪郭の法線反転を防止）。
- 画面上の 1 画素あたりのモデル長 `footprint = max(length(dFdx(vBindPos)), length(dFdy(vBindPos)))` に応じて中高周波の凹凸を自然にフェードし、全身表示でのちらつきを抑える。

### 2. 専用 4 パス FBO 深度ベース接触影（SSAO）＋ マルチバウンス合成

1. **Pass 1（1/2 解像度・実寸法 mm 基準・実段差フィルタ付き 24 タップ 2 階層 Horizon Contact AO）**: 正射影の可視サイズと深度幅から実寸 mm 座標・最小勾配法線を復元し、上側からのスタジオ光に合わせた指向重み付き 12 タップ×2 リング（Micro `6.5 mm` / `bias 0.16 mm` / 段差 `0.55..2.4 mm`、Macro `24.0 mm` / `bias 0.45 mm` / 段差 `1.4..5.5 mm`）で貼り合わせ接触影を生成する（浅い眼窩での過剰陰影や外周シルエット・遠距離パーツ間の黒フチは実段差フィルタ `stepMask`・深度スキップ・距離減衰で防止）。
2. **Pass 2 & 3（1/2 解像度・深度エッジ保持 7 タップ分離バイラテラルぼかし）**: パーツの段差境界では滲ませず、平滑な面では粒状感を除去する。
3. **Pass 4（フル解像度合成）**: 明るい面でも貼り合わせ影が薄まりすぎないよう、暖色直接接触影と Jimenez 2016 マルチバウンス有色 AO をハイブリッド合成（`mix(warmDirect, multiBounce, 0.42)`）した上で、スタジオ写真調トーンカーブ `clayStudioGrade`（`pow(..., 1.07)` ＋ S カーブ肩丸め ＋ 彩度 `1.05`）→ `linearToSrgb` → 厳密なプリマルチプライドアルファで合成する（`shader.ts` 側の 0.82 事前クリップを廃止し、ハイライトと陰影のダイナミックレンジを維持）。

### 3. 樹脂粘土ワックス質感と部位別表現

- **斑点色ムラの廃止**: ノイズの高低を色へ直接乗算せず、均一で綺麗な粘土顔料色を保つ。法線だけに滑らかな広域うねり（`knead`）を乗せ、ハイライトや陰影の境界が手作りらしくわずかに波打つようにする。
- **部位ごとのメリハリ**:
  - **瞳（`AVATAR_PART_EYE`）**: 法線摂動なし。澄んだ発色に上まぶたの落ち影グラデーション（`lidShadow`）とシャープなグラスアイ／UV レジン風キャッチライトを加える。
  - **肌（`AVATAR_PART_MAID_SKIN` / `AVATAR_PART_SKIN`）**: 明るく自然なアイボリーピーチ肌を保ちつつ、視線との角度（`skinContour`）と上寄りスタジオ光・下向き減衰で頬外側〜顎・首・鼻下の立体陰影を作り、ピーチ色のワックス SSS・柔らかいサテン光沢・`vNose` 陰影・`uAvatarWarmth` を表現する。前髪や顎下の彫りは FBO 接触影が担う。
  - **肌アクセント（`AVATAR_PART_SKIN_ACCENT`）**: 眉・まつ毛・口・爪。控えめなマット感と柔らかいスタジオ陰影を合わせる。
  - **髪（`AVATAR_PART_HAIR`）**: テクスチャに焼き込まれた 2D アニメ風ハイライト斑を `hairLuma` 基準でしっかり抑制した滑らかなチョコレート粘土へ変更。平行ヘラ彫りの毛流れ溝と柔らかい 2 層半艶ワックス光沢を乗せ、毛束の溝を FBO 接触影で立体化する。
  - **金属・宝石・ボタン・靴（`CLAY_ACCENT`）**: 鏡面金属にせず、温かな色付き粘土〜半艶ワックス仕上げとする。
  - **衣装・布・細部（その他 / `AVATAR_PART_DETAIL`）**: 手捏ねの緩やかな法線揺らぎ＋はっきり見えるきめ細かいマット粒子（`grainA` / `grainB`）＋局所指紋＋マイクロ粗さ変調付きの 2 層ソフトボックスワックス光沢＋深い下向き陰影（`hemiOcc`）＋暗色寄りベルベットリムを組み合わせ、濃紺も色相を保ったスレートインディゴ粘土として描く。
- **環境光・感情・接地影**: `ambientTint`・`uAvatarPulse`・`uAvatarWarmth` を反映し、接地影 `footShadow` は展示台のフィギュアらしい温かみのある柔らかい contact shadow とする。

## ドメイン配置

- **新規ドメイン（Tier 1）**: `web/src/domains/avatar-shader-clay/`（依存は `avatar-shader-core` のみ）
  - `index.ts`: `clayAvatarShader`（`id: "clay"`, `label: "クレイ"`）と軸変換注入・材質定義・接地影・`post.ts` 連携
  - `post.ts`: 遅延確保の線形 FBO・実寸 mm 2 階層接触 SSAO・バイラテラルぼかし・マルチバウンス合成
  - `shader.ts`: `clayAccent`・`clayNoiseGrad`・部位別樹脂粘土ワックス GLSL
  - `test/clay.test.ts`: 材質分類・シェーダー注入・FBO パス確保/破棄・uniform 連動・標準への復元・接地影の単体試験
- **登録・境界・文書・試験**:
  - `web/src/components/domains/conversation/avatarShaderRegistry.ts`
  - `scripts/domains.ts` / `docs/domains.md` / `docs/avatar.md`
  - `web/src/domains/avatar/test/view.test.ts` / `web/src/components/domains/conversation/HiyoriAvatarBackground.test.tsx` / `tests/browser/avatar-view.spec.ts`

## 完了条件

- `scripts/domains.ts` / `scripts/boundaries.ts` / `docs/domains.md` / 型検査 / format / lint / size-budget / deadcode に適合していること。
- `clay.test.ts`・`view.test.ts`・`HiyoriAvatarBackground.test.tsx` に合格すること。
- 消音 Chromium の `tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'` で AIメイドさん・Midnight 両体の「クレイ」切替・背景色反映・動作中/静止時・全身/胸上スクリーンショットの目視確認を行い、`bun run dev:apply` で開発環境へ反映すること。

## 検証結果（2026-12-18・トーンカーブ修正 + 実段差 SSAO + 粘土造形刷新）

- **固定試験・ドメイン検証（fixture / Vitest）**:
  - `bun run verify -- --domain avatar-shader-clay --domain avatar-shader-core`（環境上の `node` 参照のためサンドボックス外で実行）: 合格（2 ファイル 8 テスト全 PASS、boundaries / sql-boundaries / size-budget / fixed-names / domain-docs / format / lint / typecheck の対象範囲エラー 0 件、範囲外の既存警告 5 件）。
  - `bun x --no-install vitest run web/src/components/domains/conversation/AvatarStage.test.tsx web/src/domains/avatar-shader-clay/test/clay.test.ts web/src/domains/avatar/test/view.test.ts`（サンドボックス外で実行）: 合格（3 ファイル 39 テスト全 PASS。`clay.test.ts` にて 5 パス FBO 確保・`resolveDepthBuffer`・`resize`・`dispose` 解放を含む）。
  - `bun fmt --check web/src/domains/avatar-shader-clay/index.ts web/src/domains/avatar-shader-clay/shader.ts web/src/domains/avatar-shader-clay/post.ts web/src/domains/avatar-shader-clay/test/clay.test.ts`: 合格（`All 4 files are formatted.`）。
- **消音 Chromium E2E**:
  - `bun x playwright test tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'`（Metal ANGLE 使用のためサンドボックス外で実行）: 合格（1 passed / 29.3s）。AIメイドさん・Midnight 両体での「クレイ」切替、背景色 `#0044ff` 反映と復元、全身時の接地影、動作中・静止時の描画、幅 390px モバイル UI のボタン収まりを確認。
  - 横並び比較画像（`compare-maid.png`: `standard` | `clay` | 見本、`compare-midnight.png`: `standard` | `clay`）および全身画像（`maid-clay-full.png`, `midnight-clay-full.png`）を目視確認し、旧版の二重トーン圧縮による平坦さと目の下の灰色クマを解消した上で、明るく自然なアイボリーピーチ肌と立体陰影・2D アニメ斑を抑えた滑らかなワックスツヤ髪・はっきりした粘土手触りと深い下側陰影・貼り合わせ接触影が両モデルで破綻なく出ていることを確認した。
- **未検証範囲**:
  - 実機器・実ブラウザー画面での表示および音声入力・出力を伴う通し受入は未実施。
