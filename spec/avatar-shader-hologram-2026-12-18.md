# 「ホログラム」シェーダー（`avatar-shader-hologram`）設計書

## 目的

3Dアバター（AIメイドさん・Midnight）向けのシェーダーとして、元の髪色・瞳のハイライト・衣装の色合いを保ちながら、曲面に沿う3Dグリッド・シアンのフレネル輪郭発光・シルエット外側のハロー・輪郭基準の水平グリッチ筋と微細な色収差・微小な光粒・内部破綻のない半透明を備えた「ホログラム（`hologram`）」シェーダーを追加する。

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
   - 元の髪色・ピンクのインナー・瞳の星・頬の赤み・リボン・服の色を保持し、暗部をクールなシアン寄りへ持ち上げてホログラムらしい発光感を与える。
   - 瞳（`AVATAR_PART_EYE`）と肌アクセント（`AVATAR_PART_SKIN_ACCENT`）はグリッドを掛けず、肌正面（`AVATAR_PART_MAID_SKIN` / `AVATAR_PART_SKIN`）はグリッドを極力抑えて輪郭側（あご・首・端）のみへ緩やかに出す。
   - 髪（`AVATAR_PART_HAIR`）・衣装・細部（`AVATAR_PART_DETAIL`）には立体形状に沿うグリッドと強いシアン・フレネル輪郭を乗せ、背景色由来の環境光（`ambientTint`）および発話・思考の脈動（`uAvatarPulse`）を反映する。
3. **ホログラム専用の軽量オフスクリーン FBO 後処理**:
   - ホログラム選択時のみ、リニア描画用フル解像度 FBO（`sceneTarget`）と 1/4 解像度ブルーム用 FBO（`bloomA` / `bloomB`）を遅延確保し、分離型9タップ水平・垂直ガウシアンブラー後に最終合成を行う。`dispose()` 時にすべて解放する。
   - **外側シアンハロー**: 高輝度リムだけでなくシルエットのアルファ境界からも 1/4 解像度ブルームを抽出し、濃紺袖などの暗い輪郭の外側にも柔らかいシアン光をにじませる。
   - **輪郭基準の水平グリッチ筋・微細色収差・微小粒子**: 量子化した水平帯域ごとに決定論的ハッシュで控えめな水平方向 R/B 色収差と輪郭外向きのシアン/白/淡マゼンタ筋を生成し、外周ハロー内に微小な光粒と繊細な走査線を重ねる。`prefers-reduced-motion: reduce`（`time = 0`）でも破綻しない決定的な静止画を出力する。
   - **内部破綻のない半透明**: Zバッファ付きの不透明パスで本体を描画した後に最終合成（リニア→sRGB変換およびプリマルチプライドアルファ正規化）で全体の透明度（コア約 0.92〜0.94、縁・下部で緩やかに減衰）を適用するため、服の下の素体や口内・重なる髪が透けて破綻しない。
4. **足元の投影光**:
   - 全身表示時の `footShadow` は暗い影ではなく、淡いシアンの投影ベース光（楕円グラデーション）を描く。

## 検証・完了条件

- `bun run verify -- --domain avatar-shader-hologram --domain avatar-shader-core --domain avatar --domain conversation` に合格すること。
- `web/src/domains/avatar-shader-core/test/core.test.ts` でセッション `render` / `resize` / `dispose` フックとフォールバック描画を、`web/src/domains/avatar-shader-hologram/test/hologram.test.ts` で定義・GLSL構成・接地光・後処理ライフサイクルを検証すること。
- 消音 Chromium の `tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'` で AIメイドさん・Midnight 両体の「ホログラム」シェーダー切替・背景色反映・動作中/静止時・出力スクリーンショットの目視確認を行い、`bun run dev:apply` で開発環境へ反映すること。

### 検証結果（2026-12-18）

- **静的検査・ガード**: `bun run check:guards -- --domain avatar-shader-hologram --domain avatar-shader-core --domain avatar --domain conversation` に合格（`failing=0`、`boundaries` / `sql-boundaries` / `size-budget` / `fixed-names` / `domain-docs` / `format` / `lint` / `system-context` / `typecheck` すべて PASS）。`bun run deadcode` で `avatar-shader` / `hologram` 関連の未使用ファイル・エクスポートなし。
- **単体試験（fixture / Vitest）**: `bun run verify -- --domain avatar-shader-hologram --domain avatar-shader-core --domain avatar` に合格（7ファイル・37テスト PASS）。`web/src/components/domains/conversation/HiyoriAvatarBackground.test.tsx` も 10テスト PASS。なお `conversation` を含めた全体 `bun run verify` では、既存の API 側移行IDチェック（`api/application/migrations.test.ts`）およびサンドボックス内 localhost 制限（`api/application/work/terminal-host-recovery.test.ts`）の2件が失敗した。
- **消音 Chromium E2E**: `bun x playwright test tests/browser/avatar-view.spec.ts --grep '3D chat backgrounds'` に合格（1.1m）。AIメイドさん・Midnight 両体について「ホログラム」切替、背景色 `#0044ff` 反映と復元、全身時のシアン接地光（`124, 238, 255`）、動作中/静止時の描画、幅 390px UI 収まり、標準への復帰と GLB 再取得なしを確認し、`test-results/maid-hologram.png` / `maid-hologram-full.png` / `midnight-hologram.png` / `midnight-hologram-full.png` を目視確認した。
- **開発環境反映**: `bun run dev:apply` を実行し、`Applied API and Web changes. Both are ready.` を確認。実機器での表示・音声受入は別途対象。
