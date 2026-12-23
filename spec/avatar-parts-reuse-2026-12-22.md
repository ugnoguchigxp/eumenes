# 背景テーマの部品を、1つずつ選んで使える形に直す（実装計画書）

2026-12-23　**計画・未実装**。リポジトリのコードはまだ何も変えていない。変更はメモリー上の試作で確かめた（4章）。

- 行番号と差分の基準は commit `5cd5dfea`（鳥と海の生き物が入った後）。`git show 5cd5dfea:<パス>` で確かめられる。`A/` は `web/src/domains/avatar/`。`A/` の付かない `train/scene.ts` などのパスも `A/` から数える。
- **2026-12-23にフォルダを移した。** 部品は `packages/backdrops/src/parts/`、テーマは `packages/backdrops/src/themes/`、試験は `packages/backdrops/test/`、見本は `packages/backdrops/browser/parts.fixture.ts` にある。この文書のパスは[前後の対応](avatar-backdrops-package-2026-12-23.md#3-構成)で読み替える。`disposeCraft`（3.4）は実装済み。
- 元の設計は[会話背景の部品化](avatar-scenery-parts-2026-12-22.md)、使い方は[背景テーマの部品](../docs/avatar-parts.md)。
- 部品：`A/` の中の、テーマを知らないフォルダ。テーマ：車窓 `train/`、散歩 `walk/`、海中 `submarine/`、宇宙 `space/`、飛行 `flight/`、AI研究室 `ai-lab/`。見本：部品を1つずつ描く試験用のページ `tests/browser/avatar-parts.fixture.ts`。

## 1. 目的と範囲

部品を「three.js 向けオブジェクトアルゴリズムセット」として、新しいテーマを作るときに要るものだけ選んで使えるようにする。再利用の観点のレビューは 52／100 点だった。効きの大きい所から直す。

**利用者と合意した範囲**（2026-12-23）

| 入れるもの | 節 |
| --- | --- |
| 陸の光の GLSL と、空の描画を分ける（建物が読む樹種の番号も、軽いファイルへ替える） | 3.1 |
| 光・空・影の用意を1つの関数にする | 3.2 |
| 庭木を木の部品へ渡す変換 | 3.3 |
| 作ったものを消す方法をそろえ、試験する | 3.4、5.3 |
| 車窓向けの既定値を部品から外す | 3.5 |
| 文書の誤りを直し、例を型検査する | 3.6 |
| 遠い木の札を木の部品へ移し、樹種を選べるようにする（木の描き直しの後。`d8d29879` で commit 済み） | 3.7 |

入れないと合意したもの：別リポジトリ化、パッケージ化、海中の岩の統一、テーマの形の統一、入口の名前の統一（8章）。

**見た目は変えない。** 段1〜4をまとめた前後と、段6の前後で、14場面の絵がどれも同じになることを試作で確かめた（4章）。実装では段ごとに比べる。同じにならなければ、その段は不合格にする（5.4）。

| | 今 | 後 |
| --- | --- | --- |
| 光・空・影の用意 | 3つを作り、影の値3つを手で書く（陸の3か所。海中は自分の光を使うので残る）。空の更新は別に呼ぶ。足りない値は黙って0になる | `createLandLight(renderer, map)` 1回と、毎コマの `set` 1回。足りなければ型エラー |
| 道だけを使うときに付いてくる他のコード | 16ファイル 3,910行 | 4ファイル 405行 |
| 草だけ | 16ファイル 3,910行 | 5ファイル 511行 |
| 建物だけ | 20ファイル 4,875行 | 5ファイル 499行 |
| 木だけ、鳥だけ | どちらも15ファイル 3,694行 | どちらも4ファイル 283行 |
| 建物が植える庭木 | 文書どおりに木の部品へ渡すと並びが違い、動かない | `plantStanding` が並びを直す |
| 遠くの木、樹種 | 札の材質と形を車窓と散歩が別々に作る。いつも全樹種を育てる | 木の部品が作る。使う樹種だけ育てる |
| 後始末 | 宇宙船は消す関数がない。草は植えた株が残る。半分の空は借りた空まで消す | 作った部品が、作ったものだけを消す。描く部品16通りに試験 |
| 文書の例 | 11個のうち1個が型検査に落ち、定義のない名前を使う例もある | 13個すべてが、型検査されるコードと同じ文字列 |

行数を減らすのは配信量のためではなく、1つの部品を使う・移すときに読んで面倒を見る量を減らすため。

## 2. 今の状態

### 2.1 部品ごとに、実行時に付いてくる他のコード

型だけの import を除き、`export … from`・`import()`・`new URL("….ts")` を含めて、部品の全ファイルからたどった。

| 部品 | 自分の行数 | 他のファイル数／行数 |
| --- | --- | --- |
| rocks・clouds・corrosion | 1,226・1,140・1,823 | 2／153 |
| craft・waters | 3,401・1,276 | 1／29・106 |
| creatures | 916 | 0／0 |
| shoal | 1,417 | 5／1,044（`creatures/` の4つと `value-noise`） |
| weather・mountains | 1,399・1,479 | 2／457・3／200 |
| sky | 1,611 | 5／1,293 |
| dunes | 1,707 | 13／1,557 |
| climate | 1,054 | 14／3,440 |
| trees・birds | 5,136・1,122 | 15／3,694 |
| grass・paths | 2,714・1,063 | 16／3,910 |
| buildings | 2,148 | 20／4,875 |

### 2.2 直す所

| 事実 | 場所 |
| --- | --- |
| 建物・草・道の入口は `uniforms: Record<string, IUniform>` を取り、何が要るかが型に出ない | `buildings/three.ts:71`、`grass/three.ts:172`、`paths/three.ts:22` |
| 影は、渡された入れ物に `uShadowMap` が無いと例外になる | `sun-shadows.ts:146,160` |
| 影の値3つを手で書いている（海中は 3.2 の後も残る） | `train/scene.ts:94-96`、`walk/looks.ts:68-70`、`submarine/scene-layers.ts:63-65`、見本 `:187-189` |
| `climate/glsl.ts` は陸の光（`common` `groundNoise` `landLight`、`:6-116`）と空全体の描画（`skyVertex` `skyAlong` `skyFragment`、`:118-254`）の両方を持ち、雲・山・空を import する | `climate/glsl.ts:1-3` |
| `common` が空から要るのは `skyMapGlsl` だけ | `climate/glsl.ts:28`、`sky/dome.ts:238-244` |
| 建物は樹種の番号 `Kind` のために全樹種を読む。番号の表は `trees/kinds.ts:7-16` にある | `buildings/writer.ts:1` |
| 境界の試験は直接の import だけを見る。上の2つを見逃した | `test/parts-boundary.test.ts:105-115` |
| 庭木は `x, 地面, z, 高さ, 向き, 番号, 種類, 明るさ`、木の部品は `型, x, 地面, z, 倍率, 向き, 番号, 明るさ`。変換は車窓にだけある | `buildings/writer.ts:165-166`、`trees/kit.ts:47`、`train/forest.ts:44-54` |
| 遠い木の札の材質と形を2つのテーマが作る。木の部品は場面へ自分で入り、渡された入れ物へ7つの値を書き、全樹種を使う | `walk/looks.ts:135-154,193-223`、`train/ground.ts:45-62,101-136`、`trees/kit.ts:36,200-203,234,245,298-300` |
| 半分の空の `dispose` は、借りた材質と空も消す | `sky/half.ts:109,112` |
| 宇宙船に消す関数がなく、宇宙は別ドメインの `disposeObject` を借りている | `craft/three.ts:35-46`、`space/fleet.ts:21,135,306` |
| 草の `placed()` の形は `grass.dispose()` で消えない（1回ごとに Buffer が5つ残ることを実測） | `grass/three.ts:338-370`、`walk/scene.ts:434-439` |
| 「作ったものは dispose で消せる」を部品ごとの固定試験で確かめる決まりなのに、その試験が無い | 元の設計書 `:52` |
| 車窓だけの前提：窓の水滴の既定が「あり」、空の `uCrop`、空の6つの値をテーマが手で置く、太陽を回す関数が飛行にある | `weather/three.ts:15`、`climate/glsl.ts:242,247`、`train/scene.ts:219-222,340-341`、`walk/looks.ts:78-81,236-239`、`ai-lab/scene.ts:158-164,286-289`、`flight/sun.ts:32-48` |
| 文書の誤り：`shadowValues` の定義がない、`dunes.land` が未作成の場合を考えていない、庭木の渡し方、道の `beside` が持つべき関数 | `docs/avatar-parts.md:122,141,188,229` |
| 空の更新は、テーマが別に呼ぶ（空を描く `render` の中）。光の更新と離れていて、空を描かない使い方では呼び忘れる | `train/scene.ts:321,381`、`walk/scene.ts:326`、`sky/half.ts:93`、見本 `:242` |

## 3. 設計

各節のコードはそのまま置けるもの。段の番号は6章の順番。全部の段を試作してあり、差分は `verification-reports/avatar-parts-reuse/prototype/step1〜6.patch`（`5cd5dfea` に順に当たる）、新しい試験は同じ所の `tests/`、後始末の試験（5.3）は `disposal.ts` にある（git には載らない。無くてもこの文書だけで実装できる）。注釈は、周りのコードに合わせて英語で書く。

### 3.1 陸の光と、空の描画を分ける（段1）

新しい部品 `skyscape/`（陸から見上げる空のひと揃い：空の色、太陽と月、雲、遠い山並み、星）を置き、雲と山を読むのをここだけにする。`sky/` に置かないのは、空だけを使う海中・宇宙・飛行に山と雲を読ませないため。

| ファイル | 中身 | import |
| --- | --- | --- |
| `climate/glsl.ts` | `common`・`groundNoise`・`landLight`（今の `:5-116`） | `import { skyMapGlsl } from "../sky/map-glsl";` だけ |
| `sky/map-glsl.ts`（新） | `MAP_WIDE`・`MAP_HIGH`（`sky/dome.ts:16-18`）と `skyMapGlsl`（`:234-244`）。3つとも `export` | なし |
| `sky/dome.ts` | 上の3つを消す | `import { MAP_HIGH, MAP_WIDE } from "./map-glsl";` を足す |
| `clouds/glsl.ts`（新） | `cloudsOverSky`（`clouds/sky.ts:68-97`） | なし |
| `clouds/sky.ts` | `cloudsOverSky` を消す | |
| `skyscape/glsl.ts`（新） | `skyAlong`（`climate/glsl.ts:126-235`） | `cloudsOverSky`（`../clouds/glsl`）、`TOP`・`skylineGlsl`（`../mountains/skyline`）、`skyGlsl`（`../sky/dome`） |
| `train/sky-shaders.ts`（新） | `skyVertex`（`climate/glsl.ts:118-125`）、`skyFragment`（`:237-254`）。絵の下を切り落とす `uCrop` は車窓のもの | `common`（`../climate/glsl`）、`skyAlong`（`../skyscape/glsl`） |
| `ai-lab/shaders.ts` | 下の `skyFragment` を足す | 上と同じ2つと、`skyMapGlsl`（`../sky/map-glsl`） |
| `buildings/writer.ts:1` | | `import { Kind as Tree } from "../trees/kinds";` |

文字列は1文字も変えない。AI研究室の空だけは、車窓のものから `uCrop` を除いた新しい文字列にする（`uCrop` が1のときと同じ式）。`ai-lab/scene.ts:145` の `uCrop` は消す。

```ts
export const skyFragment = /* glsl */ `
${common}
uniform float uAspect;
uniform float uTanHalf;
uniform float uPitch;
varying vec2 vScreen;
${skyAlong}
void main() {
	vec3 ray = normalize(vec3(vScreen.x * uTanHalf * uAspect, vScreen.y * uTanHalf, -1.0));
	float c = cos(uPitch);
	float s = sin(uPitch);
	ray = vec3(ray.x, ray.y * c - ray.z * s, ray.y * s + ray.z * c);
	gl_FragColor = skyAlong(ray);
}
`;
```

読み先を替える所（これで全部。型検査で確かめた）：

| 名前 | ファイル | 新しい読み先 |
| --- | --- | --- |
| `skyMapGlsl` | `ai-lab/shaders.ts:1`、`flight/shaders.ts:2`、`submarine/shaders/backdrop.ts:1`、`submarine/shaders/surface.ts:2` | `sky/map-glsl`。`flight` と `backdrop` は `skyGlsl` を `sky/dome` から読み続けるので2行に分ける |
| `skyAlong` | `walk/shaders.ts:3` | `../skyscape/glsl` |
| `skyFragment`・`skyVertex` | `train/scene.ts:22`、`ai-lab/scene.ts:19`、`test/clouds.test.ts:11` | `./sky-shaders`、`./shaders`、`../train/sky-shaders` |
| `cloudsOverSky` | `test/clouds.test.ts:2`（`weatherClouds` は今のまま） | `../clouds/glsl` |

`walk/shaders.ts:12-13` の注釈は、空の行き先を `(../skyscape)` に直す。

消すもの：`climate/glsl.ts` の `:1-3` と `:118-254`、`sky/dome.ts`・`clouds/sky.ts` から移した分。古い名前の出し直しは置かない。

### 3.2 光・空・影の用意を1回にする（段2）

`sun-shadows.ts`：`createSunShadows` の `shared` の型を `ShadowUniforms` に替え、中の `!` と `as Matrix4` を外す。計算は変えない。

```ts
/** What `shadowGlsl` reads. */
export type ShadowUniforms = {
	uShadowMap: { value: unknown };
	uShadowMatrix: { value: Matrix4 };
	uShadowStrength: { value: number };
};
export const createShadowUniforms = (): ShadowUniforms => ({
	uShadowMap: { value: null },
	uShadowMatrix: { value: new Matrix4() },
	uShadowStrength: { value: 0 },
});
```

`climate/three.ts` に1行：`export type ClimateUniforms = ReturnType<typeof createClimateUniforms>["uniforms"];`
`grass/uniforms.ts` に1行：`export type MeadowUniforms = ReturnType<typeof createMeadowUniforms>["uniforms"];`

`climate/land-light.ts`（新）：

```ts
import type { Scene, Vector3, WebGLRenderer } from "three";
import { createSceneSky, type SceneSky } from "../sky/three";
import {
	createShadowUniforms,
	createSunShadows,
	type ShadowMap,
	type ShadowUniforms,
} from "../sun-shadows";
import type { Atmosphere } from "./atmosphere";
import { type ClimateUniforms, createClimateUniforms } from "./three";

/** All that the land's light (./glsl.ts), the sky's map and the shadows read. */
export type LandUniforms = ClimateUniforms & SceneSky["map"] & ShadowUniforms;

/** The light, the sky's colours and the shadows of a scene on land. `shadow`: how its shadows' map lies. */
export function createLandLight(
	renderer: WebGLRenderer,
	shadow: ShadowMap,
): {
	uniforms: LandUniforms;
	/** For whatever draws the sky itself (../skyscape/half.ts). */
	sky: Pick<SceneSky, "uniforms">;
	/** The map as given, for the parts that look things up in it. */
	shadow: ShadowMap;
	/** What casts shadows goes in here. */
	casters: Scene;
	/** First in each picture: the light and the sky then, `clock` seconds on. */
	set(light: Atmosphere, clock: number): void;
	/** Then turns the shadows' map to the sun; whether there are shadows to draw. */
	aim(light: Atmosphere, focus: Vector3, origin: Vector3): boolean;
	draw(): void;
	dispose(): void;
} {
	const climate = createClimateUniforms();
	const sky = createSceneSky(renderer);
	const uniforms: LandUniforms = {
		...climate.uniforms,
		...sky.map,
		...createShadowUniforms(),
	};
	const shadows = createSunShadows(renderer, uniforms, shadow);
	return {
		uniforms,
		sky,
		shadow,
		casters: shadows.casters,
		set(light, clock) {
			climate.set(light, clock);
			sky.update(light.sky);
		},
		aim: shadows.aim,
		draw: shadows.draw,
		dispose() {
			shadows.dispose();
			sky.dispose();
		},
	};
}
export type LandLight = ReturnType<typeof createLandLight>;
```

部品の入口の型（中身は変えない。`LandUniforms`・`MeadowUniforms` は `import type`）：

```ts
uniforms: LandUniforms & Record<string, IUniform>; // buildings/three.ts:71、paths/three.ts:22
uniforms: LandUniforms & MeadowUniforms & Record<string, IUniform>; // grass/three.ts:172
```

岩と魚群は `Record<string, IUniform>` のままにする。光の GLSL を使う側が書くので、何を読むかを部品は知らない。

`skyscape/half.ts`（`sky/half.ts` を移す。`train/water.ts:144` の注釈の行き先も直す）：引数を `createHalfSky(renderer: WebGLRenderer, heaven: Pick<SceneSky, "uniforms">, material: ShaderMaterial)` にし、`render` の `heaven.update(view.light.sky)`（`:93`）と、`dispose` の `material.dispose()`（`:109`）・`heaven.dispose()`（`:112`）を消す。借りたものは貸した側が消す。

`skyscape/uniforms.ts`（新）：

```ts
import type { Atmosphere } from "../climate/atmosphere";

/** What skyAlong (./glsl.ts) reads besides the land's light. */
export function createSkyscapeUniforms() {
	const uniforms = {
		uThick: { value: 0 },
		uTower: { value: 0 },
		uHaze: { value: 0 },
		uSnowLine: { value: 9000 },
		uRidgeSea: { value: 0 },
		uRidgeSide: { value: 1 },
	};
	return {
		uniforms,
		/** `shore`: how far there is a sea (0 to 1), and on which side of the way, along z (1 or -1). */
		set(
			light: Pick<Atmosphere, "thick" | "tower" | "haze" | "snowLine">,
			shore: { sea: number; side: number },
		): void {
			uniforms.uThick.value = light.thick;
			uniforms.uTower.value = light.tower;
			uniforms.uHaze.value = light.haze;
			uniforms.uSnowLine.value = light.snowLine;
			uniforms.uRidgeSea.value = shore.sea;
			uniforms.uRidgeSide.value = shore.side;
		},
	};
}
```

呼ぶ側の前後（車窓 `train/scene.ts`。`:81-96` の `createOwnUniforms` からは影の3行を消す）：

```ts
// 前
const heaven = createSceneSky(renderer);
const climate = createClimateUniforms();
const shared = { ...climate.uniforms, ...createOwnUniforms(), ...heaven.map };
const skyUniforms = { ...shared, ...skyline.uniforms, /* uAspect uTanHalf uPitch uCrop */
	uThick: { value: 0 }, uHaze: { value: 0 }, uRidgeSea: { value: 0 }, uRidgeSide: { value: 1 } };
const sky = createHalfSky(renderer, heaven, new ShaderMaterial({ uniforms: skyUniforms, /* … */ }));
const shadows = createTrainShadows(renderer, shared, forest.draws);
/* 毎コマ */ climate.set(light, clock); /* … */ skyUniforms.uThick.value = light.thick; skyUniforms.uHaze.value = light.haze;
/* 片付け */ shadows.dispose(); /* … */ sky.dispose(); renderer.dispose();

// 後
const lighting = createLandLight(renderer, trainShadowMap);
const skyscape = createSkyscapeUniforms();
const shared = { ...lighting.uniforms, ...createOwnUniforms() };
const skyUniforms = { ...shared, ...skyline.uniforms, ...skyscape.uniforms, /* uAspect uTanHalf uPitch uCrop */ };
const skyMaterial = new ShaderMaterial({ uniforms: skyUniforms, /* … */ });
const sky = createHalfSky(renderer, lighting.sky, skyMaterial);
const shadows = createTrainShadows(lighting, forest.draws);
/* 毎コマ */ lighting.set(light, clock); /* … */ skyscape.set(light, { sea: 0, side: 1 });
/* 片付け */ sky.dispose(); skyMaterial.dispose(); lighting.dispose(); renderer.dispose();
```

`/* … */` は今のまま変わらない部分。`shared.uSnowLine`（地面が読む）は残し、空の材質だけが `skyscape` の `uSnowLine` を使う。

そのほかの呼ぶ側（これで全部）：

| 呼ぶ所 | 変えること |
| --- | --- |
| `train/shadows.ts:23-43` | `createTrainShadows(lighting: Pick<LandLight, "casters" \| "aim" \| "draw">, trees: TreeKit["draws"])`。中の `shadows` を `lighting` に。`dispose` は返さない |
| `walk/shadows.ts:41-100` | `createWalkShadows(lighting: 同じ型, trees)`。`update` は今と同じ。`dispose` から `shadows.dispose()` だけを消す |
| `walk/looks.ts` | 車窓と同じ形。`shared` は `{ ...lighting.uniforms, ...meadow.uniforms, uWaves, uBase, uCardNear }`、`:236-239` の4行を `skyscape.set(light, here)`（`here: Place` は `sea` と `side` を持つ）に。返すものに `lighting` を足し、`dispose` の最後を `sky.dispose(); skyMaterial.dispose(); lighting.dispose();` に |
| `walk/scene.ts:103-113,259` | 分割代入に `lighting` を足し、`createWalkShadows(lighting, kit.draws)` |
| `ai-lab/scene.ts` | `createLandLight` は使わない（自分の向きの空を渡し、影を持たない）。`:158-161,163-164` の6つの値を `...skyscape.uniforms` に、`:286-289` の4行を `skyscape.set(sky, { sea: 0, side: 1 })` に |
| 見本 `stage()` | `:182-190` を `const lighting = createLandLight(renderer, map); const uniforms = lighting.uniforms;`、`:232` を消し、`draw()` は `lighting.set(light, 0)` → `lighting.aim(…)` が true なら `lighting.draw()` → `shot()`。返す `shadows` を `lighting` に。`showMeadow` は `const uniforms = { ...lighting.uniforms, ...meadow.uniforms };` |
| `submarine/scene-light.ts:22`、`test/sun-shadows.test.ts:44` | 変えない。今の入れ物が新しい型をそのまま満たす（型検査で確認） |

空の値のうち `uThick` と `uTower` は、雲を平らに塗る AI研究室の空だけが読む（`climate/glsl.ts:175-207` の `#else`）。車窓と散歩は今 `uTower` を渡していないが、渡しても絵は変わらない。

**空の更新の順。** 更新を `lighting.set` の中、つまりコマの最初へ移す。今は、影や遠い木の札の絵を作った後に行われる。どちらも空の色を読まないので、絵は変わらない（4章）。

### 3.3 庭木を木の部品へ渡す（段3）

`trees/standing.ts`（新。何も import しない）：

```ts
/**
 * A standing tree is eight numbers: x, the ground's height, z, its height in metres, its turn, its
 * number, its kind (./kinds.ts) and its shade. Buildings list the trees of their yards so
 * (../buildings/writer.ts).
 */
export const STANDING = 8;
/** Which model a kind and a number come to, and how tall that model is. */
export type TreeModels = {
	modelOf(kind: number, seed: number): number;
	heightOf(model: number): number;
};
/**
 * Adds the tree at `at` of `standing` to `into`, as TreeKit.plant (./kit.ts) takes it. `x`, `ground`
 * and `z` are where it goes in the scene, if not where it is listed.
 */
export function plantStanding(
	into: number[],
	standing: ArrayLike<number>,
	at: number,
	models: TreeModels,
	x = standing[at]!,
	ground = standing[at + 1]!,
	z = standing[at + 2]!,
): void {
	const model = models.modelOf(standing[at + 6]!, standing[at + 5]!);
	into.push(
		model,
		x,
		ground,
		z,
		standing[at + 3]! / models.heightOf(model),
		standing[at + 4]!,
		standing[at + 5]!,
		standing[at + 7]!,
	);
}
```

`train/forest.ts`：`createTreeKit` の次の行に `const models = { modelOf, heightOf: kit.heightOf };` を置き、`list` の中だけを替える。`list` を `trees` と `shades`（影だけの木）に2回呼ぶ所（`:57-59`）は変えない。

```ts
const list = (index: number, trees: Float32Array) => {
	for (let i = 0; i < trees.length; i += STANDING) {
		if (!seen(index, trees, i)) continue;
		plantStanding(planted, trees, i, models, index * 80 + trees[i]! - origin);
	}
};
```

`buildings/writer.ts` の `TREE_STRIDE`（`:165-166`）を消し、`:69` の注釈の行き先を `STANDING`（`../trees/standing.ts`）にする（import はしない）。`TREE_STRIDE` をここから読むのは `train/forest.ts:5` と `test/buildings.test.ts:10` の2つで、どちらも `STANDING` に替える。`walk/terrain.ts:268` の `TREE_STRIDE` は別の並びで、段6で消す。

### 3.4 後始末（段4。半分の空は段2）

`craft/three.ts` に足す。`space/fleet.ts:135,306` の `disposeObject` を `disposeCraft` に替え、`:21` の import を消す。

```ts
import { Mesh, type Material, type Object3D, type Texture } from "three"; // 今は three.js の import が無い

/** Lets go of what buildCraft made: its shapes, its materials and the pictures on them. */
export function disposeCraft(craft: Object3D): void {
	craft.traverse((part) => {
		if (!(part instanceof Mesh)) return;
		part.geometry.dispose();
		for (const material of [part.material].flat() as Material[]) {
			for (const value of Object.values(material))
				if ((value as Texture | null)?.isTexture) (value as Texture).dispose();
			material.dispose();
		}
	});
}
```

`grass/three.ts`：`createGrass` の頭に `const clumpsMade = new Set<InstancedBufferGeometry>();`。`placed()` は返す前に `clumpsMade.add(clumps); clumps.addEventListener("dispose", () => clumpsMade.delete(clumps));`。`dispose()` の最初に `for (const clumps of [...clumpsMade]) clumps.dispose();`。散歩が先に自分で消しても（`walk/scene.ts:438`）よい。

### 3.5 車窓の前提を外す（段4）

| 前提 | すること |
| --- | --- |
| 窓の水滴 | `createWeather(renderer: WebGLRenderer, glass: boolean)`。既定値を消す。`train/scene.ts:248` と `ai-lab/scene.ts:245` は `true` を渡す。`walk/looks.ts:155` は今のまま（`false`） |
| 太陽の向き | `flight/sun.ts:32-48` の `turned` を、中身を変えずに `sky/lamps.ts` へ移し、`export function turnedLamp(from: readonly number[], turn: number, highest: number): [number, number, number]` とする。飛行は `:69,79` でこれを使う。陸の太陽は、−z を見る車窓に合わせて置いてあり、別の向きを見るテーマが飛行から取らずに回せるようにする。`climate/atmosphere.ts` の計算は変えない |
| `uCrop`、空の6つの値 | 3.1、3.2 |
| 駅の屋根 `canopyDepth`、トンネル `tunnel` | 直さない。省けば何もしない入力で（`weather/precipitation.ts:30-35`）、ほかのテーマは存在を知らなくてよい |

### 3.6 文書（段5）

例を `A/test/parts-examples.ts`（新）に `// #region <名前>` 〜 `// #endregion` で置き、読む人が用意するもの（`scene` など）はその頭で `declare const` する。1つの例を1つの関数（`exampleRocks` など。例の中の名前とぶつからない名前）に入れ、import はファイルの頭にまとめる（ページの `"./…"` は `"../…"` になる）。`docs/avatar-parts.md` の各 ```` ```ts ```` の前の行に `<!-- 例: <名前> -->` を書く。名前は順に `light` `rocks` `buildings` `garden-trees` `grass` `paths` `road-section` `dunes` `shoal` `creatures` `birds` `craft` `corrosion`。

新しい例は `light` と `garden-trees`。残り11個は、今の例に下の表の変更をしたもの（`road-section`・`shoal`・`creatures`・`birds`・`corrosion` は印を付けるだけで、その時のページの文字列をそのまま写す）。13個とも型検査を通ることを確かめた。

```ts
// light
const lighting = createLandLight(renderer, shadowMap);
// 部品へは lighting.uniforms と lighting.shadow を、影を落とすものは lighting.casters へ
lighting.casters.add(tower);

// 毎コマ
lighting.set(light, clock); // 光と空。必ず最初に呼ぶ
if (lighting.aim(light, focus, origin)) lighting.draw(); // 影。夜と厚い雲の下では描かない
renderer.render(scene, camera);

lighting.dispose(); // 使い終わったら

// garden-trees（段6で kit.models に替え、models の行を消す）
const planted: number[] = [];
const models = { modelOf, heightOf: kit.heightOf };
for (let i = 0; i < out.trees.length; i += STANDING)
	plantStanding(planted, out.trees, i, models);
kit.plant(planted, eyeX, eyeZ);
```

| 場所 | 変えること |
| --- | --- |
| 一覧の表 `:20` | 「陸の光」を「光・空・影」にし、`createLandLight(renderer, map)` に |
| `:22` | 「空と雲と遠い山」を `skyscape/half.ts`・`skyscape/glsl.ts`・`skyscape/uniforms.ts` に |
| `:27` | 窓の水滴を描くか（`glass`）は省けないと書く |
| `:38` | 「影だけ」にし、陸の場面では `createLandLight` に入っていると書く |
| 新しい節「光・空・影」（`:40`「岩」の前） | `light` の例。−z を見る場面が基準で、別の向きは `turnedLamp`（`sky/lamps.ts`）で回すこと。空を描くのは `createHalfSky(renderer, lighting.sky, 材質)` で、材質は作った側が消すこと |
| `:60`（岩） | `uniforms: lighting.uniforms,` |
| `:113,116`（建物） | `{ uniforms: lighting.uniforms, shadow: lighting.shadow }`、`lighting.casters.add(town.casters);` |
| `:122`（庭の木） | 「庭の木は `out.trees` に `STANDING` 個ずつ入ります。`plantStanding` で木の部品の並びにして渡します」と `garden-trees` の例 |
| `:141-142`（草） | `const uniforms = { ...lighting.uniforms, ...meadow.uniforms };`、`shadow: lighting.shadow` |
| `:164`（草） | 「返る mesh の形は `grass.dispose()` が消します。先に消すときは `mesh.geometry.dispose()` です」を足す |
| `:186`（道） | `shadow: lighting.shadow` |
| 道の箇条書き | 「`beside` は `vec3 pathside(vec2 p, float pixel)` を持つ GLSL です。`p` は道に沿った距離と中心からの距離、`pixel` は1画素が覆うメートルです」を足す |
| `:229`（砂丘） | `const sand = dunes.land;` と `if (sand) sand.heightAt(x, z);` |
| `:387-395`（宇宙船） | 例の最後に `disposeCraft(craft);`。消し方の箇条書き `:395` はこれに置き換える |
| 検証の表 `:497-508` | 5章の試験を足す |

### 3.7 遠い木の札と、樹種の選択（段6）

別の作業がまた木を直していたら、着手時に `git diff 5cd5dfea -- web/src/domains/avatar/trees` を見て、下のコードをそれに合わせる。受け持ちの分け方と合格の線は変えない。

| 受け持ち | 今 | 後 |
| --- | --- | --- |
| 場面へ入れる | 木の部品が `scene.add` | 部品は `meshes` を返し、場面が入れる（草・魚群と同じ） |
| 材質の値 | 渡された入れ物へ、部品が7つ書き込む | 部品の中だけで持つ |
| 遠い札 | 材質・形・並びをテーマが作る | 部品の `cardLayer` が作る。テーマは木の並びと、札を出さない範囲を渡す |
| 樹種 | いつも全部 | `treeStock(kinds)` に渡した種類だけ |
| 散歩の木の並び | 独自の8個（`TREE_STRIDE`） | `STANDING` の並び |

**`trees/species.ts`**：`Kind` の出し直しと `modelOf` を消し、次を置く。頼んでいない種類を別の木で埋めると間違いに気付けないので、例外にする。

```ts
/** Which of `grown`, some of the table above, a tree of `kind` and `seed` is. */
export function modelsOf(grown: readonly Species[]) {
	const places = new Map<number, number[]>();
	grown.forEach(({ kind }, place) => {
		places.set(kind, [...(places.get(kind) ?? []), place]);
	});
	return (kind: number, seed: number) => {
		const own = places.get(kind);
		// Another tree in its place would go unseen.
		if (!own) throw new Error(`Trees of kind ${kind} were not asked for`);
		return own[seed % own.length]!;
	};
}
```

**`trees/stock.ts`**：`TreeStock` に `species: readonly Species[]` と `modelOf: TreeModels["modelOf"]` を足す。`make()` は `make(species: readonly Species[])` にし、返すものに `species` と `modelOf: modelsOf(species)` を足す（ほかは同じ）。

```ts
const stocks = new Map<string, Promise<TreeStock>>();
/** The trees of `kinds`, a model at a time so that the page is never held up; the same kinds are grown once for the page. */
export function treeStock(kinds: readonly Kind[]): Promise<TreeStock> {
	const wanted = species.filter(({ kind }) => kinds.includes(kind));
	const key = [...new Set(wanted.map(({ kind }) => kind))].sort().join();
	const made =
		stocks.get(key) ??
		make(wanted).catch((error: unknown) => {
			stocks.delete(key);
			throw error;
		});
	stocks.set(key, made);
	return made;
}
```

**`trees/kit.ts`**：`createTreeKit(renderer: WebGLRenderer, light: LandUniforms & Record<string, IUniform>, { species, modelOf, models, sprays, bark, layers }: TreeStock)`。中の `uniforms` は `{ ...light, uSprays, uBarkTex, uSpeciesData, uThin }` と新しく作る。`buildSpeciesData(species, layers)` は、表を import せずに受け取る。`scene.add`・`scene.remove` と、`uniforms.uSheet`・`uSheetNormal`・`uFrames` への代入を消し、代わりに次を置く。import は `cardVertex`・`cardFragment`（`./shaders`）と、three.js の `Float32BufferAttribute`・`Vector4`、型の `IUniform`・`LandUniforms`・`Species`・`TreeModels` を足し、`species` と `Scene` を消す。

```ts
const cardMaterials: ShaderMaterial[] = [];
const cardsMade = new Set<InstancedBufferGeometry>();
function cardLayer({
	near,
	hole = { value: new Vector4() },
}: {
	near: number;
	hole?: { value: Vector4 };
}) {
	const material = new ShaderMaterial({
		uniforms: {
			...uniforms,
			uSheet: { value: impostor.albedoTex },
			uSheetNormal: { value: impostor.normalTex },
			uFrames: { value: impostor.frames },
			uCardNear: { value: near },
			uHole: hole,
		},
		vertexShader: cardVertex,
		fragmentShader: cardFragment,
		// Soft outlines and the gaps in the crowns cover part of a pixel, without sorting the cards.
		alphaToCoverage: true,
		depthWrite: true,
		defines: { MODELS: models.length },
	});
	cardMaterials.push(material);
	return (planted: ArrayLike<number>) => {
		const count = planted.length / PLANTED;
		const at = new Float32Array(count * 4);
		const kind = new Float32Array(count * 4);
		for (let i = 0; i < count; i++) {
			const [model, x, ground, z, scale, turn, seed, shade] = Array.from(
				{ length: PLANTED },
				(_, n) => planted[i * PLANTED + n]!,
			);
			at.set([x!, ground!, z!, scale!], i * 4);
			kind.set([model!, seed!, shade!, turn!], i * 4);
		}
		const geometry = new InstancedBufferGeometry();
		geometry.setIndex([0, 1, 2, 0, 2, 3]);
		geometry.setAttribute(
			"position",
			new Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3),
		);
		geometry.setAttribute("aAt", new InstancedBufferAttribute(at, 4));
		geometry.setAttribute("aKind", new InstancedBufferAttribute(kind, 4));
		geometry.instanceCount = count;
		cardsMade.add(geometry);
		geometry.addEventListener("dispose", () => cardsMade.delete(geometry));
		const mesh = new Mesh(geometry, material);
		mesh.frustumCulled = false;
		return mesh;
	};
}
```

返すものは、`count` と `heightOf` を消して次を足す。`draws`・`plant`・`season`・`paint` は変えない。`dispose` は `for (const geometry of [...cardsMade]) geometry.dispose();` と `for (const material of cardMaterials) material.dispose();` を足す。

```ts
/** The near trees, to be put in the scene. */
meshes: bundles.flatMap((b) => [...b.barkMeshes, ...b.foliageMeshes]) as readonly Mesh[],
/** For plantStanding (./standing.ts). */
models: { modelOf, heightOf: (model) => models[model]!.height } satisfies TreeModels as TreeModels,
/**
 * One set of cards for the far trees: it makes a mesh of trees listed as for `plant`. None is
 * shown nearer the eye than `near`, nor within `hole` (x0, z0, x1, z1), where the scene draws its
 * trees otherwise. Their pictures are `paint`'s to make, after `season`. `dispose` lets go of the
 * meshes' shapes, or sooner `mesh.geometry.dispose()`.
 */
cardLayer,
// 型として：export type TreeCards = ReturnType<TreeKit["cardLayer"]>;
```

**呼ぶ側**（これで全部。`modelOf` を使っていた本体4か所と試験2ファイルを含む）：

| ファイル | 変えること |
| --- | --- |
| `train/index.ts:85`、`walk/index.ts:90` | `treeStock(Object.values(Kind))`（今と同じ全樹種。`Kind` は `../trees/kinds`） |
| `train/forest.ts` | `createTreeKit(renderer, uniforms, trees)` と `scene.add(...kit.meshes)`。段3の `models` の行を消し、`kit.models` を渡す。返すものの `count`・`heightOf` を `models: kit.models`・`cards: kit.cardLayer({ near: 0 })` に。`uniforms` の型は `LandUniforms & Record<string, IUniform>` |
| `train/ground.ts` | 最後の引数を `forest: { models: TreeModels; cards: TreeCards }` に。`cardMaterial`・`card` と、`at`・`kind`・`geometry` を作る部分を消し、下のコードに。`renderOrder = -0.5` は残す |
| `walk/looks.ts` | `createTreeKit(renderer, shared, trees)` と `scene.add(...kit.meshes)`。`cardMaterials`・`card`・`uCardNear` を消し、`const cards = holes.map((hole) => kit.cardLayer({ near: WHOLE, hole }));`。`meshesOf` は下のコードに |
| `walk/scene.ts` の `wholeTrees` | `heightOf` の代わりに `models: TreeModels` を取る（渡すのは `kit.models`）。`x = piece.x + trees[t]!`、`z = piece.z + trees[t + 2]!`、`plantStanding(planted, trees, t, models, x - baseX, trees[t + 1]! - 0.1, z - baseZ)` |
| `walk/terrain.ts` | `Kind` は `../trees/kinds` から。`TREE_STRIDE` を消す。`out.push` の `kind` を先頭から、番号（`Math.floor(hash(cx, cz, 6) * 997)`）の次へ移す。`Tile.trees` の注釈を「Trees, `STANDING` numbers each (../trees/standing.ts), relative to the tile's corner.」に |
| `test/walk.test.ts`、`test/trees.test.ts`、`test/train-landscape.test.ts` | `STANDING`。`Kind` は `kinds` から、`modelsOf(species)`。`createGround` を呼ぶ2か所（`:224`・`:326`）の最後の引数を `{ models: { modelOf, heightOf: () => 10 }, cards: () => new Mesh() as ReturnType<TreeCards> }` に |

```ts
// train/ground.ts
const listed: number[] = [];
for (const { x, y, z, tall, turn, seed, species, shade } of planted)
	// The ground between grid corners may lie a little lower than the true height: sink the
	// card's foot further the further off it stands.
	plantStanding(
		listed,
		[x - start, y - 0.3 + z * 0.004, z, tall, turn, seed, species, shade],
		0,
		forest.models,
	);
const cards = forest.cards(listed);

// walk/looks.ts の meshesOf
const planted: number[] = [];
for (let t = 0; t < tile.trees.length; t += STANDING)
	plantStanding(planted, tile.trees, t, kit.models, tile.trees[t]!, tile.trees[t + 1]! - 0.2);
meshes.push(cards[r]!(planted));
```

見本に `showTrees` を足す（`Object.assign(window, …)` にも）。頼んだ樹種だけを育てる経路を描くのは、この見本だけになる。

```ts
/** Cedars alone: `near` of them as they grow, and `far` as cards. */
export type TreesAsked = Omit<RocksAsked, "rocks"> & { near: number; far: number };
async function showTrees(asked: TreesAsked) {
	const stock = await treeStock([Kind.cedar]);
	const { renderer, scene, uniforms, lighting, light, draw } = stage(asked);
	const kit = createTreeKit(renderer, uniforms, stock);
	const row = (count: number, wide: number, from: number, deep: number) => {
		const planted: number[] = [];
		for (let i = 0; i < count; i++) {
			const across = (i + 0.5) / count - 0.5;
			const back = from + deep * ((i * 0.618) % 1);
			plantStanding(
				planted,
				[across * wide, 0, -back, 13 + (i % 3), i * 2.4, i * 7, Kind.cedar, 0.5],
				0,
				kit.models,
			);
		}
		return planted;
	};
	scene.add(...kit.meshes, kit.cardLayer({ near: 0 })(row(asked.far, 80, 80, 30)));
	for (const { caster } of kit.draws) lighting.casters.add(caster);
	kit.plant(row(asked.near, 18, 10, 16), 0, 0);
	kit.season(light.season);
	kit.paint("", 0, true); // the pictures on the cards
	const shown = draw();
	kit.dispose();
	return shown;
}
```

文書は `garden-trees` の例を `plantStanding(planted, out.trees, i, kit.models)` に替え、一覧の木の行（`docs/avatar-parts.md:26`）を `treeStock(使う樹種)`、`createTreeKit(renderer, uniforms, stock)`、「場面に入れる `meshes`、影を落とす `draws`、遠くの札を作る `cardLayer`。札の絵は `season` の後の `paint` で焼く」にする。

## 4. 試作で確かめたこと

6つの段の変更を、メモリー上で順に当てて確かめた（2026-12-23）。絵と速さの道具は 5.4 のもの。

下の表は `b8eece31` の上で測った。鳥と海の生き物が commit された後（`5cd5dfea`）に変更を載せ替え、次をもう一度通した：全段の型検査（エラー0）、5章の新しい試験、`parts-boundary.test.ts`、後始末（鳥と海の生き物を足した16部品）。食い違ったのは `parts-boundary.test.ts` の表の1か所だけで、両方の行を残した。既存の試験・絵・GLSL・速さは測り直していない。

| 確かめたこと | 結果 |
| --- | --- |
| 型検査（リポジトリ全体。各段の終わり。見本・文書の例を含む） | エラー0 |
| 影や空の値を渡さない呼び出し | 建物・草・道とも型エラーになる |
| 既存の `A/test`（`b8eece31` にある試験） | 段4の終わりで567件、段6の終わりで568件、全部通る（段4の `glb-gait.test.ts` は、機械が混んでいて1件が時間切れになり、単独で走らせ直して通った） |
| 5章の新しい試験 | 段ごとに走らせ、5.2 の「今」のとおり落ち、その段の終わりに通る |
| 14場面の絵、段1〜4 | 14場面とも同じ（13場面は差0、AI研究室の夜が最大 1/255） |
| 14場面の絵、段6 | 14場面とも同じ（最大 0〜1/255） |
| 見本のブラウザの試験 `avatar-parts.spec.ts` | 段4の終わりで23件、段6の終わりで（木の見本を足して）24件とも通る。前からある35枚の絵は、どちらも前と1画素も違わない |
| テーマが GPU へ渡す GLSL（19通り） | 段1〜4も段6も、前後で同じ集合（車窓 42〜50本、散歩 42〜46、AI研究室 23〜26、飛行 37、海中 59、宇宙 55） |
| テーマを閉じた後に残る WebGL の物 | 前より増えない |
| 後始末（5.3） | 今のコードは `grass`・`craft`・`half` が落ちる。試作は、後から足した `birds`・`creatures` も含めて16部品とも通る |
| 1コマの時間（前後を並べて測る） | 段1〜4：車窓・散歩とも 0.0 ms。段6：車窓 +0.1〜0.2 ms、散歩 0.0 ms。同じもの同士の差は 0.00 ms |
| 札の並びを作る時間（段6。地面のタイルができた時だけ） | 1枚に2,000本あるとして、0.05 ms が 0.17 ms に（中央値） |
| 確かめ方が崩れを見つけるか | 次をわざと入れ、全部で「不合格」と出た：雪線・かすみ・影・空の更新・AI研究室の6つの値の置き忘れ、GLSL の数字1つ違い、`lighting`・空の材質・空・札の材質・道・砂丘の消し忘れ、半分の空が借りた材質を消す、1コマを 1.5 ms 遅くする |

## 5. 合格の線と試験

どの段も、終わりに次の全部が通れば合格。サーバーは起動も再起動もしない。開発環境への反映は `bun run dev:apply`。

- `bun run typecheck` で、`A/` と `tests/browser/` のエラーが0（ほかの場所のエラーは、別の作業が編集中のことがある）。
- `bun run verify -- --domain avatar`、その段の試験（5.2、5.3）、絵と速さ（5.4）。
- 段2からは `tests/browser/avatar-parts.spec.ts`（見本を書き換えるため）。段1・2・4・6は、テーマを開いて切り替える `avatar-view.spec.ts`・`avatar-flight.spec.ts`・`avatar-submarine.spec.ts`・`avatar-space-evidence.spec.ts` も。

### 5.1 `A/test/parts-reach.test.ts`（新。段1の最初に書き、今のコードで落ちるのを見てから直す）

部品の全ファイルから実行時の import をたどる。相対パスは `<p>`・`<p>.ts`・`<p>/index.ts` の順に探す。

```ts
/** What a file reads when it runs: no `import type`, and no import of nothing but types. */
function runtime(source: string) {
	const found: string[] = [];
	for (const [, , type, names, from] of source.matchAll(
		/(?:^|\n)\s*(import|export)\s+(type\s+)?([^;]*?)\s+from\s+"([^"]+)"/g,
	)) {
		if (type) continue;
		const list = names!.trim();
		const only = list.startsWith("{")
			? list.slice(1, list.lastIndexOf("}")).split(",").map((name) => name.trim()).filter(Boolean)
			: [""];
		if (!only.every((name) => name.startsWith("type "))) found.push(from!);
	}
	for (const [, from] of source.matchAll(/\bimport\(\s*"([^"]+)"/g)) found.push(from!);
	for (const [, from] of source.matchAll(/new URL\(\s*"([^"]+\.ts)"/g)) found.push(from!);
	return found;
}
```

**試験1**：部品のフォルダの外で読むファイルの一覧が、次とちょうど同じ（`toEqual`）。

| 部品 | 段1の終わり | 段2の終わりから |
| --- | --- | --- |
| buildings | `climate/glsl` `sky/map-glsl` `sun-shadows` `trees/kinds` `vector` | 同じ |
| paths | `climate/glsl` `sky/map-glsl` `sun-shadows` `vector` | 同じ |
| grass | paths の4つと `backdrop-gl` | 同じ |
| climate | `sky/air` `sky/lamps` `sky/map-glsl` `sky/model` `vector` | 左と `backdrop-gl` `sky/dome` `sky/stars` `sky/three` `sun-shadows` |
| sky | `backdrop-gl` `clouds/march` `clouds/sky` `clouds/volume` `vector` | `backdrop-gl` `vector` |
| skyscape | `backdrop-gl` `clouds/glsl` `mountains/erosion` `mountains/height` `mountains/kinds` `mountains/layout` `mountains/skyline` `sky/air` `sky/dome` `sky/lamps` `sky/map-glsl` `sky/model` `vector` | 左と `clouds/march` `clouds/sky` `clouds/volume` `sky/stars` `sky/three` |
| rocks・clouds・corrosion | `backdrop-gl` `vector` | 同じ |
| craft・waters | `colour`・`backdrop-gl` | 同じ |
| creatures | なし | 同じ |
| shoal | `creatures/glsl` `creatures/kinds` `creatures/load` `creatures/poses` `value-noise` | 同じ |
| weather・mountains | `backdrop-gl` `post`・`making` `picture-stack` `vector` | 同じ |
| dunes | `making` `noise` `picture-stack` `vector` と、`mountains/` の `erosion` `glsl` `height` `index` `kinds` `layout` `maps` `mountain-worker` `textures` | 同じ |
| trees・birds | `backdrop-gl` `climate/glsl` `sky/map-glsl` `vector` | 同じ |

**試験2**：形の計算と GLSL のファイルが、よその three.js を連れてこない。「three.js を使うファイル」は、本文に `from "three` を含むもの（`import type` も数える）。それ以外の部品のファイルそれぞれから `runtime()` を間接まで含めてたどり、**自分の部品の外にある** three.js を使うファイルに着いたら1行にする。次とちょうど同じなら合格。今は `climate/glsl.ts` などから `clouds/sky.ts` に着くので落ちる。

```
buildings/glsl.ts -> sun-shadows.ts
grass/shaders.ts -> sun-shadows.ts
paths/glsl.ts -> sun-shadows.ts
```

**試験3**：次の語（`/\b語\b/`。`uCropUV` は別の語）を含むファイルが、ちょうど表のとおり。部品に移したものを、テーマが手で書いたまま・写したまま残すと落ちる。各段の終わりに、その段の行にする。

| 語 | 段 | その段の終わりからのファイル |
| --- | --- | --- |
| `uCrop` | 1 | `train/scene.ts` `train/sky-shaders.ts` |
| `createClimateUniforms` | 2 | `climate/land-light.ts` `climate/three.ts` |
| `uRidgeSide` | 2 | `skyscape/glsl.ts` `skyscape/uniforms.ts` |
| `plantStanding` | 3 | `train/forest.ts` `trees/standing.ts` |
| | 6 | 上の2つと `train/ground.ts` `trees/kit.ts`（注釈） `walk/looks.ts` `walk/scene.ts` |
| `TREE_STRIDE` | 3 | `walk/looks.ts` `walk/scene.ts` `walk/terrain.ts` |
| | 6 | なし |
| `turnedLamp` | 4 | `flight/sun.ts` `sky/lamps.ts` |
| `disposeCraft` | 4 | `craft/three.ts` `space/fleet.ts` |
| `disposeObject` | 4 | `glb/flight-stage.ts` |
| `cardVertex` | 6 | `trees/kit.ts` `trees/shaders.ts` |

### 5.2 段ごとの試験

「今」は、直す前のコードで走らせた結果。見張りは、前後で変わらないことを見るもの。（新）は新しいファイルで、どれも `A/test/` に置く。

| 段 | 試験 | 合格 | 今 |
| --- | --- | --- | --- |
| 1 | `parts-reach.test.ts`（新） | 5.1。試験3は、段2・3・4・6でも、その段の行が今のコードで落ち、段の終わりに通る | 落ちる |
| 2 | `land-light.test.ts`（新）。`sun-shadows.test.ts:20-35` の描かない renderer を使い、`../sky/three` は `vi.mock` で差し替える | ①`uniforms` のキーが、陸の光19個・`uSkyMap`・影3個の計23個ちょうど。②`set` の後、19個の値が `createClimateUniforms().set` と等しく、空の `update` が `light.sky` で1回呼ばれている。③`aim` は夜に `false`、昼に `true`。④`dispose` が空の `dispose` を1回呼ぶ | 落ちる |
| 2 | `skyscape.test.ts`（新） | `set({ thick: 0.4, tower: 0.6, haze: 0.2, snowLine: 1600 }, { sea: 0.7, side: -1 })` の後、6つの値が順に `0.4 0.6 0.2 1600 0.7 -1` | 落ちる |
| 2 | `parts-examples.ts`（新。型検査だけ）の `// @ts-expect-error` 4つ | `createClimateUniforms().uniforms` だけを建物・道・草に渡す3つと、`lighting.uniforms` だけを草に渡す1つが型エラーになる（ならなければ、型検査が「使われない `@ts-expect-error`」で落ちる） | 落ちる |
| 3 | `trees-standing.test.ts`（新） | `Writer` に植えた杉1本を `plantStanding(into, t, 0, { modelOf: () => 6, heightOf: () => 14 })` に渡すと `[6, t[0], t[1], t[2], t[3] / 14, t[4], t[5], t[7]]`。場所を `100, 20, 30` と渡すと、2〜4番目がそれになる | 落ちる |
| 3 | `train-forest.test.ts`（新。`plantStanding` を使わず、8個ずつと直に書く）。`../trees/kit` と `../trees/species` を `vi.mock` で差し替え（`modelOf` は `種類 × 10 + 番号 % 3`、`heightOf` は `型 + 5`、`Kind` は `../trees/kinds` のまま）、本物の `createForest` に `buildChunk` の区間（路線の番号1〜4、距離 0・700・4200・9000 m）を渡す | `kit.plant` が受け取る並び・`x`・`z`・`ahead`・`drawn` が、試験に書いた今の式（`train/forest.ts:41-59`、`trees` の後に `shades`）と1つずつ `Object.is` で等しい。`trees` も `shades` も1本以上ある | 見張り（今も通る） |
| 4 | `craft.test.ts` に足す | 9種類とも、`disposeCraft` の後、全部の geometry・材質・絵の `dispose` がちょうど1回ずつ起きている | 落ちる |
| 4 | `sky.test.ts` に足す | ①`../sky/lamps` の `turnedLamp([0, 0.6, -0.8], Math.PI / 2, 1)` が `[0.8, 0.6, 0]`、最後を `Math.PI / 6` にすると `[√3 / 2, 0.5, 0]`。②飛行の太陽と月が下の数値。どちらも小数12桁まで | ①は落ちる。②は見張り |
| 4 | `parts-examples.ts` に足す | `createWeather(renderer)` が型エラーになる（`// @ts-expect-error`） | 落ちる |
| 5 | `parts-docs.test.ts`（新） | `docs/avatar-parts.md` の ```` ```ts ```` すべてに印があり、名前と順が 3.6 の13個ちょうど。例の文字列が、`parts-examples.ts` の同じ名前の region と等しい（両方から import の行を除き、region は字下げを1つ除く）。ページにある `import … from "./…"` の行は、`"../…"` に替えた同じ行が `parts-examples.ts` にある | 落ちる |
| 6 | `trees-stock.test.ts`（新）。`../trees/sprays` の `paintSprays` だけを、1画素の絵を返すもの（①の途中では失敗するもの）に `vi.mock` で差し替える | ①`treeStock([Kind.cedar])` は、失敗した後にもう一度作れる。`species` は全部杉で、`models` と同じ数。同じ種類を頼むと同じ物が返り、順が違っても同じ。`modelOf(Kind.pine, 3)` は例外。②`treeStock(Object.values(Kind))` の `species` は、`species.ts` の表と同じ物・同じ順。③`createTreeKit` に渡した入れ物のキーが増えない。札の `aAt` は `[x, 地面, z, 倍率]`、`aKind` は `[型, 番号, 明るさ, 向き]`。`kit.dispose()` で札の形が消える | 落ちる |
| 6 | `parts-boundary.test.ts` に足す | テーマが読む `trees/` のファイルは `kinds`・`kit`・`standing`・`stock` だけ | 落ちる |
| 6 | 見本の `showTrees`（`avatar-parts.spec.ts`）。目 `[0, 1.6, 0]`、見る先 `[0, 5, -40]`、`fov` 55、昼・夏で、木なし・近い木5本だけ・札8本だけの3枚 | `keep` が通り（`getError()` が0、コンソールにエラーが無い）、木なしの絵と `unlike` で比べて、近い木は 0.3 を、札は 0.015 を超える（試作では 0.44 と 0.024。`paint` を忘れると札は 0） | 落ちる |

`sky.test.ts` に置く値（今の `sunOf`・`moonOf` を実行して得た）：

| 呼び出し | 値 |
| --- | --- |
| `sunOf([0.35, 0.05, -0.94], 1.2)` | `0.32808107656610713, 0.05, -0.9433253983643312` |
| `sunOf([0.1, 0.98, -0.17], -2)` | `-0.3342966743602152, 0.6427876096865393, 0.6892530901963121` |
| `sunOf([0, 1, 0], 0.5)` | `-0.5061138171285404, 0.6427876096865393, -0.5750416445311102` |
| `moonOf([0.6, 0.4, 0.69], 0.5, 0)` | `-0.7216328497209293, 0.29237170472273677, 0.6275068258442864` |
| `moonOf([-0.8, 0.1, -0.59], 0.25, 1.2)` | `0.4230747342399494, 0.1, -0.9005596977701125` |

### 5.3 後始末の試験（段4。見本に `disposal(part)` を足し、`avatar-parts.spec.ts` で走らせる）

`canvas.getContext("webgl2", { alpha: true, antialias: false })` を下の関数で包んでから、`new WebGLRenderer({ canvas, context })` に渡す。

```ts
const kinds = ["Texture", "Framebuffer", "Renderbuffer", "Buffer", "Program", "VertexArray"] as const;
/** Counts what there is of each kind, and tells of what was there at `mark` and is let go since. */
function counting(gl: Record<string, any>) {
	const born = new WeakMap<object, number>();
	const live = Object.fromEntries(kinds.map((kind) => [kind, 0]));
	let made = 0;
	let marked = 0;
	let foreign = 0;
	for (const kind of kinds) {
		const [make, drop] = [gl[`create${kind}`].bind(gl), gl[`delete${kind}`].bind(gl)];
		gl[`create${kind}`] = () => {
			const it = make();
			born.set(it, ++made);
			live[kind]!++;
			return it;
		};
		gl[`delete${kind}`] = (it: object | null) => {
			if (it && born.has(it)) {
				if (born.get(it)! <= marked) foreign++;
				born.delete(it);
				live[kind]!--;
			}
			drop(it);
		};
	}
	return { live: () => ({ ...live }), mark: () => (marked = made), foreign: () => foreign };
}
```

1. 標準の材質の箱を1つ、平行光で描いて消す（three.js が一度だけ作って持ち続ける絵を、先に作らせる）。
2. 土台を作り、`mark` して数を控える。土台は、下の表で「光」とあるものだけ、`createLandLight` を作って1回 `set`・`aim`・`draw` したもの。
3. 「作る → 場面に入れて1コマ描く → 外して消す」を3回行う。1回目と3回目の後の数を取る。

合格（部品ごとに全部）：**1回目の後と3回目の後の6つの数が、2で控えた数とちょうど同じ。`foreign` が0。`getError()` が0。描いた直後の6つの数は、控えた数よりどれか1つは多く、減ったものはない**（画面に入らず何も作られないまま通るのを防ぐ）。材質の消し忘れは Program の数に出る。

| 部品 | 土台 | 作るもの（320×180、特に書かなければ目は (0, 6, 20) から原点を見る） |
| --- | --- | --- |
| `light` | なし | `createLandLight` → `set` → `aim` → `draw` |
| `half` | 光 | 何も描かない材質で `createHalfSky`、`render`。**`dispose()` の後、渡した材質の `dispose` の通知が0回**（借りた材質を消していないこと。数には出ないので別に見る）。その後 `material.dispose()` |
| `rocks` | 光 | 花崗岩の `heap`、幅4 m、原点 |
| `buildings` | 光 | `suburb` の60×40 m の街区。`casters` も影の地図へ |
| `grass` | 光 | `createMeadowUniforms`・`createGrass`・`update` と、`placed(new Float32Array([0, 0, 0, 1]), new Float32Array([1]))`。消すのは `grass.dispose()` と `meadow.dispose()` だけ |
| `paths` | 光 | 石畳の道。`beside` は `vec3 pathside(vec2 p, float pixel) { return vec3(0.3); }` |
| `dunes` | 光 | `make` の完了を待って `aim` |
| `mountains` | なし | `[{ kind: mountainKinds.range, seed: 41, cells: 256 }]` で `createSceneMountains`、`raise` の完了を待つ |
| `waters` | なし | `createSceneWaters` → `move(waterKinds.sea, 1)` |
| `shoal` | なし | 6種類とも `room` を1以上にして `load()` を待ち、近い形と遠い形の全部の mesh を1匹ずつ表示 |
| `creatures` | なし | `dolphin` を読み、`swim` の動きで `createPoses`、近い形と遠い形を1体ずつ描く。消すのは材質・`poses.dispose()`・`creature.dispose()` |
| `birds` | 光 | `createSceneBirds`。5種の mesh が `group` に入るのを待って `update` を1回。消すのは `birds.dispose()` だけ |
| `corrosion` | なし | 6×4×6 m の箱に `createCorrosion`（`Ship Hull (Waterline)`）と `createBarnacles`（200個） |
| `craft` | なし | `buildCraft("Station", 7)` と平行光1つ。目は (0, 0, 5)。消すのは `disposeCraft` |
| `weather` | なし | `createWeather(renderer, true)`、雨、`still: true` |
| `trees`（段6で足す） | 光と、杉だけの `treeStock` | 近い杉1本、札の杉1本、`season(1)`、`paint("", 0, true)`、影も描く |

空と雲は `light` と `half` の中で動く。`shoal`・`creatures`・`birds` のために、`creatures/assets/` と `birds/assets/` の GLB も配る。別スレッドで作る部品のために、spec の `beforeAll` の組み立てに `mountains/mountain-worker.ts` と `mountains/skyline-worker.ts` を足す。動く見本は `prototype/disposal.ts` と `disposal-run.ts` にある。

### 5.4 絵と速さ

道具は一度きりのものなので、リポジトリには載せない。`verification-reports/avatar-parts-reuse/tools/` に、動くことを確かめたものを置いてある。段ごとに、`tools/` の中で次を行う（`<…>` は好きな置き場所）。

```sh
bun keep.ts <控え.json> <その段が書き込むファイル。6章の一覧。リポジトリからのパス>   # 段に着手する前
bun build.ts page.ts <前> <控え.json> && bun build.ts page.ts <後>                    # 段の終わり
for n in 1 2 3; do bun shoot.ts <前> <前の絵>-$n . ; bun shoot.ts <後> <後の絵>-$n . ; done
bun judge.ts <前の絵> <後の絵>                             # 終了コード 0 で合格
bun race.ts <前> <後>                                      # 終了コード 0 で合格
```

「前」と「後」を段の終わりに同じ作業ツリーから組み、「前」は、その段が書き込むファイルだけを控えの中身に差し替える。別の作業が同時に `A/` を変えても、違いは自分の変更だけになる。別の作業が同じファイルの別の行を変えていたら、控えの方にもその変更を足してから組む。

**撮る場面**（1280×720、時計は2026年10月10日14時、番号7）：車窓5・散歩5（昼夏快晴、夜冬雪、夕方秋雨、昼春晴れ、朝冬快晴）、飛行1（夕方の砂漠）、AI研究室3（昼晴れ、夜冬、昼雨）の14。消音の画面なし Chromium で `render(100, true)` を 100 ms ごとに呼び、すぐ画素を読む。計算用スレッドへの依頼と返事の数が等しく、canvas が見えていて、続けて8回どの画素も 2/255 以内なら撮る。60秒で揃わなければ失敗。遠い山は、スレッドの返事を待つことで必ず入る。

**開くだけの場面**：飛行の雲海・海・氷、海中、宇宙の5。止めても絵が変わる、または組む手間に対して変更が小さい（import と片付けだけ）ので、絵では比べない。初めの絵から 1/20 秒ずつ600コマ進め、GLSL と残りだけを比べる。

**合格**（`judge.ts`。1つでも外れるか、場面が1つでも無ければ不合格）：

| 見るもの | 線 |
| --- | --- |
| 14場面の絵 | 前と後の3枚ずつ、9組のうち1組でも、全画素の全色の差が 2/255 以下。GPU の丸めで 1〜2 の差が出ることがあるので0にしない |
| 19場面の GLSL | テーマが `shaderSource` へ渡した文字列の集合が同じ。AI研究室だけは、前の空から `uCrop` を除いて比べる |
| 19場面を閉じた後 | 残っている WebGL の物（5.3 の6種類）が、どれも前より多くない |

**速さ**（`race.ts`）：車窓と散歩の「昼夏快晴」を、前と後とも同じページに並べ、交互に描いて時間を測る。同じ瞬間どうしの差の中央値が **+1 ms 以下**。別々に測ると ±2〜3 ms 揺れるので、並べて測る。

**段ごと**：段1・2・3・4・6は、これが全部合格すること。段5は文書と型検査だけなので、絵は比べない。

**絵で見ないもの**：飛行の太陽の向きは 5.2 の数値で見る。動いている雨雪・水滴・雲の流れは、計算も GLSL も変えないので比べない。

## 6. 順番と、触るファイル

| 段 | すること | 書き込むファイル | 前提 |
| --- | --- | --- | --- |
| 1 | 3.1 | `climate/glsl.ts`、`sky/dome.ts`、`sky/map-glsl.ts`（新）、`clouds/sky.ts`、`clouds/glsl.ts`（新）、`skyscape/glsl.ts`（新）、`train/sky-shaders.ts`（新）、`train/scene.ts`、`ai-lab/scene.ts`、`ai-lab/shaders.ts`、`flight/shaders.ts`、`walk/shaders.ts`、`buildings/writer.ts`、`submarine/shaders/backdrop.ts`、`submarine/shaders/surface.ts`、`test/clouds.test.ts`、`test/parts-boundary.test.ts`（部品に `skyscape`）、`test/parts-reach.test.ts`（新） | なし |
| 2 | 3.2 | `sun-shadows.ts`、`climate/three.ts`、`climate/land-light.ts`（新）、`skyscape/half.ts`（`sky/half.ts` から移す）、`skyscape/uniforms.ts`（新）、`buildings/three.ts`、`grass/three.ts`、`grass/uniforms.ts`、`paths/three.ts`、`train/scene.ts`、`train/shadows.ts`、`train/water.ts`（注釈）、`walk/looks.ts`、`walk/scene.ts`、`walk/shadows.ts`、`ai-lab/scene.ts`、見本、`test/parts-boundary.test.ts`（three.js を使う表に `climate/land-light.ts`・`skyscape/half.ts` を足し、`sky/half.ts` を消す）、`test/parts-reach.test.ts`、`test/land-light.test.ts`（新）、`test/skyscape.test.ts`（新）、`test/parts-examples.ts`（新。型エラーの4つだけ） | 1 |
| 3 | 3.3 | `trees/standing.ts`（新）、`buildings/writer.ts`、`train/forest.ts`、`test/buildings.test.ts`、`test/parts-reach.test.ts`、`test/trees-standing.test.ts`（新）、`test/train-forest.test.ts`（新） | 1 |
| 4 | 3.4、3.5、5.3 | `craft/three.ts`、`space/fleet.ts`、`grass/three.ts`、`weather/three.ts`、`train/scene.ts`、`ai-lab/scene.ts`、`sky/lamps.ts`、`flight/sun.ts`、見本、`tests/browser/avatar-parts.spec.ts`、`test/craft.test.ts`、`test/sky.test.ts`、`test/parts-reach.test.ts`、`test/parts-examples.ts`、`test/parts-boundary.test.ts`（表に `craft/three.ts`） | 2 |
| 5 | 3.6 | `docs/avatar-parts.md`、`test/parts-examples.ts`、`test/parts-docs.test.ts`（新）、元の設計書の「部品の一覧」に `skyscape/` の1行 | 2〜4 |
| 6 | 3.7 | `trees/species.ts`、`trees/stock.ts`、`trees/kit.ts`、`train/forest.ts`、`train/ground.ts`、`train/index.ts`、`walk/looks.ts`、`walk/scene.ts`、`walk/terrain.ts`、`walk/index.ts`、`test/walk.test.ts`、`test/trees.test.ts`、`test/train-landscape.test.ts`、`test/train-forest.test.ts`（`trees/species` の差し替えを消し、kit は `models`・`meshes`・`draws`・`cardLayer`・`plant`・`season`・`paint`・`dispose` を持つものにする）、`test/trees-stock.test.ts`（新）、`test/parts-reach.test.ts`、`test/parts-boundary.test.ts`、`test/parts-examples.ts`、見本、`tests/browser/avatar-parts.spec.ts`、`docs/avatar-parts.md` | 5 |

どの段も今から順に始められる。どの段も、終わった時点で全テーマが動く。途中のための名前や関数は作らない。commit は利用者が頼んだときだけ行う。

**ほかの作業との重なり**：鳥（`birds/`）と海の生き物（`creatures/`）は `5cd5dfea` で commit され、この計画の一覧・試験・試作に取り込んである。

| 部品 | この計画と重なるファイル | 扱い |
| --- | --- | --- |
| 鳥（`birds/`） | `train/scene.ts`・`walk/scene.ts`（`shared` を渡して鳥を足す）、`train/index.ts`・`walk/index.ts`、`docs/avatar-parts.md`、`test/parts-boundary.test.ts` | 鳥は `common`・`landLight`（`climate/glsl.ts`）と `shared` だけを使い、どちらもこの計画の後に同じ名前で残る。鳥の行は動かさない |
| 海の生き物（`creatures/`）と、それを使う魚群（`shoal/`） | 見本と `avatar-parts.spec.ts`（魚群の部分）、`docs/avatar-parts.md`、`test/parts-boundary.test.ts` | 光も空も読まないので、コードは変えない。文書の例に印を付けるだけ |

着手時は、段ごとに次の順で合わせる。

1. `git status` と `git diff` で、その段が書き込むファイルを見る。未 commit の変更は残したまま、取り込んだ形で書く。
2. `5cd5dfea` より後に新しい部品のフォルダが commit されていたら、`parts-reach.test.ts` の試験1の一覧、5.3 の部品、文書の例（印・`parts-examples.ts`・`parts-docs.test.ts` の名前）に、その部品の分を足す。未 commit なら足さない。
3. 行番号がずれていたら、`5cd5dfea` の行の中身で探す。

## 7. 危険と、気付く所

| 起きうること | 気付く所 |
| --- | --- |
| 移すときに GLSL が変わる | 5.4 の GLSL の比較（数字1つの違いを見つけることを確かめた） |
| 材質と別の入れ物に値を置き、絵が暗い・影がない・遠い山が消える | 5.4 の絵（わざと入れた5通りで確かめた）、`land-light.test.ts`、`skyscape.test.ts` |
| 影の地図や空を早く作ることで、最初のコマが変わる | 5.4 の絵。試作では変わらなかった |
| 部品が消さなくなった物（空の材質、空、影の地図）を、テーマが消し忘れる | 5.4 の「閉じた後に残る物」 |
| 借りたものを部品が消す、消したものをもう一度使う | 5.3 の `foreign`・材質の通知・`getError()`、テーマを切り替える `avatar-view.spec.ts` |
| 誰かが後で重い import を足す | `parts-reach.test.ts`（一覧がちょうど同じでないと落ちる） |
| 木の並び・影だけの木・樹種と型の対応が変わる | `train-forest.test.ts`、`trees-stock.test.ts` ②、5.4 の絵 |
| 頼んでいない樹種を植える | `modelOf` の例外。テーマは全樹種を頼むので起きない |
| 木がまた描き直され、3.7 のコードと合わなくなる | 着手時の `git diff`、型検査、5.4 の絵 |
| 1コマが遅くなる | `race.ts` |
| three.js の更新で、後始末の数え方が合わなくなる | 5.3 が落ちる。`create〜` の中で一時的に `new Error().stack` を取り、部品のものか three.js のものかを見分ける。three.js のものなら手順1で先に作らせる |
| 別の作業の行を消す | 6章の `git diff` |

絵の比較が不合格のときは、線を緩めずに原因を調べ、直せなければその段の変更を止めて利用者に報告する。

## 8. 入れないもの

| もの | 理由 |
| --- | --- |
| 別リポジトリ・パッケージ | 部品化の後に行うと決めてある |
| 海中の岩の一本化、テーマの形の統一、入口の名前と引数の形の統一 | 入れないと合意した（1章） |
| 岩を置いた後に回せるようにする | 使う側が今困っていない |
| 別スレッドの読み込み4か所をパッケージから動かす確認、公開する入口 `index.ts`、乱数3種類の統一 | 別プロジェクト化の準備。その前に試すと元の設計書に書いてある |
| `shadowGlsl` を three.js を読まないファイルへ分ける（5.1 の試験2に残る3行） | 読むのは `sun-shadows.ts` 1つで、使う部品はどのみち影を使う。得るものが小さい |
| 砂丘が山の部品を読む13ファイル | 砂丘の地形は山の計算でできていて、切り離すと同じ計算が2つになる |
| 見本に雲・山・水・雨雪の絵を足す | 今回の目的の外。消し方は 5.3 で確かめる |

## 9. 判断が分かれる所

1. **空の更新を `lighting.set` に入れたこと（3.2）。** 空の地図を毎コマ別に更新したいテーマには合わない。今それを使う車窓・散歩・見本は、どれも毎コマ両方を更新しているので、呼び忘れない形を選んだ。
2. **頼んでいない樹種を例外にしたこと（3.7）。** 別の木で埋めれば止まらないが、間違いに気付けない。車窓と散歩は全樹種を頼む。
3. **`skyscape/` を増やしたこと。** 部品が18になる。代わりに、光・空・木・草・道・建物が雲と山を読まなくなる。
4. **飛行の雲海・海・氷、海中、宇宙を絵で比べないこと（5.4）。** GLSL の一致・残る物・数値・型・既存の試験で済ませる。

## 10. 自己評価

**94／100点。** 計画書としての点数で、実装の出来や、第三者の認定を表さない。採点基準は、書き直す前に8つの軸と減点の決まりを固定した。

| 軸 | 配点 | 点 | 根拠と、残る課題 |
| --- | --- | --- | --- |
| 現状の把握 | 15 | 15 | 引用した行を基準の commit の中身と1つずつ照合した |
| 目的・範囲との対応 | 10 | 10 | 合意した7項目だけを入れ、入れないものに理由を付けた |
| 設計の具体性 | 25 | 25 | 6段とも、この文書のコードで試作し、型検査を通した |
| 順番と他の作業 | 10 | 10 | 各段の終わりで全テーマが動く。後から入った鳥と海の生き物に合わせてある |
| 合格の線と試験 | 20 | 16 | 試験は今のコードで落ち、直すと通る。文書の説明文（例のコード以外）の直し忘れは、機械では見つからない（−4） |
| 見た目と速さを変えない確認 | 10 | 10 | 14場面の絵、19通りの GLSL、並べて測る時間。わざと崩した版が不合格になることも確かめた |
| 危険と捕まえ方 | 5 | 5 | 7章 |
| 単独で読める | 5 | 3 | コードと一覧が多く、通読には長い（−2） |

**採点の経過**：第1稿47点、第2稿61点、第3稿80点、第4稿91点。第4稿の点は、この計画を初めて読む採点者が付けた。その減点3件（段6の試作に文書の例と木の見本が無い、置き換え忘れを見つける試験が無い、木の見本が何も描かなくても通る）を直したのが今の版で、上の94点は書き手の採点。直した後の版を、別の人はまだ採点していない。採点の後に、基準を `b8eece31` から `5cd5dfea` へ替え、鳥と海の生き物を一覧と試験に足した。点は付け直していない。
