import {
	Color,
	DoubleSide,
	Group,
	Matrix4,
	Mesh,
	PerspectiveCamera,
	Scene,
	ShaderMaterial,
	Vector2,
	WebGLRenderer,
} from "three";
import { createSceneBirds } from "../../parts/birds/three";
import {
	createSceneBuildings,
	sorted,
	type SceneBuildings,
	type Town,
} from "../../parts/buildings/three";
import { Kind } from "../../parts/buildings/writer";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import { skyFragment, skyVertex } from "../../parts/climate/glsl";
import { createClimateUniforms } from "../../parts/climate/three";
import { createSceneMountains } from "../../parts/mountains/three";
import { createSceneRocks, type SceneRocks } from "../../parts/rocks/three";
import { createHalfSky } from "../../parts/sky/half";
import { createSceneSky } from "../../parts/sky/three";
import type { TreeStock } from "../../parts/trees/stock";
import type { Look } from "../../parts/vision/kinds";
import { createWeather } from "../../parts/weather/three";
import { trainHaunt, trainPassage } from "./birds";
import { createBreakwaters } from "./breakwater";
import { buildChunk, landOf } from "./city";
import { createForest } from "./forest";
import { createGround } from "./ground";
import { EYE, STATION, type Chunk } from "./parts";
import { setTrainMassif, trainStock } from "./ranges";
import { CHUNK, CRUISE, type Route } from "./route";
import { createTrainShadows, trainShadowMap } from "./shadows";
import { shoreLight } from "./shore-light";
import { alongTheLine } from "./station-light";
import {
	createStationSignAtlas,
	stationSignFragment,
	stationSignVertex,
} from "./station-signs";
import { createOpenWater } from "../../parts/waters/open";

/**
 * The camera looks level, so walls stand upright, over a field of view taller than the picture;
 * the picture is the top `CROP` of it. The bottom is cut away: little ground, the tops of
 * buildings running off the picture, the town going on past its edges.
 */
const PITCH = 0;
const FOV = 56;
const CROP = 0.78;
/** Chunks this far either side of the window are kept. */
const REACH = 260;

function shelterAt(route: Route, distance: number) {
	const events = route.between(distance - 10, distance + 10);
	let tunnel = 0;
	let canopy = 0;
	const smoothEdge = (from: number, to: number, edge: number) =>
		Math.max(
			0,
			Math.min(1, Math.min((distance - from) / edge, (to - distance) / edge)),
		);
	for (const event of events) {
		if (event.kind === "tunnel") {
			tunnel = Math.max(tunnel, smoothEdge(event.start - 1, event.end + 1, 4));
		} else if (event.kind === "station") {
			canopy = Math.max(canopy, smoothEdge(event.start, event.end, 3));
		}
	}
	return {
		tunnel,
		shelter: Math.max(tunnel, canopy),
		canopyDepth: canopy > 0.05 ? 9.5 : 0,
	};
}

/** What the train's shaders ask for besides the land's light (../../parts/climate/three.ts). */
function createOwnUniforms() {
	return {
		uField: { value: new Color() },
		uFieldWater: { value: 0 },
		uRows: { value: 0 },
		uSnowLine: { value: 9000 },
		uWaves: { value: 0 },
		uRain: { value: 0 },
		uStationSpan: { value: new Vector2(1e5, -1e5) },
		uTunnelSpan: { value: new Vector2(1e5, -1e5) },
		uDistanceMod: { value: 0 },
		uShadowMap: { value: null as unknown },
		uShadowMatrix: { value: new Matrix4() },
		uShadowStrength: { value: 0 },
	};
}

/** Further along the line than this from the middle of the shadows' map, a chunk casts none on it. */
const SHADE = 160;
const isStationSign = (kind: number, flags: number) =>
	kind === Kind.sign && (flags & STATION) !== 0;

/** The chunks near the window, each made whole and moved past it. */
function createChunkStore(
	scene: Scene,
	casters: Scene,
	initialRoute: Route,
	buildings: SceneBuildings,
	stationSigns: ShaderMaterial,
	breakwaters: ReturnType<typeof createBreakwaters>,
	rocks: SceneRocks,
) {
	let route = initialRoute;
	const chunks = new Map<
		number,
		{ town: Town; own: Mesh[]; shore: Group; data: Chunk }
	>();
	function make(index: number) {
		const data = buildChunk(route, index);
		const [box, signs] = sorted(data.box, isStationSign);
		const town = buildings.build({ ...data, box });
		const own: Mesh[] = [];
		if (signs.length) {
			const mesh = buildings.instanced("box", signs, stationSigns);
			mesh.renderOrder = 1;
			own.push(mesh);
		}
		const blocks = breakwaters.place(data.blocks);
		if (blocks) own.push(blocks);
		const shore = rocks.place(data.rocks);
		scene.add(town.group, ...own, shore);
		casters.add(town.casters);
		chunks.set(index, { town, own, shore, data });
	}
	function drop(index: number) {
		const chunk = chunks.get(index);
		if (!chunk) return;
		buildings.clear(chunk.town);
		rocks.clear(chunk.shore);
		for (const mesh of chunk.own) {
			scene.remove(mesh);
			mesh.geometry.dispose();
		}
		chunks.delete(index);
	}
	return {
		chunks,
		make,
		drop,
		/** Moves every chunk to where it stands with the window at `distance`. */
		move(distance: number) {
			for (const [index, { town, own, shore }] of chunks) {
				const x = index * CHUNK - distance;
				for (const each of [town.group, town.casters, ...own, shore])
					each.position.x = x;
				town.casters.visible = Math.abs(x + CHUNK / 2) <= SHADE;
			}
		},
		restart(nextRoute: Route) {
			for (const index of chunks.keys()) drop(index);
			route = nextRoute;
		},
	};
}

/**
 * The town seen from the train window, in its own WebGL canvas. Each 80 metre chunk is a few
 * instanced draws (boxes, roofs, cylinders); the sky and the ground are one draw each.
 */
export function createTrainScene(
	canvas: HTMLCanvasElement,
	initialRoute: Route,
	trees: TreeStock,
	look?: Readonly<Look>,
) {
	let route = initialRoute;
	const renderer = new WebGLRenderer({
		canvas,
		// The post pass smooths the edges in its own target; the canvas only takes full-screen passes.
		antialias: false,
		alpha: false,
		powerPreference: "low-power",
	});
	renderer.autoClear = true;
	const scene = new Scene();
	const camera = new PerspectiveCamera(FOV, 1, 0.5, 12000);
	camera.position.set(0, EYE, 0);
	camera.rotation.set(PITCH, 0, 0);
	/** The sky every scene shares; its map colours all that is far off or shines (../../parts/sky). */
	const heaven = createSceneSky(renderer);
	const climate = createClimateUniforms();
	const shared = {
		...climate.uniforms,
		...createOwnUniforms(),
		...heaven.map,
	};
	const buildings = createSceneBuildings({
		uniforms: shared,
		shadow: trainShadowMap,
		surroundings: alongTheLine,
	});
	const stationSignAtlas = createStationSignAtlas(renderer);
	const stationSignMaterial = new ShaderMaterial({
		uniforms: { ...shared, uAtlas: { value: stationSignAtlas } },
		vertexShader: stationSignVertex,
		fragmentShader: stationSignFragment,
	});
	/** The mountains past the plain and the islands (./ranges.ts), and those many kilometres off. */
	const mountains = createSceneMountains(renderer, trainStock, setTrainMassif);
	const { range, skyline } = mountains;
	const skyUniforms = {
		...shared,
		...skyline.uniforms,
		uAspect: { value: 1 },
		uTanHalf: { value: Math.tan((FOV * Math.PI) / 360) },
		uPitch: { value: PITCH },
		uCrop: { value: CROP },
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
	const skyRay = new Matrix4();
	const turned = new Matrix4();
	const forest = createForest(scene, renderer, shared, trees);
	const water = createOpenWater(renderer, shared, sky.picture);
	const ground = createGround(
		scene,
		landOf(route),
		shared,
		range.uniforms,
		water.materials,
		forest.count,
	);
	const shadows = createTrainShadows(renderer, shared, forest.draws);
	const weather = createWeather(renderer, true, look);

	const breakwaters = createBreakwaters(shared);
	const rocks = createSceneRocks({ uniforms: shared, light: shoreLight });
	const store = createChunkStore(
		scene,
		shadows.casters,
		route,
		buildings,
		stationSignMaterial,
		breakwaters,
		rocks,
	);
	const { chunks } = store;
	const birds = createSceneBirds({
		uniforms: shared,
		passage: trainPassage,
		seed: route.seed,
	});
	scene.add(birds.group);

	let width = 1;
	let height = 1;
	return {
		resize(w: number, h: number, pixels: number) {
			width = Math.max(1, w);
			height = Math.max(1, h);
			renderer.setPixelRatio(pixels);
			renderer.setSize(width, height, false);
			camera.aspect = width / height;
			camera.setViewOffset(
				width / CROP,
				height / CROP,
				(width / CROP - width) / 2,
				0,
				width,
				height,
			);
			skyUniforms.uAspect.value = camera.aspect;
			weather.resize(width, height, pixels);
		},
		/** Whether the mountains are made: without them there is no far ground to draw. */
		get ready() {
			return range.whole;
		},
		raise: mountains.raise,
		/** At `distance` along the line, `clock` seconds since the theme began, in the given light. */
		draw(
			distance: number,
			clock: number,
			light: Atmosphere,
			sway: number,
			/** One picture that stays: every chunk in view is made now. */
			still: boolean,
			/** Current train speed in m/s and elapsed frame seconds. */
			speed = CRUISE,
			dt = 0,
		) {
			const first = Math.floor((distance - REACH) / CHUNK);
			const last = Math.floor((distance + REACH) / CHUNK);
			for (const index of chunks.keys())
				if (index < first || index > last) store.drop(index);
			// Nearest the window first, and at most two a frame while moving, so no frame stalls.
			const missing: number[] = [];
			for (let index = first; index <= last; index++)
				if (!chunks.has(index)) missing.push(index);
			const away = (index: number) =>
				Math.abs((index + 0.5) * CHUNK - distance);
			missing.sort((a, b) => away(a) - away(b));
			for (const index of still ? missing : missing.slice(0, 2))
				store.make(index);
			store.move(distance);

			climate.set(light, clock);
			shared.uField.value.setRGB(...light.field);
			shared.uFieldWater.value = light.water;
			shared.uRows.value = light.rows;
			shared.uSnowLine.value = light.snowLine;
			shared.uWaves.value = light.waves;
			shared.uRain.value = light.rain;
			shared.uDistanceMod.value = distance % 216;
			const nearEvents = route.between(distance - 180, distance + 180);
			const st = nearEvents.find((e) => e.kind === "station");
			const tu = nearEvents.find((e) => e.kind === "tunnel");
			if (st)
				shared.uStationSpan.value.set(st.start - distance, st.end - distance);
			else shared.uStationSpan.value.set(1e5, -1e5);
			if (tu)
				shared.uTunnelSpan.value.set(tu.start - distance, tu.end - distance);
			else shared.uTunnelSpan.value.set(1e5, -1e5);
			skyUniforms.uTravel.value = distance % 1e6;
			skyline.come(clock, still);
			skyUniforms.uThick.value = light.thick;
			skyUniforms.uHaze.value = light.haze;
			// How far either side the window sees, for each metre back.
			const spread =
				Math.tan((FOV * Math.PI) / 360) * camera.aspect * CROP * 1.05;
			range.aim(landOf(route).ranges, distance, 0, distance, 0);
			ground.update(distance, spread, still);
			water.update(
				[distance, 0],
				[0, EYE + sway, 0],
				clock,
				light,
				ground.waterNear,
			);
			// The far trees' pictures are drawn again when the light has moved on (or the season: see the kit).
			const r = (x: number) => Math.round(x * 20);
			const signature = [
				...light.sun,
				...light.skyTop,
				...light.horizon,
				...light.sunColour,
				light.sunStrength,
				...light.skyAmbient,
				...light.groundAmbient,
				light.cover,
				light.wet,
			]
				.map(r)
				.join();
			forest.update(
				[...chunks.values()].map((chunk) => chunk.data),
				{
					distance,
					spread,
					season: light.season,
					signature,
					clock,
					still,
				},
			);
			shadows.update(distance, light);
			camera.position.y = EYE + sway;
			// The ray through each point of the picture, the top of a taller one (see skyFragment).
			const tan = Math.tan((FOV * Math.PI) / 360);
			skyRay.makeScale(tan * camera.aspect * CROP, tan * CROP, -1);
			skyRay.elements[9] = tan * (1 - CROP);
			skyRay.premultiply(turned.makeRotationX(PITCH));
			sky.render({
				light,
				ray: skyRay,
				eye: [distance, EYE + sway, 0],
				seed: route.seed,
				clock,
				still,
			});
			birds.update(
				{
					eye: [distance, EYE + sway, 0],
					forward: [0, -1],
					half: Math.atan(tan * camera.aspect * CROP),
					velocity: [speed, 0],
				},
				trainHaunt(
					landOf(route),
					(index) => chunks.get(index)?.data,
					distance,
					light,
				),
				still ? 0 : dt,
			);
			weather.render(scene, camera, light, clock, {
				origin: [distance, EYE + sway, 0],
				velocity: [speed, 0, 0],
				speed,
				dt,
				still,
				...shelterAt(route, distance),
			});
		},
		restart(nextRoute: Route) {
			route = nextRoute;
			store.restart(nextRoute);
			ground.restart(landOf(nextRoute));
			birds.clear(nextRoute.seed);
		},
		dispose() {
			for (const index of chunks.keys()) store.drop(index);
			buildings.dispose();
			breakwaters.dispose();
			birds.dispose();
			rocks.dispose();
			stationSignMaterial.dispose();
			stationSignAtlas.dispose();
			shadows.dispose();
			mountains.dispose();
			ground.dispose();
			water.dispose();
			forest.dispose();
			weather.dispose();
			sky.dispose();
			renderer.dispose();
		},
		/** True while raindrops remain on the window glass. */
		get activeDrops() {
			return weather.activeDrops;
		},
		renderer,
		/** Metres to the nearest bird in the picture, for tests. */
		get nearestBird() {
			return birds.nearest;
		},
		/** How many chunks are being drawn, for tests. */
		get chunks() {
			return chunks.size;
		},
		/** How many ground tiles are kept, for tests. */
		get tiles() {
			return ground.tiles;
		},
		get size() {
			return [width, height] as const;
		},
	};
}
export type TrainScene = ReturnType<typeof createTrainScene>;
