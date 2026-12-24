# モデルと絵の作り元

背景に出る生き物などを、式から作り直すためのスクリプトです。鳥と海の生き物は、2026-12-23に別のリポジトリ（web-blender）の git に入っていない作業フォルダから移しました。AIメイドさん・執事・操縦席の作り元は、Eumenes の `models/avatars/` にあります。

| 場所 | 作る物 | 作り直し方 |
| --- | --- | --- |
| [`creatures/`](creatures/GUIDE.md) | 海の動物・サンゴ・海綿・クジラの骨50点と、海草の絵（`src/parts/creatures/assets/`） | `bun creatures/make.ts <ID>…`、海草は `bun creatures/plants_webp.ts` |
| [`birds/`](birds/README.md) | 鳥7種（使っているのは飛ぶ5種。`src/parts/birds/assets/`） | `bun birds/make.ts [ID…]` |
| [`ai-lab/`](ai-lab/README.md) | AI研究室の部屋の原本 `AI-Lab-LowPoly.blend`（Blender 5.3.1）と、その書き出し。テーマ「AI研究室」は2026-12-24に外したので、**いまはどの画面でも使っていない**。部屋を作り直すときのために残している | `ai-lab/README.md` |
| `megacity/` | 巨大都市の通りの小物 | `make.ts` の先頭 |
| `steamtown/` | 石造りの古い町の小物13点（`src/parts/steamtown/assets/`） | `make.ts` の先頭 |
| `ringtown/` | 宇宙ステーションの小物20点（野菜4種、蔓、低木と花、藻の培養塔、台車、灯籠、検査の門、組み立て中のモーター、寝台、ポンプ、案内の端末、消火器の箱、水槽の岩、展示の模型3種。`src/parts/ringtown/assets/`。1点 16,000 バイトまで） | `make.ts` の先頭 |
| `craft/` | 宇宙旅行の小惑星4点と砕けた月（`src/parts/craft/assets/`。1点 22,000 バイト、砕けた月だけ 40,000 バイトまで） | `make.ts` の先頭 |
| `hangar/` | 整備ドックの機体31点（`build.py`）と小物16点（`goods.py`。砲塔、操作卓、椅子、固定具、ホース、台車、扉、制御盤など）、廃棄所の14点（`wrecks.py`。座った機体、残骸、くず鉄の山、塊、クレーンの爪）（`src/parts/hangar/assets/`。1点 40,000 バイトまで） | `make.ts` の先頭 |

`steamtown/`・`ringtown/`・`craft/` は、作って、詰めて、寸法と大きさを確かめる所を [`props.ts`](props.ts) で共用します。

`creatures/`・`birds/`・`hangar/` は [`workshop.ts`](workshop.ts) を通して Blender を動かします。

- **このMacで同時に動く Blender は1つだけ。** ほかの Blender が終わるまで待ち、メモリーか時間の上限を超えたら止めます。`verification-reports/models/STOP` という名前のファイルを置くと、起動しなくなります。
- 途中の物（圧縮前の GLB、`.blend`、確認の写真）は作業フォルダ `packages/backdrops/verification-reports/models/<birds・creatures・hangar>/` に出ます。git の対象外で、消してもかまいません。
- 上限に収まった物だけが部品の `assets/` へ写ります。見て悪ければ、git で前の物に戻せます。

2026-12-23に全部を作り直して確かめました。50点のうち42点・海草の絵・鳥5種は、使っているファイルと1バイトも違いません。小さい魚8点（`sardine` `lanternfish` `reef-fish-1`〜`3` `bream` `rattail` `tuna`）は、作った後で共用の道具を直したため、色の絵だけがわずかに変わります（並べて見分けがつかない差）。使っているファイルは元のままです。
