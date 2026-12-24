# 背景テーマとアバター本体のライティング・シャドウ改善設計 (2026-12-20)

> 2026-12-20時点の設計と記録。その後、海中探索は[作り直し](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/spec/avatar-undersea-rebuild-2026-12-22.md)、宇宙旅行は[全面改修](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/spec/avatar-space-overhaul-2026-12-22.md)、車窓と散歩の光・天候・建物は[部品化](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/spec/avatar-scenery-parts-2026-12-22.md)、木は[刷新](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/spec/avatar-tree-refinement-2026-12-22.md)で置き換わった。海中探索は、ここで廃止した影を、日の影と灯りの影（`submarine/optics/`）として改めて描いている。ファイル名は当時のもの。

チャット欄のインタラクティブ背景（全6テーマ：`train` / `walk` / `submarine` / `space` / `ribbons` / `snow-globe`）と共通ポストプロセス、および 3D アバター本体のライティング・接地影の連携を、GPU 負荷を抑えたまま改善する。

## 1. 方針と軽量性予算

- **追加レンダーパスの最小化**:
  - **散歩 (`walk`)**: 単一 `1536×1536` シャドウマップ（当初 `512×512`、6章で変更。`half: 36`、樹木と近傍道路付帯物のみ）。Ring 0 地形のシャドウキャスト・葉ピクセルの `WALK_SHADOW` 参照・近景水面のシャドウ参照は廃止し、軽量化する。夜間・濃曇天時は完全スキップする。
  - **車窓 (`train`)**: 単一 `2048×2048` シャドウマップ（当初 `768×768`、6章で変更）。夜間・濃曇天時は完全スキップする。
  - **海中探索 (`submarine`)**: 追加シャドウパス（`submarine/shadows.ts` の分割深度 FBO）を廃止し、ゼロコストの光学・原点統一改善のみ維持する。
  - **宇宙旅行 (`space`)**: `PCFSoftShadowMap` の毎フレーム更新を廃止し、ゼロコストの Planetshine 色同期と露出整合のみ維持する。
  - **光のリボン (`ribbons`)・スノードーム (`snow-globe`)・共通ポスト (`post.ts`)・アバター本体 (`studioLighting.ts`)**: 追加レンダーパスゼロ。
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
- `preset === "avatar"` のみ `uShadowTint`（既定 `(0.40, 0.33, 0.325)`）を背景色・`glow` 色へ最大 38% 寄せ、`key.color`・`main` パネル色・`ambient.color` も `glow` へ緩やかに寄せて、夕方・夜・深海で人物が背景から浮かないようにする。
- `darkness` に応じて `main` パネルと `key.intensity` を最大 22% 減衰させ、リム系ライトは輪郭を維持する。
- `dirX` に応じて `key` の X 方向を基準位置から `±0.9 * baseRadius` の範囲で緩やかにシフト（`dirX === 0` 時は初期値と完全一致）。`dirX`/`dirY` の更新しきい値を `0.04` にして不要なシャドウ再描画を抑える。
- `getBackdropShadow()` で `{ strength, shiftX, tint }` を返し、`GlbAvatarBackground.tsx` が `footShadow` へ `backdropScale` と `x` オフセットを反映する。`hologram` の投影台座は消さない。
- `snow-globe`・`walk`・`train` にも 8 要素 `light` を接続し、`walk`/`train` の昼の反映率を `dayShare = 0.36` / `nightShare = 0.14` とする。

## 4. テーマ別の改善

### 4.1 散歩 (`walk`) と共通空モデル (`train/sky.ts`)
- **日向・日陰のコントラスト修正（追加負荷ゼロ）**:
  - `walk/shadows.ts` と `train/shadows.ts` の `strength` から `light.sunStrength` の二重乗算を外し、`max(0, 1 - light.cloud * 0.82) * (1 - light.night) * smoothstep(0.03, 0.11, light.sun[1])` で算出する（晴天の夕方・低太陽角でもしっかり影が落ちる）。
  - `train/sky.ts` の日中・朝夕キーを暖色の強い直射光（`strength: 1.08〜1.32`）と冷たく落ち着いた空アンビエントに再バランスし、曇天時は `greyed(..., 1, 1.38)` / `1.25` で拡散光を持ち上げて暗く沈むのを防ぐ。
  - `litWith()` で直射光を `92%` 遮蔽しつつ影側の環境光にも青みのある遮蔽色 `vec3(0.70, 0.75, 0.84)` を掛ける。
- **上り坂の黒帯不具合修正**: `roadFragment` / `fixtureFragment` の裏面反転を `dot(n, view) < 0.0` から `!gl_FrontFacing` に変更し、上り坂が視点より高くなった際の誤反転を防ぐ。
- **軽量シャドウ構成**: 単一シャドウマップ（`half: 36`、樹木と近傍道路付帯物のみ）。Ring 0 地形キャスト・葉ピクセルの `WALK_SHADOW` 参照・水面のシャドウ参照を廃止する。解像度と抜き方は6章。
- **影貫通スペキュラ修正・草と地面の拡散光整合**: `roadFragment` の `shine` / `spark`、`fixtureFragment` のハイライト、`wetMirror` に遮蔽係数を掛け、`grassFragment` の直射光項を地形法線 `vGroundN` に寄せる。

### 4.2 車窓 (`train`)
- **太陽散乱フォグの共通化**: `train/shaders.ts` の `common` へ `sunFogged()` を移し、`solidFragment`・`land-shaders.ts`・`tree-shaders.ts` で朝夕の散乱グロウを統一する。
- **軽量シャドウ＆明暗分離**: 単一シャドウマップ（解像度と抜き方は6章）で直射光を `90%` 遮蔽し、影側の環境光に `vec3(0.74, 0.78, 0.86)` の青みのある遮蔽を掛ける。
- **駅キャノピー・トンネルの解析的遮蔽とローカル照明**: `uStationSpan` / `uTunnelSpan` を `shared` に追加し、駅屋根下での直射光遮蔽と周期ダウンライト、トンネル内での外光遮断と 12m 間隔壁灯の暖色減衰を描く。市街地の地面舗装にも街区 AO と夜間街灯ドット光を加える。

### 4.3 海中探索 (`submarine`)
- **サーチライトの原点統一**: `lightWater()` の表面照射を `spotBeam()` と同じ左右 2 灯（`lampL` / `lampR`）へ統一し、体積光とスポット円の位置・立体陰影を一致させる。
- **水中太陽光・コースティクスの傾き統一**: `uSunDir` を `shared` へ昇格し、スネル屈折近似 `subSun` を用いて直接光・コースティクス投影・マスクを傾ける。
- **`creviceAo` 修正・大型生物リム光**: `vLocal.y` 依存を法線下向き中心へ変更し、非クラゲの `lifeShaders` に浅中層での薄い背中リム光と濡れスペキュラを加える。追加の分割深度 FBO（`submarine/shadows.ts`）は負荷対効果のため廃止する。

### 4.4 宇宙旅行 (`space`)
- **Planetshine 同期・トーン整合**: 主惑星 `worlds[0]` の大気色/代表色を `hemi.groundColor` と `rim.color` に混ぜ、`toneMappingExposure` を背景の惑星トーンに馴染ませる。毎フレーム更新の `PCFSoftShadowMap` は負荷対効果のため廃止する。

### 4.5 スノードーム (`snow-globe`)・光のリボン (`ribbons`)
- **スノードーム**: 台座の床影を揺れ回転の外側（床座標系）へ分離して接地感を改善。建物の面描画時に光源方位 `lightAngle` に対する回転角シェードを重ね、足元に薄い接地影を追加する。
- **光のリボン**: `ribbonFragment` に視点距離に応じた穏やかなコントラスト／輝度減衰を入れ、手前と奥の重なりを分離する。

## 5. 検証計画

1. `studioLighting.test.ts` およびアバター各テーマのユニットテストを追加・実行する。
2. `bun run verify -- --domain avatar`（oxlint, size-budget, vitest 全件）。
3. `bun run typecheck`。
4. Playwright E2E（`tests/browser/avatar-ribbons.spec.ts`, `tests/browser/avatar-submarine.spec.ts`, `tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'`）。
5. `docs/avatar.md` を最小限更新し、`bun run dev:apply` で開発環境へ反映する。

## 6. 影のジャギ対策（2026-12-22）

利用者の指摘：「全体的な影の描写はされているのですが、ジャギが多くてチープな感じです」。散歩と車窓の影を、共通部品 `web/src/domains/avatar/sun-shadows.ts` にまとめて作り直した。影を落とす物・範囲・濃さ・夜と濃曇天の省略は変えていない。

| 見た目 | 原因 | 直したこと |
| --- | --- | --- |
| 影の縁が市松状にざらつく | 4点（草は2点）の硬い判定を、画素ごとに角度を変えて抜いていた | 太陽の円盤を16点（草は6点）で平均する。1点ごとに GPU の補間付き比較（`sampler2DShadow`）を使う。画素ごとの乱数はない |
| 影の形が丸い塊になり、枝や葉に見えない | 1マスが散歩14 cm、車窓20 cm | 散歩 1536（4.7 cm）、車窓 2048（7.6 cm） |
| 遠くの路面で影が途切れる | 1画素が影の地図の何十マスにもまたがる | 画素が覆う範囲を楕円で求め、その範囲まで平均を広げる |
| 進むと縁がちらつく | マス目に合わせる処理が、注視点を注視点から測っていて常に0だった | 土地の上の64 mごとの点から測る。原点から測ると、太陽の動きで遠方ほどマス目が流れる（48 km先で毎秒約107マス） |
| ひさしの影が壁から離れる | 自己影を避ける浮かせ量が大きい | 面の傾きから奥行きの変化を補い、浮かせ量を車窓6 cm・散歩3 cmにした |
| 歩道の目地・側溝の継ぎ目が黒い階段になる | 凹凸の傾きを `dFdx` で求め、2×2画素が同じ値になる。溝の深さも約4 cm相当だった | 目地の式から傾きを直接、画素の広さで平均して求める。深さは4〜6 mm。ひび割れは色だけで描く |

### 確認

| 項目 | 結果 |
| --- | --- |
| 固定試験 `web/src/domains/avatar/test/sun-shadows.test.ts` | 進んでも、座標の基準を移しても、マス目が地面に対して動かない。太陽の動きで流れない。夜は描かない |
| 描画時間（1920×1080、この Mac の Metal、中央値の6回の最小） | 散歩の夏の森 17.3→18.0 ms、車窓の秋の山 14.5→14.2 ms（旧相当＝以前の解像度と点数） |
| 目視（消音 Chromium） | 散歩：秋の丘、夏の森の午前と夕方、冬の森、春の平地。車窓：郊外、市街、秋の山 |
