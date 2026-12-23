# 背景テーマのシェーダー・レンダー基盤 改善設計 (2026-12-20)

> 2026-12-20時点の設計と記録。その後、海中探索は[作り直し](avatar-undersea-rebuild-2026-12-22.md)、宇宙旅行は[全面改修](avatar-space-overhaul-2026-12-22.md)、車窓と散歩の光・天候・建物は[部品化](avatar-scenery-parts-2026-12-22.md)、木は[刷新](avatar-tree-refinement-2026-12-22.md)で置き換わった。それぞれのファイル名は当時のもの。

全6種類のアニメーション背景テーマ（`train` / `walk` / `submarine` / `space` / `ribbons` / `snow-globe`）に対し、描画性能と既存の表示基準を維持したまま、光学的一貫性・接地感・材質表現を引き上げる。

## 1. 共通方針と制約

- **純白張り付きの防止**: 既存のブラウザ試験（`tests/browser/avatar-fixture.ts`）では `min(R,G,B) >= 245` を純白として `white < 0.002` を要求する。共通トーンカーブは中間調（`<= 0.58`）を保持しつつ、ハイライトを上限 `0.91`（約 `232/255`）未満へ滑らかに圧縮する。
- **reduced-motion の決定性**: 動きを減らす設定では連続フレームがバイト一致する必要がある。ディザリング（IGN）と PCF シャドウ回転角は空間座標（`gl_FragCoord.xy`）のみに依存させ、時間要素を混ぜない。
- **サイズ・バンドル制限**: 編集・新規ファイルは 800 行以下、関数は 300 行以下を保つ。`submarine/shaders.ts`（803 行）と `space/shaders.ts`（839 行）はモジュール分割する。
- **検証画像**: リポジトリには含めず、`verification-reports/images/avatar-shaders-2026-12-20/` に出力する。

## 2. 共通ポストプロセス基盤 (`web/src/domains/avatar/post.ts`)

`train` / `walk` / `submarine` が共有する軽量ポストプロセス `createBackdropPost(renderer)` を新設する。

1. **シーンレンダーターゲット (`sceneTarget`)**
   - 実ピクセル解像度（`width * pixelRatio`, `height * pixelRatio`）。
   - WebGL2 かつ `EXT_color_buffer_float` または `EXT_color_buffer_half_float` 利用可能時は `HalfFloatType`、それ以外は `UnsignedByteType`。WebGL2 では `samples: 4` の MSAA を使用し、非対応環境は `samples: 0`。
   - ターゲット生成に失敗した環境では `null` フレームバッファへ直接描画するフォールバックを持つ。
2. **2段 Dual Kawase 選択的ブルーム**
   - `bloomA`（1/4 解像度）、`bloomB`（1/8 解像度）、`bloomUp`（1/4 解像度）。
   - Prefilter + Downsample 1（`sceneTarget -> bloomA`）: 5タップ Kawase ダウンサンプルにソフトニー超過輝度抽出（幅 `0.12`）を適用。
   - Downsample 2（`bloomA -> bloomB`）: 5タップ Kawase ダウンサンプル。
   - Upsample（`bloomB -> bloomUp`）: 8タップ Dual Kawase テントアップサンプルを `bloomA` と 50/50 合成し、芯のある光と広いハローを両立。
   - `bloomStrength <= 0.004` の場合はブルームパスをスキップ。
3. **合成・トーンマッピング・ディザリング**
   - `base + bloom * uBloomStrength` に対し C¹ 連続のフィルム調ソフトショルダートーンカーブ（`knee = 0.58`, `ceiling = 0.91`）および高輝度域の緩やかな脱彩度（`0.72`〜`0.90`）を適用。
   - 空間 IGN（Interleaved Gradient Noise）による `±0.5/255` ディザリングで空・海・暗部のバンディングを抑える。
4. **組み込み先**
   - `train/weather.ts`（`train` と `walk` の両方が利用）: メインシーン＋3D降水までを `post.render()` 経由で描き、その後 `glassDrops` がトーンマップ＆ブルーム済みのデフォルトバッファを屈折サンプルする。
   - `submarine/scene.ts`: 水中・水上シーン全体を `post.render()` 経由で描く（水上 `bloomStrength = 0.14, threshold = 0.78`、水中 `bloomStrength = 0.22 + 0.26 * optics.lamps, threshold = 0.62`）。

## 3. テーマ別改善

### 3.1 散歩 (`walk`)
- **単一カスケード指向性シャドウマップ (`walk/shadows.ts`)**（解像度・範囲・抜き方・目地の凹凸は[2026-12-22の作り直し](avatar-lighting-shadow-refinement-2026-12-20.md#6-影のジャギ対策2026-12-22)で変更済み）:
  - 1024×1024 の `DepthTexture`（WebGL2 ガード付き）。歩行者前方 26m を中心とした 88m×88m の平行投影範囲をライト空間のテクセル格子にスナップして泳ぎを防止。
  - 共有の樹木モデル（`train/forest.ts` の `castMeshes`）を葉アトラスのアルファ抜きシェーダーで描き、近傍 65m 以内の道路設備（ガードレール・柱・標識）も投影する。
  - 夜間・厚い曇天（`strength < 0.02`）では深度パスを完全にスキップし負荷ゼロ。
  - `walk/shaders.ts` では空間回転角付き 4タップ Poisson PCF と傾斜バイアスで直射光項のみを減衰させ、フラスタム端で滑らかにフェードする。
- **雪道の轍の崩し (`walk/shaders.ts`)**: `fbm2` と細ノイズでタイヤ跡の縁を不規則に崩し、溶けかけのシャーベット遷移帯を暗化＋濡れ鏡面反射として表現する。
- **微分法線による微細凹凸**: 舗装ひび・目地・ブロック溝・岩肌・法面格子に `dFdx`/`dFdy` ベースの法線摂動を加え、距離（8m〜55m）で滑らかにフェードする。
- **太陽方向の散乱光・雨波紋の2層化**: 遠景フォグに太陽方向への前方散乱を加え、水面の雨波紋を2スケールずらしにする。

### 3.2 車窓 (`train`)
- **軽量 Interior Mapping (`train/shaders.ts`)**: カーテンウォールおよび通常窓・住宅窓・連窓に、接空間でのレイ・ボックス交差による室内奥行き（天井・床・側壁・奥壁・照明パネル）を追加。カーテン・ブラインドはガラス前面に留め、走行視差で奥の部屋がずれる。夜間点灯時は `1.28` 倍の自己発光でブルームを拾う。
- **壁面・サッシの微細法線摂動**: サッシ枠・目地・バルコニー仕切りで照明法線をわずかに傾け、斜光時の立体感を出す。
- **看板表現の改善 (`kind == 6.0`)**: 単純な 4×4 ランダムドットを枠付きプレート＋構造化ストロークに変更し、夜間は `1.22` 倍の柔らかい発光でブルームに乗せる。
- **山斜面の岩肌ブレンド・雨波紋の2層化 (`train/land-shaders.ts`)**: 急斜面で高さ座標と水平座標を用いた岩肌層＋微分法線をブレンドし、遠景の街明かりを `1.35` 倍に引き上げ、水面波紋を2スケールずらしにする。

### 3.3 海中探索 (`submarine`)
- **モジュール分割**: `water` GLSL ブロックおよび新ヘルパーを `submarine/water-glsl.ts` へ分離し、`submarine/shaders.ts` とともに 800 行以下に収める。
- **サーチライトの体積光積分 (`spotBeam`)**: 背景クワッドだけでなく `lightWater()` 側でも視線レイ上の 8 サンプル平滑積分（ジッターなし・近距離重点配置）を行い、海底や遺構の手前でもノイズなく光柱が空間を貫くようにする。
- **ボロノイ色収差コースティクス (`causticRgb`)**: 3方向サイン干渉を 2層回転セルラーリッジに置き換え、R/G/B の微小な位相ずれで有機的な水中光の網目を出す。
- **浮上時の波グリッター改善と溝AO**: 階段状の `step` グリッターを高周波マイクロ法線による GGX 風スペキュラに変更し、固体パーツに下向き・根元の簡易 AO を加える。
- **ハードクランプ撤廃**: `min(colour, vec3(0.86))` を外して発光体・反射が選択的ブルームに入るようにし、`post.ts` で上限 `0.91` 未満に収める。

### 3.4 宇宙旅行 (`space`)
- **モジュール分割**: `skinVertex` / `skinFragment` を `space/skin-shader.ts` へ分離し、`space/shaders.ts` から再エクスポートする。
- **雲のドメインワーピング＋雲頂陰影**: 雲座標を渦オフセットで歪め、太陽光方向の密度差で雲縁の明暗を付ける。
- **色分散スパイク＋空間 IGN ディザリング**: 恒星の 4 本回折スパイクに微小な色分散を加え、最終出力（空・ワープトンネル）を空間 IGN ディザリングにする。
- **宇宙船ライティングの星系同期 (`space/models.ts`)**: 恒星反対側にリムライト（`DirectionalLight`）を追加し、星系の霞色・恒星色から `HemisphereLight` とリムライト色を同期する。

### 3.5 光のリボン (`ribbons`)
- **シルク調フレネル＆異方性光沢 (`ribbons/shaders.ts`)**: `ribbonFragment` と `confettiFragment` を分離。リボンには縁のフレネル透過発光、軟らかなエッジフェザー、長手方向の異方性ハイライトを加える。紙吹雪は角丸ひし形／六角ボケ形状＋視点角度きらめき＋深度フェードにする。
- **2段ブルームカスケード (`ribbons/layer.ts`)**: 1/4 解像度と 1/8 解像度の 2 組のレンダーターゲットでぼかし、引き締まった芯と柔らかな広がりを加算合成する。

### 3.6 スノードーム (`snow-globe`)
- **ビネットのオフスクリーンキャッシュ (`snow-globe/hall.ts`, `scene.ts`)**: 毎フレーム生成していた `createRadialGradient` を初回生成のオフスクリーンキャンバス `vignette` に置換し、CPU 負荷を削減する。
- **ガラス光沢の視差連動**: 静的フレネル縁（`glass`）と曲面の反射光沢（`gleam`）を分け、回転角・角速度・揺れに応じて `gleam` をわずかに逆方向へずらす（`angle === 0, spin === 0, tilt === 0` の静止初期状態ではオフセット 0）。
- **湖面の継ぎ目緩和と微細な煌めき (`snow-globe/lake.ts`)**: `waterfront()` の水平スライスを重ね合わせ気味にして縞感を和らげ、ドーム内ズーム時に淡い光のゆらぎを追加する。

## 4. 検証計画

1. `bun run verify -- --domain avatar`（oxlint, size-budget, vitest 全件）。
2. `bun run typecheck` で `web/src/domains/avatar/` に新規エラーがないことを確認。
3. Playwright E2E（`tests/browser/avatar-ribbons.spec.ts`、`tests/browser/avatar-submarine.spec.ts`）。
4. 全6テーマのヘッドレス描画スクリーンショットを `verification-reports/images/avatar-shaders-2026-12-20/` に撮影し、目視確認。
5. `bun run dev:apply` で開発環境へ反映。
