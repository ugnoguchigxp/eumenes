# 人物と小道具の作り元

会話画面に出る AIメイドさん・執事（batler）・宇宙旅行の操縦席と投影台を、原図の採寸から作り直すためのスクリプトです。2026-12-23に、別のリポジトリ（web-blender）の git に入っていない作業フォルダから移しました。背景の鳥・海の生き物などの作り元は [eumenes_background_theme](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/scripts/README.md) にあります。

| いま使っているファイル（`web/public/avatars/`） | 作り直し方 | 確かめたこと（2026-12-23） |
| --- | --- | --- |
| `maid.glb` | `sh maid/build.sh` のあと `sh cockpit/build.sh maid` | 原図の採寸から全段を通して（約4分）、今のファイルと1バイトも違わない |
| `maid-knit.glb`・`maid-duffle.glb`（私服。`maid.glb` に重ねる服だけ） | `sh maid/outfits/build.sh knit`・`sh maid/outfits/build.sh duffle` | 同じ（1着で約6分。ほかの作業で混んでいる時の実測。裁った時の40.6万点と36.5万点を、17.0万点と12.1万点へ間引く） |
| `batler.glb` | `sh batler/build.sh` | 同じ（約3分） |
| `cockpit.glb`・`hologram-base.glb` | `sh cockpit/build.sh props` | 同じ（約10秒） |

できた物は `work/` に出ます。`web/public/avatars/` へは自分で写します。段の名前（下の表）を付けると、その段から走ります。前の段の物が要ります。

## 用意する物

- Blender 5.3.1。`tools/blender.ts` を通して起動します。**このMacで同時に動く Blender は1つだけ**で、ほかの Blender が終わるまで待ち、メモリーが12 GB か時間が20分を超えたら止めます（2026-12-23の実測は最大3.0 GB、1回の起動は最長74秒）。上限を上げて通さないでください。
- Bun と、このリポジトリの依存パッケージ。
- numpy と scipy の入った Python（環境変数 `PYTHON`）。メイドさんの歩きの検査には C++ コンパイラ。
- 下の「置いていない物」のうち、始める段が読む物。

## 段と、読む物・できる物

| | 段 | スクリプト | 読む物 | できる物 |
| --- | --- | --- | --- | --- |
| メイドさん | `figure` 造形 | `maid/source/` | 採寸データ（同じ場所の csv・json）、`maid/references/` の原図 | `maid/AI-Maid-san.blend`（711メッシュ、表情と口形25） |
| | `light` 軽量化 | `maid/light/` | 上の `.blend` | `maid/light/AI-Maid-san_light.{blend,glb}` |
| | `rig` 骨と会話の動き10本 | `maid/rig/` | 軽量版と、前の版の `maid/rig/AI-Maid-san-V12.glb` | `maid/rig/AI-Maid-san_light_Blender.glb`（骨68本） |
| | `gait` 歩き・走り・アホ毛 | `maid/gait/` | 上の GLB | `maid/gait/AI-Maid-san.glb`（38本） |
| 私服 | `tailor` 裁つ | `maid/outfits/{knit,duffle,cloth}.py` | なし（形はスクリプトの中） | `maid/outfits/work/<服>.{npz,blend}` |
| | `moves` 裾の動き | `maid/outfits/{moves,fall}.py` | 上の npz と、使っている `maid.glb` | `work/<服>-moves.npz` |
| | `rig` 骨へ結ぶ、間引き、検査、圧縮 | `maid/outfits/{rig,check}.py`・`light.ts`・`pack.ts` | 上の2つと `maid.glb`・`cockpit.glb` | `work/maid-<服>.glb` |
| 操縦席 | `props` 操縦席と投影台 | `cockpit/source/` | なし（形はスクリプトの中） | `Cockpit.blend`、50 KB 以内の2点 |
| | `maid` 操縦の動き10本を足す | 同じ | `maid/gait/AI-Maid-san.glb` | `cockpit/work/AI-Maid-san-48.glb` ＝ `maid.glb` |
| 執事 | `figure` 造形 | `batler/source/` | 採寸データと、同じ場所の原図3枚 | `batler/batler.blend`（381メッシュ） |
| | `light` 軽量化 | `batler/light/` | 上の `.blend` | `batler/light/batler_light.blend` |
| | `rig` 骨と会話の動き10本 | `batler/rig/` | 軽量版と、前の人物の `batler/rig/Midnight-r46-Idle.glb` | `batler/rig/batler_animated.blend`（骨68本） |
| | `expressions` 口と表情 | `batler/expressions/` | 上の `.blend` と、`rig` を走らせた時の `work/` | `batler_expressions.blend`、`work/batler.glb` |

`tools/pack-glb.ts` は GLB を meshopt で詰め、表情の対応表を埋め込みます。Eumenes の `scripts/glb-compress.ts` とは丸め方が違うので、同じ物を作るにはこちらを使います。

## 置いていない物

途中の物（`.blend`、段の間の GLB）は残しません。最終版は `web/public/avatars/` の GLB です。途中の物が要るときは `figure` の段から走らせると、それぞれの段の場所にできます（`.gitignore` で外してあります）。

スクリプトだけでは作れない物は、走らせる前に置きます。

| 物 | 使う段 | ある場所 |
| --- | --- | --- |
| 前の人物2点：`maid/rig/AI-Maid-san-V12.glb`（17 MB）、`batler/rig/Midnight-r46-Idle.glb`（21 MB）。骨と会話の動きの元 | `rig` | web-blender の git（下の命令） |
| 原図：`maid/references/*.png` 8枚、`batler/source/{front,side,back}.png`、`batler/expressions/batler_expression_reference.png`（計14 MB） | `figure`（下絵を `.blend` へ埋め込む。形は採寸データから作る） | git には入れていない。このフォルダの同じ場所と、web-blender の `out/` |

```sh
git -C ../web-blender show e4edbc8^:examples/animation/AI-Maid-san-V12.glb > models/avatars/maid/rig/AI-Maid-san-V12.glb
git -C ../web-blender show HEAD:examples/animation/Midnight-r46-Idle.glb > models/avatars/batler/rig/Midnight-r46-Idle.glb
```

原図から測り直すのは `maid/source/measure.py`・`trace_expression.py`、`batler/source/measure.py` です。途中の `source/trace_*.png` もここで作り直せるので、git には入れていません（1画素は、メイドさんが1.6 mm、執事が1.8 m ÷ 945画素）。

## 形と動きを変えるとき

| 変えたい所 | メイドさん | 執事 |
| --- | --- | --- |
| 寸法、断面、縫い合わせ | `source/core.py` | `source/core.py` |
| 顔、まぶた、瞳、口 | `source/facial.py`・`eyes.py`・`mouth.py`・`face.py` | `source/physiognomy.py`・`eyes.py`、口の開きは `expressions/sculpt-mouth.py` |
| 髪と飾り | `source/hair.py`・`hairlines.py`・`headpiece.py` | `source/hair.py`・`coiffure.py` |
| 服 | `source/skirt.py`・`bodice.py`・`bows.py`・`sleeves.py` | `source/coat.py`・`shirt.py`・`sleeves.py`・`trousers.py` |
| 私服 | 形と色は `outfits/knit.py`・`duffle.py`、裾の重さと揺れは `fall.py`、お辞儀の手は `moves.py` の `closer_hands`、コートのフードは `duffle.py` の `HOOD`、点の減らし方は `light.ts` の `LOOSE`（面のずれの上限、mm） | — |
| 手、脚、靴 | `source/hands.py`・`legs.py`・`shoes.py` | `source/hands.py`・`oxfords.py` |
| 色と材質 | `source/materials.py`、頬と唇は `gait/settings.json` の `cheekFade`・`lipPink`（0〜1） | `source/shading.py` |
| 会話の動き | `rig/move.py` | `rig/rig_batler.py` |
| 歩きと走り | `gait/settings.json`：歩幅 `stepMm`、毎秒の歩数 `stepsPerSecond`、腰の高さと揺れ `hipLowMm`・`bounceMm`・`swayMm`、腕 `armSwing`・`elbow`、リボン `ribbonLift`・`ribbonSwing`、アホ毛 `curlSway`（0〜2） | — |
| 操縦の動き、ボタンとレバー | `cockpit/source/pilot.py`、操縦席の形は `station.py`（軽い版は `mini_geometry.py`・`mini-pair.ts`） | — |

- `maid.glb` の骨・動き・メッシュの名前を変えたら、私服も `maid/outfits/build.sh` で作り直します。私服は `maid.glb` の形と動きに合わせて裾を計算しています。
- 歩幅と歩調を変えたら、背景の側の `../eumenes_background_theme/src/parts/steps.ts` も同じ値にします。違うと足が滑ります。
- `gait/bake.py` は、読む GLB が決まった版かを SHA-256 で確かめます。`rig` より前の段を変えたら、その値も書き換えます。
- 裾のひだは谷で面が交わらないように1段目の細分化を確定しています。長さと折り返しは `skirt.py` の `plate`・`hem`・`panel` で変えます。
- 造形の検査は `verify.py`・`geometry.py`・`inspect_mesh.py`・`joints.py`、原図との重なりは `renders.py` と `compare.py`（執事は `render.py`・`fit.py`・`sheet.py`・`parts.py`）です。

## 移さなかった物

確認の画像と動画、途中の版、web-blender の画面を使うビューアと検査、制作中の写実版のメイドさん（`AI-Maid-san-Photoreal`）は移していません。web-blender 側のファイルはそのまま残っています。
