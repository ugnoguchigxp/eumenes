# 会話背景「車窓」の総合クオリティ改善（設計）

> 実装済み。2026-12-22の[部品化](avatar-scenery-parts-2026-12-22.md)で、`train/shaders.ts` は `climate/glsl.ts`、`train/sky.ts` は `climate/atmosphere.ts`、`solid-shaders.ts` の建物の分は `buildings/glsl.ts` へ移った。下のファイル名は移す前のもの。

2026-12-20　利用者の依頼（「車窓のクオリティがイマイチなので改善点が無いか評価してください」→評価報告後「はい。全部やりきっていいです。所詮は背景なので重くなりすぎない程度に改善してください」）を受けて、車窓テーマ（`web/src/domains/avatar/train/`）の不具合修正・建物/駅/自然景観の質感刷新・軽量シャドウ・色彩/空の調整・車窓アンカー追加を行う。

## 1. 方針と制約

- **背景としての軽量さ**: 単一カスケード `1024×1024` 指向性シャドウマップは晴天の昼〜夕のみ更新し、夜間・曇天は深度パスを完全スキップ（負荷 0）。駅透過ガラスは駅区間のみ 1 draw call 増。外部画像素材は追加せず 0 MB を維持。
- **サイズ・バンドル制限**: 編集・新規ファイルはすべて 800 行以下、関数は 300 行以下。車窓コード全体（three.js 除外・Bun minify）300 KB 以内を維持。
- **共用互換**: `train/shaders.ts` の `common` と `skyAlong` は `walk` / `submarine` が参照するため、`common` には新しい uniform を追加しない（車窓専用のシャドウ uniform は `solid-shaders.ts`・`land-shaders.ts` 側にのみ宣言）。`sky.ts` の `daylight` 彩度・輝度上限（`max - min < 0.48`, `max <= 0.97`）を維持。
- **reduced-motion の決定性**: PCF シャドウ回転角やディザは空間座標（`gl_FragCoord.xy`）のみに依存させ、時間要素を入れない。
- **既存契約の維持**: `train.test.ts`（駅ガラス/看板/照明、トンネル壁/灯、鉄橋トラス、見通し偏り）・`train-landscape.test.ts`（5景観均等率、水中/水田契約、地形継ぎ目、帯解放）・`tests/browser/avatar-ribbons.spec.ts`（昼輝度/白飛び/夜輝度/静止一致）を維持。
- **検証画像**: git 管理外の `verification-reports/images/avatar-train-quality-2026-12-20/` に出力する。

## 2. 修正・改善内容

### 2.1 モジュール分割と基盤

| ファイル | 役割 |
| --- | --- |
| `train/solid-shaders.ts`（新規） | `shaders.ts` から `solidVertex`・`solidFragment` を分離し、シャドウ受信・屋根/外壁/看板/室内マッピング/透過ガラス/岩塊シェーダーを実装。`shaders.ts` から再エクスポートし既存 import を維持 |
| `train/shadows.ts`（新規） | `walk/shadows.ts` と同方式の単一カスケード `1024×1024` 指向性シャドウマップ（WebGL2 ガード・テクセルスナップ・夜間/曇天スキップ）。近景チャンク（160 m 以内の不透明 `box`/`prism`/`cylinder`）と可視近景木を投影 |
| `train/parts.ts` | `Wall` ビットに `clear: 32`（駅風除け等の透過ガラス）と `station: 64`（駅ホーム天井・構造物の擬似バウンス照明）を追加 |
| `train/forest.ts` | 戻り値に `meshes: kit.meshes` を公開し、`shadows.ts` が近景木を投影できるようにする |

### 2.2 明確な不具合の修正

1. **雑居ビルの袖看板の正面が無地の棒**: `solid-shaders.ts` で看板文字描画の幅閾値を `step(0.65, wide)` → `step(0.32, wide)` に下げ、幅 `0.45 m` の正面にも文字と枠が出るようにする。
2. **駅ホーム背面のガラス風除けが不透明**: `station.ts` の風除けガラス・階段頭ガラスに `Wall.clear` を付与し、`scene.ts` で該当インスタンスのみ半透明パス（`CLEAR_GLASS`, `transparent: true, depthWrite: false`）へ分離して背後の街が透けるようにする（`chunk.box` の `Kind.glass` 契約は維持）。
3. **フェンスの遠距離砂嵐ノイズ**: `kind == 7.0` の `gl_FragCoord` ランダム破棄を廃止し、遠距離では上部レールと一定間隔の支柱のみ滑らかに残す。
4. **山の岩肌露出過多・格子縞**: `land-shaders.ts` の `steepMask` 閾値を `0.28..0.58` → `0.54..0.78` に引き上げてハゲ山を解消し、急斜面の微分法線を穏やかにする。
5. **景観遷移の破綻**: `route.ts` の `city`↔`mountains`/`fields` 境界で `town` を早めに減衰・`relief` を遅らせて立ち上げ、`layout.ts` で `redevelop`（超高層タワー）は平坦な純都心部（`relief < 0.22` かつセル両端 `urbanity >= 0.55`）のみに制限する。

### 2.3 建物・屋根・看板・室内マッピング・駅

- **外壁マテリアル分化**: 粗い `1.8m × 1.5m` パネル色むらを廃し、建物種・年代・`seed` で小口タイル・打ちっぱなしコンクリート／PCパネル・住宅サイディング／モルタル・金属パネルを描き分ける。接地暗化 `foot` を `vWorld.y` から `vLocal.y` 基準へ修正。
- **切妻屋根シェーダー（`#ifdef PRISM`）**: `buildings.ts`・`farm.ts` の `prism` に `seedOf(random)` を渡し、和瓦（縦波＋横段差＋法線摂動）・スレート葺き・金属折板・棟瓦・軒先影を描き分ける。
- **Interior Mapping 多様化とサッシ強化**: 室内の照明・壁・家具シルエットを 4 系統に分岐させ、引き違いサッシの中央縦枠と昼間のガラス反射バランスを改善。
- **看板刷新（`kind == 6.0`）**: 縦長袖看板は階ごとのテナント帯に分割し、8 種の構造化グリフで表現。夜間発光を抑えて白飛びを防止。
- **駅ホーム刷新（`station.ts`）**: 屋根板・柱・ホーム床に `Wall.station` を付け、天井の蛍光灯周期に合わせた擬似バウンス照明で真っ黒な天井帯を解消。5 m おきの横梁・自販機の商品棚ライン/取り出し口・駅名標の路線カラー帯を追加。

### 2.4 自然景観・海・岩・田園・車窓アンカー

- **海（`land-shaders.ts`）**: `fresnel + 0.3` を外して物理的フレネルに戻し、浅瀬〜沖の水深色を活かす。低周波正弦波の平行縞を抑え、2 層の高周波リップルノイズ法線＋GGX 風グリッター＋ノイズ白波にする。
- **海岸の岩（`scene.ts`, `coast.ts`, `solid-shaders.ts`）**: `blob` を決定論的ノイズ変位による角張った岩塊ジオメトリへ変更し、`#ifdef ROCK` で岩肌色むら・法線摂動・水面際の濡れ暗化と白波縁を描く。`coast.ts` では大小 2〜4 個の岩塊クラスタで配置。
- **地形・山林密度（`terrain.ts`, `trees.ts`, `land-shaders.ts`）**: `far` リングを `65×55` に細密化。中景樹木の間隔を詰め（`9→8, 13→11, 19→16`）、遠景の森林ベースに丸みある樹冠クラスタと季節混交色を追加。
- **田園・都市地面（`land-shaders.ts`）**: 都市/郊外地面にアスファルト粒状感と道路区画感を足し、田園は区画ごとに作物種と畝向きを変化させる。
- **車窓の手前アンカー（`city.ts`, `layout.ts`）**: 駅・鉄橋・トンネル以外の線路脇（`z = -3.7`, `y = DECK`）に低い高架防音壁と上部手すりを配置。50 m ごとの架線柱に腕金・碍子・2 本の架線（トロリー線・吊架線）を追加。最前列の通り幅を `16〜25 m` に広げて圧迫感を緩和。

### 2.5 ライティング・色彩・空

- **`sky.ts`**: 昼〜夕の日向（暖色寄り）と日陰（青み寄り）の明暗・色温度差を改善（既存テストの彩度・輝度上限内）。
- **`shaders.ts`**: `fogged()` の脱彩度開始距離を `40 m` → `120 m` へ後退。`skyAlong()` の雲に太陽方向の 3 タップ自己遮蔽と薄い巻雲を追加し、太陽前方散乱グローを強化。遠景稜線 3 列を `smoothstep` でアンチエイリアス。

## 3. 検証計画

1. `bun run verify -- --domain avatar --domain settings`（`oxlint`, `size-budget`, `vitest`）
2. `bun run typecheck`（`web/src/domains/avatar/` エラー 0 件）
3. `bun build web/src/domains/avatar/train/index.ts --external three --minify`（300 KB 以内）
4. `npx playwright test tests/browser/avatar-ribbons.spec.ts`
5. 消音 Chromium で `verification-reports/images/avatar-train-quality-2026-12-20/` に代表場面（都心昼・都心雨夜・住宅地昼・山秋・海昼・田園昼・駅昼・駅夜・散歩回帰）を撮影し目視確認
6. `bun run dev:apply` で開発環境へ反映

## 4. 検証結果

2026-12-20 実装・検証済み（実機器での見え方・負荷は未確認）。

### 4.1 実装・目視確認で見つけて直した点

- **循環 import による GLSL コンパイルエラー**: `shaders.ts` と `solid-shaders.ts` の相互 import で `common` が `undefined` になっていたため、`scene.ts` から `solid-shaders.ts` を直接 import し、`shaders.ts` の再エクスポートを削除した。
- **関数サイズ制限**: `scene.ts#createTrainScene` が 359 行になったため、`createSharedUniforms()` と `createChunkStore()` をモジュール関数へ抽出した。
- **入道雲の垂直シーム**: `shaders.ts` の `noise(vec2)`、`land-shaders.ts` の `noise2(vec2)` / `wNoise(vec2)`、`solid-shaders.ts` の `solidNoise(vec2)` を `p - i` に変更し、`skyAlong()` の `column` 座標に正オフセット `+ 50.0` を加えて垂直切れ目を解消した。
- **山の麓（林床）の 10 m 市松タイル**: `land-shaders.ts` の `woods(p)` 内の離散ハッシュ `hash(vec3(floor(p / 10.0), 17.0))` を補間ノイズ `0.65 * noise2(p / 24.0 + 7.3) + 0.35 * noise2(p / 9.0 + 19.1)` に置き換えた。
- **架線柱の太さ**: 50 m おきの架線柱を `0.35 m` / `z = -4.2` から `0.24 m` / `z = -4.6` にスリム化し、腕金・碍子も位置を合わせた。

### 4.2 自動検証・計測

| 項目 | 結果 |
| --- | --- |
| `oxlint --deny-warnings web/src/domains/avatar/train/` | 29 ファイル、0 warnings / 0 errors |
| `bun scripts/size-budget.ts` | `web/src/domains/avatar/train/` の違反 0 件（最大 `buildings.ts` 776 行、`scene.ts` 487 行、`solid-shaders.ts` 554 行。既存の無関係な `space/*`・`studioLighting.ts` の 3 件のみ通知） |
| `bun run typecheck` | `web/src/domains/avatar/` エラー 0 件（既存の無関係な `api/application/kakudo/mcp-client.ts`・`web/src/workspace/useImageSend.ts` の 3 件のみ） |
| `vitest`（`web/src/domains/avatar/test/` + `AvatarStage.themes.test.tsx`） | 16 ファイル / 203 テスト全件通過 |
| ブラウザ E2E（`npx playwright test tests/browser/avatar-ribbons.spec.ts`） | 5/5 全件通過（車窓の昼輝度・白飛び `< 0.002`・夜輝度・パネル切替・`reduced-motion` 一致を含む） |
| 車窓コード容量（`train/index.ts`、three.js 除外、Bun minify） | 171,465 bytes（約 167.4 KB、目標 300 KB 以内、外部画像 0 MB） |

### 4.3 実描画の確認（消音 Chromium、リポジトリ外 `verification-reports/images/avatar-train-quality-2026-12-20/`）

コンソール・シェーダーエラー 0 件で全 9 場面を撮影・目視確認した。

- **都心昼・繁華街昼**: 建築コンクリート・小口タイルの外壁が自然になり、袖看板の狭い正面にも枠・テナント帯・文字画が出る。屋上フェンスの白い砂嵐ゴミは解消。
- **都心雨夜**: 室内マッピングの 4 系統（蛍光灯列・書棚・間接光・パーティション）と引き違いサッシで単調さが減り、3D 雨筋と背景屈折の窓水滴が馴染む。看板の夜間白飛びなし。
- **住宅地昼**: スレート葺き・和瓦の切妻屋根と細横縞サイディング、引き違いサッシ、清潔な屋上手すり、遠景の稜線が確認できた。
- **山秋**: 急斜面以外の岩肌露出が消え、深い常緑杉と紅葉広葉樹が混交する日本の山並みと、補間された林床への木々の落ち影を確認。
- **海昼**: 物理フレネルの青緑〜藍の水深色、平行縞のないさざ波、二重の白波、濡れ縁と白波の付いた角張った岩塊クラスタを確認。入道雲の垂直シームなし。
- **田園昼**: 水田・畑・休耕土と区画ごとの畝の向きが分かれ、スレート屋根の民家と庭木が地面へ影を落とす。
- **駅昼・駅夜**: ホーム背面の風除けガラスが透明になり背後の街と点灯した窓が透けて見える。天井裏の擬似バウンス照明と H 鋼の梁で真っ黒な天井帯が解消された。

注記: 既存作業ツリーに含まれていた `scene.ts` / `solid-shaders.ts` の `uStationSpan`・`uTunnelSpan`・`uDistanceMod`（トンネル・駅の解析的遮蔽と実用光）はそのまま保持している。

## 5. 景色の手動選択（追加依頼）

利用者の追加依頼（「車窓の右にあるメニューで都市部なのか、住宅地なのか海なのかなどを選べる様にして」）を受けて、右脇メニュー（`TrainControls`）に4段目「景色」を追加した。

- **選択肢**: `おまかせ`（`auto`、既定）／`都市部`（`city`）／`住宅地`（`suburb`）／`山`（`mountains`）／`田園`（`fields`）／`海`（`sea`）
- **保存先**: SQLite `general.trainLandscape`（`api/domains/settings/contracts/avatar-themes.ts`, `index.ts`）。「自動に戻す」で `auto` に戻る。
- **切替動作**: 散歩テーマの `walkLand` と同じく、`drawn` 後に景色を変えたときだけ 0.5 秒でフェードアウト → 新路線へ再起動（全チャンク・全地形タイル一括生成）→ 0.5 秒でフェードイン。`reduced-motion` では即座に切替。時刻・季節・天候のみの変更では路線を再起動しない。
- **型分離**: `SceneryChoice`（時刻・季節・天候）を `train/environment.ts` から分離し、`walk/environment.ts` と `train/sky.ts` に景色設定が混入しないようにした。
- **ボタン表示**: 4アイコンが 2×2 のグリッドに並ぶよう `.scenery-controls-mark:nth-child(odd):last-child` に調整。ボタン `aria-label` は「車窓の時刻・季節・天候・景色」。

### 5.1 「山」選択時のブラウザーハング・クラッシュ修正

- **原因**: `route.ts` の `extend()` で `hills > 0.5 && roll < 0.8` 以外の場合に `town <= 0.4` かつ `roll >= 0.8`（`< 0.18` が常に偽）となり、山路線で `station` が 1 件も生成されなかった。走行更新 `createRide.step()` が終了条件なしの `route.nextStop(x)` を呼び続けたため、イベントを無限生成してタブがクラッシュしていた。
- **修正**:
  1. `extend()` の `hills > 0.5` 分岐でも `roll >= 0.8 && roll < 0.88` で山間駅を生成するよう修正。
  2. `nextStop(x)` に前方 60 km の探索上限を設け、未発見時は `Infinity` を返すようにした。
  3. `createRide.step()` は前方 600 m（制動距離 約 220 m に十分な余裕）だけを `route.between()` で調べ、範囲外に駅がなければ巡航を維持するようにした。
- **回帰試験**: `train-landscape.test.ts` に全 6 景色での 120 秒走行試験、`tests/browser/avatar-ribbons.spec.ts` に「山」選択後の走行・切替確認を追加。

## 6. 都市部の建物高さ・地区比率バランス調整

利用者の指摘（「車窓の都市部ですが、流石に高層ビル多すぎですね。5階程度のビルもそれなりにあるべきと思います。」）を受けて、中低層（3〜7 階前後）を街の主役にし、高層ビルはアクセントとして配されるよう比率と階数を調整した。

- **`layout.ts`**:
  - `eras.office` を `[0.2, 0.35]` → `[0.32, 0.43]` に変更し、ガラス高層化しやすい `new` 時代の比率を 45% → 25% に抑制。
  - `districtOf()`（`u >= 0.6`）の駅周辺を `shopping` 65% / `office` 35%、非駅エリアを `office` 28% / `dense` 32% / `shopping` 32% / `redevelop`（または `dense`）8% に変更。
- **`city.ts`**:
  - `floorsFor()` の最前列（`band === 0`）低減を下限 3 階の `0.6` 倍に調整。
  - `floorsBy()` で `office` に 62%（後方ほど減少）の確率で 4〜9 階の中低層ビル帯を導入し、`shopping` を 3〜7 階、`dense` を 4〜9 階＋後方加算、`suburb` を 3〜6 階に調整。
- **`buildings.ts`**:
  - `redevelopment()` のタワー階数を `28〜53 階` → `20〜39 階` に抑制。
  - `chooser()` の `office`（`new` 時代）の `tower` 選択率を 45% → 28%（かつ 8 階以上）に下げ、`concrete` 比率と階数上限（8〜9 階）を調整。`dense` の `flats` 下限を 6 階 → 4 階に変更。
- **検証**:
  - `oxlint --deny-warnings` 0 warnings / 0 errors。
  - `vitest`（`train.test.ts`, `train-landscape.test.ts`）19/19 合格（視線通過率・丸タワー・航空障害灯の既存閾値を維持）。
  - `tests/browser/avatar-ribbons.spec.ts` 5/5 合格（昼夜輝度・白飛び上限・reduced-motion 再現性を確認）。
  - 都市部スクリーンショット（`train-city-midrise-{office,dense,shopping,redevelop}.png`, `train-city-fixed-{1,2,3}.png`）を `verification-reports/images/avatar-train-quality-2026-12-20/` に出力し、3〜6 階建てのビル群の合間に高層タワーがアクセントとして混ざる構図を目視確認（コンソール/ページエラー 0 件）。

## 7. 駅のクオリティ・サイン刷新

利用者の指摘（「あと駅のクオリティを上げてほしいです。停止することも相まってしょぼいのが丸わかりです。特に駅名のサインとかがやっつけすぎ」）を受けて、停止時の正面向きの視界を基準に、駅名標・案内板・電光掲示板・時計・自販機・ポスター・天井・床・什器を刷新した。

- **共有サイネージアトラス（`web/src/domains/avatar/train/station-signs.ts`）**:
  - `1024 × 1024` の `CanvasTexture` を `createTrainScene` で 1 回だけ生成し、専用シェーダー `stationSignVertex` / `stationSignFragment` で描画（`Kind.sign` かつ `Wall.station` の箱だけ専用バッチに分離し、既存 `common` uniform や `walk` / `submarine` には非影響）。
  - 純白を使わないオフホワイト（`#e5e7e3`）で、夜間内照時も白飛び上限（`<= 0.92`）内に収める設計。
  - 収録タイル:
    1. **駅名標 4 種**（`EN 04 桜橋` / `EN 09 霞ヶ岡` / `EN 14 潮見ヶ浜` / `EN 19 清流台`、ひらがな・駅ナンバリング・ラインカラー帯・矢印・前後駅・ローマ字）。景色に応じて海は `潮見ヶ浜`、山・田園は `清流台`、都市・住宅は `桜橋` / `霞ヶ岡` を決定論的に選択。
    2. **柱用の縦書き駅名標 4 種**（上端ラインカラー帯＋駅ナンバリング＋縦書きひらがな＋漢字・ローマ字）。
    3. **LED 発車標**（`1番線 中央・海浜方面`、`快速 14:25 桜橋・新神谷 10両`、`各停 14:32 潮見ヶ浜 8両`、ドット格子質感、夜間自発光）。
    4. **吊り下げ案内サイン**（`↑ 改札・北口` 階段アイコン付き＋`1番線 Track 1 桜橋・潮見ヶ浜 方面`）。
    5. **駅時計文字盤**（12/3/6/9 数字・60 分目盛り＋シェーダーで `uClock` に連動する時針・分針・赤秒針を解析描画）。
    6. **自動販売機フロントパネル**（3 段の飲料缶/ペットボトル陳列、冷温帯、斜めガラス反射、IC リーダー、`130` 表示、取り出し口）。
    7. **額装ポスター 4 種**（`秋の小さな旅へ` / `光と建築展` / `ひと息、深呼吸。` / `海へ、電車で。`）。
- **駅素材シェーダー強化（`web/src/domains/avatar/train/solid-shaders.ts`）**:
  - `Kind.plain` + `Wall.station` のホーム床に `0.6 m` 角テラゾー舗装タイル目地・微細ノイズ、黄色い点字ブロックに `0.3 m` タイルのドット/誘導バー凹凸表現を追加。
  - 屋根裏面（`n.y < -0.5`）にリブ付き折板・パネル目地を追加。
  - 背面風除けガラス（`CLEAR_GLASS`）に半透明の安全すりガラス帯を追加。
- **駅構造と停止構図の再設計（`web/src/domains/avatar/train/station.ts`, `city.ts`, `scene.ts`）**:
  - 停止位置（`event.start + 90`）の窓枠に収まる `bay = 8`（`85..95 m`）をヒーロー構図とし、吊り下げ駅名標（`88.2`）・LED 発車標（`91.6`）・駅時計（`93.25`）・4 脚木製スラットベンチ（`88.1`）・自販機＋2 分別ゴミ箱（`92.3` / `93.4`）・額装ポスターを配置。
  - ホーム中ほど（`z = -5.6`）に停車中の窓から見える誘導用点字ブロックを追加。
  - 屋根下に縦方向パーリン梁 2 本と筐体付き蛍光灯器具、背面低壁に巾木と笠木、風除けにステンレス水平バー、柱にベース・キャピタル・縦型駅名標／非常停止箱を追加。
  - 目視確認で見つかった階段吹き抜け内の柱貫通（`bay = 6, 7`）を除外し、階段屋根外の `worldX - 9.6` に案内サインを配置。
- **検証（ヘッドレス Chromium / fixture）**:
  - `oxlint --deny-warnings`（変更 5 ファイル）0 warnings / 0 errors。
  - サイズ確認: 全ファイル 800 行以下（`station.ts` 567 / `station-signs.ts` 691 / `scene.ts` 552 / `solid-shaders.ts` 587 / `city.ts` 397）、`train/index.ts` minify バンドル 191,476 bytes（上限 300 KB 以内）、`size-budget.ts` 新規違反なし。
  - `vitest`（`train.test.ts`, `train-landscape.test.ts`）19/19 合格。
  - `tests/browser/avatar-ribbons.spec.ts` 5/5 合格（2.1 分、昼夜輝度・白飛び上限・reduced-motion 再現性を確認）。
  - 駅スクリーンショット（`train-station-{day,night,approach,standing,sea,wayfinding,standing-board}-v2.png`）を `verification-reports/images/avatar-train-quality-2026-12-20/` に出力し、全アトラス種別・昼夜見え方・階段内柱解消・コンソール/ページエラー 0 件を目視確認。
  - 実機器での最終表示・性能確認は未実施。

### 7.1 駅サインの抽象化（非可読記号化）

> 2026-12-24 に置き換えた。利用者の「微妙に漢字に似ているので、もっとドットの集合体で判別不能な物に」「盲目の人が触って認識できるドットみたいなやつ」「ランダムでだせば良い」により、下の漢字風・かな風マーク、3×3 の発光パターン、建物の看板の画は、すべて点字のような点の並び（`packages/backdrops/src/parts/marks.ts`）になった。

利用者の指示（「実在の駅名を使うほどのディテールを付けてはいけません。抽象化してください」「文字はなぞの記号だけでいいです」）を受けて、`web/src/domains/avatar/train/station-signs.ts` 内の全テキスト描画（`fillText`）を撤廃し、可読な駅名・ローマ字・英語・キャッチコピー・固定時刻・価格・数字をすべて非可読のベクター記号と図形へ置き換えた。

- **駅名標・柱縦標（4 配色）**: 幾何学エンブレム付きの駅記号枠、角丸ベクター線で構成した抽象漢字風マーク（10 種）、滑らかな曲線による抽象かな風マーク（6 種）、ふりがな／ローマ字を模した角丸カプセルバー、幾何学三角形の矢印へ変更（駅構造・配色・サイズ・シェーダーは維持）。
- **LED 発車標**: 3×3 ドットマトリクスの発光パターンとコロン記号による抽象的な種別・時刻・行先表示（固定時刻 `14:25` / `14:32` を撤廃）。
- **吊り下げ案内サイン**: 矢印・階段ピクトグラム・幾何学ホーム記号と抽象マーク・カプセルバーに変更。
- **駅時計**: `12/3/6/9` の数字を撤廃し、太短・細長のバーインデックスのみに変更（針は `uClock` 連動のまま）。
- **自販機・額装ポスター**: 自販機の価格 `130` を 3 つの小さな LED バーに、ポスター 4 種のスローガンを余白の細いタイポグラフィバーに変更。
- **検証（lint / size / unit / headless Chromium）**:
  - `oxlint --deny-warnings`: 0 warnings / 0 errors。
  - サイズ・バンドル: `station-signs.ts` 773 行（800 行以下、`size-budget.ts` 新規違反なし）、`train/index.ts` minify 193,420 bytes（上限 300 KB 内）。
  - `vitest`（`train.test.ts`, `train-landscape.test.ts`）: 19/19 合格。
  - `tests/browser/avatar-ribbons.spec.ts`: 5/5 合格（2.0 分、昼夜輝度・白飛び上限・reduced-motion 確認）。
  - 駅 v3 スクリーンショット（`train-station-{day,night,sea,wayfinding,standing-board,pillar}-v3.png`）を `verification-reports/images/avatar-train-quality-2026-12-20/` に出力し、全サインが非可読の記号のみになり、昼夜のバランス・視認性・コンソール/ページエラー 0 件を確認（`emblem: 1` の丸穴も水平バー＋中心円に整理）。
  - 実機器での最終表示・性能確認は未実施。
