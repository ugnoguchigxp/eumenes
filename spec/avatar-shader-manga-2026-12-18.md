# 「漫画」シェーダー（`avatar-shader-manga`）設計書

## 目的

3Dアバター（AIメイドさん・Midnight）向けの5つ目のシェーダーとして、モノクロ漫画（Gペン線画＋45度網点スクリーントーン＋斜線ハッチング）に瞳と胸元アクセントのパートカラー（差し色）を組み合わせた「漫画（`manga`）」シェーダーを追加する。背景は描画せず、既存の背景色・保存画像・透過合成とそのまま組み合わせられる構成とする。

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
3. **パートカラー（差し色）の分離**:
   - 瞳（`deep_Iris`, `ice`, `Eyes  |`）と星ハイライト（`snow`）は鮮やかさと発光を保持する。
   - 胸元ブローチ（`Brooch*`）とネクタイピン（`TieBar*`）が共有する `gold` / `champ` マテリアルはセッション内で該当メッシュのみクローン分離し、髪の星ピン枠やカフスをモノクロに保ったまま胸元アクセントだけを金色で描画する。`deactivate()` 時に元の共有マテリアルへ確実に戻す。
4. **輪郭線と陰影分離**:
   - 肌・髪・衣装のスキンメッシュに `BackSide` 反転法線ハルレイヤー（`Mesh`＋`USE_SKINNING`、目・まつ毛・細線パーツは除外）を追加し、正射影の画面ピクセル幅で均一な G ペン輪郭線を押し出す。`DoubleSide` メッシュの内側反転面を隠すため、本体深度より後ろへ `uDepthBias` 分退避させる。
   - フラグメント側では法線曲率（`dFdx`/`dFdy`）＋内側フレネル＋焼き込み AO でフリル・髪・服の折り目線を描き、濃色衣装の外縁には細い明リムを入れて暗背景や暗いパーツ同士の境界を分離する。
   - 接地影は締まった墨色のグラデーションを用いる。

## 検証・完了条件

- `bun run verify -- --domain avatar-shader-manga --domain avatar-shader-core --domain avatar --domain conversation` に合格すること。
- `web/src/domains/avatar-shader-manga/test/manga.test.ts` で定義・GLSL構成・ブローチ/タイバーの共有マテリアル分離と復元・輪郭線レイヤーのライフサイクルを検証すること。
- `tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'` で AIメイドさん・Midnight 両体の「漫画」シェーダー切替・背景色反映・動作中/静止時・出力スクリーンショットの目視確認を行い、`bun run dev:apply` で開発環境へ反映すること。
