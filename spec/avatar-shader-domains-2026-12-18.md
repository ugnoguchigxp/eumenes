# アバターシェーダーのドメイン分離と「印象派」シェーダーの追加

## 背景と目的

3Dアバター（AIメイドさん・Midnight）のシェーダーは「標準」「アニメ」「ぬいぐるみ」の3種類が `web/src/components/domains/conversation/`（`avatarShading.ts` / `plushShading.ts` / `plushPile.ts`）と `GlbAvatarBackground.tsx` / `HiyoriViewControls.tsx` / `web/src/domains/avatar/view.ts` にまたがって定義されており、特定シェーダーの追加・削除が他箇所へ波及する構造になっていた。

本設計では、シェーダーの共通基盤と各シェーダーを独立したドメインへ分離し、どのシェーダーを削除しても他シェーダー・基盤・UI・保存復元へ影響が及ばない構成にした上で、4つ目のシェーダーとして「印象派（`impressionist`）」を追加する。

## ドメイン構成と依存境界

`scripts/domains.ts` と `scripts/boundaries.ts` により依存方向と公開入口を静的に強制する。

```text
Tier 0: avatar-shader-core            (契約・中立な部位分類・共通GLSL部品・切替ランナー)
            ▲        ▲        ▲        ▲        ▲
            │        │        │        │        │
Tier 1: standard   anime    plush  impressionist  avatar (view保存・復元。特定IDを持たない)
            ▲        ▲        ▲        ▲        ▲
            └────────┴────────┴────┬───┴────────┘
                                   │
Tier 2: conversation (単一の登録所 avatarShaderRegistry.ts のみで束ねる)
```

### 各ドメインの責務

- **`avatar-shader-core`（Tier 0: `web/src/domains/avatar-shader-core/`）**
  - `contracts.ts`: Three.js 非依存の公開契約（`AvatarShaderId`, `DEFAULT_AVATAR_SHADER_ID`, `AvatarShaderOption`, 中立な部位分類 `classifyAvatarMaterial` / `avatarPartDefine`, 接地影用ユーティリティ）。Live2D 起動経路へ Three.js を持ち込まない。
  - `glsl.ts`: 共通 GLSL 部品（`PBR_BLOCK`, `SHARED_LIGHTING_GLSL`, `AMBIENT_AND_SOFT_CLIP_GLSL`, `injectBindPosition`, `injectMaidNose`, `injectShadowAndMood`, `replacePbrFragment`）。特定シェーダー名や固有 define を一切持たない。
  - `runner.ts`: 汎用切替コントローラ `createAvatarShading(model, plugins, readLighting)`。初期状態退避、セッション遅延生成・再利用、冪等切替、未登録 ID の既定フォールバック、mood uniform 同期、接地影委譲を担う。
- **個別シェーダードメイン（Tier 1・相互依存禁止）**
  - `avatar-shader-standard`（`web/src/domains/avatar-shader-standard/`）: スタジオ PBR 復元（`standard` / 「標準」）。
  - `avatar-shader-anime`（`web/src/domains/avatar-shader-anime/`）: アニメ調 GLSL・輪郭線・接地影（`anime` / 「アニメ」）。現行の描画互換を維持する。
  - `avatar-shader-plush`（`web/src/domains/avatar-shader-plush/`）: ぬいぐるみ布目 GLSL・毛束レイヤー（`pile.ts`）・接地影（`plush` / 「ぬいぐるみ」）。現行の描画互換を維持する。
  - `avatar-shader-impressionist`（`web/src/domains/avatar-shader-impressionist/`）: 印象派油彩調 GLSL・接地影（`impressionist` / 「印象派」）。
- **`avatar`（Tier 1: `web/src/domains/avatar/`）**
  - `view.ts` は `avatar-shader-core/contracts` のみ参照し、特定シェーダー ID を持たない。
  - `readAvatarView(kind, allowedShadingIds)` は許可リストにない（削除済みの）保存済み `shading` を受け取った場合も、構図（`zoom` / `x` / `y`）を壊さず既定値（`standard`）へ安全にフォールバックする。
- **`conversation`（Tier 2: `web/src/components/domains/conversation/`）**
  - 単一の登録所 `avatarShaderRegistry.ts` のみが各シェーダードメインの公開入口を束ねる。
  - `GlbAvatarBackground.tsx`（遅延読込チャンク）が `avatarShaders` と `avatarShaderOptions` を使用し、`HiyoriViewControls.tsx` は渡された選択肢から動的にボタンを描画する。

### 1つのシェーダーを削除するときの影響ゼロ手順

例として `avatar-shader-<name>` を削除する場合は、次の3点だけで完結する（他のシェーダー・基盤・`avatar`・`GlbAvatarBackground`・`HiyoriViewControls` は無変更）。

1. `web/src/domains/avatar-shader-<name>/` を削除する。
2. `scripts/domains.ts` の該当ドメイン定義と `conversation.depends.web` の1項目を削除し、`bun scripts/domain-docs.ts` を実行する。
3. `web/src/components/domains/conversation/avatarShaderRegistry.ts` から該当行を削除する。

## 「印象派」シェーダー（`avatar-shader-impressionist`）の設計（専用 FBO 異方性 Kuwahara 改訂）

マテリアル単体でのセル模様（迷彩柄化・パーツ境目の CG 感）を解消し、見本画像（`media_1797521064925_25caff7b.webp`）のような「形の流れに沿った太い平筆の塊・暖色陽光×青紫影・絵の具の厚み・柔らかな筆致エッジ」を再現するため、`avatar-shader-impressionist` 内に閉じた専用オフスクリーン FBO 後処理へ切り替える（`avatar-shader-core` や他シェーダーは一切変更せず、他シェーダー選択時は FBO を確保・実行しない）。

1. **マテリアルパス（`shader.ts`）**:
   - 迷彩に見える細かい Voronoi セル模様を全廃し、低周波 3D 値ノイズ `impValueNoise(vec3 p)` による大きな暖寒うねりとモネ的色彩分割（暖色クリーム・ピーチ光 × 澄んだ青紫・ウルトラマリン影）に徹する。
   - **部位別筆半径ヒントの alpha エンコード**（`#ifdef OPAQUE` 出力時）:
     - 目（`AVATAR_PART_EYE`）・肌アクセント（`AVATAR_PART_SKIN_ACCENT`）: `0.62`（後処理で筆半径を最小に抑え、星・瞳・まつ毛を潰さない）
     - 金属・宝石（`IMPRESSIONIST_ACCENT_HARD`）: `0.76`（星ピンやブローチを鮮やかに保つ）
     - 肌（`AVATAR_PART_SKIN` / `AVATAR_PART_MAID_SKIN`）: `0.82`（中程度の筆致で可愛さと油絵感を両立）
     - 髪（`AVATAR_PART_HAIR`）・衣装・細部: `1.0`（太い平筆の塊で大胆に統合）
2. **専用 3 パス FBO ペインタリー後処理（`post.ts`）**:
   - 遅延確保する FBO：`sceneTarget`（フル解像度リニア・depth あり・WebGL2 MSAA）および `tensorA` / `tensorB`（1/2 解像度・Structure Tensor 用）。`dispose()` 時にすべて解放する。
   - **Pass 1 & Pass 2（Structure Tensor + 分離型 7 タップガウシアンブラー）**: 輝度とシルエットアルファの勾配から構造テンソル場を計算・平滑化し、髪の流れ・フリル・袖の丸みに沿う局所接線方向 `t` と異方性を求める。平坦部は斜め +26° の穏やかなフロー方向へ補間する。
   - **Pass 3（8 セクター異方性 Kuwahara + 筆致エッジ崩し + インペスト + カンバス合成）**:
     - `sceneTarget.a` の部位ヒントとカメラズーム（`uZoom`）に応じた半径で、接線方向 `1.85x`・法線方向 `0.62x` の楕円グリッド（35 タップ）から 8 セクター平均・分散を算出し、背景アルファ（`a < 0.05`）を除外して分散逆数重みで統合する。
     - 筆致接線に沿う刷毛目・穏やかな暖寒バイブレーション・インペスト法線ハイライト・外周シルエットの筆致エッジ崩し・薄いリネンカンバス織り目を重ね、決定論的（`time` 非依存）にリニア→sRGB・プリマルチプライドアルファで出力する。
3. **接地影**: アニメ調の黒輪郭線は引かず、青紫寄りの柔らかい接地影を用いる。

## 完了条件

- `scripts/domains.ts` / `scripts/boundaries.ts` / `docs/domains.md` / 型検査 / format / lint / size-budget / deadcode に適合していること。
- 各シェーダードメインおよび `avatar-shader-core` / `avatar` / `conversation` の単体試験に合格すること（削除済みシェーダー ID への安全フォールバック試験を含む）。
- 消音 Chromium の `tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'` で AIメイドさん・Midnight 両体の「標準」「アニメ」「ぬいぐるみ」「印象派」切替、背景色反映、全身・胸上、動作中・静止時、再読込復元を確認し、実描画スクリーンショットの目視確認を行うこと。
- `bun run dev:apply` で開発環境へ反映すること。

## 検証結果（2026-12-18）

- **固定試験（ドメイン検証）**:
  - `bun run verify -- --domain avatar-shader-core --domain avatar-shader-standard --domain avatar-shader-anime --domain avatar-shader-plush --domain avatar-shader-impressionist --domain avatar`: 合格（10 テストファイル・43 テスト全合格、boundaries / sql-boundaries / size-budget / fixed-names / domain-docs / format / lint / typecheck 合格、対象範囲外の既存警告 5 件のみ）。
  - `bun x --no-install vitest run web/src/components/domains/conversation/HiyoriAvatarBackground.test.tsx web/src/domains/avatar-shader-core/test/core.test.ts web/src/domains/avatar-shader-standard/test/standard.test.ts web/src/domains/avatar-shader-anime/test/anime.test.ts web/src/domains/avatar-shader-plush/test/plush.test.ts web/src/domains/avatar-shader-impressionist/test/impressionist.test.ts web/src/domains/avatar/test/view.test.ts`: 合格（7 テストファイル・39 テスト全合格）。
  - `bun run check:guards -- --domain avatar-shader-core --domain avatar-shader-standard --domain avatar-shader-anime --domain avatar-shader-plush --domain avatar-shader-impressionist --domain avatar --domain conversation`: 合格（`failing=0, outsideWarnings=5`）。なお、`dist-web` 存在時に表示される `bundle-budget` INFO（`entryGzip: 58973 B` vs 記録値 `53416 B`）は `f5d69337` 以降の既存ベースライン差を含み、初期チャンクへ Three.js やシェーダーコードは混入していない。
  - なお、先に実施した `bun run verify -- --domain conversation` では、既存の `dialogue/retire-parametric3d` に起因する `api/application/migrations.test.ts` の 1 件失敗（48 pass / 1 fail）により `web tests` 手前で終了している。
- **消音 Chromium E2E**:
  - `bun x playwright test tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'`: 合格（1 passed / 34.8s）。AIメイドさん・Midnight 両体での「標準」「アニメ」「ぬいぐるみ」「印象派」「漫画」切替、背景色反映、全身・胸上切替、動作中・静止時の描画変化、リロード復元、幅 390px モバイル表示のボタン収まり、および `glb-midnight` から `glb-maid` 切替時の安全解放（`web/src/components/domains/glb-scene.ts` の `disposeObject` 配列退避修正後）を確認した。
  - スクリーンショット `test-results/maid-impressionist.png` と `test-results/midnight-impressionist.png` を目視確認し、初期試作で見られた丸い水玉模様・頬のざらつきを解消して、異方性平筆ストローク・暖色光×青紫影・金属パーツ（`IMPRESSIONIST_ACCENT_HARD`）の発色と顔の可愛さ・表情の読みやすさが両立されていることを確認した。
- **開発環境反映**:
  - `bun run dev:apply`: 成功（`Applied API and Web changes. Both are ready.`）。
- **未検証範囲**:
  - 実機器での音声入力・音声出力を伴う通し受入、実運用サーバー上の WebGL 実機描画、および他端末ブラウザーでの表示確認は未実施。

### 印象派の平筆ストローク刷新（2026-12-18 追加）

- 3D Voronoi 球セルと `dFdx`/`dFdy` バンプに起因するまだら模様・顔の砂嵐ノイズを解消するため、変形前法線 `vBindNormal` を使う Triplanar 2D 異方性平筆ストローク（`impStroke2D` / `impDab`）へ全面刷新した。
- 各ストロークは角丸矩形平筆・長手方向刷毛目・解析的な絵具盛り上がり（`ridge`）で構成し、肌の `dFdx` バンプを完全廃止、連続波形 `impUvShift` により前髪テクスチャの UV にじみも抑えた。
- 濃紺スーツ・ドレスは迷彩化を避ける調和的色彩分割（ウルトラマリン影 × 暖色光、ターミネーター中心の上品な Broken Color）へ調整し、`bun run verify -- --domain avatar-shader-impressionist --domain avatar-shader-core`（2 ファイル 7 件合格）および消音 Chromium による AIメイドさん・Midnight 両体の実描画目視確認を完了した。

### 専用 FBO 異方性 Kuwahara 改訂の検証結果（2026-12-18 追加）

- **静的検査・単体試験**:
  - `bun run verify -- --domain avatar-shader-impressionist --domain avatar-shader-core --domain avatar`: 合格（7 テストファイル・37 テスト PASS、対象範囲外の既存警告 5 件のみ）。
  - `bun run check:guards -- --domain avatar-shader-impressionist --domain avatar-shader-core --domain avatar --domain conversation`: 合格（`failing=0, outsideWarnings=5`）。
  - `bun x --no-install vitest run web/src/domains/avatar-shader-impressionist/test/impressionist.test.ts web/src/components/domains/conversation/HiyoriAvatarBackground.test.tsx`: 合格（2 ファイル・13 テスト PASS。FBO 遅延確保・`resize`・`dispose` 解放を含む）。
  - `bun run deadcode`: `avatar-shader` / `impressionist` 関連の未使用ファイル・エクスポート 0 件。
- **消音 Chromium E2E**:
  - `bun x playwright test tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'`: 合格（1 passed / 30.7s）。
  - スクリーンショット `test-results/maid-impressionist.png` と `test-results/midnight-impressionist.png` を目視確認し、迷彩柄・格子縞・黒縁取りを解消して、形に沿う異方性 Kuwahara 平筆ストローク・暖色光×青紫影・外周筆先エッジ・瞳の鮮明さが両立されていることを確認した。
- **開発環境反映**:
  - `bun run dev:apply`: 成功（`Applied API and Web changes. Both are ready.`）。
- **未検証範囲**:
  - 実機器での音声入出力を伴う通し受入、実運用サーバー上の WebGL 実機描画、他端末ブラウザーでの表示確認は未実施。

## 印象派シェーダーの廃止（2026-12-18）

利用者の指示により、`avatar-shader-impressionist`（印象派）シェーダードメインを廃止・削除する。他シェーダー（`standard`・`anime`・`plush`・`manga`・`hologram`）、`avatar-shader-core`、`avatar`、`GlbAvatarBackground`、`HiyoriViewControls` の構造・仕様は変更しない。

- **削除対象**:
  - `web/src/domains/avatar-shader-impressionist/` 一式
  - `web/src/components/domains/conversation/avatarShaderRegistry.ts` の登録と `scripts/domains.ts` のドメイン定義・依存宣言
  - `docs/avatar.md` および `docs/domains.md` の印象派の記載・表行
  - 試験（`web/src/domains/avatar/test/view.test.ts`、`web/src/components/domains/conversation/HiyoriAvatarBackground.test.tsx`、`tests/browser/avatar-view.spec.ts`）の印象派向け確認項目
- **互換挙動**:
  - 保存済みの表示設定に `"impressionist"` が残っていた場合は `readAvatarView` により `shading` のみ破棄され、既存の構図（`zoom`・`x`・`y`）を保ったまま `standard` へフォールバックする。
