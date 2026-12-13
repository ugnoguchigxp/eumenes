# パラメトリック3Dから Web Blender への移行

独立した担当と画面は廃止し、寸法指定の3Dモデリングを **Web Blender** に集約した。Eumenes の **Web Blender → 作品一覧** から過去の作品と全保存版を選べる。会話のリンクは同じ作品を開く。下書きは作業していた会話で参照できる。

続きは **再検査して候補を作る → 候補を比較 → 採用** で保存する。旧原稿と保存時の実測は残る。一括変換や手動でのファイル移動は不要。[操作方法と保存場所](web-blender.md) を参照。

## 旧版の仕様と隔離試験の記録

以下は廃止した担当の動作と検証用の記録。通常起動では旧担当の生成・編集経路を登録しない。

寸法を指定できる3Dモデル（部品・治具・台座・ケース・小物）を、Forma（AI向けヘッドレス3Dエンジン）で作る担当。会話の `parametric3d_studio`（「パラメトリック3Dモデリング」）から専門担当と対話し、画面（Artifact）で形状・実測寸法・検証結果を見て、GLB／STL／3MF／OBJ／STEPへ書き出す。画像から見た目主体のモデルを作る[インスタント3Dモデル](model3d.md)とは別担当で、こちらは寸法を実測で検証できることが主眼。設計は[設計書](../spec/.archived/forma-parametric3d-toolchain-design-2026-12-06.md)と、専門担当の共通基盤・3D担当の拡張の[計画](../spec/dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md)（§4.3・§4.7・§5）。廃止時の toolchain は `toolchain:parametric3d.studio@10`（profile `@3`、skill・package `@9`、binding `@5`、道具 `tool:parametric3d.tilt-part@1`、画面 `artifact:parametric3d.workspace@2`）。skill `@5` は、向きや増減を言葉で示された変更で、変える数値の基準（どの向きが0で、増やすとどちらへ動くか）を確かめてから増減を決め、基準と変更前後の値を返答で伝える1行を足した（[提案](../spec/specialist-remaining-issues-2026-12-10.md) §3.8）。skill `@6` は Forma の回転の向き（右手系。rx を正にすると部品の上側は −y 側へ動く。基本形の rot= は部品の中心まわり、`|` の後の rot(...) は原点まわり）を書いた。`@5` の後の確認で、背もたれを「寝かせる」変更が上端を前へ倒す向きになっていたため（Forma で実測して確かめた）。binding `@3` で `doc.write` の書き直しを1回にした（Forma に拒まれた行を直して一度だけやり直す、という SKILL の手順に合わせた）。binding `@4` は共同作業の状態を `host-bound` にした（版・session・出所の版は host が補い、担当は条件の追加と削除だけを書く）。`@6` の後も「寝かせる」が逆向きだったため、`@8` で部品を倒す道具を足した（下の「部品を倒す」。[設計](../spec/parametric3d-tilt-operation-2026-12-10.md)）。profile `@3` は定義を変える手段に倒す道具を加え、skill `@7` は `@6` の回転の向きの行を「rot は新しく作る部品の向き決めに使い、すでにある部品を倒す変更は道具で行う」「`# [tilt]` の行は倒した履歴」の3行に置き換えた。skill `@8` は、傾いた部品は作るときもまっすぐ作ってから道具で倒す（rot= の rx・ry で傾けない）とし、`@9` はその回は書くときに text を付けず倒した結果を見てから返答する、を足した（`@8` の前の確認で、作るときに rot=(10,0,0) で前へ傾けていたため）。

## 接続とライセンス

- Forma は GPL-3.0-or-later のため、本体へ組み込まず、別プロセスのプログラムとして実行する。domain は Forma を import せず、検証済みスクリプトを標準入力で CLI へ渡し、JSON の観測（部位ごとの大きさ・体積・水密判定）と書き出しバイトだけを受け取る。
- CLI は `forma-3d`（npm、exact pin `0.4.5`）の `bin/forma.mjs` だけを使う（PATH は探さない。同名の別プログラムが backend の権限で実行されることを避けるため）。見つからなければ担当は候補に出ず、画面は「Formaを利用できません」と表示する。接続先や実行コマンドをモデルや bundle から指定することはできない。
- Blender・GPU は不要。実行は CPU のみで、1回の評価に30秒の上限がある。

## 作業の流れ

1. 会話で頼むと session 型の専門担当が付き、Forma-Pipe スクリプト（`units("mm")` 前提）を作業文書 `model.forma` として書く。担当は利用者から見て会話のエージェントと同じに見え、profile は「今は3Dモデルを作る作業をしている」という作業の説明になっている。作る・直す依頼はそのターンのうちに形にする。利用者が言っていない寸法は、記憶（`read_memory`）に好みがあればそれを使い、無ければ担当が決めて仮置きし、書いた後の返答で使った値を伝える（仮置きの許可を先に求めない）。尋ねるのは仮の値を一つも決められない事柄だけ（[改善提案](../spec/specialist-over-asking-improvement-2026-12-09.md)）。binding は `screenBound`（画面が開いている間はその画面の担当が発言を受ける）で、画面に「会話に戻る」ボタンは無い。画面を閉じると通常の会話に戻る。
2. スクリプトは受理のたびに Forma（`eval --strict --scene --json --critique`）で評価され、実測ブロックが文書末尾に付く。担当は指定寸法と実測を比べて、自分で直して再検証する。水密でない形、浮いた部品（`isolated:`）、めり込み（`kind=Intersecting`）、severity が error の指摘がある形は完了と言わない。頼まれた部位・数値だけを変え、改善は変更せずに提案する（1回の返事で1つまで）。
3. 画面の「保存」ボタンで下書きを保存済みプロジェクトにする（担当は保存できない）。保存のたびに保存版が1つ増える。保存したモデルは画面の一覧から開き直し、会話からも対象に選べる。
4. 書き出しは画面のダウンロードリンクから。保存済みスクリプトからその都度 Forma で生成するので、メッシュファイル自体は保存しない。STEP は平面ファセットのみ（曲面の正確な形状ではない）で、その旨を画面に表示する。STL には色・素材情報は無い。

## 実測ブロック

| 行 | 出所 | 上限 |
| --- | --- | --- |
| `部品名: size=[x, y, z] volume=… watertight=… tris=…` | JSON の `parts` | 部品ごと |
| `query: …` | JSON の `text` のうち `query:` で始まる行（スクリプトの `section()`・`clearance()` の答え）をそのまま | 16行・1行200字 |
| `contact: a<->b kind=… min_distance=…` | `lint.contacts`。`kind` は Forma の値（`FlushContact`・`Intersecting`・`NearGap`）のまま | 16行 |
| `isolated: …` | 部品が2つ以上あり、どの contact にも現れない部品（Forma は離れた部品について何も返さないので host が列挙） | 1行 |
| `finding: severity code part: message` | `lint.findings` | 8行・200字 |
| `warning: …` | JSON の `warnings` | 8行 |

```
# [inspect] base: size=[80, 80, 5] volume=25092.388 watertight=true tris=252
# [inspect] lamp: size=[6, 6, 6] volume=216 watertight=true tris=12
# [inspect] posts: size=[56, 56, 30] volume=4320 watertight=true tris=48
# [inspect] query: section(base, z=2.500): loops=1 area=5018.4776 perim=251.2265 xy=[-40.000,-40.000]..[40.000,40.000] size=[80.000,80.000]
# [inspect] query: clearance(base, posts): INTERSECTING (min_dist=0.0000, aabb_gap=[-68.000,-68.000,0.000])
# [inspect] contact: base<->posts kind=FlushContact min_distance=0
# [inspect] isolated: lamp
# [inspect] finding: warn FLOATING_SHELL posts: 4 disconnected shells in one part (overlap/union or split into named parts)
```

`clearance()` は面で接していても `INTERSECTING` と返すので、接し方は `contact:`・`isolated:` の行だけで判断する（SKILL@2 の規則）。`--critique` を足す前に保存された実測には `query:` 以降の行が無い。

## 保存版と復元

| 項目 | 規則 |
| --- | --- |
| 保存版 | 保存のたびに `parametric3d_versions`（`project_id`＋`version`）へスクリプトと実測を1件足す。下書きの版（`draft_revision`）とは別の番号。名前変更は照合用の `saved_revision` を進めるが保存版は作らない。migration `parametric3d/0002-versions` で既存のプロジェクトは保存版1になった |
| 担当の入力 | work の `context.savedVersions` に最新10件（保存版・日時・タイトル・外形） |
| 担当の道具 | `parametric3d.restore-version`（操作 `parametric3d.restore`、入力 `{ version, discardDraft? }`）。指定の保存版のスクリプトと実測を下書きの新しい版にし、結果の `revision` と `document`（復元後の文書）が同じターンの次の `doc.edit` の基になる |
| 画面 | 側面の「保存版」一覧から「表示」（読むだけ。source の params `{ conversationId, version }`）。表示中に「この保存版に戻す」（操作 `parametric3d.screen-restore`）。下書きに未保存の変更があれば画面が「破棄して戻す」の確認を出す |
| 拒否 | `work_unsaved`（未保存の変更があり破棄の指定が無い）、`no_versions`（保存したことの無い下書き）、`version_not_found`、担当のターン中の画面からの復元は `generation_in_progress`（画面は「担当の作業が終わってから戻せます。」） |
| 削除 | プロジェクトの削除で保存版も同じ transaction で消える |
| 書き出し | `GET /api/parametric3d/projects/:id/content?format=&version=` で保存版を指定できる（省略時は最新） |

## 部品を倒す

回転の符号と軸の位置は host が決める。担当は部品・向き・角度・動かさない所だけを渡す。Forma は変えず、parametric3d domain（`service/tilt.ts`）が Forma の実測を使って行う。

| 項目 | 規則 |
| --- | --- |
| 担当の道具 | `parametric3d.tilt-part`（操作 `parametric3d.tilt`、入力 `parametric3dTiltPart` = `{ part, topToward: "+x"\|"-x"\|"+y"\|"-y", degrees, keep: "bottom"\|"top"\|"center" }`）。担当からだけ呼べる（画面からは `origin_not_allowed`） |
| 向き | `topToward` は部品の上面の中心が動く水平の向き（世界座標）。`+y` は `rot(-角度, 0, 0)`、`-y` は `rot(角度, 0, 0)`、`+x` は `rot(0, 角度, 0)`、`-x` は `rot(0, -角度, 0)`。角度は今の姿勢から追加する量 |
| 軸 | `bottom` は下端の断面の倒す側の縁と最下点の高さ、`top` は上端の断面の反対側の縁と最上点の高さ、`center` は部品の範囲の中心。断面は `section()` で端から少し内側を測る。`bottom`・`top` では回転後の最下点（最上点）が元の高さに戻るよう最後の `move` の z を合わせる |
| 足す行 | スクリプトの末尾に1行だけ足し、既存の行は変えない。例: `back = back \| move(0, -190, -420) \| rot(-10, 0, 0) \| move(0, 190, 420)  # [tilt] topToward=+y degrees=10 keep=bottom` |
| 結果 | `{ state: "tilted", revision, part, topToward, degrees, keep, pivot, top: { before, after }, bottom: { before, after }, topMoved, document }`。before は上端・下端の断面の中心、after はその点に置いた目印（`eumenes_tilt_top`・`eumenes_tilt_bottom`。保存しない）の実測。上端が頼まれた向きへ動いたことを確かめてから版を作る |
| 評価 | 1回の操作で Forma を3回動かす（断面の測定、回転と目印の測定、足した後のスクリプトの検査）。最後の実測が新しい版の実測ブロックになる。受領は保存しない（未保存の下書きでも使える） |
| 拒否 | `part_not_found`（detail に実測の部品名）、`script_empty`、`turn_not_current`、`tilt_measure_failed`（断面が読めない・高さが0.01未満・目印の名前がぶつかる・スクリプト自身の照会が多く測定の行が切れる）、`tilt_direction_unverified`、`forma_eval_failed`（detail は固定文。Forma の文は担当のスクリプトを引用しうるので返さない）、`script_too_large`・`forma_unavailable`。拒んだときは何も保存しない |
| 制約 | 足す行より前の `section()`・`clearance()`・`on(部品)` は倒す前の形を見る。担当が doc.edit・doc.write で rot を書くことは host では拒まない（SKILL で道具を使うと決めている） |

## 会話エージェントへの引継ぎ

- 保存・削除のたびに、adapter が同じ writer transaction で記憶へ結果を記録する（記録元 `parametric3d`、`semanticKey` `parametric3d.result.<projectId>`。プロジェクトごとに1項目で、再保存で最新の保存版の内容になる）。文面は実測から決まった形で、推論しない（200字まで）。記憶の学習を切っていれば記録されない。

```
3Dモデル「スマホ台座」を保存した（保存版3・外形 80×80×35mm・水密・部品 base, posts）
3Dモデル「スマホ台座」を削除した（最後の保存版3・外形 80×80×35mm）
```

- `## State` の担当の作業の行には adapter の `reportInTransaction` の値が付く。下書きに保存版からの変更があれば `下書き 版4・保存版3から変更あり`（保存したことが無ければ `下書き 版1・未保存`）、変更が無ければ `保存版3・外形 80×80×35mm・水密`。
- 画面で部品を選ぶと、その部品名（識別子だけ）が画面の報告の `focus` になり、下書きの実測にその部品があるときだけ `画面で選択中の部品: post_1（size=[6, 6, 30]）` の事実の行になる。保存したモデルや保存版を表示している間の選択は送らない。
- 画面の下書きは、その会話の live session の work だけを表示する（source の params `conversationId`）。会話の無い画面や session の無い会話では下書きを表示しない。

## 画面

上部メニューの「パラメトリック3Dモデリング」、または会話の担当から開く。「モデル」と「ライブラリ」の2つのタブがある。

| 場所 | 内容 |
| --- | --- |
| 見出し | モデル名と状態（担当が作成中・未保存・保存済み・保存したモデル・保存版N）。下書きがあるときは「保存」、保存版の表示中は「この保存版に戻す」「保存版の表示をやめる」 |
| 3D表示 | CAD風の表示。視点（等角・正面・右・上・背面・左）、表示方法（稜線・陰影・ワイヤー・透過）、平行投影、寸法線（外形の X・Y・Z）、方眼（刻みは下部に mm で表示）、座標軸（Forma と同じ Z-up。X 赤・Y 緑・Z 青）、背景の明暗、高さ方向の断面。左ドラッグで回転、右ドラッグで移動、ホイールで拡大。部品をクリックすると選択される |
| 実測 | 外形（全部品の実測範囲から計算）、体積の合計、部品数、三角形数、水密。数値はすべて Forma の実測で、表示側で推測しない |
| 部品 | 部品ごとの色見本・大きさ・体積・水密。行を押すと3D表示で強調し、範囲・表面積を表示する。チェックで部品の表示を切り替える |
| 保存版 | 表示中のプロジェクトの保存版の一覧（番号・日時・タイトル・外形）と「表示」 |
| 書き出し | GLB・STL・3MF・OBJ・STEP・PNG（四面図）。保存版の表示中はその保存版 |
| Formaスクリプト | 実測の元になったスクリプト（読むだけ） |
| ライブラリ | 保存したモデルをサムネイル（Forma の等角1面画像、`?format=png&view=iso`）のグリッドで一覧し、押すとモデルタブで開く。下書きと別のモデルを開いている間は「作業中の下書きを表示」で下書きに戻れる。名前変更・削除は保存したモデルを開いたときに出る |

## 保存と成果物

- 正本は Eumenes 側のプロジェクト（タイトル、スクリプト、実測結果、版）で、`parametric3d_projects` に持ち、保存のたびの保存版を `parametric3d_versions` に持つ。作業中の下書きは session の work にあり、未保存の変更がある間は session を閉じられない。
- 成果物は resource kind `parametric3d.model` として登録され、会話の成果物（`a<n>`）から画面を開ける。読み取りでは部位ごとの大きさ・体積・水密を返す。
- 削除は、編集中の work が無い保存済みプロジェクトだけ。名前変更・削除は画面の操作で、版（savedRevision）の照合付き。

## 制限

- ボーン／リギング、アニメーション、リアルな人間・動物などの有機的造形は対象外。円・曲面は多角形近似で、寸法は近似後の実測値。
- AR 表示（Google model-viewer）は未採用。詳細は設計書 §7.1 の比較ゲートで Phase 2 以降に判断する。現在の表示は three.js の CAD 風ビューア（`web/src/domains/parametric3d/cad-scene.ts`）。

## 確認

```sh
bun run toolchain:bundle -- check api/domains/capabilities/bundles/parametric3d.bundle.dormant.json
bun run verify -- --domain parametric3d
bun test api/domains/parametric3d/test/parametric3d.test.ts api/domains/parametric3d/test/tilt.test.ts api/application/media/parametric3d-adapter.test.ts
(cd packages/design-system && bunx vitest run src/components/Parametric3dWorkspace)
bunx vitest run web/src/domains/parametric3d
```

固定試験には実 Forma CLI で円柱台座を測定・書き出しするケースと、台座＋支柱＋離れたランプで `query:`・`contact:`・`isolated:`・`finding:` の行が出るケースを含む（CLI が無い環境ではそのケースだけ飛ばす）。画面の宛先は Web 実画面の固定試験 `bunx playwright test tests/browser/parametric3d-screen.spec.ts`（消音の画面なしブラウザーと、試験の間だけ動く固定 backend `scripts/parametric3d-fixture-server.ts`）で、宛先表示「{エージェント名}（パラメトリック3Dモデリング）」、画面からの作成、関係ない発言の pass、画面を閉じた後の会話エージェント、画面に戻った続きを確かめる。実 LLM では画面での切替・pass・中断と再開を確かめた（2026-12-09）。下書きの作成・保存と、その結果を後の会話で知ることは、担当の出力 JSON の不正（下記の計画 §10）で未確認。
