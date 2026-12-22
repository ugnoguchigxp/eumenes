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
	Matrix4,
	Mesh,
	PerspectiveCamera,
	Scene,
	ShaderMaterial,
	Vector2,
	Vector3,
	WebGLRenderer,
} from "three";
import {
	EYE,
	Kind,
	STRIDE,
	Wall,
	buildChunk,
	landOf,
	shapes as shapeNames,
	type Chunk,
	type Shape,
} from "./city";
import { createSceneMountains } from "../mountains/three";
import { setTrainMassif, trainStock } from "./ranges";
import { CHUNK, CRUISE, type Route } from "./route";
import type { TreeStock } from "../trees/stock";
import { createForest } from "./forest";
import { createGround } from "./ground";
import { createTrainShadows, type ShadowSource } from "./shadows";
import { skyFragment, skyVertex } from "./shaders";
import { solidFragment, solidVertex } from "./solid-shaders";
import {
	createStationSignAtlas,
	stationSignFragment,
	stationSignVertex,
} from "./station-signs";
import type { Atmosphere } from "./sky";
import { createHalfSky } from "./half-sky";
import { createSceneSky } from "../sky/three";
import { createTrainWater } from "./water";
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
	// Angular coastal boulders displaced by deterministic noise, flat-faceted per face.
	const blob = new IcosahedronGeometry(1, 2).toNonIndexed();
	const pos = blob.getAttribute("position") as Float32BufferAttribute;
	for (let i = 0; i < pos.count; i++) {
		const x = pos.getX(i);
		const y = pos.getY(i);
		const z = pos.getZ(i);
		const n =
			0.86 +
			0.16 * Math.sin(x * 3.1 + y * 2.4 + z * 1.9) +
			0.1 * Math.cos(x * 5.7 - z * 4.3 + y * 2.1);
		pos.setXYZ(i, x * n, y * n, z * n);
	}
	blob.computeVertexNormals();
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

function createSharedUniforms() {
	return {
		uSunDir: { value: new Vector3(0, 1, 0) },
		uSunColour: { value: new Color() },
		uSunStrength: { value: 1 },
		uSkyAmbient: { value: new Color() },
		uGroundAmbient: { value: new Color() },
		uFog: { value: new Color() },
		uGlint: { value: 0 },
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
		uStationSpan: { value: new Vector2(1e5, -1e5) },
		uTunnelSpan: { value: new Vector2(1e5, -1e5) },
		uDistanceMod: { value: 0 },
		uShadowMap: { value: null as unknown },
		uShadowMatrix: { value: new Matrix4() },
		uShadowStrength: { value: 0 },
	};
}

function createChunkStore(
	scene: Scene,
	initialRoute: Route,
	shapes: Record<Shape, BufferGeometry>,
	materials: Record<Shape, ShaderMaterial>,
	clearMaterial: ShaderMaterial,
	stationSignMaterial: ShaderMaterial,
) {
	let route = initialRoute;
	const chunks = new Map<
		number,
		{ meshes: Mesh[]; shadows: ShadowSource[]; data: Chunk }
	>();
	function makeInstanced(
		shape: Shape,
		values: Float32Array,
		material: ShaderMaterial,
		renderOrder = 0,
	) {
		const count = values.length / STRIDE;
		if (!count) return null;
		const geometry = new InstancedBufferGeometry();
		const base = shapes[shape];
		if (base.index) geometry.setIndex(base.index.clone());
		geometry.setAttribute("position", base.getAttribute("position").clone());
		geometry.setAttribute("normal", base.getAttribute("normal").clone());
		const buffer = new InstancedInterleavedBuffer(values, STRIDE);
		geometry.setAttribute("aAt", new InterleavedBufferAttribute(buffer, 4, 0));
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
		const mesh = new Mesh(geometry, material);
		mesh.frustumCulled = false;
		mesh.renderOrder = renderOrder;
		scene.add(mesh);
		return mesh;
	}
	function make(index: number) {
		const data = buildChunk(route, index);
		const meshes: Mesh[] = [];
		const shadowSources: ShadowSource[] = [];
		for (const shape of shapeNames) {
			const values = data[shape];
			if (!values.length) continue;
			if (shape === "box") {
				const opaque: number[] = [];
				const clear: number[] = [];
				const signs: number[] = [];
				for (let i = 0; i < values.length; i += STRIDE) {
					const kind = values[i + 7];
					const flags = Math.round(values[i + 15]!);
					const dest =
						kind === Kind.glass && (flags & Wall.clear) !== 0
							? clear
							: kind === Kind.sign && (flags & Wall.station) !== 0
								? signs
								: opaque;
					for (let k = 0; k < STRIDE; k++) dest.push(values[i + k]!);
				}
				const opaqueMesh = makeInstanced(
					"box",
					Float32Array.from(opaque),
					materials.box,
				);
				if (opaqueMesh) {
					meshes.push(opaqueMesh);
					shadowSources.push({ mesh: opaqueMesh });
				}
				const signMesh = makeInstanced(
					"box",
					Float32Array.from(signs),
					stationSignMaterial,
					1,
				);
				if (signMesh) meshes.push(signMesh);
				const clearMesh = makeInstanced(
					"box",
					Float32Array.from(clear),
					clearMaterial,
					2,
				);
				if (clearMesh) meshes.push(clearMesh);
			} else {
				const mesh = makeInstanced(shape, values, materials[shape]);
				if (mesh) {
					meshes.push(mesh);
					if (shape === "prism" || shape === "cylinder")
						shadowSources.push({ mesh, prism: shape === "prism" });
				}
			}
		}
		chunks.set(index, { meshes, shadows: shadowSources, data });
	}
	function drop(index: number) {
		const chunk = chunks.get(index);
		if (!chunk) return;
		for (const mesh of chunk.meshes) {
			scene.remove(mesh);
			mesh.geometry.dispose();
		}
		chunks.delete(index);
	}
	function restart(nextRoute: Route) {
		for (const index of chunks.keys()) drop(index);
		route = nextRoute;
	}
	return { chunks, make, drop, restart };
}

/**
 * The town seen from the train window, in its own WebGL canvas. Each 80 metre chunk is four
 * instanced draws (boxes, roofs, cylinders, trees and hills); the sky and the ground are one draw each.
 */
export function createTrainScene(
	canvas: HTMLCanvasElement,
	initialRoute: Route,
	trees: TreeStock,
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
	const shapes = bases();
	/** The sky every scene shares; its map colours all that is far off or shines (../sky). */
	const heaven = createSceneSky(renderer);
	const shared = { ...createSharedUniforms(), ...heaven.map };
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
		blob: solid({ ROCK: "1" }),
	};
	const clearMaterial = new ShaderMaterial({
		uniforms: shared,
		defines: { CLEAR_GLASS: "1" },
		vertexShader: solidVertex,
		fragmentShader: solidFragment,
		transparent: true,
		depthWrite: false,
		side: DoubleSide,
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
	const water = createTrainWater(renderer, shared, sky.picture);
	const ground = createGround(
		scene,
		landOf(route),
		shared,
		range.uniforms,
		water.materials,
		forest,
	);
	const shadows = createTrainShadows(renderer, shared, forest.draws);
	const weather = createWeather(renderer);

	const {
		chunks,
		make: makeChunk,
		drop: dropChunk,
		restart: restartChunks,
	} = createChunkStore(
		scene,
		route,
		shapes,
		materials,
		clearMaterial,
		stationSignMaterial,
	);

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
			shared.uFogDistance.value = light.visibility;
			skyUniforms.uTravel.value = distance % 1e6;
			skyline.come(clock, still);
			skyUniforms.uThick.value = light.thick;
			skyUniforms.uHaze.value = light.haze;
			// How far either side the window sees, for each metre back.
			const spread =
				Math.tan((FOV * Math.PI) / 360) * camera.aspect * CROP * 1.05;
			range.aim(landOf(route).ranges, distance, 0, distance, 0);
			ground.update(distance, spread, still);
			water.update(distance, EYE + sway, clock, light, ground.waterNear);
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
			const shadowSources: ShadowSource[] = [];
			for (const chunk of chunks.values())
				for (const src of chunk.shadows) shadowSources.push(src);
			shadows.update(distance, light, shadowSources);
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
			restartChunks(nextRoute);
			ground.restart(landOf(nextRoute));
		},
		dispose() {
			for (const index of chunks.keys()) dropChunk(index);
			for (const shape of Object.values(shapes)) shape.dispose();
			for (const material of Object.values(materials)) material.dispose();
			clearMaterial.dispose();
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
