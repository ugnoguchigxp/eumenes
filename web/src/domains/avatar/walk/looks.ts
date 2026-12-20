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
	PlaneGeometry,
	type Scene,
	ShaderMaterial,
	Vector3,
	Vector4,
	type WebGLRenderer,
} from "three";
import { createTreeKit } from "../train/forest";
import type { Atmosphere } from "../train/sky";
import { cardFragment, cardVertex } from "../train/tree-shaders";
import { createWeather } from "../train/weather";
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
import { modelOf } from "../train/tree-models";
import { rings, TREE_STRIDE, type Tile } from "./terrain";
import type { Place } from "./world";

/** Nearer than this a tree is built whole; further, a card shows it. */
export const WHOLE = 75;

/**
 * The colour of the far air: the horizon's, or under cloud the deck's grey that the sky shows low
 * down (see skyAlong), so that land lost in the distance meets the sky without a seam.
 */
export function airOf(light: Atmosphere): [number, number, number] {
	const smooth = (a: number, b: number, x: number) => {
		const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
		return t * t * (3 - 2 * t);
	};
	const grey =
		(light.skyAmbient[0] + light.skyAmbient[1] + light.skyAmbient[2]) * 0.33;
	const share = 0.45 * (1 - light.night) * (1 - light.thick * 0.7);
	const deck = light.skyAmbient.map((c, i) => {
		const belly = c * 0.8 + (grey * 0.7 - c * 0.8) * light.thick;
		const bright = c * 1.3 + (light.sunColour[i]! * 1.05 - c * 1.3) * share;
		return belly + (bright - belly) * 0.4;
	});
	// Just over the horizon, where far hills stand against it, the deck is part edge on (the
	// cover's even grey) and part its own clouds (shape about 0.5 there).
	const edgeOn = smooth(0.2, 0.9, light.cloud);
	const own = smooth(
		1 - light.cloud * 0.95 - 0.08,
		1.12 - light.cloud * 0.95,
		0.65,
	);
	const weight = (edgeOn * 0.4 + own * 0.6) * (0.75 + 0.2 * light.thick);
	return light.horizon.map((c, i) => c + (deck[i]! - c) * weight) as [
		number,
		number,
		number,
	];
}

/**
 * What the walk is drawn with: the materials of the sky, the ground's rings, the sea, the road and
 * its fixtures, the trees (the train window's), and the rain or snow; and the light they share.
 */
export function createLooks(scene: Scene, renderer: WebGLRenderer) {
	const shared = {
		uSunDir: { value: new Vector3(0, 1, 0) },
		uSunColour: { value: new Color() },
		uSunStrength: { value: 1 },
		uSkyAmbient: { value: new Color() },
		uGroundAmbient: { value: new Color() },
		uFog: { value: new Color() },
		uSkyTop: { value: new Color() },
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
		uGrassDry: { value: 0 },
		uGrassYoung: { value: 0 },
		uShadowMap: { value: null as unknown },
		uShadowMatrix: { value: new Matrix4() },
		uShadowStrength: { value: 0 },
	};
	const skyUniforms = {
		...shared,
		uFog: { value: new Color() },
		uUnproject: { value: new Matrix4() },
		uTravel: { value: 0 },
		uThick: { value: 0 },
		uTower: { value: 0 },
		uHaze: { value: 0 },
		uRidgeSea: { value: 0 },
		uRidgeSide: { value: 1 },
	};
	const sky = new Mesh(
		new PlaneGeometry(2, 2),
		new ShaderMaterial({
			uniforms: skyUniforms,
			vertexShader: skyVertex,
			fragmentShader: skyFragment,
			depthWrite: false,
			depthTest: false,
			side: DoubleSide,
		}),
	);
	sky.frustumCulled = false;
	sky.renderOrder = -1;
	scene.add(sky);

	// Each ring has its own hole, where the finer ring lies; the coarser rings sit a little back,
	// so where two overlap the finer one shows.
	const holes = rings.map(() => ({ value: new Vector4(0, 0, 0, 0) }));
	const groundMaterials = rings.map(
		(_, r) =>
			new ShaderMaterial({
				uniforms: { ...shared, uHole: holes[r]! },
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
	const kit = createTreeKit(scene, renderer, shared, true);
	// A ring's cards keep out of the finer ring's square, where that ring draws its own trees.
	const cardMaterials = rings.map(
		(_, r) =>
			new ShaderMaterial({
				uniforms: { ...shared, uHole: holes[r]! },
				vertexShader: cardVertex,
				fragmentShader: cardFragment,
				alphaToCoverage: true,
				depthWrite: true,
				defines: { MODELS: kit.count, NEAR_CUT: "1" },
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
		light(light: Atmosphere, clock: number, walked: number, here: Place) {
			shared.uSunDir.value.set(...light.sun);
			shared.uSunColour.value.setRGB(...light.sunColour);
			shared.uSunStrength.value = light.sunStrength;
			shared.uSkyAmbient.value.setRGB(...light.skyAmbient);
			shared.uGroundAmbient.value.setRGB(...light.groundAmbient);
			// The sky keeps the horizon's colour as the train's does; the land fades into what the sky
			// shows low down, less the blue that fogged() gives the air by day.
			skyUniforms.uFog.value.setRGB(...light.horizon);
			const air = airOf(light);
			const blue = [0.92, 0.98, 1.07].map(
				(c) => 1 + (c - 1) * (1 - light.night),
			);
			shared.uFog.value.setRGB(
				air[0] / blue[0]!,
				air[1] / blue[1]!,
				air[2] / blue[2]!,
			);
			shared.uNight.value = light.night;
			shared.uSkyTop.value.setRGB(...light.skyTop);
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
			shared.uSnowLine.value = light.snowLine;
			shared.uWaves.value = light.waves;
			shared.uRain.value = light.rain;
			// Out in the open clear air carries further than a town's: far views stay far. Rain, snow and
			// mist close them in as they would in the town.
			const clear = Math.min(1, Math.max(0, (light.visibility - 800) / 1200));
			shared.uFogDistance.value = light.visibility * (1 + 0.9 * clear);
			skyUniforms.uThick.value = light.thick;
			skyUniforms.uTower.value = light.tower;
			skyUniforms.uHaze.value = light.haze;
			skyUniforms.uTravel.value = walked % 1e6;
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
			kit.dispose();
			card.dispose();
			weather.dispose();
			sky.geometry.dispose();
			sky.material.dispose();
		},
	};
}
