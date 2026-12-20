import {
	BoxGeometry,
	BufferGeometry,
	Color,
	CylinderGeometry,
	DoubleSide,
	Float32BufferAttribute,
	IcosahedronGeometry,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	PerspectiveCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	Vector3,
	WebGLRenderer,
} from "three";
import {
	EYE,
	STRIDE,
	buildChunk,
	landOf,
	shapes as shapeNames,
	type Chunk,
	type Shape,
} from "./city";
import { CHUNK, CRUISE, type Route } from "./route";
import { createForest } from "./forest";
import { createGround } from "./ground";
import { skyFragment, skyVertex, solidFragment, solidVertex } from "./shaders";
import type { Atmosphere } from "./sky";
import { createWeather } from "./weather";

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

/** A unit box, prism and cylinder standing on y = 0, and a faceted ball, shared by every chunk. */
function bases(): Record<Shape, BufferGeometry> {
	const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
	const prism = new BufferGeometry();
	// A gable roof: ridge along x, the slopes facing +z and -z, ends closed.
	const v = [
		[-0.5, 0, 0.5],
		[0.5, 0, 0.5],
		[0.5, 1, 0],
		[-0.5, 1, 0],
		[0.5, 0, -0.5],
		[-0.5, 0, -0.5],
		[-0.5, 1, 0],
		[0.5, 1, 0],
		[-0.5, 0, -0.5],
		[-0.5, 0, 0.5],
		[-0.5, 1, 0],
		[0.5, 0, 0.5],
		[0.5, 0, -0.5],
		[0.5, 1, 0],
	];
	const index = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13];
	prism.setAttribute("position", new Float32BufferAttribute(v.flat(), 3));
	prism.setIndex(index);
	const flat = prism.toNonIndexed();
	flat.computeVertexNormals();
	prism.dispose();
	// Round: each corner's normal points out from the middle, so rocks shade smoothly.
	const blob = new IcosahedronGeometry(1, 2);
	blob.setAttribute(
		"normal",
		new Float32BufferAttribute(blob.getAttribute("position").array, 3),
	);
	const cylinder = new CylinderGeometry(0.5, 0.5, 1, 20, 1).translate(
		0,
		0.5,
		0,
	);
	return { box, prism: flat, cylinder, blob };
}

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

/**
 * The town seen from the train window, in its own WebGL canvas. Each 80 metre chunk is four
 * instanced draws (boxes, roofs, cylinders, trees and hills); the sky and the ground are one draw each.
 */
export function createTrainScene(canvas: HTMLCanvasElement, route: Route) {
	const renderer = new WebGLRenderer({
		canvas,
		antialias: true,
		alpha: false,
		powerPreference: "low-power",
	});
	renderer.autoClear = true;
	const scene = new Scene();
	const camera = new PerspectiveCamera(FOV, 1, 0.5, 12000);
	camera.position.set(0, EYE, 0);
	camera.rotation.set(PITCH, 0, 0);
	const shapes = bases();
	const shared = {
		uSunDir: { value: new Vector3(0, 1, 0) },
		uSunColour: { value: new Color() },
		uSunStrength: { value: 1 },
		uSkyAmbient: { value: new Color() },
		uGroundAmbient: { value: new Color() },
		uFog: { value: new Color() },
		uSkyTop: { value: new Color() },
		uFogDistance: { value: 1900 },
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
		uField: { value: new Color() },
		uFieldWater: { value: 0 },
		uRows: { value: 0 },
		uSnowLine: { value: 9000 },
		uWaves: { value: 0 },
		uRain: { value: 0 },
	};
	const solid = (defines: Record<string, string>) =>
		new ShaderMaterial({
			uniforms: shared,
			defines,
			vertexShader: solidVertex,
			fragmentShader: solidFragment,
		});
	const materials: Record<Shape, ShaderMaterial> = {
		box: solid({}),
		prism: solid({ PRISM: "1" }),
		cylinder: solid({ CYLINDER: "1" }),
		blob: solid({}),
	};
	const skyUniforms = {
		...shared,
		uAspect: { value: 1 },
		uTanHalf: { value: Math.tan((FOV * Math.PI) / 360) },
		uPitch: { value: PITCH },
		uCrop: { value: CROP },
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
	const forest = createForest(scene, renderer, shared);
	const ground = createGround(scene, landOf(route), shared, forest);
	const weather = createWeather(renderer);

	const chunks = new Map<number, { meshes: Mesh[]; data: Chunk }>();
	function makeChunk(index: number) {
		const data = buildChunk(route, index);
		const meshes: Mesh[] = [];
		for (const shape of shapeNames) {
			const values = data[shape];
			const count = values.length / STRIDE;
			if (!count) continue;
			const geometry = new InstancedBufferGeometry();
			const base = shapes[shape];
			// Copies of the small base shape: disposing a chunk frees its own buffers only.
			if (base.index) geometry.setIndex(base.index.clone());
			geometry.setAttribute("position", base.getAttribute("position").clone());
			geometry.setAttribute("normal", base.getAttribute("normal").clone());
			const buffer = new InstancedInterleavedBuffer(values, STRIDE);
			geometry.setAttribute(
				"aAt",
				new InterleavedBufferAttribute(buffer, 4, 0),
			);
			geometry.setAttribute(
				"aSize",
				new InterleavedBufferAttribute(buffer, 4, 4),
			);
			geometry.setAttribute(
				"aLook",
				new InterleavedBufferAttribute(buffer, 4, 8),
			);
			geometry.setAttribute(
				"aGrid",
				new InterleavedBufferAttribute(buffer, 4, 12),
			);
			geometry.instanceCount = count;
			const mesh = new Mesh(geometry, materials[shape]);
			mesh.frustumCulled = false;
			meshes.push(mesh);
			scene.add(mesh);
		}
		chunks.set(index, { meshes, data });
	}
	function dropChunk(index: number) {
		const chunk = chunks.get(index);
		if (!chunk) return;
		for (const mesh of chunk.meshes) {
			scene.remove(mesh);
			mesh.geometry.dispose();
		}
		chunks.delete(index);
	}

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
				if (index < first || index > last) dropChunk(index);
			// Nearest the window first, and at most two a frame while moving, so no frame stalls.
			const missing: number[] = [];
			for (let index = first; index <= last; index++)
				if (!chunks.has(index)) missing.push(index);
			const away = (index: number) =>
				Math.abs((index + 0.5) * CHUNK - distance);
			missing.sort((a, b) => away(a) - away(b));
			for (const index of still ? missing : missing.slice(0, 2))
				makeChunk(index);
			for (const [index, chunk] of chunks)
				for (const mesh of chunk.meshes)
					mesh.position.x = index * CHUNK - distance;

			shared.uSunDir.value.set(...light.sun);
			shared.uSunColour.value.setRGB(...light.sunColour);
			shared.uSunStrength.value = light.sunStrength;
			shared.uSkyAmbient.value.setRGB(...light.skyAmbient);
			shared.uGroundAmbient.value.setRGB(...light.groundAmbient);
			shared.uFog.value.setRGB(...light.horizon);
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
			shared.uField.value.setRGB(...light.field);
			shared.uFieldWater.value = light.water;
			shared.uRows.value = light.rows;
			shared.uSnowLine.value = light.snowLine;
			shared.uWaves.value = light.waves;
			shared.uRain.value = light.rain;
			shared.uFogDistance.value = light.visibility;
			skyUniforms.uTravel.value = distance % 1e6;
			skyUniforms.uThick.value = light.thick;
			skyUniforms.uTower.value = light.tower;
			skyUniforms.uHaze.value = light.haze;
			// How far either side the window sees, for each metre back.
			const spread =
				Math.tan((FOV * Math.PI) / 360) * camera.aspect * CROP * 1.05;
			ground.update(distance, spread, still);
			// The far trees' pictures are drawn again when the light or the season has moved on.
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
			forest.update(
				[...chunks.values()].map((chunk) => chunk.data),
				{
					distance,
					spread,
					signature,
					clock,
					still,
				},
			);
			camera.position.y = EYE + sway;
			weather.render(scene, camera, light, clock, {
				origin: [distance, EYE + sway, 0],
				velocity: [speed, 0, 0],
				speed,
				dt,
				still,
				...shelterAt(route, distance),
			});
		},
		dispose() {
			for (const index of chunks.keys()) dropChunk(index);
			for (const shape of Object.values(shapes)) shape.dispose();
			for (const material of Object.values(materials)) material.dispose();
			ground.dispose();
			forest.dispose();
			weather.dispose();
			sky.geometry.dispose();
			sky.material.dispose();
			renderer.dispose();
		},
		/** True while raindrops remain on the window glass. */
		get activeDrops() {
			return weather.activeDrops;
		},
		renderer,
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
