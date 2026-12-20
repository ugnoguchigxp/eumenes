# 背景テーマとアバター本体のライティング・シャドウ改善設計 (2026-12-20)

チャット欄のインタラクティブ背景（全6テーマ：`train` / `walk` / `submarine` / `space` / `ribbons` / `snow-globe`）と共通ポストプロセス、および 3D アバター本体のライティング・接地影の連携を、GPU 負荷を抑えたまま改善する。

## 1. 方針と軽量性予算

- **追加レンダーパスの制限**:
  - **海中探索 (`submarine`)**: 深海サーチライトシャドウ（`!air && optics.lamps > 0.08 && near` 時のみ。単一の `512×256` `DepthTexture` を左右 `256×256` に分割描画）。浅い海・中層・水面・海底から遠い場合は完全スキップ。
  - **宇宙旅行 (`space`)**: `landmark` 1 体限定の `512×512` シャドウマップ（`autoUpdate = false`、`landmark.visible` 時のみ更新）。遠景の `others` と小型船は投影しない。
  - **散歩 (`walk`)**: 既存の単一 `1024×1024` シャドウマップのみ維持（2 カスケード化しない）。夜間はスキップする。
  - **車窓 (`train`)・光のリボン (`ribbons`)・スノードーム (`snow-globe`)・共通ポスト (`post.ts`)・アバター本体 (`studioLighting.ts`)**: 追加レンダーパスゼロ。
- **純白張り付き防止**: 既存ブラウザ試験 `white < 0.002`（`min(R,G,B) >= 245`）を維持し、`post.ts` の上限 `ceiling = 0.91`・`clamp(col, 0.0, 0.95)` を守る。
- **reduced-motion 決定性**: 静止フレームのバイト一致を保ち、ディザリングや PCF 回転角に時間を含めない。
- **サイズ制限**: 編集・新規ファイルは 800 行以下、関数は 300 行以下を維持する。
- **既存互換**: 4 要素ライト配列 `[r, g, b, amount]`、`studio` プリセット、`footShadow` の既存呼び出し契約を壊さない。

## 2. 共通ポストプロセス (`web/src/domains/avatar/post.ts`)

1. **Karis Average プリフィルタ**:
   - `downsampleFragment` の `uPrefilter >= 0.5` パスで、5 タップ（`center`, `a`, `b`, `c`, `d`）それぞれに `pickBright()` 適用後 `1.0 / (1.0 + luma)` の逆輝度重みを乗じて加重平均し、波グリッター・夜景小窓・濡れアスファルトの `spark` が引き起こすブルームのチラツキ（firefly）を抑える。
2. **色相保持ソフトショルダートーンカーブ**:
   - `filmTone` でチャンネル別圧縮を廃止し、最大成分 `m = max(max(x.r, x.g), x.b)` に対して `knee = 0.58`〜`ceiling = 0.91` の圧縮率を求め、RGB 全体を同率スケールしてから既存の高輝度脱彩度（`0.72`〜`0.90`）を適用する。中間調保持と `max(c) < 0.91` を両立しつつ色相シフトを解消する。

## 3. アバター本体 × 背景テーマの照明・接地影統合

### 3.1 拡張ライト配列プロトコル（後方互換）
- 4 要素（従来互換）: `[r, g, b, amount]`（sRGB 0..1）
- 8 要素（拡張）: `[r, g, b, amount, dirX, dirY, darkness, floorShadow]`
  - `dirX` (`-1..1`): 背景主光源の左右方向（アバターのキー光 X 位置と足元影オフセットへ緩やかに反映）。
  - `dirY` (`-1..1`): 背景主光源の高さ。
  - `darkness` (`0..1`): 背景の暗さ（夜・深海・トンネル等）。視認性を保つ上限（最大 22% のキー光減衰）で馴染ませる。
  - `floorShadow` (`0..1`): 足元接地影の強度係数（宇宙・海中 `0`、リボン等は既定 `1`、散歩・車窓・スノードームは昼 `1.0` / 夜・トンネルは減衰）。
- 4 要素が渡された場合は `dirX = 0, dirY = 0, darkness = 0, floorShadow = 1` として扱う。

### 3.2 `studioLighting.ts` / `GlbAvatarBackground.tsx` / `avatar-shader-core`
- `preset === "avatar"` のみ `uShadowTint`（既定 `(0.40, 0.33, 0.325)`）を背景色・`glow` 色へ最大 38% 寄せて、夜・深海では冷たい影、夕焼けでは暖かい影にする。
- `darkness` に応じて `main` パネルと `key.intensity` を最大 22% 減衰させ、リム系ライトは輪郭を維持する。
- `dirX` に応じて `key` の X 方向を基準位置から `±0.9 * baseRadius` の範囲で緩やかにシフト（`dirX === 0` 時は初期値と完全一致）。
- `getBackdropShadow()` で `{ strength, shiftX, tint }` を返し、`GlbAvatarBackground.tsx` が `footShadow` へ `backdropScale` と `x` オフセットを反映する。`hologram` の投影台座は消さない。
- `snow-globe` にも 8 要素 `light` を追加し、`AvatarStage.tsx` の `keepScenery` で照明連携を接続する。

## 4. テーマ別の改善

### 4.1 散歩 (`walk`)
- **影貫通スペキュラ修正**: `sunLit()` を分離し、`roadFragment` の `shine` / `spark` および `fixtureFragment` のハイライトへシャドウ遮蔽を掛け、`wetMirror` も木陰で穏やかに減衰させる。
- **夜間スキップ＆PCF 改善**: `walk/shadows.ts` の `strength` に `(1 - light.night)` を掛け夜間は影パスをスキップ。法線オフセットを傾斜連動にし、距離に応じて PCF 半径を `1.15`〜`1.8` テクセルで調整する。
- **地形（Ring 0）のシャドウキャスト**: カメラから 75m 以内の Ring 0 地面メッシュを `FrontSide` 深度マテリアルで投影し、崖・切り通しの影を道路へ落とす。
- **樹木と水面のシャドウ受信**: `tree-shaders.ts` に `#ifdef WALK_SHADOW` を追加（`train` は無効）し、`waterFragment` 近景（`< 85m`）にもシャドウを適用する。
- **草と地面の拡散光整合**: `grassFragment` の直射光項を地形法線 `vGroundN` に寄せ、斜光・急斜面での浮きを抑える。

### 4.2 車窓 (`train`)
- **太陽散乱フォグの共通化**: `train/shaders.ts` の `common` へ `sunFogged()` を移し、`solidFragment`・`land-shaders.ts`・`tree-shaders.ts` で朝夕の散乱グロウを統一する。
- **駅キャノピー・トンネルの解析的遮蔽とローカル照明**: `uStationSpan` / `uTunnelSpan` を `shared` に追加し、駅屋根下での直射光遮蔽と周期ダウンライト、トンネル内での外光遮断と 12m 間隔壁灯の暖色減衰を描く。市街地の地面舗装にも街区 AO と夜間街灯ドット光を加える。

### 4.3 海中探索 (`submarine`)
- **サーチライトの原点統一**: `lightWater()` の表面照射を `spotBeam()` と同じ左右 2 灯（`lampL` / `lampR`）へ統一し、体積光とスポット円の位置・立体陰影を一致させる。
- **水中太陽光・コースティクスの傾き統一**: `uSunDir` を `shared` へ昇格し、スネル屈折近似 `subSun` を用いて直接光・コースティクス投影・マスクを傾ける。
- **軽量深海サーチライトシャドウ (`submarine/shadows.ts`)**: `512×256` の単一 `DepthTexture` を左右 `256×256` に分割し、`!air && optics.lamps > 0.08 && near` 時のみ不透明 `solid` 見どころメッシュを描画する。WebGL2 非対応・フレームバッファ不完全時は安全に無効化する。
- **`creviceAo` 修正・大型生物リム光**: `vLocal.y` 依存を法線下向き中心へ変更し、非クラゲの `lifeShaders` に浅中層での薄い背中リム光と濡れスペキュラを加える。

### 4.4 宇宙旅行 (`space`)
- **`landmark` 限定セルフシャドウ**: `512×512` `PCFSoftShadowMap`（`autoUpdate = false`）を有効化し、`landmark`（`Swarm` の透明 occluder 除く）のみ投影・受信する。
- **Planetshine 同期・トーン整合**: 主惑星 `worlds[0]` の大気色/代表色を `hemi.groundColor` と `rim.color` に混ぜ、`toneMappingExposure` を背景の惑星トーンに馴染ませる。

### 4.5 スノードーム (`snow-globe`)・光のリボン (`ribbons`)
- **スノードーム**: 台座の床影を揺れ回転の外側（床座標系）へ分離して接地感を改善。建物の面描画時に光源方位 `lightAngle` に対する回転角シェードを重ね、足元に薄い接地影を追加する。
- **光のリボン**: `ribbonFragment` に視点距離に応じた穏やかなコントラスト／輝度減衰を入れ、手前と奥の重なりを分離する。

## 5. 検証計画

1. `studioLighting.test.ts` およびアバター各テーマのユニットテストを追加・実行する。
2. `bun run verify -- --domain avatar`（oxlint, size-budget, vitest 全件）。
3. `bun run typecheck`。
4. Playwright E2E（`tests/browser/avatar-ribbons.spec.ts`, `tests/browser/avatar-submarine.spec.ts`, `tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'`）。
5. `docs/avatar.md` を最小限更新し、`bun run dev:apply` で開発環境へ反映する。
