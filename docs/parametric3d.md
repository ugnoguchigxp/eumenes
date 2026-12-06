# パラメトリック3Dモデリング

寸法を指定できる3Dモデル（部品・治具・台座・ケース・小物）を、Forma（AI向けヘッドレス3Dエンジン）で作る担当。会話の `parametric3d_studio`（「パラメトリック3Dモデリング」）から専門担当と対話し、画面（Artifact）で形状・実測寸法・検証結果を見て、GLB／STL／3MF／OBJ／STEPへ書き出す。画像から見た目主体のモデルを作る[インスタント3Dモデル](model3d.md)とは別担当で、こちらは寸法を実測で検証できることが主眼。設計は[設計書](../spec/.todo/forma-parametric3d-toolchain-design-2026-12-06.md)。

## 接続とライセンス

- Forma は GPL-3.0-or-later のため、本体へ組み込まず、別プロセスのプログラムとして実行する。domain は Forma を import せず、検証済みスクリプトを標準入力で CLI へ渡し、JSON の観測（部位ごとの大きさ・体積・水密判定）と書き出しバイトだけを受け取る。
- CLI は `forma-3d`（npm、exact pin `0.4.5`）の `bin/forma.mjs` だけを使う（PATH は探さない。同名の別プログラムが backend の権限で実行されることを避けるため）。見つからなければ担当は候補に出ず、画面は「Formaを利用できません」と表示する。接続先や実行コマンドをモデルや bundle から指定することはできない。
- Blender・GPU は不要。実行は CPU のみで、1回の評価に30秒の上限がある。

## 作業の流れ

1. 会話で頼むと session 型の専門担当が付き、Forma-Pipe スクリプト（`units("mm")` 前提）を作業文書 `model.forma` として書く。形状が決まらない必須寸法は担当が質問し、本質でない寸法は仮置きして報告に明記する。
2. スクリプトは受理のたびに Forma で評価され、実測ブロック（`# [inspect] 部位: size=[x, y, z] volume=… watertight=…`）が文書末尾に付く。担当は指定寸法と実測を比べて、自分で直して再検証する。水密でない形は完了と言わない。
3. 画面の「保存」ボタンで下書きを保存済みプロジェクトにする（担当は保存できない）。保存したモデルは画面の一覧から開き直し、会話からも対象に選べる。
4. 書き出しは画面のダウンロードリンクから。保存済みスクリプトからその都度 Forma で生成するので、メッシュファイル自体は保存しない。STEP は平面ファセットのみ（曲面の正確な形状ではない）で、その旨を画面に表示する。STL には色・素材情報は無い。

## 保存と成果物

- 正本は Eumenes 側のプロジェクト（タイトル、スクリプト、実測結果、版）で、`parametric3d_projects` に持つ。作業中の下書きは session の work にあり、未保存の変更がある間は session を閉じられない。
- 成果物は resource kind `parametric3d.model` として登録され、会話の成果物（`a<n>`）から画面を開ける。読み取りでは部位ごとの大きさ・体積・水密を返す。
- 削除は、編集中の work が無い保存済みプロジェクトだけ。名前変更・削除は画面の操作で、版（savedRevision）の照合付き。

## 制限

- ボーン／リギング、アニメーション、リアルな人間・動物などの有機的造形は対象外。円・曲面は多角形近似で、寸法は近似後の実測値。
- AR 表示（Google model-viewer）は未採用。詳細は設計書 §7.1 の比較ゲートで Phase 2 以降に判断する。現在の表示は既存の three.js ビューア。

## 確認

```sh
bun run toolchain:bundle -- check api/domains/capabilities/bundles/parametric3d.bundle.json
bun run verify -- --domain parametric3d
bun test api/domains/parametric3d/test/parametric3d.test.ts api/application/media/parametric3d-adapter.test.ts
bunx vitest run packages/design-system/src/components/Parametric3dWorkspace
```

固定試験には実 Forma CLI で円柱台座を測定・書き出しするケースを含む（CLI が無い環境ではそのケースだけ飛ばす）。実 LLM の会話受入（スマホ台座の自然言語ケース）は未実施で、固定試験の合格と分けて扱う。
