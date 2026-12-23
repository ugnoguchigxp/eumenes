# AI研究室の部屋

会話の背景テーマ「AI研究室」で使っていた部屋の原本です。テーマは2026-12-24に外し、書き出した絵とモデルも消しました。原本だけを、部屋を作り直すときのために残しています。

| ファイル | 中身 |
| --- | --- |
| `AI-Lab-LowPoly.blend` | 部屋の原本（Blender 5.3.1）。形、7種の質感、27灯の照明、街、ホログラム、ロボットアーム。質感と照明はここにしかない |
| `layout.json` | 部屋の寸法と、書き出すカメラ（40 mm）の位置 |
| `bake.py` | Blender の中で動く。昼と夜の部屋を描き、動く物と部屋の形を取り出す |
| `bake.ts` | `day.avif`・`night.avif`（昼夜の部屋の絵）と `outlook.glb`（街・ホログラム・アーム）を作る |
| `bake-room.ts` | `room.glb`（部屋の形だけ。色と照明はない）を作る |

## 書き出し方

`packages/backdrops` で走らせます。できた物は git に入らない `verification-reports/ai-lab/` に出ます。

```sh
blender=../../models/avatars/tools/blender.ts
out=verification-reports/ai-lab
METAL=1 bun $blender -b scripts/ai-lab/AI-Lab-LowPoly.blend --python-exit-code 1 -P scripts/ai-lab/bake.py -- $out
bun $blender -b scripts/ai-lab/AI-Lab-LowPoly.blend --python-exit-code 1 -P scripts/ai-lab/bake.py -- $out room
bun scripts/ai-lab/bake.ts
bun scripts/ai-lab/bake-room.ts
```

絵の大きさは `bake.py` の `resolution_x`（1920）、カメラは `layout.json` で変えます。

## 外したテーマを見るには

外す前のコードと素材は、git のコミット `b1fa384a` の `packages/backdrops/src/themes/ai-lab/` にあります。メイドさんの専用の動き4本（基板の作業、投影の点検、手を止める、足の踏み替え）の作り元は、同じコミットの `models/avatars/maid/gait/lab.py` です。設計の記録は[作業と移動](../../../../spec/avatar-ai-lab-maid-2026-12-20.md)と[素材](../../../../spec/avatar-ai-lab-assets-2026-12-20.md)にあります。
