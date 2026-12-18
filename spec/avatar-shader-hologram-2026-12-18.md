# 「ホログラム」シェーダー（`avatar-shader-hologram`）設計書

## 目的

3Dアバター（AIメイドさん・Midnight）向けのシェーダーとして、元の髪色・瞳のハイライト・衣装の色合いを保ちながら、曲面に沿う3Dグリッド・シアンのフレネル輪郭発光・シルエット外側のハロー・輪郭基準の水平グリッチ筋と微細な色収差・微小な光粒・内部破綻のない半透明を備えた「ホログラム（`hologram`）」シェーダーを追加する。

2026-12-18 の改訂（利用者の依頼「ホログラム感をもっと出す」）で、体そのものを「投影された光」として描く方式へ改めた。追加した効果は「描画設計」の 4〜7、変更した効果は 2・3 に記す。

## ドメイン配置と依存境界

[avatar-shader-domains-2026-12-18.md](./avatar-shader-domains-2026-12-18.md) の Tier 分離に従い、`avatar-shader-core` のみに依存する独立 Tier 1 ドメイン `web/src/domains/avatar-shader-hologram/` を追加する。

- 登録箇所は `scripts/domains.ts` と `web/src/components/domains/conversation/avatarShaderRegistry.ts` のみとし、削除時は両箇所の登録とディレクトリを消すだけで他ドメイン・UI・保存復元へ影響が及ばない。
- `avatar-shader-core` と `GlbAvatarBackground.tsx` には特定シェーダーの知識を持たせず、セッションの中立な描画・リサイズ・破棄フック（`render` / `resize` / `dispose`）のみを追加する。既存の5シェーダーはフックを定義しないため、従来どおり `renderer.render(scene, camera)` の直接描画と同一画素・描画命令数を維持する。
- GLB ファイル（`maid.glb` / `midnight.glb`）、Live2D、通常の3Dビューアは変更しない。

## 描画設計

1. **変形前座標ベースの3D曲面グリッド（UV非依存）**:
   - `maid.glb` / `midnight.glb` には UV を持たないプリミティブが多いため、変形前のバインド空間座標 `vBindPos`（mm 単位）とバインド空間法線 `vBindNormal` による三面投影（Triplanar）アンチエイリアス格子（約 14 mm 間隔）を使う。
   - スキニング・モーフ変形に追従して格子が滑らず、`fwidth` によるモアレ抑制により全身表示（`zoom: 1`）と胸上表示（`zoom: 3`）の双方で明瞭な曲面の網目を保つ。
2. **部位別の視認性バランスと色保持**:
   - 元の髪色・ピンクのインナー・瞳の星・頬の赤み・リボン・服の色を保持したうえで、明るさに応じたシアンの投影色（暗部は深い青、中間はシアン、明部は氷色）へ寄せる。寄せる量は部位ごとに決め、赤・金・肌色などの暖色は寄せる量を減らして差し色を残す。
   - 瞳（`AVATAR_PART_EYE`）と肌アクセント（`AVATAR_PART_SKIN_ACCENT`）はグリッドを掛けず、肌正面（`AVATAR_PART_MAID_SKIN` / `AVATAR_PART_SKIN`）はグリッドを極力抑えて輪郭側（あご・首・端）のみへ緩やかに出す。
   - 髪（`AVATAR_PART_HAIR`）・衣装・細部（`AVATAR_PART_DETAIL`）には立体形状に沿うグリッドと強いシアン・フレネル輪郭を乗せ、背景色由来の環境光（`ambientTint`）および発話・思考の脈動（`uAvatarPulse`）を反映する。輪郭光は視線角と高さに応じてシアンから紫へわずかに色が移る。

   | 部位 | 投影色へ寄せる量 | 走査線の深さ | 光の密度の下限 | 上昇スキャンの強さ |
   | --- | --- | --- | --- | --- |
   | 瞳 | 0.07 | 0.09 | 1.00 | 0.10 |
   | 肌アクセント | 0.12 | 0.13 | 0.94 | 0.22 |
   | 肌 | 0.20 | 0.15 | 0.84 | 0.32 |
   | 髪 | 0.30 | 0.26 | 0.48 | 0.80 |
   | 細部 | 0.40 | 0.26 | 0.30 | 0.80 |
   | 衣装 | 0.52 | 0.30 | 0.14 | 1.00 |

3. **ホログラム専用の軽量オフスクリーン FBO 後処理**:
   - ホログラム選択時のみ、リニア描画用フル解像度 FBO・1/4 解像度のハロー用 FBO 2枚・1/8 解像度のオーラ用 FBO 2枚を遅延確保し、分離型9タップのガウシアンブラー後に最終合成を行う。描画は「本体 1 回・ハロー 2 回・オーラ 2 回・合成 1 回」の 6 回で、`dispose()` 時にすべて解放する。
   - **外側シアンハローと広いオーラ**: 高輝度リムだけでなくシルエットの境界からも抽出し、輪郭に沿う締まったハローと、それをさらにぼかした広く淡いオーラを重ねる。発話・思考の脈動で強まる。抽出時は 4×4 画素の平均を取り、走査線と 1/4 解像度の格子が干渉して縞が出ないようにする。
   - **輪郭基準の水平グリッチ筋・微細色収差・上昇する光粒**: 量子化した水平帯域ごとに決定論的ハッシュで控えめな水平方向 R/B 色収差と輪郭外向きのシアン/白/淡マゼンタ筋を生成する。光粒はハローとオーラの中をゆっくり上昇しながら明滅する。
   - **内部破綻のない半透明（光の密度）**: Zバッファ付きの不透明パスで本体を描いた後、最終合成で透明度を掛けるため、服の下の素体や口内・重なる髪が透けて破綻しない。本体パスはアルファに「被覆と光の密度」を詰めて出力し（0 = 何もない、0.5〜1 = 被覆ありで密度 0〜1）、合成で不透明度 0.36〜0.95 へ展開する。密度は発光量（明るさ・輪郭光・グリッド・スキャン光）から決めるので、濃紺の服は光る線だけが残るガラス状に、白いエプロン・肌・瞳は実体感を保つ。色は不透明度より強く残し（0.74〜0.97）、透けた部分も暗く沈まずに背景へ光を足す。
4. **走査線（ラスター）**:
   - 画面基準で CSS 3px 周期の走査線を本体・ハロー・オーラへ同じ位相で掛け、毎秒 1.25 本ぶん上へ流す。線の隙間は暗くなり、かつ密度が下がって透ける。深さは 2 の表のとおり部位別で、瞳と肌は浅くして表情の読み取りを保つ。
5. **上昇スキャン**:
   - 変形前座標の高さを使い、5.5 秒周期で足元の下から頭上へ光の波が上る。波の通過中だけグリッドが強く光り、下へ向かって減衰する。波の先頭に線は描かず、前縁も約 110 mm かけて滑らかに立ち上げる（利用者の指摘「目の上あたりの横線は要らない」により、当初あった先頭の細い光の線を廃止）。`time = 0` では波が足元より下にあり、体には掛からない。
6. **信号の乱れ**:
   - 平均 6.5 秒に 1 回、約 3 フレーム（0.14 秒）だけ、画面を横切る帯の約 2 割が最大 ±14 CSS px 横へずれ、R/B が大きく分離して明るくなる。
   - 常時、フレームごとの 3% 以内の明滅・ゆっくり上る淡い明帯・微細な粒状ノイズを掛ける。
   - すべて時刻の決定論的な関数で、`prefers-reduced-motion: reduce`（`time = 0`）では乱れのない同一の静止画になる。
7. **足元の投影光と下端の溶け**:
   - 全身表示時の `footShadow` は暗い影ではなく、投影機の台座として、明るい芯の楕円・その外側の細いリング・足元から上へ広がる淡い光の錐（±28°）を重ねて描く。拡大時は台座が画面外へ出て、光の錐だけが背後の淡い逆光として残る。
   - 胸上などの拡大表示（ズーム 1.15 超で徐々に、2.0 以上で全量）では、画面下端の 16% で体とハローが走査線状の縞へほどけて消える。全身表示では足を欠かさない。

## 検証・完了条件

- `bun run verify -- --domain avatar-shader-hologram --domain avatar-shader-core --domain avatar --domain conversation` に合格すること。
- `web/src/domains/avatar-shader-core/test/core.test.ts` でセッション `render` / `resize` / `dispose` フックとフォールバック描画を、`web/src/domains/avatar-shader-hologram/test/hologram.test.ts` で定義・GLSL構成・接地光・後処理ライフサイクルを検証すること。
- 消音 Chromium の `tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'` で AIメイドさん・Midnight 両体の「ホログラム」シェーダー切替・背景色反映・動作中/静止時・出力スクリーンショットの目視確認を行い、`bun run dev:apply` で開発環境へ反映すること。

### 検証結果（2026-12-18）

- **静的検査・ガード**: `bun run check:guards -- --domain avatar-shader-hologram --domain avatar-shader-core --domain avatar --domain conversation` に合格（`failing=0`、`boundaries` / `sql-boundaries` / `size-budget` / `fixed-names` / `domain-docs` / `format` / `lint` / `system-context` / `typecheck` すべて PASS）。`bun run deadcode` で `avatar-shader` / `hologram` 関連の未使用ファイル・エクスポートなし。
- **単体試験（fixture / Vitest）**: `bun run verify -- --domain avatar-shader-hologram --domain avatar-shader-core --domain avatar` に合格（7ファイル・37テスト PASS）。`web/src/components/domains/conversation/HiyoriAvatarBackground.test.tsx` も 10テスト PASS。なお `conversation` を含めた全体 `bun run verify` では、既存の API 側移行IDチェック（`api/application/migrations.test.ts`）およびサンドボックス内 localhost 制限（`api/application/work/terminal-host-recovery.test.ts`）の2件が失敗した。
- **消音 Chromium E2E**: `bun x playwright test tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'` に合格（1.1m）。AIメイドさん・Midnight 両体について「ホログラム」切替、背景色 `#0044ff` 反映と復元、全身時のシアン接地光（`124, 238, 255`）、動作中/静止時の描画、幅 390px UI 収まり、標準への復帰と GLB 再取得なしを確認し、`test-results/maid-hologram.png` / `maid-hologram-full.png` / `midnight-hologram.png` / `midnight-hologram-full.png` を目視確認した。
- **開発環境反映**: `bun run dev:apply` を実行し、`Applied API and Web changes. Both are ready.` を確認。実機器での表示・音声受入は別途対象。

### 改訂の検証結果（2026-12-18、投影光への改訂）

- **単体試験・ガード（fixture / Vitest）**: `bun run verify -- --domain avatar-shader-hologram --domain avatar-shader-core --domain avatar` に合格（7ファイル・37テスト PASS）。`hologram.test.ts` で走査線・上昇スキャン・密度のアルファ出力・台座とリングと光の錐・6 回の描画と FBO 寸法（800×600 / 200×150 / 100×75）を確認。
- **消音 Chromium E2E**: `bun x playwright test tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'` に合格（27.5s）。
- **目視（消音 Chromium、画素比 2 と 1）**: AIメイドさん・Midnight の胸上・全身を、既定の暗い背景と明るい背景（`#dfe6f0`）で確認。動作中は 0.65 秒間隔の連続撮影で、上昇スキャン・グリッドの余韻・信号の乱れ・下端の溶けを確認。実機器での表示受入は別途対象。
