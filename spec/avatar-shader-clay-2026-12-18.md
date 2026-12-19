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

### 3. クレイアニメの粘土人形の質感（2026-12-19 改訂）

利用者が見本に示したクレイアニメの人形写真の質感を目標にする。表面はなめらかで、色は部位ごとに均一で鮮やか、形は太く丸く、光は明るく柔らかい（浅い影、ぼんやり広い艶）。指紋・粒・埃・色ムラ・縁取り光・深い接触影は入れない。

- **形を丸める（輪郭の変更）**: ぬいぐるみの毛の層と同じく、`smoothVertexNormals` で一致する頂点の法線を平均した `aClayNormal` を、クレイ選択中だけ geometry に付け（`deactivate()` で外す）、`begin_vertex` 直後に部位ごとの量 `CLAY_SWELL_MM` だけ押し出す。髪 6.0 mm（細い毛束が太って一塊になる）、布 4.0 mm（鋭い折り目・フリルの縁が丸くなる）、細部 3.0 mm、金具 2.0 mm、肌・肌アクセント・瞳・unlit の描き込み 1.0 mm（顔と目・口が一緒に動いてずれない）。
- **頬の斜線**: 共通の分類で髪に入る `Blush • feather`（と `Blush` で始まる素材）は、クレイでは肌アクセントとして扱う（髪と同じ膨らみ・髪色への寄せで太い茶色の線になるのを防ぐ）。
- **わずかな手作り感**: 変形前の位置から作る 40 mm 周期のベクトル場で ±2 mm だけ位置をずらす（`clayLumps`。位置だけで決まるので継ぎ目が割れない）。法線には 3 cm のごく緩いうねりと、まばらな浅い凹みだけを乗せる。
- **描き込み素材（unlit）**: 目・まつ毛・眉・口の `MeshBasicMaterial` も同じ膨らみ・ずれを入れ、同じ柔らかい光で陰らせる（`clayPaintFragment`）。瞳にはガラス玉の映り込みを 1 つ足す。他シェーダーは unlit 素材を触らないので、クレイの `deactivate()` が元に戻す。
- **照明**: 大きな上からの光が形の奥まで回り込む拡散（`(N·L + 0.55) / 1.55`）、浅い影 `mix(0.62, 1.0, shadow)`、高めの補助光 `0.40..0.55`（色相は半球光の 30%。背景色の反映もここから）。
- **顔料色**: 部位ごとに均一な色で彩度を上げ（1.15 倍）、`× 0.95 + 0.012` で真っ黒にしない。影側は灰色にせず色相を少し濃くする。髪は焼き込みの明るい毛束を 90% 抑え、広く柔らかい溝（頭の縦軸まわりの角度に沿う）を数本だけ入れる。
- **艶**: 粘土のサテン艶。広くぼんやりした `pow(N·H, 4) × 0.075` と弱い芯 `pow(N·H, 18) × 0.030`。暗い粘土にも 85% 以上乗せるが、筋状の強い艶は入れない（濃紺に白い筋が乗ると濡れた革に見えるため）。金具は 1.4 倍。
- **後処理**: 接触影は浅く（下限 `0.35`・適用率 `0.75`、影の落ちる粘土の色相を `0.15 × (1 − ao)`）。トーンは明るめの `1 − exp(−1.50x)` ＋ 彩度 `1.12`。
- **瞳（standard の eye）・感情・接地影**: ガラス玉の艶とまぶたの落ち影、`uAvatarPulse`・`uAvatarWarmth`、展示台らしい柔らかい接地影を保つ。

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

## 検証結果（2026-12-19・色黒の修正とクレイアニメの質感）

- **修正理由**: 新しいメイドモデルで、肌に茶灰色の陰影係数が多段に掛かり、暖色接触影と硬いトーン曲線で肌が暗く沈み、布は 1 mm 周期の粒で紙やすり状だった。続けてアニメ表示との差が薄いという指摘と、見本のクレイアニメ人形写真を受け、指紋・粒などの細部を足す方向をやめ、形を丸める膨らみ・均一な色・柔らかい光・広い艶に作り直した。輪郭の変更は利用者の許可による。その後「傾向はいいがもっと極端に」との指摘で膨らみ量を倍にし、手作りのずれ・彩度・髪色の均一化・艶を強めた。
- **固定試験・ドメイン検証（fixture / Vitest）**: `bun run verify -- --domain avatar-shader-clay`: 合格（`clay.test.ts` 3 テスト PASS。部位ごとの膨らみ量、`Blush • feather` の扱い、平均法線の付け外し、unlit 素材への注入と標準への復元を含む）。
- **消音 Chromium E2E**: `bun x playwright test tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'`: 合格（1 passed）。メイドの胸上を見本写真と並べ、髪が太く丸い一塊になり、フリル・エプロンの縁が丸く、表面がなめらかで、目・口が顔とずれないこと、頬の斜線が元の細い描き込みのままであることを目視確認した。メイド全身、batler 胸上でも破綻がないことを確認した。
- **未検証範囲**: 利用者の Web 画面での見え方は `bun run dev:apply` 後に利用者が確認する。背景はシェーダーの対象外。
