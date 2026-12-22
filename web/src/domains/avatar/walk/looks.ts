import {
	BufferAttribute,
	BufferGeometry,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Color,
	DoubleSide,
	Float32BufferAttribute,
	Matrix4,
	Mesh,
	type Scene,
	ShaderMaterial,
	Vector3,
	Vector4,
	type WebGLRenderer,
} from "three";
import { createTreeKit } from "../trees/kit";
import { cardFragment, cardVertex } from "../trees/shaders";
import { modelOf } from "../trees/species";
import type { TreeStock } from "../trees/stock";
import type { Atmosphere } from "../train/sky";
import { createHalfSky } from "../train/half-sky";
import { createSceneSky } from "../sky/three";
import { createWeather } from "../train/weather";
import { createSceneMountains } from "../mountains/three";
import { bedUniforms } from "./flowers";
import { createGrassFloor } from "./grass-floor";
import { setWalkMassif, walkStock } from "./ranges";
import {
	fixtureFragment,
	fixtureVertex,
	groundFragment,
	groundVertex,
	roadFragment,
	roadVertex,
	skyFragment,
	skyVertex,
	waterFragment,
	waterVertex,
} from "./shaders";
import { rings, TREE_STRIDE, type Tile } from "./terrain";
import type { Place } from "./world";

/** Nearer than this a tree is built whole; further, a card shows it. */
export const WHOLE = 75;

/**
 * What the walk is drawn with: the materials of the sky, the ground's rings, the sea, the road and
 * its fixtures, the trees (../trees), and the rain or snow; and the light they share.
 */
export function createLooks(
	scene: Scene,
	renderer: WebGLRenderer,
	trees: TreeStock,
) {
	/** The sky every scene shares; its map colours all that is far off or shines (../sky). */
	const heaven = createSceneSky(renderer);
	const grassFloor = createGrassFloor();
	const shared = {
		...heaven.map,
		uSunDir: { value: new Vector3(0, 1, 0) },
		uSunColour: { value: new Color() },
		uSunStrength: { value: 1 },
		uSkyAmbient: { value: new Color() },
		uGroundAmbient: { value: new Color() },
		uFog: { value: new Color() },
		uGlint: { value: 0 },
		uFogDistance: { value: 3000 },
		uNight: { value: 0 },
		uLit: { value: 1 },
		uWet: { value: 0 },
		uCover: { value: 0 },
		uCloud: { value: 0 },
		uClock: { value: 0 },
		uLeaf: { value: new Color() },
		uEvergreen: { value: new Color() },
		uBare: { value: 0 },
		uBlossom: { value: 0 },
		uAutumn: { value: 0 },
		uSnowLine: { value: 9000 },
		uWaves: { value: 0 },
		uRain: { value: 0 },
		uBase: { value: [0, 0] },
		uCardNear: { value: WHOLE },
		uSeason: { value: 1 },
		uGrassHeight: { value: 0.3 },
		uGrassDry: { value: 0 },
		uGrassYoung: { value: 0 },
		uStubble: { value: 0 },
		uGrassGreen: { value: new Vector3() },
		uGrassStraw: { value: new Vector3() },
		uDeadBlade: { value: new Vector4() },
		uReedCard: { value: 0.5 },
		uPlume: { value: new Vector4() },
		uBloom: { value: new Vector3() },
		uFarGrass: { value: new Vector3() },
		uFarSilver: { value: new Vector3() },
		...bedUniforms(() => new Vector4()),
		uGrassFloor: { value: grassFloor },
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
	const roadMaterial = new ShaderMaterial({
		uniforms: shared,
		vertexShader: roadVertex,
		fragmentShader: roadFragment,
		side: DoubleSide,
	});
	const fixtureMaterial = new ShaderMaterial({
		uniforms: shared,
		vertexShader: fixtureVertex,
		fragmentShader: fixtureFragment,
		side: DoubleSide,
	});
	const kit = createTreeKit(scene, renderer, shared, trees);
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
	const weather = createWeather(renderer, false);

	return {
		shared,
		skyUniforms,
		sky,
		holes,
		mountains,
		groundMaterials,
		waterMaterials,
		roadMaterial,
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
					kind.set([model, tile.trees[t + 6]!, tile.trees[t + 7]!, 0], k * 4);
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
			shared.uSunDir.value.set(...light.sun);
			shared.uSunColour.value.setRGB(...light.sunColour);
			shared.uSunStrength.value = light.sunStrength;
			shared.uSkyAmbient.value.setRGB(...light.skyAmbient);
			shared.uGroundAmbient.value.setRGB(...light.groundAmbient);
			shared.uFog.value.setRGB(...light.horizon);
			shared.uNight.value = light.night;
			shared.uGlint.value = light.glint;
			shared.uLit.value = light.lit;
			shared.uWet.value = light.wet;
			shared.uCover.value = light.cover;
			shared.uCloud.value = light.cloud;
			shared.uClock.value = clock % 1e5;
			shared.uLeaf.value.setRGB(...light.leaf);
			shared.uEvergreen.value.setRGB(...light.evergreen);
			shared.uBare.value = light.bare;
			shared.uBlossom.value = light.blossom;
			shared.uAutumn.value = light.autumn;
			kit.season(light.season);
			shared.uSnowLine.value = light.snowLine;
			shared.uWaves.value = light.waves;
			shared.uRain.value = light.rain;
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
				roadMaterial,
				fixtureMaterial,
				...cardMaterials,
			])
				material.dispose();
			grassFloor.dispose();
			mountains.dispose();
			kit.dispose();
			card.dispose();
			weather.dispose();
			sky.dispose();
		},
	};
}
