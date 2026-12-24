# 背景テーマの部品

会話背景のテーマ（車窓・散歩・海中探索など）を組み立てるための、three.js 向けの部品です。空・雲・山・火山・水・沢と滝・木・下草・林の床・岩・岩壁・建物・古い造り物・錆と付着・草と花・道・霧・砂丘・魚群・海の生き物・鳥・巨大都市の通り・宇宙船・時刻と天候・雨と雪・ビジョンがあり、新しいテーマはこの中から要るものだけを使います。テーマの見え方は[アバター](avatar.md#背景テーマ)、部品化の設計と今後の段は[設計書](../spec/avatar-scenery-parts-2026-12-22.md)にあります。

場所は `packages/backdrops/src/parts/` です。この文書のファイル名は、断りがなければここから数えます。パッケージの構成と、外から読める入口は[パッケージの説明](../packages/backdrops/README.md)にあります。

## 決まり

- 部品はテーマを知らない。テーマは他のテーマを知らない。`packages/backdrops/test/parts-boundary.test.ts` が import を読んで確かめる。
- 1つの部品は「数値の表（`kinds.ts`）→ 形の計算 → 描画の入口（`three.ts`）」に分かれる。形の計算は three.js も画面も使わないので、固定試験や Web Worker、three.js を使わないテーマ（飛行）からも呼べる。
- 単位はメートル、+y が上。
- 乱数は使う側が渡す。同じ番号からは同じ形ができる。
- 作ったものは `dispose()` で消す。
- 1秒近くかかる計算は Web Worker で行う（`making.ts` の `makeAll` と `serve`）。Worker を足したら、試験用の一覧 `packages/backdrops/browser/files.ts` にも書く。
- 計算の結果をブラウザに取っておくときは、Worker の中で `keeping.ts` の `keeping(名前)` を使う。Worker のコードが変わると前の分は使われず、消える。[決まりと容量](../spec/avatar-theme-switching-2026-12-23.md#3-取り置きの決まり)

## 一覧

| 部品 | 入口 | 渡すもの | 返るもの |
| --- | --- | --- | --- |
| 時刻・季節・天候 | `climate/clock.ts` の `createSceneryClock()` | 選択（`SceneryChoice`）と経過秒 | その時の光と天候の値（`Atmosphere`）。切り替えは6秒かけてつなぐ。風の強さ（`wind`、m/s）も入り、風の波と流れた距離は `climate/wind.ts` で出す |
| 陸の光 | `climate/three.ts` の `createClimateUniforms()`、`climate/glsl.ts` の `common` | `Atmosphere` | 材質に入れる uniforms と、光・かすみ・濡れ・積雪の GLSL |
| 空 | `sky/three.ts` の `createSceneSky(renderer)`・`createSceneStars()` | 太陽と月の状態 | 空を描く uniforms、色を拾う地図、星 |
| 空と雲と遠い山を半分の細かさで描く | `sky/half.ts` の `createHalfSky(renderer, sky, material)` | 空の材質 | 場面に入れる mesh と、毎コマの `render` |
| 雲 | `clouds/sky.ts` の `createSkyClouds(renderer)` | 見る向き・場所・天候 | 雲の絵 |
| 見下ろす雲海 | 同じ物の `renderSea(view, 幅, 高さ, sea)`（`sky/half.ts` からも呼べる） | 雲の上面の高さと厚み、縮める倍率、雲を入れない場所、地面までの距離の絵（`CloudSea`） | [雲海](#雲海) |
| 山 | `mountains/three.ts` の `createSceneMountains(renderer, stock, made)` | 山の種類と番号の一覧 | 地面の高さの uniforms と、空に描く遠い山並み |
| 火山 | `volcano/index.ts` の `createLavaTextures(...)`・`createFountains(gl)`・`createPlumes(...)`・`createCraterFire(gl)`、`craterGlsl`・`lavaGlsl`（three.js を使わない WebGL2 向け） | 山の部品の高さと並び（`Layout`）、目の場所、時刻 | [火山](#火山) |
| 水 | `waters/three.ts` の `createSceneWaters(renderer)` | 水の種類（`waterKinds`） | 波と泡の uniforms |
| 木 | `trees/stock.ts` の `treeStock()`（木のすぐそばを通るテーマは `closeTreeStock()`）、`trees/kit.ts` の `createTreeKit(...)` | 木の並び（1本が8個の数値） | 幹・葉・影・遠くの札 |
| 岩壁 | `crags/shape.ts` の `wall`・`stack`・`limb`・`columns`、`crags/three.ts` の `createSceneCrags(...)` | 足元の線と高さ、割れ方（`Breaks`）、苔と潮の量 | [岩壁](#岩壁) |
| 下草 | `undergrowth/three.ts` の `createSceneUndergrowth(...)` | 種類（`undergrowth/kinds.ts`）と、1株8個の数値 | [下草と林の床](#下草と林の床) |
| 林の床と光の筋 | `woodland/floor.ts` の GLSL、`woodland/shafts.ts` の `createSunShafts(...)` | 場所、画素の大きさ | [下草と林の床](#下草と林の床) |
| 遠い林 | `woodland/canopy.ts` の `createCanopy()` と `canopyGlsl` | 場所、見る向き、1画素の大きさ、葉の落ち方 | [遠い林](#遠い林) |
| 沢と滝 | `streams/shape.ts` の `layStream(...)`、`streams/three.ts` の `createSceneStreams(...)` | 流れの線、水面の高さ、幅 | [沢と滝](#沢と滝) |
| 霧・水しぶき・潮吹き | `mist/three.ts` の `createSceneMist(...)` | かたまりの場所と動き方（`Puff`） | [沢と滝](#沢と滝) |
| 古い造り物 | `works/shape.ts` の `beam`・`block`・`rope`・`archRing` など、`works/three.ts` の `createSceneWorks(...)` | 端から端まで、太さ、材料 | [古い造り物](#古い造り物) |
| 雨・雪・窓の水滴 | `weather/three.ts` の `createWeather(renderer, glass)` | `Atmosphere` と見る側の速さ | 場面を描いたあとの仕上げまで |
| 岩 | `rocks/scatter.ts` の `scatter(...)`、`rocks/three.ts` の `createSceneRocks(...)` | 種類・置き方・地面の高さ | [岩](#岩) |
| 建物 | `buildings/town.ts` の `layBlocks(...)`、`buildings/three.ts` の `createSceneBuildings(...)` | 地区・長さ・奥行き | [建物](#建物) |
| 草と花 | `grass/uniforms.ts` の `createMeadowUniforms()`、`grass/three.ts` の `createGrass(...)`、`grass/glsl.ts` の `meadowGround(verge)` | 季節、道の端の位置、地面の高さ | [草と花](#草と花) |
| 道 | `paths/lay.ts` の `layPath(...)`、`paths/three.ts` の `createScenePaths(...)` | 道筋、舗装の種類、道ばたの地面の色 | [道](#道) |
| 砂丘 | `dunes/three.ts` の `createSceneDunes(renderer)`、`dunes/index.ts` の GLSL | 見る場所 | [砂丘](#砂丘) |
| 魚群 | `shoal/three.ts` の `createSceneShoals(...)` | 群れの並び、見る場所、水中の光、いちばん多いときの数 | [魚群](#魚群) |
| 海の生き物 | `creatures/load.ts` の `tryCreature(id, make)`、`creatures/poses.ts` の `createPoses(...)`、`creatures/glsl.ts` | 生き物の名前（`creatures/kinds.ts`） | [海の生き物](#海の生き物) |
| 鳥 | `birds/three.ts` の `createSceneBirds(...)`、three.js を使わないテーマは `birds/passing.ts` と `birds/poses.ts` | 来かた（`Passage`）、土地ごとの種類と下にある物の高さ（`Haunt`）、目の場所と動き（`Watcher`） | [鳥](#鳥) |
| 巨大都市の通り | `megacity/three.ts` の `createSceneMegacity(...)`、`megacity/load.ts` の `loadProps()` | 道（`Road`：場所・向き・勾配・地区）、空（`SceneSky`） | [巨大都市の通り](#巨大都市の通り) |
| 宇宙船と施設 | `craft/three.ts` の `buildCraft(kind, design)` | 種類と番号 | [宇宙船と施設](#宇宙船と施設) |
| 錆と付着 | `corrosion/three.ts` の `createCorrosion(...)`・`createBarnacles(...)`、`corrosion/glsl.ts` の `corrosionGlsl(...)` | 機能の入切と量 | [錆と付着](#錆と付着) |
| ビジョン | `post.ts` の `createBackdropPost(renderer, look)`、`weather/three.ts` の `createWeather(renderer, glass, look)`、`vision/three.ts` の `createVisionPass(renderer)`、three.js を使わないテーマは `vision/picture.ts` | いまのビジョン（`Look`）、カメラ、目の場所 | [ビジョン](#ビジョン) |
| 影 | `sun-shadows.ts` の `createSunShadows(renderer, uniforms, map)` | 影の地図の大きさ | 影を落とすものを入れる `casters` |

## 岩

岩は、かたまりを平面で切って作ります。切った面がそのまま形になるので、1つの岩は多くて90頂点、岩の山は多くて170頂点です。種類ごとに、1つの岩が4形、積み重なった山が3形あり、向き・大きさ・高さ・明るさを変えて使い回します。形は最初に使うときに作られ、4種類で約40 ms です（`fieldstone` を足す前の値）。

| 種類 | 見え方 |
| --- | --- |
| `granite` 花崗岩 | 角の丸い灰色の岩。黒い粒 |
| `basalt` 玄武岩 | 角の鋭い、背の高い暗い岩 |
| `sandstone` 砂岩 | 平たい赤茶の岩。層ごとに段がつく |
| `limestone` 石灰岩 | 淡い灰色の丸い岩。穴としみ |
| `fieldstone` 野の石 | 道端や草地に半ば埋まった、低くて丸い石。散歩の自然が使う |

| 置き方 | |
| --- | --- |
| `single` | 1つだけ |
| `heap` | 崩れて積もった山と、まわりへ転がった石 |
| `outcrop` | 地面から生えた岩場。傾きと割れ目の向きがそろう |
| `pebbles` | 小石を散らす |

```ts
const rocks = createSceneRocks({
	uniforms,
	// 岩は色・凹凸の向き・粗さを出し、光はテーマが当てる
	light: /* glsl */ `
${common}
vec3 lit(Rock rock, vec3 world) {
	float sun = max(dot(rock.normal, uSunDir), 0.0) * uSunStrength;
	return rock.colour * (uSkyAmbient * rock.open + uSunColour * sun);
}`,
});
const heap = scatter({
	kind: "granite",
	pattern: "heap",
	at: [12, -30], // 中心の x と z
	across: 6, // 全体の幅
	ground: (x, z) => land.height(x, z),
	random,
});
const group = rocks.place(heap);
scene.add(group); // 動かしてよいが、回さない
rocks.clear(group); // 使い終わったら
```

岩の上に何かを置くとき：

- `topAt(rocks, x, z)`：その場所で一番上の岩の面の高さと向き。岩がなければ `null`。描いた面と同じ三角形から求めるので、ずれは1 mm 以内。
- `pointsOn(rock, count, ground, random)`：地面から出ていて上を向き、上に岩がかぶさっていない面に、むらなく散らした場所。

自分の描き方を持つテーマは、`rockShape(kind, number)` の形と `rockGlsl(kind)` の表面だけを使えます。影は、`geometryOf(rocks)` を影用の材質で `casters` に入れると落ちます。

## 岩壁

割れ目で分かれた塊を、ずらして押し出した岩の面です。切り通し・滝の後ろ・海の崖・沖の岩・岩のアーチを同じ物で作ります。

```ts
const rock = crag();
// 足元の線に沿って進むとき、左を向く面（flip で右）。少しずつ作れる
for (const _ of wall(rock, feet, { block: [2.4, 1.6], push: 0.8, step: 0.3, seed })) await rest();
const crags = createSceneCrags({
	uniforms,
	kind: "granite", // 岩の表面（../rocks）
	soft: 0.68, // 角の丸さ
	light: `${placed}\n${weatheringGlsl({ moss: 0.95, turf: 0, tide: 0 })}`,
});
scene.add(crags.build(rock));
```

| 形 | |
| --- | --- |
| `wall` | 線に沿った崖。`lean` で倒す |
| `stack` | 1つで立つ岩。沖の岩、積み重なった岩 |
| `limb` | 線のまわりを囲む岩。アーチ |
| `columns` | 六角の石柱が並ぶ壁 |

- `wall`・`stack`・`limb` は少しずつ作る generator です。1歩は数ミリ秒なので、歩いている間に作れます。まとめて作るときは `whole(...)` に渡します。
- 面の向きは進む向きで決まります。裏返すと黒く見えるので、`crags.test.ts` が全部の面を確かめます。
- 苔・地衣・水の筋の模様は、場所の3つの座標から決まります。どちらを向いた面でも引き伸ばされません。`weatheringGlsl` は `rockGlsl` の後に置きます。
- `lit(rock, world, grown)` の `grown` は、苔と草が生えるかを決める面の向きです。岩の三角形の向きをそのまま渡すと、苔が三角形に見えます。角を丸めた向きを渡します（省くと `rock.normal`）。
- 壁は、後ろの地面より必ず手前に立てます。地面が前に出ると、岩の代わりに地面の粗い絵が見えます。散歩は `stage.ts` の `faceOf` で、地面の実際の断面を測り、`Foot` の `back` に「高さごとに、足元からどれだけ奥か」を渡します。`back` の無い壁は `lean` の1つの傾きで倒れます。
- `Foot` の `rough` は、塊の出っ張りをその足元だけ弱める割合です（省くと1）。滝の水の後ろや橋の入口のように、岩が前に出てはいけない所で使います。
- `weatheringGlsl` の `moss` は苔、`turf` は棚の草、`tide` は波で黒くなる高さ（m）です。

## 雲海

飛行の「雲海」と同じ雲を、自分の地面の上に重ねます。`renderSea` が半分の細かさで雲を描き、使う側が、その絵を地面の手前と奥に分けて場面へ重ねます。散歩の `nature/cloud-sea.ts` が見本です。

- `land` には、画面の各点の地面までの距離の逆数を赤に入れた絵を渡します（0 は何も無い所）。雲は地面で止まります。地面を輪に分けて描くテーマは、**内側の輪がある所を外側の輪から抜いて**測ります。抜かないと、粗い地面の縁が雲にまっすぐな線で出ます。
- `small` は飛行の雲を何分の1に縮めるかです。飛行のままの大きさ（数 km）では、谷が雲の切れ間に入って何も見えないことがあります。散歩は5です。
- `clear` は雲を入れない場所（目からの x・z と、雲が濃くなり始める距離・満ちる距離）です。歩く人の足元に雲を入れないために使います。

## 木

`treeStock()` が16本の型（形・葉の絵・樹皮の絵）を作り、`createTreeKit(...)` がそれを並べて描きます。

- 一部の種類しか使わない場所は、`closeTreeStock([])` のように最初に要る型の番号だけを渡します（省くと16本すべて）。残りは、必要になったときに `kit.want(番号の並び)` で頼みます。別スレッドで育ち、`kit.come(一度に受け取る数)` を呼んだときに描けるようになります。`come` は、頼んだ物がそろったら `true` を返します。まだ無い型の木は `kit.has(番号)` で見分け、一覧から外します。最初の分を作れなければ `come` が失敗を投げ、歩き始めた後に作れなかった型は、次に頼まれたときに作り直します（3回まで）。
- 葉の絵は、1枚の大きな絵に種類ごとのます目を取ってあり、届いたますだけを書き足します。
- 遠くの札（`trees/far-glsl.ts` の `cardVertex`）は、4方向から描いた木の絵を1枚見せ、次の向きへ移る所では2枚を混ぜます。`aAt.w` は、木の高さ（m）です。`#define GONE` を付けて `uCardGone`（最初の木が終わる距離と、最後の木が終わる距離）を渡すと、木ごとに少しずつ違う距離で、2.5 m の間に溶けて消えます。色は `cardFragment(woods)` です。影の地図を渡すと、幹が木陰で暗くなり、葉の模様の繰り返しも目立たなくなります。影の地図の無いテーマは `cardFragment()` とします。

- `plant(trees, x, z, { ahead, about }, drawn)`：木の一覧を作り直します。`x`・`z` は目の位置、`about` は次に作り直すまでに目がどの向きへでも動く距離、`ahead` は x の向きへ進む距離（m）です。**次の作り直しまでに動く分を必ず渡します**。足りないと、枝や葉がまとめて現れます。散歩は2 mごとに `about: 2`、車窓は10 mごとに `ahead: 10` です。
- `drawn` から後ろの木は、影だけを落とします。
- 距離ごとに何を描くかは `trees/nearness.ts` の表だけで決まります。シェーダーも同じ表を使うので、距離を変えるときはここだけを直します。
- 木から12 m より近くを通るテーマは、`treeStock()` の代わりに `closeTreeStock()` を渡し、カメラを置いたあと毎コマ `closeUp(camera)` を呼びます。どの樹種の札も、同じ場所に立つ立体の小枝へ葉1枚・花1輪ずつ替わります。呼ばないテーマでは札のままで、費用も増えません。
- 立体の小枝の形（約38 MB）は、`closeTreeStock()` を使う画面がなくなって1分で解放されます。`createTreeKit` が使用中の印を付け、`dispose()` で外すので、**`dispose()` を必ず呼びます**。GPU側は、1分見えなかった形から順に手放します。
- 立体の小枝の形は3段（`fine`・`plain`・`coarse`）で、どこまで近いとどの段か、同時に何本までかは `nearness.ts` の `close` にあります。上限を超えるほど枝が集まると、入れ替わる距離が縮み、遠い方が札のまま残ります。
- 樹種の葉は `spray`（花は `flowers`）に**実寸で**書きます。形は3通りです：葉（枚数・長さ・幅の比・輪郭・葉柄）、針葉の束（束の数・針の長さと太さ・1束の本数）、花（花序の数・花の大きさ）。札の絵も立体も、同じ小枝の元データ（`sprigs.ts`）から作られます。葉の輪郭は `blades.ts` の表に足します。
- 実寸の葉は、遠くでは細かすぎて薄く見えます。`far` に、絵の濃さ（`cover`）と明るさ（`light`）を書くと、縮んだ絵と地面の影がその値になります。
- 同じ絵を使う樹種どうしは、札の縦横の比をそろえます（立体の小枝も共用するため）。試験が確かめます。
- 型は16本が上限です（樹種の表と遠景の絵の大きさ）。いまちょうど16本です。
- 近づいても、枝と葉の位置と長さは変わりません。葉の2枚目の面は溶けて現れ、細い枝と短い枝は細い線から太くなります。
- `createTreeKit(..., { sheds: true })` で、近くの木から花びらと葉が舞い落ちます。`plant` に `base`（原点が土地のどこにあるか）も渡し、毎コマ `blow(light, clock, still, vision)` を呼びます。`light` は `Atmosphere` です（`wind` と `rain` を使います）。`still` では毎回同じ絵になり、`vision` が `"none"` 以外の間は描きません。`sheds` を渡さないテーマでは何も作られません。
- `createTreeKit(..., { finer: 2 })` で、遠くの木の絵を縦横2倍の細かさにします。絵の板が30 m ほどの近さから見えるテーマ向けです。GPU の記憶は約22 MB から約90 MB に増えます。
- `until`（m）を渡すと、本物の木はその距離から1 m の間に現れます。札には `uCardNear` を `until` より `GOES + 1` m 小さく渡します。札は `uCardNear` までの `GOES` m（4 m）で溶けて消えるので、入れ替わりで跳びません。
- `woods`（影の地図）を渡すと、林の中を歩くテーマとして、幹の根元に苔が生え、幹に影が落ち、葉の奥の影が明るめになります。遠くの札には、近くの木と同じ小枝の絵から葉の濃淡が付きます。
- 何が、いつ、どれだけ散るかは `trees/shed.ts` だけで決まります。樹種の `year`・`spray`・`flowers` から出すので、樹種を足しても書き足すものはありません。落ちる速さ・枚数・見える距離もここの表です。
- 1枚の位置は時刻の式で決まり、前のコマの位置を覚えません。木の一覧を作り直しても、原点を移しても跳びません。覚えるのは直前12秒の風と雨だけで（`climate/wind.ts` の `createPast`）、舞っている間に天候が変わっても、離れた時の風のまま落ちます。
- `bun x playwright test browser/trees.spec.ts`（`packages/backdrops` で実行）が、歩いた1秒の間に木だけで絵が変わる量を測り、上限を超えると失敗します。

設計と実測は[木へ近づいたときの描き方](../spec/avatar-tree-closeup-2026-12-23.md)と[散歩の桜並木](../spec/avatar-walk-cherry-avenue-2026-12-23.md)、[全樹種の実寸の葉](../spec/avatar-tree-leaves-2026-12-23.md)にあります。

## 建物

街は「地区 → 通りと街区 → 敷地 → 建てるもの → 箱・屋根・円柱の並び」の順に決まります。窓・部屋・看板の絵は形を作らず、壁の面に描きます。陸の光は部品が当てます（窓の映り込みと夜の明かりが空の色と一体のため）。

地区は `office`（オフィス）・`shopping`（商店）・`dense`（密集）・`redevelop`（再開発）・`suburb`（郊外）・`country`（田園）の6つです。工場は別の部品です（下の「工場の設備」）。

```ts
const out = createWriter();
// 長さ120 m、奥行き60 m の街区。場所と向きはここで付ける
const here = out.turned({ at: [x, ground, z], yaw });
const lots = layBlocks({
	from: 0,
	to: 120,
	front: [2, 4], // 手前の端から最初の敷地まで
	back: 60,
	district: "suburb",
	urban: () => 0.4, // 街の込み具合。0〜1
	random,
});
// 隣どうしを見比べて、型・階数・看板を決める
planTown(lots, { near: () => true }).forEach((plan, i) => {
	if (plan) building(here, plan, createRandom(lots[i].seed));
});

const buildings = createSceneBuildings({ uniforms, shadow: shadowMap });
const town = buildings.build(out.values);
scene.add(town.group);
shadows.casters.add(town.casters);
buildings.clear(town); // 使い終わったら
```

- 街は x に沿って並び、手前の通りが +z 側、奥が −z 側です。`turned` は重ねて使えます。
- `planTown` の `near` が `true` を返す敷地は、手すり・室外機・配管まで形で作ります。遠くの建物は `false` にします。
- 1つの区間の敷地は、まとめて `planTown` へ渡します。壁の続く隣に、同じ型の4〜6階のビルや同じ絵の看板が並ばないように決めるためです。
- 看板は `signs.ts` が決め、絵は `sign-sheet.ts` が1枚の版下（2048×1024）に描きます。`planTown` の `sight`（目の高さと、奥へ1 m ごとに見える高さ）を渡すと、広告塔は手前の建物に隠れない屋上にだけ立ちます。渡さなければ、最前列だけです。
- 庭の木は `out.trees` に入ります。木の部品へ渡します。
- 建てられない敷地（川・線路・斜面）を飛ばす判断は、使う側がします。
- `surroundings` に GLSL を渡すと、テーマの明かりや床の模様を足せます。車窓は駅とトンネルの灯り、ホームの床と天井に使っています（`train/station-light.ts`）。

### 工場の設備

`layPlant` が区間に設備を並べ、`raise` が1つずつ形にします。業種は `steel`（製鉄）・`chemical`（化学）・`storage`（倉庫とタンク）・`workshops`（町工場）の4つです。

```ts
const yard = { out: createWriter(), works: works(), vents: [] }; // 箱と円柱、回転体、湯気の出口
for (const unit of layPlant({ from: 0, to: 120, trade: "steel", random }))
	raise(yard, unit, createRandom(unit.seed));

const town = buildings.build(yard.out.values);
const round = createSceneWorks({ uniforms, light }).build(yard.works); // タンク・冷却塔など
```

- 手前（+z 側）ほど低く、高い設備は奥の列に入ります。
- `vents` は湯気の出口です（x・y・z と口の半径）。湯気の絵は車窓の `train/steam.ts` が描きます。

## 草と花

草原は、近くの草株と、草が届かない遠くの地面の絵がひと続きに見えるように、地面の材質と草の mesh の両方で描きます。どちらも同じ季節の値を読みます。道に沿った草原を前提にしているので、道の中心からの距離を渡します。

| 季節 | 草 | 花壇の花（道から少し離れた群れ） | 道ばた |
| --- | --- | --- | --- |
| 春（4月中ごろ） | 低い若草、たんぽぽ | 菜の花、ネモフィラ | |
| 夏（7月） | 背の高い緑、ねこじゃらし、ハルジオン | ひまわり、紫陽花 | |
| 秋（10月） | 枯れはじめ、すすき | コスモス | 9月後半は彼岸花 |
| 冬（1月） | 刈り株 | | 水仙 |

```ts
const VERGE = 1.8; // 道の中心から、道ばたが終わって草原が始まる所まで
const meadow = createMeadowUniforms();
// 陸の光・空の地図・影の値と、季節の値
const uniforms = { ...climate.uniforms, ...sky.map, ...shadowValues, ...meadow.uniforms };
const grass = createGrass({ uniforms, verge: VERGE, shadow: shadowMap });
scene.add(grass.mesh);

// 毎コマ
meadow.set(light); // Atmosphere。季節・雪の高さ・雨
grass.update({
	eye: [x, z],
	forward: [dx, dz],
	base: [baseX, baseZ], // 場面の座標の原点。動かさないなら [0, 0]
	ground(x, z, into) {
		into[0] = land.height(x, z);
		into[1] = distanceToPath(x, z); // 道の中心からの距離
		into[2] = 0; // 木の下なら1
		into[3] = 1; // 草が生えるなら1、道や水の上は0
		return true; // 地面がまだできていない所は false。あとでもう一度聞かれる
	},
});
```

地面の材質には `meadowGround(VERGE)` を入れ、`meadowGround(...)` の色を使います。足もとは `grassFloor` の草の敷き藁を重ねます。書き方は見本の `showMeadow` にあります。

- 株は目の近くだけに立ちます。届く距離は草の背丈で決まり、10〜22 m です（`grass/glsl.ts` の `REACH_MIN`・`REACH_MAX`）。その先は `meadowGround` の色が続けます。
- 花壇は、道の中心から `verge` + 約22 m までに出ます。道のない草原では、どこでも同じ距離（例えば `verge + 5`）を返すと、全体に花壇が散ります。
- 地面を作り直したときは `grass.reset()` を呼びます。

## 下草と林の床

羊歯・笹・低い木・ススキ・野の花3色・葦・睡蓮・松葉の束の10種です。14 m 四方の区画ごとに1回で描き、遠い区画は少ない葉で描きます。株が10 m から 6 m へ近づく間に、その葉から残りの葉が開きます（`shape.ts` の `plantFrom`）。種類ごとに見える距離（`kinds.ts` の `reach`。羊歯・笹・松葉 24 m、低い木 26 m、野の花 30 m、ススキ・睡蓮 36 m、葦 40 m）があり、その先は地面の色で続けます。春の背丈は、夏の背丈に `spring` を掛けた値です（ススキ 0.2、羊歯 0.36、野の花 0.5）。冬の背丈は同じように `winter` を掛け、`withers` はその種類のうち冬に枯れ色になる割合です。

```ts
const undergrowth = createSceneUndergrowth({ uniforms, light });
// 1株が8個の数値：x, y, z, 大きさ, 向き, 番号（0〜1）, 明るさ, 背丈
const group = undergrowth.place("fern", plants);
for (const { mesh } of group.patches) scene.add(mesh);
undergrowth.season(1.5); // 枯れ方・花・背丈は季節で決まる（kinds.ts の plantAt）
undergrowth.show(group, "fern", x, z); // 目の場所。近い区画と遠い区画を入れ替える
```

林の床は GLSL だけです。`litterGlsl` の `forestFloor` は1枚ずつの落ち葉、`mossGlsl` は苔、`cobblesGlsl` は丸石です。`createSunShafts` は、葉の間から落ちる光の筋を影の地図から描きます。

GLSL が `noise2`・`fbm2` を何度も呼ぶときは、`climate/noise-map.ts` の `mapped(...)` で包むと、計算の代わりに1枚の絵から読みます。模様は計算した物と別なので、草の株と色をそろえる所には使いません。

## 遠い林

木を描かない距離の林を、地面の色だけで木の頭の並びに見せます。形は増えません。`createCanopy()` は、木の頭16×16個の高さ・番号・中心までのずれを入れた1枚の絵です。

- `canopyAt(p, view, mu, grain, bare)`：場所 `p` で見える木の頭を返します。`view` と `mu` は見る向き、`grain` は1画素の大きさ（m）、`bare` は葉の落ち方（0〜1）です。手前の木が奥の木を隠すように、見る向きへ絵をずらして読みます。
- `grain` が 0.35 m を超えると少しずつぼかし、2.4 m で平らな色に戻します。戻さないと、遠くでちらつきます。
- 林の境では、木の頭の中心で「立つか立たないか」を決めます。画素ごとに決めると、頭が途中で切れます。
- 急な斜面では、地面でなく立てた面に木の頭を並べます。

散歩の `nature/shaders.ts` の `wooding` と `crownColour` が見本です。

## 沢と滝

`layStream` に、上流から下流への点（場所・水面の高さ・半分の幅）を渡します。水面の傾きから、さざ波・段の泡・滝の筋が決まります。滝も同じ線で、点の間を急に下げるだけです。

`createSceneMist` は、漂う霧・噴き上がる水しぶき・横に長い霧の3通り（`mist/kinds.ts` の `ways`）を描きます。

海と池は `waters/open.ts` の `createOpenWater(...)` です。車窓と散歩が使います。

## 古い造り物

板・樹皮・白く枯れた木・石・煉瓦・綱・鉄・鋼・白塗り・灯り・屋根・白く塗った鋼板・コンクリート・赤い塗装・海に立つコンクリートの15種の材料で、形を1つの入れ物へ足していきます。石橋・板の橋・杭と綱・灯台・石灯籠・枯れ木は、この組み合わせです。

```ts
const built = works();
beam(built, [0, 1, 0], [3, 1, 0], [0.2, 0.3], { stuff: "plank" });
rope(built, [0, 1, 0], [3, 1, 0], 0.2, 0.02, { stuff: "rope" }); // たるみと太さ
const mesh = createSceneWorks({ uniforms, light }).build(built);
```

- 白塗り（`whitewash`）は、`seed: 1` で汚れの少ない白になります。
- 海に立つコンクリート（`mole`）は、`seed` に水面の高さを渡すと、水際が濡れて海藻の色になります。
- 灯台は `works/lighthouse.ts` の `lighthouse(works, 足元, 向き, 大きさ, 白く保つか)` で、散歩の入り江と車窓の海が使います。防波堤の先の小さな灯台は `pierLight` です。

## 道

車道と、人が歩く道です。舗装は4種類あり、車道の横の歩道にも、草原などを通る1本の道にも使えます。雨で濡れて空を映します。雪は、車道では車の通った跡、1本の道では人の歩いた跡だけ薄くなり、車道の横の歩道には一面に積もります。陸の光は部品が当てます。

| 舗装 | 見え方 | 1本の道のとき |
| --- | --- | --- |
| `asphalt` アスファルト | 車道より細かい粒の、淡い灰色 | 幅2 m、縁石あり |
| `tiles` タイル調 | 20×10 cm のブロックを半分ずつずらして敷く | 幅2 m、縁石あり |
| `stones` 石畳 | 大きさのそろわない切り石。目地と、人の踏まない端に苔 | 幅1.8 m、縁石あり |
| `earth` 土 | 踏み固められた真ん中が淡く、端は暗い。小石が混じり、雨で水たまりができる | 幅1.1 m、縁石なし。草が端から入り込む |

車道は2車線で、継ぎ当て・ひび・タイヤの跡・白線があります。左右それぞれに、歩道（`pavement`）・側溝（`ditch`）・何もない道ばた（`verge`）を選べます。中央線は破線・黄色の実線・白の実線、側溝はふたの有無を、場所ごとに変えられます。

```ts
const shape = footpath("stones"); // 車道は { ...countryRoad, left: "pavement" } など
const line = pathThrough([[-24, y0, 9], [7, y1, -2], [70, y2, -14]]); // 通る場所。x, y, z
const paths = createScenePaths({
	uniforms, // 陸の光・空の地図・影の値と、beside が読む値
	shape, // 車道なら pavings: ["tiles"] のように、歩道の舗装も渡す
	shadow: shadowMap,
	// 道ばたの地面の色。道の端へ入り込む。草原なら道端の草
	beside: `${meadowGround(VERGE)}
		vec3 pathside(vec2 p, float pixel) {
			vec3 weeds = vergeTurf();
			return mix(weeds, grassFloor(weeds, p, pixel), matSeen(pixel));
		}`,
});
const mesh = paths.build(layPath(line, () => footpathSection(shape)));
scene.add(mesh);
paths.clear(mesh); // 使い終わったら

// 地面は、道の下で沈め、道の端で道の高さに合わせる
const bed = createBed(line, shape);
const y = bed.ground(x, z, land.height(x, z));
bed.nearest(x, z).away; // 道の中心からの距離。草の部品へ渡す
```

車道の断面は、場所ごとに変えられます。

```ts
layPath(points, (p) =>
	roadSection(countryRoad, {
		bank: 0.03, // 曲がりでの傾き。右へ1 m で下がる高さ
		line: Line.yellow,
		lidded: true,
		paving: p.s < 1200 ? "tiles" : "asphalt",
	}),
);
```

- 車道では、歩道に使う種類を `createScenePaths` の `pavings` に全部入れます。入れた種類だけがシェーダーに入ります。1本の道では、その道の舗装が入るので省けます。
- 1本の道の途中で舗装を変えられるのは、縁石の有無と幅が同じときだけです（このときも `pavings` に全部入れます）。石畳から土の細道へ変えるときは、道を2本に分けて端を合わせます。
- `pathThrough` は通る場所を滑らかにつなぎ、約1 m ごとの点にします。進路を自分で決めるテーマは、`PathPoint` の並びをそのまま渡します（散歩）。道幅よりきつい曲がりでは、内側の縁が折れ重なります。
- 高さ `y` は道の中心線の高さです。まわりの地面は、1本の道で5 cm、車道で18 cm 低くなります。歩く人の足もとは `surfaceAt(shape, u, bank)` で求めます。`bank` は車道だけに効きます。
- `createBed` は道の点を全部調べます。長い道では、近くの点だけを渡します。
- 進路の決め方は散歩だけのものです。部品には入っていません。
- `strewn: true` を渡すと、道の上に散る物（落ち葉・草・砂）をテーマの GLSL が決めます。`beside` に `vec3 strewn(vec3 colour, vec2 p, float pixel)` を書き、土地の値4つ（`vOwn`）を道筋の点ごとに渡します。

## 砂丘

果てのない砂漠です。大きな砂丘3種類（波・背・三日月）と小さな砂丘を重ね、所々に岩場が立ちます。最初の1回だけ、別スレッドで数秒かけて作ります。

```ts
const dunes = createSceneDunes(renderer);
dunes.make(() => start(), () => giveUp()); // 途中で消すときは dispose() だけでよい
// 毎コマ。すべて絶対位置（メートル）。原点は場面の座標の原点
dunes.aim(eyeX, eyeZ, originX, originZ);
dunes.land.heightAt(x, z); // 計算側の高さ。make が終わってから
```

材質には `dunes.uniforms` と、`landNoiseGlsl`・`bendGlsl`（`noise.ts`）、`duneLandGlsl`・`sandSkinGlsl`（`dunes/index.ts`）をこの順で入れます。

```glsl
vec2 q = vWorld.xz + uDunesAt;
vec2 dx = dFdx(q), dy = dFdy(q);
float bare, dunes;
vec3 land = dunesAt(q, dx, dy, bare, dunes); // 高さと傾き
Sand sand = sandSkin(vec3(q.x, vWorld.y, q.y), land, bare, dunes, dx, dy, footprint, 1.0);
// sand.colour（線形の色）と sand.normal に、テーマが光を当てる
```

- `heightAt` と `dunesAt` は同じ高さを返します。地面の mesh は、どちらで作ってもかまいません。
- `createSceneDunes` は画像を WebGL へ直接送るので、送ったあとに `renderer.resetState()` を呼びます。
- three.js を使わないテーマは、`createDuneTextures(gl, ...)` をそのまま使います（飛行）。
- オアシスとヤシの木は飛行だけのものです。部品には入っていません。

## 火山

`volcano/` は、[山の部品](../spec/avatar-mountains-2026-12-22.md)が作る円錐の山（`built: "cone"` の種類）を火山にします。火口に溜まる溶岩と水、山腹を流れる溶岩、噴泉、火口の炎、噴煙を受け持ち、three.js は使いません。使っているのは飛行の「火山地帯」です。

山の形は4つあり、`mountainKinds` から選びます。頂上の開き方は `mountains/summits.ts` にあります。

| 種類 | 形 |
| --- | --- |
| `volcano` | 整った円錐。頂上に丸い火口 |
| `gullied` | 雨に深く刻まれた円錐 |
| `breached` | 片側が崩れ落ちて馬蹄形に開き、その中に新しい火口ができた山 |
| `caldera` | 陥没した崖の輪と平らな床。床の上に新しい円錐 |

`neck` は、火山が削られて芯だけ残った岩の塔です（`built: "neck"`）。火口はないので、火山としては扱いません。

活動の段階は5つで、区画の番号から式で決まります。隣り合う火山は必ず違う段階になり、ページ（`stages.ts` の `stageAt`）とシェーダー（`stageIn`）は同じ式を使います。

| 段階 | 火口 | 噴煙 | 山腹の溶岩 |
| --- | --- | --- | --- |
| `erupting` 噴火中 | 波立つ溶岩、噴泉、炎 | 灰色で太い。風下に灰の雨 | 熱い |
| `lake` 溶岩湖 | 黒い板と光る割れ目 | 白っぽく薄い | 熱い |
| `cooling` 冷えかけ | 固まりかけた湖 | 白く細い | 割れ目だけ赤い |
| `steaming` 噴気 | 空の火口 | 細い湯気 | 冷えた跡だけ |
| `asleep` 休火山 | 水 | なし | 薄れた跡だけ |

| 入口 | 渡すもの | 返るもの |
| --- | --- | --- |
| `craterOf(height)` | 山1つの高さ | 火口の場所と床の高さ |
| `ventsNear(layout, craters, x, z, reach)` | 並び、火口、場所（絶対座標の m） | まわりの火口。近い順に、場所・溜まった面の高さ・段階 |
| `createLavaTextures(gl, count, anisotropy)` | 火山の数。`make` に高さと番号 | 溶岩の通り道の絵。Web Worker で作る |
| `craterGlsl(layers)`・`lavaGlsl` | 山の一覧のうち、どれが火山か | 地面のシェーダーに入れる GLSL。`hollowAt`（火口と溜まった面）、`volcanicAt`（溶岩の跡）、`runRelief`（溶岩の盛り上がった縁）、`runLight`・`lakeLight`（溶岩の光） |
| `cinderAt(x, z, tx, tz, up)`・`cinderGlsl` | タイルの中の場所とタイルの番号、山裾からの高さ（m） | 小さな噴石丘の高さ。山裾から220 m より上には立たないので、火口の中には出ない |
| `createFountains(gl)` | 「噴火中」の火口、目の場所、時刻 | 深さのある絵に噴泉を足す |
| `createCraterFire(gl)` | 同じ | いちばん近い1か所の炎。`burn` で進め、`draw` で足す |
| `createPlumes(gl, { air, airUniforms, noises })` | 雲の部品のノイズ（`createClouds(...).noises`）と空気の式 | 雲の絵と同じ形の噴煙 |

地面のシェーダーは、山の GLSL（`rangeGlsl`）と `noise.ts` の `noised`・`noisedIn`・`hash2`・`shows`、時刻 `uTime` を先に持っている必要があります。火口の炎は、ビジョン Flame と同じ流体の計算（`vision/fire.ts`）を、火口のまわりの四角の中だけで、粗い網で行います。使う側が `FIRE_REACH` を先に定義すると、炎の高さを世界の大きさで決められます。

## 魚群

群れは1匹ずつ周りを見て泳ぎます。動きは別スレッドで計算し、画面は届いた並びを描くだけです。魚の形・色・尾の動きは[海の生き物](#海の生き物)のモデルです。

| 魚 `fish` | 見え方 | ふつうの長さ |
| --- | --- | --- |
| `sardine` | 銀色の細い魚 | 0.2 m |
| `lantern` | 暗い体に青い光の点が並ぶ深海魚 | 0.12 m |
| `reef` | 礁の魚3種。青い縞、黄色の斜め縞、緑に赤い筋 | 0.17 m |
| `bream` | 体高のある赤い魚 | 0.34 m |
| `rattail` | 尾が細く伸びた深海魚。0.38 m より短いものは淡い色 | 0.62 m |

| 動き `mood` | |
| --- | --- |
| `travel` | そろって1方向へ進む |
| `ball` | 玉になって回る |
| `reef` | それぞれ好きな方へ泳ぐ |
| `hover` | 流れに頭を向けて、床の近くにとどまる |

```ts
const shoals = createSceneShoals({
	uniforms, // light が読む値
	light: {
		// 体の頂点ごとに計算する分。varying で下へ渡す
		vertex: "void fishLight(vec3 world, vec3 fromEye) { ... }",
		// fish.colour（本当の色）・normal・silver（鏡のように映す度合い）・glow（自分の光）に水中の光を当てる
		fragment: "vec4 fishLit(Fish fish, vec3 fromEye) { ... }",
	},
	room: { sardine: 1100, lantern: 0, reef: 0, bream: 0, rattail: 0, tuna: 0 },
});
scene.add(shoals.group);
await shoals.load(); // room が 0 でない魚のモデルを読む

// 毎コマ
shoals.update({
	here: plans, // 今いる群れ（ShoalPlan）。key が同じなら続きを泳ぐ
	floorUnder: (plan) => undefined, // 群れの下の床の高さ。なければ床を気にしない
	craft: { x, y, z, vx, vy, vz }, // よけて通る相手
	hunters: new Float32Array(0), // 逃げる相手の x, y, z
	view: { x, y, z, wide }, // 目の場所と、1 m 先での画面の半分の幅。近い魚を細かい形で描く
	time,
	step, // 前のコマからの秒。0 なら止まった絵で、別スレッドを使わない
});
```

- 水面は y = 0 です。魚は −0.5 m より上へ出ません。
- `room` を超えた分は描きません。読めなかったモデルの魚も描かず、警告を1回出します。
- 体長が画面の幅の4%より大きく見える魚だけを細かい形（198〜574三角形）で、ほかは粗い形（44〜84三角形）で描きます。
- `put("tuna", data, count)` は、自分で動かした魚を描きます。`"tuna"` は `put` だけで使う種類です。海中のまぐろがこれです。

## 海の生き物

Blender で作った動物・サンゴ・海綿・クジラの骨50点（`creatures/assets/*.glb`）を読み、1回の描画でたくさん描くための部品です。名前・頂点と大きさの上限・動きの一覧は `creatures/kinds.ts`、作り方と決まりは[設計書](../spec/avatar-undersea-animals-2026-12-23.md)にあります。

| | |
| --- | --- |
| `tryCreature(id, make)` | 1つを読んで検査し、近い形・遠い形・絵・骨を `make` に渡して、その結果を返す。読めない時と `make` が失敗した時は、読んだ物を捨て、警告を1回出して `undefined` |
| `createPoses(rig, motions, builds)` | 骨の動きを小さな絵に書き写す。`builds` は体の太さや、ひれの長さの違い |
| `poseGlsl` | 頂点シェーダーに入れる。`poseAt(動き, 体格, 位相)` がその瞬間の行列を返す |
| `bumpGlsl` | 断片シェーダーに入れる。凹凸の絵で法線を曲げる |

```ts
const material = await tryCreature("dolphin", (creature) => {
	const poses = createPoses(creature.rig!, ["swim"]);
	return new ShaderMaterial({
		uniforms: { ...poses.uniforms, uSkin: { value: creature.colours } },
		vertexShader: /* glsl */ `
${poseGlsl}
attribute vec4 aAt; // 場所と長さ
attribute float aPhase; // 動きのどこか。0〜1
void main() {
	vec4 at = poseAt(0.0, 0.0, aPhase) * vec4(position, 1.0);
	gl_Position = projectionMatrix * viewMatrix * vec4(aAt.xyz + at.xyz * aAt.w, 1.0);
}`,
		fragmentShader, // 色は uSkin から読み、光はテーマが当てる
	});
});
```

- 長さは1で、頭が +x、背が +y です。海底に立つものは足元が y = 0 です。
- 骨のあるものの `position` は詰めた数なので、`poseAt` の行列を掛けて初めて正しい場所になります。
- 使い終わったら `creature.dispose()` と `poses.dispose()` を呼びます。

## 鳥

背景の空をときどき通る鳥です。Blender で実物大に作った5種（`birds/assets/*.glb`、1羽24〜27 KB）で、遠くから見るための粗い形です。設計と確認の記録は[設計書](../spec/avatar-birds-2026-12-23.md)にあります。

| 種類 | 飛び方 | 目からの距離（いちばん近い所） |
| --- | --- | --- |
| `kite` トビ | 1〜2羽。めったに羽ばたかず、輪を描く | 55 m |
| `crow` カラス | 1〜4羽。羽ばたき続けてまっすぐ | 38 m |
| `sparrow` スズメ | 5〜12羽。翼をたたむたびに沈む波のような飛び方 | 14 m |
| `gull` カモメ（冬羽） | 2〜6羽。羽ばたきと滑空を半々、ときどき輪を描く | 42 m |
| `blacktail` ウミネコ | 2〜7羽。同じ | 42 m |

```ts
const birds = createSceneBirds({
	uniforms, // 陸の光（climate/three.ts）と空の地図
	passage: {
		gap: [22, 60], // 次の群れまでの秒
		most: 2, // 同時に何群れまで
		reach: 210, // これより遠いと見えない（近づくと小さくなって消える）
		distance: 1, // 種類ごとの距離に掛ける
		crowd: 1, // 群れの大きさに掛ける
		slope: [0.05, 0.32], // 画面の中の高さ（目からの高さ ÷ 距離）
		along: 0, // 目と一緒に運ぶ割合。速い乗り物だけ0より大きくする
	},
	seed,
});
scene.add(birds.group);

// 毎コマ
birds.update(
	{ eye, forward: [1, 0], half, velocity: [vx, vz] }, // half は画面の横幅の半分の角度
	{
		birds: { crow: 1, sparrow: 2 }, // 来る割合。書かない種類は来ない
		lively: aboutIn(light), // 0〜1。夜・雨・雪・霧で減る
		top: (x, z) => heightThere, // そこに立つ物の、いちばん高い所
	},
	dt, // 0 なら止まった絵
);
```

- 通り道は来る前に決めます。画面の外か見えない遠さから入り、下の物を越え、`near × distance` より近くへは来ません。よい道がなければ来るのを見送ります。
- 目が向きを変えて近づきそうになると、8秒前から道を譲ります。`along` が0より大きいときは、目と一緒に向きも変わります。
- 1種類を1回の描画で描きます。骨の姿勢は毎コマ計算して小さな絵に書き、頂点シェーダー（`birds/glsl.ts` の `birdPose`）が引きます。同時に48羽までです。
- ファイルを読めないときは鳥なしで続けます。
- 使っているテーマの値は `walk/nature/birds.ts`・`train/birds.ts`・`flight/birds.ts` にあります。

## 巨大都市の通り

道なりに歩きながら作り続ける、高い建物に挟まれた通りです。散歩のロケーション「[サイバーパンク](avatar.md#ロケーションサイバーパンク)」が使います。地区は、大通り・裏通り・夜市・ネオン街・岸壁・橋と、屋内の繁華街・駅の8つです。設計と確認の記録は[設計書](../spec/avatar-walk-cyberpunk-2026-12-23.md)にあります。

```ts
const city = createSceneMegacity(renderer, heaven, await loadProps(), road);
scene.add(city.group);
// 毎コマ
city.keep(here, [x, z], whole); // 道のりと目の場所。whole なら周りを一度に作る
city.light(light, clock, camera.position, forward);
weather.render(scene, camera, light, clock, { ...motion, tunnel: city.coveredAt(here) });
```

- `road`（`megacity/kinds.ts` の `Road`）は使う側が作ります。散歩の道筋は `themes/walk/street.ts` の `createStreet(seed, only?)` で、`only` を渡すと1つの地区だけが続きます。
- 街は 24 m ごとの街区で、`keep` は1コマに1街区まで作ります。前 190 m は細かい形、480 m までは外形、その先 1,300 m までは塔です。同じ番号からは同じ街になり、戻っても変わりません。
- 看板・貼り紙・路面・店内の文字は、点字のような点を乱数で並べたもの（`marks.ts`）です。1文字は縦3×横2のマス2つで、線は引きません（線をつなぐと漢字やかなに見えます）。車窓の駅と建物の看板、ほかの2つの町の看板も同じです。絵に描くときは `drawMark`、シェーダーの中では `markGlsl` の `markAt` を使います。
- 灯りは光源として置かず、左右の壁の光り方を道沿いの絵2枚（`strip.ts`）に書き、壁・床・濡れた床の映り込みがそこから引きます。看板が増えても画素の負荷は増えません。
- 濡れ・雪・灯り・影は `Atmosphere` の値だけで決まります。晴れの日の床は乾いていて、夜だけ看板の色を鈍く返します。
- 床は地区ごとに違います（`floor-glsl.ts` の `laid`）。シェーダーは、断面の絵の値（`light-glsl.ts` の `sectionAt(s).w`。符号が開いた側、絶対値が地区の番号）で地区を見分けます。
- 目印になる大きな広告は `landmark.ts` です。`sightEnd` が、まっすぐ見て突き当たる家を求め、`facingBoard` がそこに、`gateBoard` が地区の境の門の上に掛けます。
- 橋は `bridge.ts` です。道の点の `lift` が、橋で路面が持ち上がった高さです。道の中央から `DECK`（5 m）より外に置いた物は、岸の高さに置かれます。シェーダーでは `groundAt(s, u)` がその高さを返します。
- 広い地区が狭い地区に変わる所では、`tunnel.ts` が車道・運河・高架の入る口を置きます。奥は `Kind.tunnel` の面に描くので、裏の家と重なりません。両側が開いた地区は `Section.both`、片側ずつの判定は `liesOpen`・`openSides` を使います。
- 屋内の2つは `arcade.ts`（繁華街）と `station.ts`（駅）です。長さ・出入口・手すり・エスカレーターは `hall.ts` にまとめてあります。断面の `Section.roof`（天井の高さ）がある地区は屋内とみなし、端から端まで雨と雪を止めます。シェーダーでは、各 `main()` の初めに `indoors = indoorsAt(s, h)` を入れます。灯りの強さは `uLamps` ではなく `lampsOn()` で読みます。屋内ではどの時刻も灯りが点くためです。
- まっすぐな一区間だけの地区（橋と屋内）は、道筋の `Plan.single` が長さと高さを返します。
- 頭上の灯りの列と布の幕は `festoon.ts` です。布は `Kind.cloth`（無地）と `Sign.cloth`（柄付き）で、`box-glsl.ts` が揺らします。
- 看板の絵は12種です。6種は `signs.ts`、残り6種は `sign-pictures.ts` が起動時に描きます。順に灯る板・色が移る板・絵が入れ替わる広告は、`sign-glsl.ts` の `waking`・`turning`・`advertisement` です。
- 店は8種類です。間口の広い所には、奥行き 8.6〜13 m のコンビニ・洋服店・コーヒーショップ・ドラッグストアが出ます。描き方は `megacity/store-glsl.ts`、棚や服の絵は `store-goods.ts`・`store-wear.ts`・`store-cafe.ts`、絵の置き場所は `store-sheet.ts`、どの店になるかは `shops.ts` の `nextKind` です。
- 繰り返す小物21点（屋台・椅子・テーブル・自動販売機・ごみ箱・輸送ケース・果物の箱・街灯・車止め・配電盤・柵・植え込み・鉢植え・パレットの荷・室外機・突き出した部屋・配管の束・ケーブル・扉・戸の上の灯り・配線の箱）は Blender で作った `megacity/assets/*.glb` です。1点 40,000 バイトまでで、`test/megacity-props.test.ts` が守ります。材質・木目・錆・映り込みは `megacity/prop-glsl.ts`、ラベルや画面の絵は `megacity/prop-art.ts` がその場で描きます。
- 小物は、遠ざかるにつれて粗い形へなめらかに変わります。読み込んだ時に、細かい形の頂点1つずつに粗い形の面で最も近い点を対応させ（`megacity/morph.ts` の `drawnOnto`）、頂点シェーダーが距離に応じて位置・向き・色をその点へ寄せます（`prop-glsl.ts`）。形を差し替える距離では、もう同じ形になっています。この小物の描き方を使う町すべて（巨大都市・石造りの古い町・回る輪の町・格納庫）に効きます。ファイルは増えず、読み込みの計算が町ごとに約 0.2〜0.6 秒かかります。
- 小物を作り直すのは `bun packages/backdrops/scripts/megacity/make.ts [名前…]`、街の中で近くから撮るのは `look.ts [名前…]` です。新しい小物は、`.glb` を書き出してから `kinds.ts` の `propNames` と `load.ts` に名前を足します。名前だけを先に足すと、街全体が読み込めません。
- 地面に立つ物は、置く前に `draft.claim(s, u, 幅, 奥行き)` で場所を取ります。先に取った物があれば `false` が返り、後の物は置きません。必ず立つ物（門・屋台・通路の入口）は `draft.hold(...)` で、ほかに関係なく登録します。順は、門・暗い通路の入口・街灯・屋台・自動販売機・植え込み・車止め・店先の物です。
- 描く場所の原点を移したときは `rebase(x, z)`、道を替えるときは `along(road)`、終わりは `dispose()` です。`loadProps()` の形も一緒に消えます。

## 石造りの古い町

1900年ごろにも、もっと後にも見えるヨーロッパの町です。散歩のロケーション「[スチームパンク](avatar.md#ロケーションスチームパンク)」が使います。通りは、石の商店街 `galerie`・門の続く通り `portes`・坂の路地 `ruelle`・機械の広場 `place`・運河岸 `quai` の5つです。設計と確認の記録は[設計書](../spec/avatar-walk-steampunk-2026-12-23.md)と[見どころと仕掛け](../spec/avatar-walk-steampunk-sights-2026-12-23.md)にあります。

```ts
const road = createTownStreet(plan, seed); // plan は steamtown/kinds.ts
const town = createSceneSteamtown(renderer, heaven, await loadTownProps(), road);
// 雨と後処理。townFinish が、物の接する所の影を持つ
const weather = createWeather(renderer, glass, look, townFinish);
```

- 使い方は[巨大都市の通り](#巨大都市の通り)と同じです。街区を作る・捨てる・原点を移す・影を落とす本体（`megacity/town.ts`）と、道・灯りの帯・床の式を共通に使います。`steamtown/` にあるのは、この町に立つ物と、その描き方だけです。
- 地面は、道の部品の石畳（`paths/surfaces.ts` の `stones`）に、縁石・側溝・水たまりを足したものです。広場だけは扇形に並ぶ小石です（`paving-glsl.ts`）。
- 本体に加える物のうち、どちらの町にも要るもの（足元の小物と湯気、遠い町の選び直し、空気の幕）は `megacity/company.ts` にあります。
- 町に出る通りは `kinds.ts` の `districts` に名前のあるものだけです。作りかけの通りは、ここに足すまで歩く道に現れません。
- 家の高さは勘で決めず、道幅から決まります（`heights.ts`。パリの1784〜1884年の規則）。軒の高さは `Section.eaves` にも書き、日と空の光の式が読みます。
- 丸屋根・塔・街灯・煙突・軒・日よけは、箱か筒に輪郭を与えて作ります。輪郭は `moulds.ts` の表（高さと張り出しの組、最大12片）です。遠くでは片を2つずつまとめるので、平らな蓋の前には片を1対そろえます。そろえないと、遠くで円錐に見えます（`test/steamtown.test.ts` が確かめます）。
- 窓・石積み・手すり・歯車・時計・蔦は、画素ごとの式で描きます（`house-glsl.ts`・`works-glsl.ts`・`wall-glsl.ts`）。1階の柱間が何かは、`house.ts` が1つの数に詰めて渡します（`BAY_KINDS`・`PER_BAY`・`TIMBER`）。
- 坂では、1階の扉と店の足元だけを柱間ごとに路面へ合わせ、上の階は水平のままです。壁は地面の下へ `FOOTING`（0.6 m）伸びています。
- 家の壁・軒・屋根は `house.ts`、家に付く物と店先の物は `front.ts`、通りに立つ物は `street.ts`、門と橋は `spans.ts` です。家は、街灯・門の脚・長椅子などの場所を先に押さえてから置きます（`block.ts` の `fixed`）。
- 突き当たりの塔は `vista.ts`、遠い町は `far.ts`、広場は `square.ts`、運河は `quay.ts`、広場と運河の端を閉じる家は `ends.ts`、飛行船2隻は `airship.ts` です。
- 通りの1回ごとの形（装い）は `sights.ts` です。形を足すときは `wardrobe` のその通りの列に名前を加え、置く側（門と橋は `spans.ts`、広場は `square.ts`、運河は `quay.ts`）が `dressOf(seg)` で分けます。どれにするかは道（`themes/walk/street.ts`）が通りの始まりの位置から決め、同じ通りの前の回とは必ず変えます。直前の通りと同じ形の門も選びません（`setsOf`）。道の乱数を使わないので、形を足しても道の曲がりは変わりません。
- 珍しい物を出す通りは `plan.rare`（次までの m・出す通り）で決まります。最初の1つは、最初に来た「出す通り」に出ます。いまは運河の向こうの大きな輪（`wheel.ts`）だけです。その運河では、輪が見えるよう対岸の家を低くします。
- 町のいっせいの動きは `works-glsl.ts` の `runs()` です。`uClock` から進み具合を返すので、回る物の式はこれを足すだけでそろいます。
- 灯りのまわりの光の玉は `orbs.ts` です。見通しが悪いほど濃くなります。
- 小物13点（樽・木箱・鉢植え・花台・長椅子・カフェの机と椅子・水栓・投函箱・手押しポンプ・石の欄干・扉・係留の腕木）は Blender で作った `steamtown/assets/*.glb` です。作り直すのは `bun packages/backdrops/scripts/steamtown/make.ts [名前…]` です。1点 40,000 バイトまでで、`test/steamtown-props.test.ts` が守ります。
- 壁の式は、まず面（色・傾き・くぼみ・照り）を `Face` に作り、最後に1度だけ光を当てます。石・煉瓦・板・枠の凹凸は `stone-glsl.ts`、当たる光（空・日・街灯・近いランタン2つ）は `light-glsl.ts`、窓の中の部屋と店は `room-glsl.ts` です。新しい壁を描くときは `face_` を埋めて `faced = true` にします。
- 店の棚と品物の絵は `shop-pictures.ts` が起動時に1枚に描きます。店の種類は `trades` に足します。石の粒の傾きは、汚れの絵から `grain.ts` が作ります。
- くり抜きのある種類（手すり・歯車・門など）は、`kinds.ts` の `cut` に入れます。街区の別の列（`Block.signs`）に書かれ、別に描かれます。`discard` を壁の側に書くと、隠れた壁まで計算されて遅くなります。
- 物の接する所の影は `Finish.shade`（`post.ts`）です。奥行きだけから、軒の下・隅・物の足元を暗くします。渡さないテーマでは、奥行きも計算も増えません。ビジョンの間は掛かりません。
- 置く場所が空いているかだけを見るときは `draft.free(...)` です（`claim` と違い、場所を取りません）。

## 回る輪の町

宇宙に浮いて回る輪の内側の町です。散歩のロケーション「[宇宙ステーション](avatar.md#ロケーション宇宙ステーション)」が使います。区画は `lift`・`view`・`homes`・`shops`・`clinic`・`works`・`engine`・`farm`・`water`・`aquaria`・`waterwall`・`woods` の12です。設計と確認の記録は[設計書](../spec/avatar-walk-space-station-2026-12-23.md)にあります。

```ts
const road = createRingRoad(seed); // ringtown/kinds.ts。第2引数に区画名を渡すと、その区画だけが続く
const town = createSceneRingtown(renderer, heaven, await loadRingProps(), closeTreeStock(), road); // 小物は ringtown/load.ts（巨大都市の物と自分の物）、木は trees と同じ。木は Promise のまま渡す（そろう前に、ほかを作り始める）
town.light(indoors.street(light), clock, place, forward, light); // ringtown/hours.ts。屋内の光と天候に直す。最後は外の天候（雨の時に散水する）
const weather = createWeather(renderer, glass, look, ringFinish);
```

- 使い方は[巨大都市の通り](#巨大都市の通り)と同じです。町の本体（`megacity/town.ts`）・店・看板・小物の描き方をそのまま使い、`ringtown/` には、この町に立つ物と、曲げ方と、硝子の向こうの輪と宇宙だけがあります。
- **すべて真っすぐで平らな道に沿って置きます。** 円筒の内側へ曲げるのは頂点の式の最後だけです（`bend.ts` の `ringBent`）。光・影・映り込みは曲げる前の位置で計算します。
- 巨大都市のシェーダーは、文字列の1か所を差し替えて使います（`bentVertex`・`roomLit`・`glazed`・`boarded`・`footed` と、床の灯りの映り込み）。差し替える行がちょうど1つでなければ例外になるので、`megacity/` 側の行を変えたときは `test/ringtown.test.ts` とブラウザ試験が落ちます。
- 輪は閉じています。街区は `番号 % 208` で作り、1周ごとに 4,992 m ずらします。
- 区画を足すときは、`kinds.ts` の `districts`・`ceilings`・`sections`・`accents`、`floor-glsl.ts` の舗装、`block.ts` の `builders` に足し、一組の並び（毎組出す `always` と、組ごとに替わる `turns`）に混ぜて、一組の数 `ROUND` を合わせます。暗い区画は `dims` に明るさを書きます。**区画は今の12種類が上限です**（`sort` が 8.5 に届くと、巨大都市の駅として照らされます）。これ以上は、どれかと入れ替えます。隔壁は隣の区画の天井に合わせて `frame.ts` の `bulkhead` が置きます。
- 木は[木](#木)の部品を縮めて使います。どの種類を何 m に仕立てるかは `planting.ts` の `avenues`、曲げて天井の灯りで照らすのは `grove.ts` です。
- 森の地面は[草と花](#草と花)の部品（`turf.ts`。森の 46 m 手前から描く。近い葉がちらつかないよう、向きのある光を弱め、回り込む光を足す）、水槽の魚は[魚群](#魚群)の部品（`fishes-three.ts`）です。魚の居場所は `fishes.ts` が時刻から計算するので、覚えておく状態はありません。
- 作物・シダ・水草は、薄い箱に1株ずつ描く絵です（`Kind.plant`。種類は `Plant`、絵は `plants-glsl.ts` の `plantAt`）。画素より細かくなる葉は、株の山の形へ移してちらつきを防ぎます。
- 小物20点（レタス・赤い葉物・トマト・豆の一区切り、垂れる蔓、低木とその花、藻の培養塔の台と蓋、台車、灯籠、検査の門、組み立て中のモーター、移動寝台、循環ポンプ、案内の端末、消火器の箱、水槽の岩とサンゴ、展示の模型3種）は Blender で作った `ringtown/assets/*.glb` です。同じ葉や車輪は1つだけ持ち、置く場所の一覧で並べます（`kit.py` の `repeat`）。作り直すのは `bun packages/backdrops/scripts/ringtown/make.ts [名前…]` で、寸法と、1点 16,000 バイトまでの上限は `scripts/ringtown/specs.ts` にあり、作る時と `test/ringtown-props.test.ts` の両方が確かめます。名前は、ほかの町の小物と重ねません（試験用のページはファイル名だけで配るため）。作る手順の共通の部分は `scripts/props.ts` にあり、蒸気の町と同じです。
- 農場と展望の温室の野菜は、近くでは小物、遠くでは板の絵です。替わる距離は `props.ts` の `GROWN`（前 42 m・後ろ 14 m）で、小物を選ぶ `plantsNear` と、板を消す `wall-glsl.ts` の `modelled` が、同じ位置（`uGrown`）から同じ式で決めます。替わる相手のある板は、印（`Plant`）に `MODELLED` を足して見分けます。板は `clumpsIn` の数に区切られ、小物と同じ区切りで1つずつ替わるので、並べる数はこの関数から取ります。麦は株が多いので板のままです。
- 花壇の低木も同じで、`frame.ts` の `bush` が、遠くで見せる葉の箱（`heap`、印は `MODELLED`）と、近くで見せる低木（`shrub`。花の咲く物は `blossom` を重ねる）を同じ所に1つずつ置きます。箱1つに低木1本なので、箱の幅は `CLUMP` の2倍未満にします。
- 水槽の中に置いた小物は、水槽の灯りで照らし、水越しの色で描きます（`bend.ts` の `drowned`。場所だけで決まるので、置く側は何も指定しない）。
- 茂み・花壇・つたは、箱の面に葉を1枚ずつ描きます（`Kind.crop`。種類は `Leaf`、絵は `leaves-glsl.ts` の `leavesAt`、置くのは `frame.ts` の `heap`）。手前の葉から描き、埋まったら打ち切ります。
- **透き間のある物は、壁とは別の並びと材質で描きます**（`RingBlock.airy`。振り分けは `frame.ts` の `listOf`、描くのは `gathered.ts`、シェーダーは `wall-glsl.ts` を `AIRY` で作った物）。作物・茂み・滝・箱の中の丸い管です。円柱のもの（噴水）は `RingBlock.airyRounds` に入り、同じ材質を `ROUND` でも作って描きます。水槽の泡の柱は `RingBlock.bubbles` に入り、1粒ずつ、目の方を向く小さな板で描きます（`bubbles.ts`。柱1本が130粒で、上がるほど大きく、広がる）。葉の式や `discard` を壁の式に混ぜると、葉の無い壁まで遅くなります（住宅地で約1.6倍の時間）。画素を捨てる種類を足すときは `listOf` にも足します。
- 日差しは `sunlight-glsl.ts` です。`sunThrough` が、面から太陽へ延ばした線が天井の硝子を通るかを調べ、`roomLit` を通した全部のシェーダーの光に足します。同じ計算の `sunOn` が、人物・木・草に当たる分を出します。硝子の形を変えるときは `skylights` だけを変えます。
- 区画の突き当たりは `ends.ts`、まん中の目印は `middles.ts`、機械の部品は `machines.ts`、展望の通りの店の側は `views.ts` です。通り道（まん中から 1.25 m）の上 2.45 m より低い所には置きません。
- 散水は `sprinkle.ts` です。管と頭は `frame.ts` の `sprinklers` が置き、まく範囲は `kinds.ts` の `watered` です。
- 水槽と水の壁の光は `aqua-glsl.ts` です。`tankLight` が水中の明るさ、`through` が水を通した色、`netOf` が光の網です。
- 天井の硝子は `kinds.ts` の `skylights`（半幅と、開いた側へのずれ）で決まり、床の映り込みも同じ値を使います。区画を足すときはここにも足します。
- 広場のエレベーターは `lifts.ts` です。かごと扉の行は、看板の番号（`sign`）の欄に `Rides` の番号を持ち、頂点シェーダーが `cabinAt`・`doorsAt` の時刻どおりに動かします。天井より上のかごは、縦穴の絵（`shaftUp`、`shaft-glsl.ts`）が同じ時刻で描きます。
- 硝子の向こうの輪は `outside.ts` が立体の行（1行12数）で並べ、`outside-three.ts` が目の前方 1,440 m と後ろ 192 m だけを描きます。硝子の真上と、展望の窓の前には物を置きません（`test/ringtown.test.ts`）。星・太陽・惑星・月は `space-glsl.ts` の `skyFrom` です。広場の大画面は `buoy.ts` が、同じ輪と軸・港（`outside.ts` の `hubOf`）を別のカメラで 1344×480 の絵に描いた物です。2枚に1度、画面が見える区画にいる間だけ描きます。
- 水プラントの池は共通の水の部品（`waters`）です。水の種類 `basin` と、天井灯・硝子・壁・タンク・滝の映り込みとタイルの底は `pond-glsl.ts`、波を動かすのは `ponds.ts`（池の見える所にいる間だけ）です。池・タンク・滝の寸法は `kinds.ts` の `LAKE`・`VAT`・`FALL` で、置く側と映す側が同じ値を使います。噴水の受け皿は `waters-glsl.ts` の `waterFace` のままです。
- 藻の筒の中身は `algae-glsl.ts` の `algaeIn` です。
- 落ちる水のずれは `falling.ts` の `aside`（落とす）と `thrown`（上げる）が計算します。滝の板（印 `SHEER`）は、頂点シェーダーが同じ式（級数）で角を寄せます。
- 空は描きません。`themes/walk/city-scene.ts` へ `enclosed: indoors` を渡すと、空の描画を省き、天候と人物の光を屋内の値に替えます。

## 機体の並ぶ格納庫

身長 18 m の機体が並ぶ、艦内の格納庫です。散歩のロケーション「[整備ドック](avatar.md#ロケーション整備ドック)」が使います。区画は `gantry`（高い通路）・`floor`（床）・`guns`（砲塔の廊下）・`scrap`（廃棄所）・`command`（指揮所）・`descent`（下りトンネル）・`passage`（連絡路）の7つです。設計と確認の記録、まだ作っていない動く物は[設計書](../spec/avatar-walk-hangar-2026-12-23.md)にあります。

```ts
const road = createTownStreet(plan, seed); // plan は hangar/kinds.ts
const town = createSceneHangar(renderer, heaven, await loadHangar(), road); // 機体と小物は hangar/load.ts
town.light(indoors.street(light), clock, place, forward); // hangar/hours.ts。屋内の灯りに直す
const weather = createWeather(renderer, glass, look, hangarFinish);
```

- 使い方は[巨大都市の通り](#巨大都市の通り)と同じで、町の本体（`megacity/town.ts`）と小物の描き方をそのまま使います。空を描かないのは[回る輪の町](#回る輪の町)と同じ `enclosed: indoors` です。
- 寸法はすべて `kinds.ts` にあります。区画の長さは街区（24 m）の倍数にします。1周の並びは `plan.round` です。
- 格納庫は1つの書き方で、通路と床の両方を作ります。`hall.ts`・`gate.ts`・`stands.ts` は、格納庫の床が道の 12.8 m 下（`DEEP`）にある物として書き、床を歩く区画では `raised` が全部を同じだけ上げます。シェーダーの高さも `levelAt` が同じだけ直します。
- 街区ごとの置き方は `block.ts` が選びます。格納庫は `hall.ts`（壁・天井・クレーン・突き当たり）と `gate.ts`（発進口）と `stands.ts`（機体・階段・外した装甲・床の道具）、廊下は `guns.ts`、廃棄所は `scrap.ts`（炉と鋳造は `smelter.ts`、2つで使う置き方は `lots.ts`）、指揮所とトンネルは `command.ts`、連絡路は `passage.ts` です。最後に、道に近い物から順に並べ替えます。手前の物が奥を隠すので、描く量が減ります。
- 機体は31点（装甲ありの組15点、骨組みの組11点、外した装甲5点）、小物は16点のファイルです。機体は1つの形にまとめず、`machines.ts` の `piecesOf` が「どの部位の装甲が無いか（`off`）・ハッチが開いているか（`open`）」から部品の一覧を返し、同じ場所に並べます。左右のある部品は左だけを持ち、右の `…_right` と、開いたハッチ `hatchopen` は `load.ts` の `withOthers` が読んだ時に作ります。画像は使いません。
- 廃棄所の物は、残骸14点（`wrecks.ts`）と製錬の設備6点（`smelter.ts`）のファイルです。座った機体・残骸・くず鉄の山は、`scripts/hangar/wrecks.py` が同じ機体の部品から組みます。炉・取鍋・鋳型などは `scripts/hangar/smelter.py` です。どこに何を置くかは `scrap.ts` の `lotsOf` が番号から決めます。置き方を足すときは、破片を置いてよい場所も返します。
- 溶かす側は `meltSide` が番号から決め、作業灯の側（`mastSide`）もそれに合わせます。熱い物は `Kind.hot` の箱で、旗に熱さを1〜10で入れます。まわりを照らす2つの光源は `meltsOf` が返し、`yard-glsl.ts` の `yardLight` が足します。歩く人の目線も、`hangar-way.ts` が同じ光源へ向けます。
- 廃棄所と格納庫の床の暗がりは `contact.ts` が、街区を建てる時に物の形から計算します。床に置く物を足しても、書き足す所はありません。暗がりは1枚の絵（`uFloorDark`、384 m で1周）に入り、`floors.ts` が街区を建てるたびに上書きします。
- 廃棄所の錆は[錆と付着](#錆と付着)の `corrosionGlsl` です（`yard-glsl.ts` の `rusted`）。ファイルは塗装の色のままで、シェーダーが、廃棄所にある物だけを錆びさせます。天井と、10〜16 m より先は、同じ模様から細かいひびと剥がれを省いた軽い式 `stained` へ少しずつ移ります。
- 作り直すのは `bun packages/backdrops/scripts/hangar/make.ts [名前…]` です。1点 40,000 バイトまでと、1機の三角形の上限（近 48,000・中 12,000・遠 3,200）は `scripts/hangar/specs.ts` にあり、作る時と `test/hangar.test.ts` の両方が確かめます。通路と床から見えない面は書き出しの時に外すので、**機体の道からの距離（`ASIDE`）を変えたら、`build.py` の `AT` も同じ値にして作り直します**。外した装甲の寸法と、吊り鎖を掛ける4点（`eyes`）は `machines.ts` の `plates` にも書いてあり、ファイルと合わなければ試験が落ちます。機体の足元の暗がりは `wall-glsl.ts` の `FOOT`（機体の中心から足まで）が決めます。
- 箱は分割の無い形なので、曲がる所に置く長い物は、短く切って並べます（`passage.ts` の `along`）。
- 格納庫・上部構造の外側を向いた面には、旗 `Out`（どちらを向いているか）を付けます。窓の外から見えると星空を描くので、先の区画が宇宙に浮かんで見えることがありません。旗は1つの箱に1方向だけなので、ほかの箱は、その内側に収めます（試験が、格納庫の両端から何も突き出ていないことを確かめます）。星空は `space-glsl.ts` の1つの式で、窓の外の全画面の面（`space.ts`）と同じ絵になります。
- 壁のシェーダー（`wall-glsl.ts`）では `discard` を使いません。1か所でもあると、GPU が隠れた面の計算を省けなくなります。
- 頂点には、隅の暗さ（`aLook.y`）、操縦席の灯り（`aLook.z`）、天井灯がどれだけ見えるか（`aLook.w`）を焼いてあります。巨大都市の小物では `aLook.w` は灯りの冷たさなので、`light-glsl.ts` の `machineLit` が読み替えます。
- どの場所にどの状態が立つか、どの装甲を外すか、発進口がどこにあるかは、`bays.ts` の `hallOf` が番号から決めます。割合は `shares` です。
- 光と映り込みは `light-glsl.ts` です。巨大都市のシェーダーの `lightAt`・`hazed`・`streetIn` を、名前を残したまま格納庫の灯りの式に差し替えます（`megacity/swapped.ts`。差し替える所がちょうど1つでなければ例外）。灯りの間隔 `LAMPS` を変えたら、`LAP`（9,216 m）を割り切る値にします。
- 小物より大きい物は、近い形をより遠くまで使います。`createSceneProps` の最後の引数（この町では 32 m と 110 m。渡さなければ 17 m と 46 m）です。格納庫は 96 m なので、中にいる間は一番粗い形に差し替わりません（奥の機体は、その形の近くまで寄っています）。
- まっすぐな区画の途中だけを曲げるには、`Plan.single` の戻り値に `bent: { over, by }`（m とラジアン）を足します。

## ビジョン

画面の「背景テーマ」メニューでは「シェーダー」と呼びます。描き終えた絵を、アニメ（`anime`）・漫画（`manga`）・ホログラム（`hologram`）・線（`wireframe`）・落ちる記号（`code`）・炎（`flame`）・ドット絵（`pixel`）・立方体（`voxel`）・錆びた鉄（`rust`）のどれかで描き替える最後の段です。種類と並びは `parts/vision/kinds.ts` にあります。色と奥行きだけを読むので、テーマの材質は変えません。

```ts
const look: Look = { vision: "none" }; // 選び直しは、この値を書き換えるだけ
const weather = createWeather(renderer, glass, look); // 雨と雪のあるテーマ
const post = createBackdropPost(renderer, look); // ないテーマ。描くたびに view（VisionView）を渡す
// 光のにじみの広さと強さ・薄いにじみを消す度合い・白の上限をテーマで変えるときは、最後に `Finish`（post.ts）を渡す。例：街の `cityFinish`
```

| 渡すもの | 中身 |
| --- | --- |
| `eye`（世界での目の場所。`createWeather` では `origin`） | 場面の原点を動かしながら描くテーマは必ず渡す。無いと、進むにつれて模様が面を滑る |
| `painted`（明るさの差を輪郭にする割合） | 奥行きに現れない物（板に描いた惑星、看板の絵）があるテーマだけ渡す。1つ目が遠く、2つ目が近く。0〜1 |

- `none` の間は、奥行きも残さず、段も足しません。絵はこの部品が無いときと同じです。
- 新しいビジョンは、シェーダーの用意ができてから出ます。それまでは前の見え方のままです。実際に描いたビジョンは `weather.vision`・`post.vision` で読めます。
- 模様の大きさは、距離が2倍になるごとに切り替わり、画面の上ではほぼ同じ大きさに保たれます。
- 炎は、空気と熱の2枚の小さな絵を1コマごとに進めて描きます（`parts/vision/fire.ts`）。前のコマから続くので、時計（`clock`）は秒で進めてください。同じ時計でもう一度描くと、点け直した同じ絵になります。
- 炎は、目の場所と向きが変わっても燃えている物の上に残ります。three.js のテーマでは `fire-three.ts`、飛行では `themes/flight/vision.ts` が、同じ式と手順（`fireSteps`・`fireDraws`）で進めます。
- ドット絵と立方体は、先に小さな絵へ集めてから描きます（`parts/vision/blocks.ts`、three.js のテーマでは `blocks-three.ts`、飛行では `themes/flight/vision.ts`）。立方体の升目は世界の軸にそろうので、`eye` を渡さないテーマでは立方体が景色と一緒に動きません。見えた立方体は、世界の場所を番号にした GPU 上の表（`RGBA32UI`、1024×1024）に色と一緒に覚え、向こう側が見通せるようになるまで残します。時計（`clock`）が進まない絵と、5秒より長くあいた後の絵では、覚えた物を捨てて新しく求めるので、同じ場面は同じ絵になります。整数の絵を割り当てたままにすると、次に同じ番号を普通の絵として読む描画が WebGL エラーで消えます。three.js の外で描くテーマは、描き終えたら外してください（`themes/flight/vision.ts`）。人物の立方体はこの段ではなく、`web/src/domains/avatar-shader-vision/statue.ts` の模型です。
- 漫画は、先に下絵（ならした明るさ・奥行きの逆数・主線・細かい物の多さ）を1枚作り、前のコマの下絵を目の動きに合わせて写し直して混ぜます（`parts/vision/manga.ts`、three.js のテーマでは `manga-three.ts`、飛行では `themes/flight/vision-sketch.ts`）。白黒は小さな揺れも目立つためです。時計（`clock`）が進まない絵と、0.5秒以上あいた後の絵では前のコマを使わないので、同じ場面は同じ絵になります。紙が灰色に沈まないように、漫画の間だけ、最後に明るさを圧縮しません（`post.ts`）。
- アニメは、漫画と同じ下絵を使い、色を残したまま明るさだけを段に分けて線を引きます（`parts/vision/anime.ts`）。ホログラムは、ワイヤーフレームと同じ網を面に敷き、元の絵の明るさを青い光に直します（`parts/vision/hologram.ts`）。
- 錆は、[錆と付着](#錆と付着)の計算を、面の世界の場所で読みます（`parts/vision/rust.ts`）。元の絵の色を「塗装の色」と「当たっている光」に分け、錆にも同じ光を当てます。雲のように空の一部として扱いたい物があるテーマは、`AIRY_AT(uv)`（0〜1）を先に定義します（例：`themes/flight/vision.ts`）。GPU を使わないブラウザー（SwiftShader）では、シェーダーの用意に1分以上かかります。
- 背景が透けるテーマ（光のリボン）では、`covers`（後ろをどれだけ隠すか、0〜1）を返して色と一緒に重ねます。新しい描き方を足すときも必ず `covers` を決めます。
- 人物の Flame は、この段の炎を人物だけの絵に使います（`createVisionPass(renderer, "figure")`、`web/src/domains/avatar-shader-vision/post.ts`）。炎の高さは人物の1mの大きさから決めるので、「胸上」でも全身でも体に合った高さです。
- 物を1つだけ描き替えて重ねるときは `createVisionPass(renderer, true)` を使い、描くときに `figure`（立方体の大きさ、輪郭の細かさ、奥行きの中心）を渡します。人物がこの形です。
- 背景の色と画像に重ねるテーマは、`createBackdropPost(renderer, look, finish, plain)` の `plain` に、ふだんの絵を画面へ直接描く処理を渡します。`none` の間と、選んだビジョンの用意ができるまでは `plain` だけが動き、ドット絵と立方体では何も無い所が透明のまま残ります。渡さないテーマは、これまでどおり全面を塗ります。three.js を使わない光のリボンは、同じ canvas に three.js を重ねてこの形で使っています（`web/src/domains/avatar/ribbons/vision.ts`、パッケージの外からの入口は `@eumenes/backdrops/parts/post`）。
- 奥行きのない、絵1枚だけのテーマには使えません。

## 宇宙船と施設

`buildCraft(kind, design)` は、番号ごとに形・色・外板の模様が違う three.js の Group を1つ返します。同じ番号なら同じ船です。材質は three.js の標準の材質なので、場面のライトで照らします。

| 種類 | |
| --- | --- |
| 施設 | `Station`（宇宙ステーション）・`Colony`（居住筒）・`Gate`（門）・`Swarm`（恒星を囲む集光器） |
| 船 | `Cruiser`（巡洋艦）・`Shuttle`（連絡船）・`Freighter`（貨物船）・`Courier`（快速船）・`Tug`（曳船） |

```ts
const craft = buildCraft("Station", 7);
craft.scale.setScalar(200); // 作ったままでは一番長い辺が2
scene.add(craft);
craft.userData.style; // 選ばれた形の名前
```

- +y が上、−z が前です。`Gate` は開口部の中心、`Swarm` は恒星の位置が原点になり、一番遠い所が1です。
- 消すときは、Group の中の mesh の `geometry` と `material`（貼った絵も）を `dispose()` します。

施設のそばに係留する小物は `buildMoorings(design, things)` で作ります。`things` に種類（`buoy`・`stack`・`scaffolding`・`tanks`・`mast`・`mirror`）・位置・長さ・向きを渡すと、全部をまとめた Group が1つ返ります。位置と長さは施設の半分の長さを1とした値で、`design` に施設と同じ番号を渡すと同じ色になります。

岩は Blender で作ったモデルです（`craft/load.ts`）。`loadRock(name)` が、近く・中くらい・遠くの3段の形を返します。`name` は小惑星4種（`asteroid-a`〜`asteroid-d`、一番長い所が2）と、砕けた月（`shattermoon`、球の部分の半径が1）です。原点は岩の中心で、色は頂点に入っています（`vertexColors: true` の材質で描く）。使い終えたら3段とも `dispose()` します。作り元は `packages/backdrops/scripts/craft/` です。

## 錆と付着

沈没船・船体・配管などの鉄に、錆・塗装の剥がれ・錆ダレ・貫通穴・フジツボ・藻・塩・緑青を重ねる部品です。模様はすべてその場で計算するので、画像も UV も要りません。物体の座標（メートル）で模様を読むため、継ぎ目は出ません。

three.js の `MeshStandardMaterial`・`MeshPhysicalMaterial` に後から足します。光・影・環境光・フォグ・法線マップ・骨・インスタンスはそのまま働きます。

```ts
import { createBarnacles, createCorrosion } from "./corrosion/three";
import { corrosionPresets } from "./corrosion/kinds";

const corrosion = createCorrosion(corrosionPresets["Ship Hull (Waterline)"]);
corrosion.apply(hull.material);
hull.customDepthMaterial = corrosion.depth; // 影も穴を通す
const barnacles = createBarnacles(corrosion, hull, { most: 1500, seed: 7 });

corrosion.set({ weatheringAmount: 0.4, waterlineHeight: 1.2 }); // 次の1コマから効く
corrosion.turn({ corrosionHoles: false }); // シェーダーを作り直す
barnacles.update(); // 量・機能・喫水線・物体の位置を変えたあとに呼ぶ
```

### 機能

錆は常にあります。ほかは1つずつ入切でき、切った機能はシェーダーのコードに含まれません。

| 機能 | 見え方 | 主な値 |
| --- | --- | --- |
| （常にあり） | 暗褐色から橙までの錆。窪みと上を向いた面に多い | `weatheringAmount`・`rustAmount`・`rustScale`・`rustColorDeep`・`rustColorBright`・`bumpStrength` |
| `paintPeeling` | 塗装が白っぽく古び、ひびで欠片に分かれ、欠片ごとに浮いて落ちる。落ちたばかりの所に鈍い地金が出る | `peelContrast` |
| `streaks` | 錆から下へ流れる筋。薄い染みの中に濃い糸が通り、1本ずつ長さ・太さ・濃さが違う。下ほど広がって薄く黄色くなる | `streakIntensity` |
| `corrosionHoles` | 板が抜けて向こうが見える。縁は欠けて明るい錆が出て、板の厚みが見える | `holeThreshold`（1で穴なし） |
| `barnacles` | 群れで付くフジツボ。小さいものは面の凹凸、大きいものは立体 | `barnacleAmount`・`barnacleScale`・`barnacleClusterScale`・`barnacleHeight` |
| `marineSurface` | 糸が垂れた房の藻とその縁の薄いぬめり、濡れ、乾いた塩の粉 | `algaeAmount`・`wetness`・`saltCrustAmount` |
| `waterline` | 水面の上は乾いた錆と塩、境目は藻の帯、下はフジツボと重い腐食 | `waterlineHeight`（世界の高さ、メートル） |
| `verdigris` | 錆の代わりに、銅・真鍮の緑青 | `verdigrisAmount` |

`globalScale` は模様全体の大きさです。1がメートルで作った物に合います。`weatheringAmount` が0なら、どの機能を入れても無傷です。

- 値の変更（`set`）は軽く、毎コマ呼べます。
- 入切（`turn`）は、その組み合わせを初めて使うときにシェーダーを作るため、0.5〜1.2秒かかります。滑らかに消すには、量を0まで下げてから切ります。
- 材質に `aoMap` があれば、窪みとして読み、錆を増やします。
- 法線のない形（面ごとに平らに描く物）では、面の向きから計算します。
- `corrosion.dispose()` で、足した材質はすべて元に戻ります。
- `corrosionPresets` に5つの組み合わせがあります：Clean、Dry Rust、Peeling Industrial、Ship Hull (Waterline)、Sunken Relic。

### 自前のシェーダーで使う

`corrosion/glsl.ts` の `corrosionGlsl(features, values)` が GLSL を返します。`values` を渡すと定数として埋め込み、渡さなければ uniform になります。入口は `corrode(place, colour, metal, rough)` です。海中探索の沈没船は `submarine/wear.ts` でこの形を使い、錆・塗装の剥がれ・錆ダレ・フジツボを入れています。藻や海綿などの付着は `submarine/growth/` が受け持ちます。シェーダー「錆」は、背景では `vision/rust.ts` がこの形で、人物と操縦席では `web/src/domains/avatar-shader-vision/rust.ts` が `createCorrosion` で使います。

`place` に渡す画素の大きさは、画素シェーダーの中で `corrosionPixel(dFdx(p), dFdy(p))` で求めます（`p` は模様を読む座標）。斜めから見る面で、模様がぼけすぎず、ちらつきもしない大きさになります。`corrode` の中では微分を使わないので、頂点シェーダーからも呼べます。遠くから見る大きな物には `corrosionSpeck(p, pixel)` で、距離によらず数画素の大きさに見える粒を足せます。

光が目のそばにだけある場面（潜水艇の灯りなど）では、`slope` で傾けた面が目の反対側へ倒れると真っ黒になります。浅い角度の面では `slope` を弱めてください。

### 負荷

画面いっぱい（1920×1080）を1枚の錆びた面で埋めたときに、何も計算しない面より増える時間です。Apple GPU、2回測った最小値の範囲。

| 状態 | 増える時間 |
| --- | --- |
| 錆だけ | 0.4〜0.5 ms |
| ＋錆ダレ、または＋フジツボ | さらに約0.2 ms |
| ＋塗装、または＋藻・濡れ・塩 | さらに約0.1 ms |
| ＋貫通穴、喫水線、緑青 | 測定の揺れより小さい |
| 全部 | 0.7〜0.9 ms |
| プリセット | Clean 0.4〜0.5、Dry Rust 0.5〜0.7、Peeling Industrial 0.7〜1.0、Ship Hull と Sunken Relic 0.8〜1.1 ms |

`corrosionHoles` は、これとは別に、陰に隠れる面まで計算が必要になります。第1版の見本の場面では、錆だけのときの1.5〜2倍かかりました。穴の要らない物では切ってください。

### 制限

- 立体のフジツボ（`createBarnacles`）は、骨で曲がる物と `InstancedMesh` には使えません。面の凹凸としてのフジツボは使えます。
- 点光源の影は穴を通りません。平行光源とスポットライトの影は通ります。
- 錆は面の色と凹凸だけを変えます。穴の縁を除き、輪郭は変わりません。
- 画素より細かくなる模様は平均の色に近づけて消します。遠くでは、代わりに数画素の大きさの粒を出します。
- 物の角や端の位置は分かりません。角だけが先に錆びることはなく、錆ダレが、錆の見えない上端から始まることがあります。
- 浅い角度から見る面では、模様が横に伸びて見えます。
- Windows（Direct3D）での速さは測っていません。

### 見本で試す

```sh
bun packages/backdrops/browser/corrosion-page.ts
```

`verification-reports/avatar-corrosion.html` に1つのファイルで書き出します。サーバーは要りません。機能の入切、値、プリセット、見る場所を画面で選べます。

## 見本

`packages/backdrops/browser/parts.fixture.ts` は、部品を地面に1つずつ置いて描くページです。サーバーは要りません。

```sh
bun run --cwd packages/backdrops test:browser browser/parts.spec.ts
```

岩4種類の形と置き方、同じ街区を0°・30°・90°に建てた絵、夜の郊外とオフィス街、土の道のある春と秋の草原、舗装4種類の道（晴れ・雨・雪）と車道、砂丘、魚5種類と泳ぐ群れ、宇宙船と施設9種類を `verification-reports/images/avatar-parts/` に出します。種類や置き方を変えて見るときは、`parts.spec.ts` の中で `showRocks`・`showTown`・`showMeadow`・`showDunes`・`showShoals`・`showCraft` に渡す値を変えます。

## 検証

`bun run --cwd packages/backdrops test` に次のファイルを渡します（場所は `packages/backdrops/test/`）。

| ファイル | 確かめること |
| --- | --- |
| `parts-boundary.test.ts` | 部品とテーマの境界、パッケージの外を読まないこと、公開した入口があること、three.js を使うファイル、形の計算が乱数と時刻に頼らないこと |
| `rocks.test.ts` | 穴・裏返りがない、同じ番号で同じ形、底が地面より下、`topAt` と描いた面の一致 |
| `crags.test.ts` | 岩壁・沖の岩・アーチ・石柱と、古い造り物の面が全部外を向くこと |
| `undergrowth.test.ts` | 下草の株が自分の区画に入ること、遠い区画を描かないこと、季節の移り変わりに飛びがないこと |
| `walk-areas.test.ts` | 散歩の「地形」で1つのエリアを選んだときの道：エリアの過不足、区画の順番、広場と運河の端が家並みで閉じること、自然で遠景が替わらないこと、歩き始めがそのエリアの始まる15 m 手前になること |
| `walk-nature.test.ts` | ロケーション「自然」の道200 km分：場面と1つしか無い物の順番、遠景の替わる所、勾配と曲がり、次の場面が隠れること、道の下の地面 |
| `walk-nature-stage.test.ts` | 全部の装いと1つしか無い物を作り、道の上に物が無いこと、橋の上に岩が出ないこと、池と沢の中に木が無いこと、滝の水が岩に隠れないこと |
| `marks.test.ts` | 看板などの文字の代わりの点が、どれも離れていて（つながると線になり字に見える）、枠に収まり、空の列がないこと |
| `buildings.test.ts` | 敷地が重ならない、建物が自分の敷地に収まる、回した街が元の街と同じ形 |
| `grass.test.ts` | 草の高さと枯れ方、月ごとの花、日ごとの変化に飛びがないこと |
| `paths.test.ts` | 断面のつながり、歩道の高さ、道筋、道の下の地面、頼んだ舗装だけがシェーダーに入ること |
| `dunes.test.ts` | 砂丘の形、つなぎ目、計算側の高さ |
| `shoal.test.ts` | 群れの動き方、驚きの伝わり方、同じ番号で同じ群れ、水面から出ないこと、個体ごとのモデルと細かさの振り分け、尾の波の向き |
| `creatures.test.ts` | 海の生き物のモデルが上限に収まること、動きの間も形が崩れないこと、骨の絵が three.js の骨と同じ位置になること、合わないファイルを断ること |
| `megacity-street.test.ts`・`megacity-block.test.ts` | 道の曲がりと勾配、建物が道へ食い込まないこと、すき間、歩く線の空き、街区の境をまたぐ屋根と光、渡り廊下の数、部品どうしの重なり0組、同じ番号から同じ街 |
| `browser/vision.spec.ts` | 目の場所が 512 m の境目を越えても、遠くの網と記号が飛ばないこと |
| `vision.test.ts` | 目の場所を2つの数に分けても誤差が出ないこと、地面の記号の向きがなめらかに変わること、目が動いても炎が燃える物の上に残ること、炎の進み方がコマの間隔に合うこと |
| `megacity-ground.test.ts` | 地面に立つ物どうしが重ならないこと、地区の境の看板が壁の表に出ること、運河の端がふさがること、路地の床、家の間の暗い通路が奥まで通ること、水の上に店が無く、車道の向こうの店の前に歩道があること、車道・運河・線路が行き止まりにならずトンネルに入ること |
| `megacity-landmark.test.ts` | 門の上の広告が1枚ずつあって頭より高いこと、突き当たりの広告が曲がりの外側に出ること、灯りの列と布が歩く人に掛からないこと、ネオン街の壁際の物と湯気が歩く線から離れていること、同じ番号で同じ街 |
| `megacity-bridge.test.ts` | 橋が岸壁の隣に出て、上がって同じ高さに下りること、橋の下も水が続くこと、対岸が岸の高さのままなこと、2種類の橋が出ること |
| `megacity-halls.test.ts` | 屋内の繁華街と駅の出る割合、まっすぐで平らなこと、端から端まで雨が入らないこと、歩く線に物がないこと、壁・屋根・向かいのホームにすき間がないこと、1街区の箱の数 |
| `megacity-boats.test.ts` | 運河の荷船が岸・柱・岸壁の端に当たらず、飛ばずに行き来すること |
| `megacity-props.test.ts` | 小物21点の大きさ・容量・3段の形、距離ごとに置いた数と後始末 |
| `browser/megacity.spec.ts`（`cd packages/backdrops && bunx playwright test browser/megacity.spec.ts`） | 夜市の小雨・昼・夜・雪と、ほかの7地区の小雨・夜・昼・雪が描けて GPU の誤りがないこと、夜の明暗の幅、歩いても捨てても残り物がないこと、原点を移しても同じ絵になること |
| `walk-way.test.ts`・`browser/walk-city.spec.ts` | 街を歩く位置と見る先、見回してもアバターが手すりの内側にいること、壁の光がアバターへ移ること。散歩で街と自然を行き来しても、1つの画面のまま残り物が出ないこと |
| `birds.test.ts` | 鳥のファイルの大きさと羽ばたき、近づきすぎないこと、画面の外から入って跳ばないこと、下の物を越えること、夜と雨、土地ごとの種類 |
| `craft.test.ts` | 番号ごとの違い、同じ番号で同じ船、大きさ、係留する小物、岩5点の寸法と容量、宇宙旅行が読むファイルの合計 |
| `corrosion.test.ts` | 切った機能がコードに残らない、同じ番号で同じフジツボ、群れと喫水線の中だけに付くこと、殻の形、外した材質が元に戻ること |
| `climate.test.ts` | 時刻・天候の切り替え |
| `trees-shed.test.ts`・`browser/trees-shed.spec.ts` | 樹種ごとに散る季節、風の流れの式、出所が樹冠の中にあること。季節外れ・常緑樹・木から遠い所で描画が増えないこと、風が強いほど多く散ること、原点の移し替えと一覧の並べ替えで同じ絵になること、捨てた後に残り物がないこと |
