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

## 「印象派」シェーダー（`avatar-shader-impressionist`）の設計

見本画像（厚塗り筆致ダブ・Broken Color・暖色光×ラベンダー影・目と顔の可愛さ維持）を目標とし、既存制約（GLB 非変更、単一 Canvas・単一描画ループ・24fps 上限・768 角影・画面全体ポストプロセスなし・AIメイドさん＆Midnight 両対応・背景色の半球光反映・mood 対応）の中で実装する。

1. **変形前モデル座標ベースの筆致ダブ（`vBindPos`）**: 動き・構図変化に追従し絵の具が滑らない 3D Voronoi 風ダブと刷毛目ノイズ。スクリーン空間フットプリントにより全身表示でのちらつきを抑える。
2. **テクスチャ UV の微小筆致ずらし**: `#ifdef USE_MAP` 時にダブ単位でサンプリング UV を微小オフセットし、テクスチャの硬い境界を油絵の筆タッチへほぐす（目と肌アクセントは除外）。
3. **部位別の筆致粒度と色彩設計**:
   - **目（`AVATAR_PART_EYE`）**: 元の描き込みとハイライトを保ちつつ柔らかいツヤを載せる。
   - **肌アクセント（`AVATAR_PART_SKIN_ACCENT`）**: まつ毛・眉・口元を読みやすく、黒ずまない暖かい絵画色にする。
   - **肌（`AVATAR_PART_SKIN` / `AVATAR_PART_MAID_SKIN`）**: 細かめの柔らかいダブ、暖色クリームの明部と柔らかなラベンダーピンクの影、AIメイドさんの鼻影（`vNose`）と頬の赤みを保持。
   - **髪（`AVATAR_PART_HAIR`）**: 毛流れに沿った縦長ストローク、暖色の太いハイライトダブと青紫系の影シフト。
   - **衣装・リボン・フリル（既定 / `AVATAR_PART_DETAIL`）**: 大きめの平筆ダブと重ね塗りの2層、ダブごとの Broken Color（紺暗部への紫・青緑・コバルト混色、白布へのクリーム×ペリウィンクル青紫対比）、擬似インペスト法線摂動。
4. **輪郭と接地影**: アニメ調の黒輪郭線は引かず、かすめ角のごく淡い筆タッチ縁と青紫寄りの柔らかい接地影を用いる。

## 完了条件

- `scripts/domains.ts` / `scripts/boundaries.ts` / `docs/domains.md` / 型検査 / format / lint / size-budget / deadcode に適合していること。
- 各シェーダードメインおよび `avatar-shader-core` / `avatar` / `conversation` の単体試験に合格すること（削除済みシェーダー ID への安全フォールバック試験を含む）。
- 消音 Chromium の `tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'` で AIメイドさん・Midnight 両体の「標準」「アニメ」「ぬいぐるみ」「印象派」切替、背景色反映、全身・胸上、動作中・静止時、再読込復元を確認し、実描画スクリーンショットの目視確認を行うこと。
- `bun run dev:apply` で開発環境へ反映すること。
