import {
	BufferAttribute,
	BufferGeometry,
	DoubleSide,
	Float32BufferAttribute,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Matrix4,
	Mesh,
	type Scene,
	ShaderMaterial,
	Vector3,
	Vector4,
	type WebGLRenderer,
} from "three";
import type { Atmosphere } from "../../../parts/climate/atmosphere";
import { createNoiseMap } from "../../../parts/climate/noise-map";
import { createClimateUniforms } from "../../../parts/climate/three";
import { weatheringGlsl } from "../../../parts/crags/glsl";
import { createSceneCrags } from "../../../parts/crags/three";
import { createGrass } from "../../../parts/grass/three";
import { createMeadowUniforms } from "../../../parts/grass/uniforms";
import { createSceneMist } from "../../../parts/mist/three";
import { createSceneMountains } from "../../../parts/mountains/three";
import { footpath } from "../../../parts/paths/kinds";
import { createScenePaths } from "../../../parts/paths/three";
import { createSceneRocks } from "../../../parts/rocks/three";
import { createHalfSky } from "../../../parts/sky/half";
import { createSceneSky } from "../../../parts/sky/three";
import { createSceneStreams } from "../../../parts/streams/three";
import { createTreeKit } from "../../../parts/trees/kit";
import { cardFragment, cardVertex } from "../../../parts/trees/shaders";
import type { TreeStock } from "../../../parts/trees/stock";
import { plantAt } from "../../../parts/undergrowth/kinds";
import { createSceneUndergrowth } from "../../../parts/undergrowth/three";
import type { Look } from "../../../parts/vision/kinds";
import { createOpenWater } from "../../../parts/waters/open";
import { createWeather } from "../../../parts/weather/three";
import { createSunShafts } from "../../../parts/woodland/shafts";
import { createSceneWorks } from "../../../parts/works/three";
import { createWalkShadows, walkShadowMap } from "../shadows";
import { PATH_HALF, ROAD_HALF } from "./lies";
import { setWalkMassif, walkStock } from "./ranges";
import {
	cloudsFragment,
	cloudsVertex,
	groundFragment,
	groundVertex,
	lighting,
	lightingPlants,
	pathBeside,
	placed,
	skyFragment,
	skyVertex,
	VERGE,
} from "./shaders";
import { NEAR_RINGS, rings, type Tile } from "./tiles";
import { SEEN, TREE_STRIDE } from "./trees";

/** Nearer than this a tree is built whole; further, a card shows it. */
export const WHOLE = 52;
export const earthPath = footpath("earth", PATH_HALF * 2);
/** An old road over the pass, too narrow for two. */
export const oldRoad = footpath("asphalt", ROAD_HALF * 2);

type Shared = Record<string, { value: any }>;

/** The rock, the brooks, the plants and all that people have built: each kind's own way of being drawn. */
function createKinds(shared: Shared) {
	const green = weatheringGlsl({ moss: 0.95, turf: 0, tide: 0 });
	const dry = weatheringGlsl({ moss: 0.12, turf: 0.9, tide: 7 });
	const strewnDry = weatheringGlsl({ moss: 0.12, turf: 0.2, tide: 0 });
	const uniforms = shared;
	const kinds = {
		crags: {
			green: createSceneCrags({
				uniforms,
				kind: "granite",
				soft: 0.45,
				light: `${placed}\n${green}`,
			}),
			dry: createSceneCrags({
				uniforms,
				kind: "limestone",
				soft: 0.45,
				light: `${placed}\n${dry}`,
			}),
		},
		rocks: {
			green: createSceneRocks({ uniforms, light: `${placed}\n${green}` }),
			dry: createSceneRocks({ uniforms, light: `${placed}\n${strewnDry}` }),
		},
		works: createSceneWorks({ uniforms, light: lighting }),
		streams: createSceneStreams({ uniforms, light: lighting }),
		undergrowth: createSceneUndergrowth({
			uniforms,
			light: lightingPlants,
		}),
		mist: createSceneMist({ uniforms, light: lighting }),
		paths: {
			earth: createScenePaths({
				uniforms,
				shape: earthPath,
				beside: pathBeside(false),
				shadow: walkShadowMap,
				strewn: true,
			}),
			road: createScenePaths({
				uniforms,
				shape: oldRoad,
				beside: pathBeside(true),
				shadow: walkShadowMap,
				strewn: true,
			}),
		},
	};
	return {
		...kinds,
		dispose() {
			for (const each of [
				...Object.values(kinds.crags),
				...Object.values(kinds.rocks),
				...Object.values(kinds.paths),
				kinds.works,
				kinds.streams,
				kinds.undergrowth,
				kinds.mist,
			])
				each.dispose();
		},
	};
}

/** What the natural land is drawn with: all its materials, and the light they share. */
export function createLooks(
	scene: Scene,
	renderer: WebGLRenderer,
	trees: TreeStock,
	look?: Readonly<Look>,
) {
	/** The sky every scene shares; its map colours all that is far off or shines (../../../parts/sky). */
	const heaven = createSceneSky(renderer);
	const climate = createClimateUniforms();
	const meadow = createMeadowUniforms({ beds: false });
	const shared: Shared = {
		...heaven.map,
		...climate.uniforms,
		...meadow.uniforms,
		uWaves: { value: 0 },
		uBase: { value: [0, 0] },
		uCardNear: { value: WHOLE },
		uShadowMap: { value: null },
		uShadowMatrix: { value: new Matrix4() },
		uShadowStrength: { value: 0 },
		uFlowering: { value: new Vector3() },
		uSilver: { value: 0 },
		uShaded: { value: 0 },
		uClouds: { value: 0 },
		uNoiseMap: { value: createNoiseMap() },
	};
	/** The big mountains off to either side (./ranges.ts), and those many kilometres off. */
	const mountains = createSceneMountains(renderer, walkStock, setWalkMassif);
	const skyUniforms = {
		...shared,
		...mountains.skyline.uniforms,
		uUnproject: { value: new Matrix4() },
		uThick: { value: 0 },
		uHaze: { value: 0 },
		uRidgeSea: { value: 0 },
		uRidgeSide: { value: 1 },
	};
	const sky = createHalfSky(
		renderer,
		heaven,
		new ShaderMaterial({
			uniforms: skyUniforms,
			vertexShader: skyVertex,
			fragmentShader: skyFragment,
			side: DoubleSide,
		}),
	);
	scene.add(...sky.meshes);

	// Each ring has its own hole, where the finer ring lies; the coarser rings sit a little back, so where
	// two overlap the finer one shows. The trees have one where a finer ring has trees of its own.
	const zero = () => ({ value: new Vector4(0, 0, 0, 0) });
	const holes = rings.map(zero);
	const none = zero();
	const groundMaterial = (
		near: boolean,
		hole: { value: Vector4 },
		back: number,
	) =>
		new ShaderMaterial({
			uniforms: { ...shared, ...mountains.range.uniforms, uHole: hole },
			vertexShader: groundVertex,
			fragmentShader: groundFragment(near, back === rings.length - 1),
			// (Only the outermost goes over into the sky.)
			transparent: back === rings.length - 1,
			polygonOffset: true,
			polygonOffsetFactor: 1 + back * 2,
			polygonOffsetUnits: 1 + back * 4,
		});
	const grounds = rings.map((_, r) =>
		groundMaterial(r < NEAR_RINGS, holes[r]!, r),
	);
	const islands = groundMaterial(false, none, 0);
	/** The ground that the way goes under. */
	const lid = groundMaterial(true, none, 0);
	const water = createOpenWater(renderer, shared, sky.picture);
	const seas = rings.map((_, r) => water.seaRound(holes[r]!));
	const kit = createTreeKit(scene, renderer, shared, trees, {
		sheds: true,
		woods: walkShadowMap,
	});
	/** `thinned`: how far off seven in ten of the trees are gone. */
	const cardMaterial = (hole: { value: Vector4 }, thinned: number) =>
		new ShaderMaterial({
			uniforms: {
				...shared,
				uHole: hole,
				uCardGone: { value: new Vector3(thinned, SEEN.from, SEEN.to) },
			},
			vertexShader: cardVertex,
			fragmentShader: cardFragment,
			alphaToCoverage: true,
			depthWrite: true,
			defines: { MODELS: kit.count, GONE: "1" },
		});
	const cards = {
		/** What the scenes have planted by the way. */
		free: cardMaterial(none, SEEN.to),
		woods: cardMaterial(none, SEEN.thinned),
		holed: cardMaterial(holes[2]!, SEEN.to),
	};
	const clouds = new ShaderMaterial({
		uniforms: shared,
		vertexShader: cloudsVertex,
		fragmentShader: cloudsFragment,
		transparent: true,
		depthWrite: false,
		side: DoubleSide,
	});
	const kinds = createKinds(shared);
	const grass = createGrass({
		uniforms: shared,
		verge: VERGE,
		shadow: walkShadowMap,
	});
	scene.add(...grass.meshes);
	const shadows = createWalkShadows(renderer, shared, kit.draws);
	const shafts = createSunShafts(shared);
	scene.add(shafts.mesh);
	const weather = createWeather(renderer, false, look);

	/** Trees too far off to be built whole, TREE_STRIDE numbers each. Their models are asked for, if they are new. */
	function cardsOf(trees: readonly number[], material: ShaderMaterial) {
		const count = trees.length / TREE_STRIDE;
		const at = new Float32Array(count * 4);
		const kind = new Float32Array(count * 4);
		const models = new Set<number>();
		for (let k = 0; k < count; k++) {
			const [model, x, y, z, tall, turn, seed, shade] = trees.slice(
				k * TREE_STRIDE,
				(k + 1) * TREE_STRIDE,
			) as [number, number, number, number, number, number, number, number];
			at.set([x, y, z, tall], k * 4);
			kind.set([model, seed, shade, turn], k * 4);
			models.add(model);
		}
		kit.want(models);
		const geometry = new InstancedBufferGeometry();
		geometry.setAttribute(
			"position",
			new Float32BufferAttribute(
				[-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0],
				3,
			),
		);
		geometry.setIndex([0, 1, 2, 0, 2, 3]);
		geometry.setAttribute("aAt", new InstancedBufferAttribute(at, 4));
		geometry.setAttribute("aKind", new InstancedBufferAttribute(kind, 4));
		geometry.instanceCount = count;
		const mesh = new Mesh(geometry, material);
		mesh.frustumCulled = false;
		return mesh;
	}
	function groundOf(
		from: Pick<
			Tile,
			"position" | "normal" | "info" | "grown" | "range" | "index"
		>,
		material: ShaderMaterial,
	) {
		const geometry = new BufferGeometry();
		const set = (name: string, values: Float32Array, size: number) =>
			geometry.setAttribute(name, new BufferAttribute(values, size));
		set("position", from.position, 3);
		set("normal", from.normal, 3);
		set("aInfo", from.info, 4);
		set("aGrown", from.grown, 4);
		set("aRange", from.range, 4);
		geometry.setIndex(new BufferAttribute(from.index, 1));
		geometry.computeBoundingSphere();
		const mesh = new Mesh(geometry, material);
		// After what stands on it: it takes the longest to draw, and only what is not hidden is drawn.
		mesh.renderOrder = 2;
		return mesh;
	}
	/** Water over ground so deep under it at each corner; `sea`: 1 for the sea, 0 for a pond. */
	function waterOf(
		from: NonNullable<Tile["water"]>,
		material: ShaderMaterial,
		sea: 0 | 1,
	) {
		const geometry = new BufferGeometry();
		geometry.setAttribute("position", new BufferAttribute(from.position, 3));
		geometry.setAttribute("aDepth", new BufferAttribute(from.depth, 1));
		geometry.setAttribute(
			"aSea",
			new BufferAttribute(new Float32Array(from.depth.length).fill(sea), 1),
		);
		geometry.setIndex(new BufferAttribute(from.index, 1));
		geometry.computeBoundingSphere();
		return new Mesh(geometry, material);
	}

	return {
		shared,
		skyUniforms,
		sky,
		holes,
		mountains,
		water,
		kit,
		kinds,
		grass,
		shadows,
		shafts,
		weather,
		clouds,
		cardsOf,
		cards,
		groundOf,
		islands,
		lid,
		waterOf,
		/** The ground, the sea and the trees of a tile of ring `r`. */
		meshesOf(tile: Tile, r: number) {
			const meshes = [groundOf(tile, grounds[r]!)];
			if (tile.water) meshes.push(waterOf(tile.water, seas[r]!, 1));
			if (tile.trees.length) meshes.push(cardsOf(tile.trees, cards.woods));
			return meshes;
		},
		/** Lights everything for `light`; `under`: how far leaves or rock close over the way, 0 to 1. */
		light(
			light: Atmosphere,
			clock: number,
			under: number,
			{ sea, side }: { sea: number; side: number },
		) {
			climate.set(light, clock);
			meadow.set(light);
			kit.season(light.season);
			kinds.undergrowth.season(light.season);
			const [white, violet, yellow] = (
				["white", "violet", "yellow"] as const
			).map((name) => plantAt(name, light.season).flowering);
			shared.uFlowering!.value.set(white, violet, yellow);
			const silver = plantAt("silver", light.season);
			shared.uSilver!.value = Math.max(silver.flowering, silver.withered);
			shared.uWaves!.value = light.waves;
			shared.uShaded!.value = under;
			// Out in the open clear air carries further than a town's: far views stay far. Rain, snow and mist
			// close them in as they would in the town. In the woods the air itself is lit, and thicker.
			const clear = Math.min(1, Math.max(0, (light.visibility - 800) / 1200));
			shared.uFogDistance!.value =
				light.visibility * (1 + 0.9 * clear) * (1 - 0.5 * under);
			skyUniforms.uThick.value = light.thick;
			skyUniforms.uHaze.value = light.haze;
			skyUniforms.uRidgeSea.value = sea;
			skyUniforms.uRidgeSide.value = side;
		},
		dispose() {
			for (const material of [
				...grounds,
				islands,
				lid,
				...Object.values(cards),
				clouds,
			])
				material.dispose();
			shared.uNoiseMap!.value.dispose();
			kinds.dispose();
			water.dispose();
			grass.dispose();
			shadows.dispose();
			shafts.dispose();
			meadow.dispose();
			mountains.dispose();
			kit.dispose();
			weather.dispose();
			sky.dispose();
		},
	};
}
export type Looks = ReturnType<typeof createLooks>;
