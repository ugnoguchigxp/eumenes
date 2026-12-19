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
3. **Pass 4（フル解像度合成）**: 明るい面でも貼り合わせ影が薄まりすぎないよう、Jimenez 2016 マルチバウンス AO に、影の落ちる粘土自身の色相を `0.18 × (1 − ao)` だけ乗せて合成し（茶色の暖色接触影は廃止、AO 下限 `0.25`・適用率 `0.85`）、指数肩のトーンカーブ `clayStudioGrade`（`1 − exp(−1.35x)` ＋ 彩度 `1.12`）→ `linearToSrgb` → 厳密なプリマルチプライドアルファで合成する（`shader.ts` 側の 0.82 事前クリップを廃止し、ハイライトと陰影のダイナミックレンジを維持）。

### 3. ストップモーションの粘土人形の質感（2026-12-19 改訂）

- **輪郭の手作り感**: 頂点シェーダーの `begin_vertex` 直後で、変形前の位置（mm）から作る滑らかなベクトル場（34 mm 周期 ±2.8 mm ＋ 13 mm 周期 ±0.8 mm）だけ `transformed` をずらす（`clayLumps`）。法線方向ではなく位置だけで決まる場なので、同じ位置の頂点は同じだけ動き、継ぎ目が割れず、目・まつ毛・まぶたのような重なった層も一緒に動く。
- **描き込み素材（unlit）**: 目・まつ毛・眉・口の `MeshBasicMaterial` も、クレイ選択中だけ同じ歪みを入れ、固定のキー光・補助光で陰らせる（`clayPaintFragment`）。瞳（`eye` に分類される名前）にはガラス玉の映り込みを 1 つ足す。標準などの他シェーダーは unlit 素材を触らないので、クレイの `deactivate()` が元の `defines` / `onBeforeCompile` に戻す。
- **照明（ミニチュア撮影）**: 上からの暖色キー（`(N·L + 0.18) / 1.18` の回り込み、影マスク `mix(0.40, 1.0, shadow)`）、反対側からの寒色の補助光 `0.24`、背後からのキッカー光で輪郭に縁取り、空・地面の補助光 `0.16..0.30`（色相は半球光の 40%。背景色の反映もここから）。
- **顔料色**: 彩度をやや高め（1.05 倍）にし、`× 0.94 + 0.014` で真っ黒にしない。手で混ぜた色ムラ（±5% 程度の明るさと暖寒の揺れ）と、まばらな丸い埃の粒を入れる。影側は灰色にせず色相を濃くする。
- **表面の手触り**: 約 3 cm のこね跡、まだらに分布する約 1 cm の平底の指押し跡、押し跡の等高線に沿う約 4 mm 間隔の指紋、約 3 mm のヘラの細かい跡。画面上の 1 画素あたりの長さ `footprint` に応じて細部を消し、ちらつきを防ぐ。
- **髪**: 焼き込みの明るい毛束を 75% 抑えて一塊の造形にする。頭の縦軸まわりの角度で V 字のヘラ溝を彫り、前髪でも横縞にならず毛束に沿うようにする。
- **艶**: 弱く広い粘土の艶（`pow(N·H, 14) × 0.065 ＋ pow(N·H, 5) × 0.025`）。色は粘土自身の色へ 55% 寄せ、暗い顔料ほど弱める（濃紺に白い艶が乗ると濡れた革に見えるため）。細かい跡の山で強めて手で触った跡が光を拾うようにする（金具 1.5、髪 1.1、布 1.0、肌 0.85、肌アクセント 0.6 倍）。キッカー光は `0.15` で、色を粘土の色へ 60% 寄せる。
- **後処理**: 接触影は下限 `0.20`・適用率 `0.92`、影の落ちる粘土の色相を `0.25 × (1 − ao)` だけ乗せる。トーンは `1 − exp(−1.35x)` ＋ 彩度 `1.16`。
- **瞳（`Pearl lights` など standard の eye）・感情・接地影**: ガラス玉の艶とまぶたの落ち影、`uAvatarPulse`・`uAvatarWarmth`、展示台らしい柔らかい接地影を保つ。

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

## 検証結果（2026-12-19・色黒の修正とストップモーション質感）

- **修正理由**: 新しいメイドモデルで、肌に茶灰色の陰影係数が多段に掛かり、後処理の暖色接触影と硬いトーン曲線で肌が暗く沈み、布は 1 mm 周期の粒で紙やすり状だった。続けて、アニメ表示との差が薄くストップモーションの粘土人形に見えないという指摘を受け、輪郭の歪み・描き込み素材の陰影・ミニチュア照明・髪のヘラ溝・油粘土の艶・色ムラと埃を加えた。
- **固定試験・ドメイン検証（fixture / Vitest）**: `bun run verify -- --domain avatar-shader-clay`: 合格（`clay.test.ts` 3 テスト PASS。unlit 素材への歪み・陰影の注入と標準への復元を含む）。
- **消音 Chromium E2E**: `bun x playwright test tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'`: 合格（1 passed）。メイドの胸上画像をアニメ表示と並べ、クレイ側で髪が毛束に沿う溝の彫られた一塊になり、袖・エプロンのこね跡が艶で見え、頬や髪の輪郭がわずかに揺らぎ、口・目が顔とずれずに顔と同じ光で陰ることを目視確認した。batler の胸上では、背広がこね跡と艶のある粘土人形らしい見え方になることを確認した。
- **未検証範囲**: 利用者の Web 画面での見え方は `bun run dev:apply` 後に利用者が確認する。背景はシェーダーの対象外。
