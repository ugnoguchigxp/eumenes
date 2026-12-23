import {
	BufferAttribute,
	BufferGeometry,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	DoubleSide,
	Float32BufferAttribute,
	Matrix4,
	Mesh,
	type Scene,
	ShaderMaterial,
	Vector4,
	type WebGLRenderer,
} from "three";
import { createTreeKit } from "../../parts/trees/kit";
import { cardFragment, cardVertex } from "../../parts/trees/shaders";
import { modelOf } from "../../parts/trees/species";
import type { TreeStock } from "../../parts/trees/stock";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import { createClimateUniforms } from "../../parts/climate/three";
import { createMeadowUniforms } from "../../parts/grass/uniforms";
import { createScenePaths } from "../../parts/paths/three";
import { createHalfSky } from "../../parts/sky/half";
import { createSceneSky } from "../../parts/sky/three";
import type { Look } from "../../parts/vision/kinds";
import { createWeather } from "../../parts/weather/three";
import { createSceneMountains } from "../../parts/mountains/three";
import { setWalkMassif, walkStock } from "./ranges";
import {
	fixtureFragment,
	fixtureVertex,
	groundFragment,
	groundVertex,
	skyFragment,
	skyVertex,
	vergeside,
	waterFragment,
	waterVertex,
} from "./shaders";
import { shape } from "./road";
import { walkPavings } from "./roadside";
import { walkShadowMap } from "./shadows";
import { rings, TREE_STRIDE, type Tile } from "./terrain";
import type { Place } from "./world";

/** Nearer than this a tree is built whole; further, a card shows it. */
export const WHOLE = 75;

/**
 * What the walk is drawn with: the materials of the sky, the ground's rings, the sea, the road and
 * its fixtures, the trees (../../parts/trees), and the rain or snow; and the light they share.
 */
export function createLooks(
	scene: Scene,
	renderer: WebGLRenderer,
	trees: TreeStock,
	look?: Readonly<Look>,
) {
	/** The sky every scene shares; its map colours all that is far off or shines (../../parts/sky). */
	const heaven = createSceneSky(renderer);
	const climate = createClimateUniforms();
	const meadow = createMeadowUniforms();
	const shared = {
		...heaven.map,
		...climate.uniforms,
		...meadow.uniforms,
		uWaves: { value: 0 },
		uBase: { value: [0, 0] },
		uCardNear: { value: WHOLE },
		uShadowMap: { value: null as unknown },
		uShadowMatrix: { value: new Matrix4() },
		uShadowStrength: { value: 0 },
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

	// Each ring has its own hole, where the finer ring lies; the coarser rings sit a little back,
	// so where two overlap the finer one shows.
	const holes = rings.map(() => ({ value: new Vector4(0, 0, 0, 0) }));
	const groundMaterials = rings.map(
		(_, r) =>
			new ShaderMaterial({
				uniforms: { ...shared, ...mountains.range.uniforms, uHole: holes[r]! },
				vertexShader: groundVertex,
				fragmentShader: groundFragment,
				polygonOffset: true,
				polygonOffsetFactor: 1 + r * 2,
				polygonOffsetUnits: 1 + r * 4,
			}),
	);
	const waterMaterials = rings.map(
		(_, r) =>
			new ShaderMaterial({
				uniforms: { ...shared, uHole: holes[r]! },
				vertexShader: waterVertex,
				fragmentShader: waterFragment,
				polygonOffset: true,
				polygonOffsetFactor: r * 2,
				polygonOffsetUnits: r * 4,
			}),
	);
	const paths = createScenePaths({
		uniforms: shared,
		shape,
		pavings: walkPavings,
		beside: vergeside,
		shadow: walkShadowMap,
	});
	const fixtureMaterial = new ShaderMaterial({
		uniforms: shared,
		vertexShader: fixtureVertex,
		fragmentShader: fixtureFragment,
		side: DoubleSide,
	});
	const kit = createTreeKit(scene, renderer, shared, trees, { sheds: true });
	// A ring's cards keep out of the finer ring's square, where that ring draws its own trees.
	const cardMaterials = rings.map(
		(_, r) =>
			new ShaderMaterial({
				uniforms: { ...shared, uHole: holes[r]! },
				vertexShader: cardVertex,
				fragmentShader: cardFragment,
				alphaToCoverage: true,
				depthWrite: true,
				defines: { MODELS: kit.count },
			}),
	);
	const card = new BufferGeometry();
	card.setAttribute(
		"position",
		new Float32BufferAttribute(
			[-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0],
			3,
		),
	);
	card.setIndex([0, 1, 2, 0, 2, 3]);
	const weather = createWeather(renderer, false, look);

	return {
		shared,
		skyUniforms,
		sky,
		holes,
		mountains,
		groundMaterials,
		waterMaterials,
		paths,
		fixtureMaterial,
		kit,
		cardMaterials,
		card,
		weather,
		/** The ground, the water and the far trees' cards of a tile of ring `r`. */
		meshesOf(tile: Tile, r: number) {
			const meshes: Mesh[] = [];
			const ground = new BufferGeometry();
			ground.setAttribute("position", new BufferAttribute(tile.position, 3));
			ground.setAttribute("normal", new BufferAttribute(tile.normal, 3));
			ground.setAttribute("aInfo", new BufferAttribute(tile.info, 4));
			ground.setAttribute("aRange", new BufferAttribute(tile.range, 3));
			ground.setIndex(new BufferAttribute(tile.index, 1));
			ground.computeBoundingSphere();
			meshes.push(new Mesh(ground, groundMaterials[r]));
			if (tile.water) {
				const water = new BufferGeometry();
				water.setAttribute(
					"position",
					new BufferAttribute(tile.water.position, 3),
				);
				water.setAttribute("aDepth", new BufferAttribute(tile.water.depth, 1));
				water.setIndex(new BufferAttribute(tile.water.index, 1));
				water.computeBoundingSphere();
				meshes.push(new Mesh(water, waterMaterials[r]));
			}
			if (tile.trees.length) {
				const count = tile.trees.length / TREE_STRIDE;
				const at = new Float32Array(count * 4);
				const kind = new Float32Array(count * 4);
				for (let k = 0; k < count; k++) {
					const t = k * TREE_STRIDE;
					const model = modelOf(tile.trees[t]!, tile.trees[t + 6]!);
					at.set(
						[
							tile.trees[t + 1]!,
							tile.trees[t + 2]! - 0.2,
							tile.trees[t + 3]!,
							tile.trees[t + 4]! / kit.heightOf(model),
						],
						k * 4,
					);
					kind.set(
						[model, tile.trees[t + 6]!, tile.trees[t + 7]!, tile.trees[t + 5]!],
						k * 4,
					);
				}
				const cards = new InstancedBufferGeometry();
				cards.setIndex(card.index!.clone());
				cards.setAttribute("position", card.getAttribute("position").clone());
				cards.setAttribute("aAt", new InstancedBufferAttribute(at, 4));
				cards.setAttribute("aKind", new InstancedBufferAttribute(kind, 4));
				cards.instanceCount = count;
				const mesh = new Mesh(cards, cardMaterials[r]);
				mesh.frustumCulled = false;
				meshes.push(mesh);
			}
			return meshes;
		},
		/** Lights everything for `light` here; returns what the trees' pictures are painted for. */
		light(light: Atmosphere, clock: number, here: Place) {
			climate.set(light, clock);
			meadow.set(light);
			kit.season(light.season);
			shared.uWaves.value = light.waves;
			// Out in the open clear air carries further than a town's: far views stay far. Rain, snow and
			// mist close them in as they would in the town.
			const clear = Math.min(1, Math.max(0, (light.visibility - 800) / 1200));
			shared.uFogDistance.value = light.visibility * (1 + 0.9 * clear);
			skyUniforms.uThick.value = light.thick;
			skyUniforms.uHaze.value = light.haze;
			skyUniforms.uRidgeSea.value = here.sea;
			skyUniforms.uRidgeSide.value = here.side;
			const r = (x: number) => Math.round(x * 20);
			const signature = [
				...light.sun,
				...light.skyTop,
				...light.horizon,
				...light.sunColour,
				light.sunStrength,
				...light.skyAmbient,
				...light.groundAmbient,
				...light.leaf,
				...light.evergreen,
				light.bare,
				light.blossom,
				light.autumn,
				light.cover,
				light.wet,
			]
				.map(r)
				.join();
			return signature;
		},
		dispose() {
			for (const material of [
				...groundMaterials,
				...waterMaterials,
				fixtureMaterial,
				...cardMaterials,
			])
				material.dispose();
			paths.dispose();
			meadow.dispose();
			mountains.dispose();
			kit.dispose();
			card.dispose();
			weather.dispose();
			sky.dispose();
		},
	};
}
