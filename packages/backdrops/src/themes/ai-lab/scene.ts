import {
	AlwaysDepth,
	Color,
	DoubleSide,
	LineSegments,
	Mesh,
	PlaneGeometry,
	Points,
	Scene,
	ShaderMaterial,
	Texture,
	Vector3,
	WebGLRenderer,
	Vector4,
	type BufferGeometry,
	type Group,
	type Object3D,
	type Material,
} from "three";
import { createSceneSkyline } from "../../parts/mountains/three";
import { skyFragment } from "../../parts/climate/glsl";
import type { Look, Vision } from "../../parts/vision/kinds";
import { createWeather } from "../../parts/weather/three";
import { parseLabModel, parseLabRoom } from "./model";
import { createLabPerformance } from "./performance";
import { createLabView } from "./view";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import { plainAir, type Vec3 } from "../../parts/sky/air";
import { skyOf } from "../../parts/sky/lamps";
import { createSceneSky } from "../../parts/sky/three";
import {
	armVertex,
	armFragment,
	cityFragment,
	cityVertex,
	projectionFragment,
	projectionVertex,
	roomFragment,
	roomMaskFragment,
	roomVertex,
	solidFragment,
	solidVertex,
} from "./shaders";

async function asset(url: URL, signal: AbortSignal) {
	const response = await fetch(url, { signal });
	if (!response.ok)
		throw new Error(`AI lab asset unavailable: ${url.pathname}`);
	return response;
}

/** The only textures are the two exposures of the same view. Drop a late decode on a theme switch. */
async function exposure(url: URL, signal: AbortSignal) {
	const blob = await (await asset(url, signal)).blob();
	const bitmap = await createImageBitmap(blob, {
		imageOrientation: "flipY",
		premultiplyAlpha: "none",
		colorSpaceConversion: "none",
	});
	if (signal.aborted) bitmap.close();
	signal.throwIfAborted();
	const texture = new Texture(bitmap);
	texture.needsUpdate = true;
	texture.addEventListener("dispose", () => bitmap.close());
	return texture;
}

/** The projection's one colour in each vision, that of its lines there. */
const projected: Record<Exclude<Vision, "none">, readonly number[]> = {
	wireframe: [0.6, 0.82, 0.88],
	code: [0.42, 0.88, 0.56],
	flame: [0.96, 0.66, 0.28],
	pixel: [0.55, 0.78, 0.86],
	voxel: [0.55, 0.78, 0.86],
	manga: [0.8, 0.8, 0.8],
};

export async function loadLab(
	canvas: HTMLCanvasElement,
	signal: AbortSignal,
	/** Asks for another frame: the far mountains or the room's shape have just come. */
	wake: () => void,
	look: Readonly<Look> = { vision: "none" },
) {
	/** The room's own shape: read once a vision is first chosen, which its picture alone cannot show. */
	const shapeOf = async () => {
		const url = new URL("./assets/room.glb?no-inline", import.meta.url);
		return parseLabRoom(await (await asset(url, signal)).arrayBuffer());
	};
	// (Without it the lab still shows, as it is.)
	const first =
		look.vision === "none" ? undefined : shapeOf().catch(() => undefined);
	const modelUrl = new URL("./assets/outlook.glb?no-inline", import.meta.url);
	const bytes = asset(modelUrl, signal).then((r) => r.arrayBuffer());
	const geometry = bytes.then(parseLabModel);
	const assets = await Promise.allSettled([
		geometry,
		exposure(new URL("./assets/day.avif?no-inline", import.meta.url), signal),
		exposure(new URL("./assets/night.avif?no-inline", import.meta.url), signal),
	] as const);
	const [model, day, night] = assets;
	if (
		signal.aborted ||
		model.status === "rejected" ||
		day.status === "rejected" ||
		night.status === "rejected"
	) {
		if (day.status === "fulfilled") day.value.dispose();
		if (night.status === "fulfilled") night.value.dispose();
		signal.throwIfAborted();
		throw new Error("AI lab assets unavailable");
	}
	try {
		const scene = createScene(
			canvas,
			model.value,
			day.value,
			night.value,
			wake,
			look,
			shapeOf,
		);
		const shape = await first;
		if (shape) scene.takeRoom(shape);
		return scene;
	} catch (error) {
		day.value.dispose();
		night.value.dispose();
		throw error;
	}
}

/** The room as things and not as a picture, with its arm: only there, and only loaded, for a vision. */
function keepRoom(
	scene: Scene,
	arm: Object3D,
	uniforms: ShaderMaterial["uniforms"],
	shapeOf: () => Promise<BufferGeometry>,
	wake: () => void,
) {
	let solid: Mesh<BufferGeometry, ShaderMaterial> | undefined;
	let asked = false;
	let gone = false;
	const standing = arm.clone();
	standing.visible = false;
	scene.add(standing);
	function take(shape: BufferGeometry) {
		asked = true;
		if (gone) return shape.dispose();
		const material = new ShaderMaterial({
			uniforms,
			vertexShader: solidVertex,
			fragmentShader: solidFragment,
			side: DoubleSide,
		});
		solid = new Mesh(shape, material);
		solid.visible = false;
		solid.renderOrder = -1;
		scene.add(solid);
	}
	return {
		take,
		get there() {
			return !!solid;
		},
		need() {
			if (asked) return;
			asked = true;
			void shapeOf().then(
				(shape) => {
					take(shape);
					if (!gone) wake();
				},
				() => {},
			);
		},
		show(on: boolean) {
			if (solid) solid.visible = on;
			standing.visible = on;
		},
		turn(angle: number) {
			standing.rotation.y = angle;
		},
		dispose() {
			gone = true;
			solid?.geometry.dispose();
			solid?.material.dispose();
		},
	};
}

function createScene(
	canvas: HTMLCanvasElement,
	model: Group,
	day: Texture<ImageBitmap>,
	night: Texture<ImageBitmap>,
	wake: () => void,
	look: Readonly<Look>,
	shapeOf: () => Promise<BufferGeometry>,
) {
	const { pitch, tanHalfWidth } = model.userData;
	const sphere = model.getObjectByName("sphere")!;
	const arm = model.getObjectByName("arm")!;
	const work = createLabPerformance();
	const view = createLabView(
		pitch,
		tanHalfWidth,
		day.image.width / day.image.height,
	);
	const restAngle = arm.rotation.y;
	const phase = sphere.rotation.y;
	const outside = new Scene();
	const inside = new Scene();
	inside.add(sphere, arm);
	outside.add(model);
	const renderer = new WebGLRenderer({
		canvas,
		alpha: false,
		antialias: true,
		powerPreference: "low-power",
	});
	/** The sky every scene shares (../../parts/sky); the stars are the model's own. */
	const heaven = createSceneSky(renderer);
	/** The mountains many kilometres off, past the city. */
	const skyline = createSceneSkyline();
	const uniforms = {
		...skyline.uniforms,
		...heaven.uniforms,
		...heaven.map,
		uRoomDay: { value: day },
		uRoomNight: { value: night },
		uCropUV: { value: view.crop },
		uMeasure: { value: 0 },
		uTrace: { value: 0 },
		uDay: { value: 0 },
		uWarmth: { value: 0 },
		uFocalPx: { value: 1 },
		uAspect: { value: 1 },
		uTanHalf: { value: 1 },
		uPitch: { value: pitch },
		uCrop: { value: 1 },
		uSunDir: { value: new Vector3() },
		uSunColour: { value: new Color() },
		uSunStrength: { value: 0 },
		uSkyAmbient: { value: new Color() },
		uGlint: { value: 0 },
		uFog: { value: new Color() },
		uNight: { value: 0 },
		uLit: { value: 0 },
		uFogDistance: { value: 0 },
		uGlassDepth: { value: view.exterior.near },
		uClock: { value: 0 },
		uCloud: { value: 0 },
		uThick: { value: 0 },
		uTower: { value: 0 },
		uHaze: { value: 0 },
		uSnowLine: { value: 0 },
		uCover: { value: 0 },
		uRidgeSea: { value: 0 },
		uRidgeSide: { value: 1 },
		uOneColour: { value: new Vector4() },
	};
	const quad = new PlaneGeometry(2, 2);
	const materials = new Set<Material>();
	const geometries = new Set<BufferGeometry>([quad]);
	function plane(
		scene: Scene,
		vertexShader: string,
		fragmentShader: string,
		depthTest = false,
	) {
		const material = new ShaderMaterial({
			uniforms,
			vertexShader,
			fragmentShader,
			defines: { PAINTED_CLOUDS: 1 },
			depthWrite: false,
			depthTest,
			transparent: scene === inside,
		});
		materials.add(material);
		const mesh = new Mesh(quad, material);
		mesh.frustumCulled = false;
		mesh.renderOrder = -1;
		scene.add(mesh);
		return mesh;
	}
	// The room hides most of the view: only the windows need the sky, the city and the weather.
	const roomMask = plane(outside, roomVertex, roomMaskFragment);
	roomMask.material.colorWrite = false;
	// Depth is only written while the test is on.
	roomMask.material.depthTest = true;
	roomMask.material.depthFunc = AlwaysDepth;
	roomMask.material.depthWrite = true;
	roomMask.renderOrder = -2;
	// After the room's mask and the city, so that only the open windows shade the sky.
	plane(outside, roomVertex, skyFragment, true).renderOrder = 10;
	const picture = plane(inside, roomVertex, roomFragment);
	for (const scene of [model.getObjectByName("skyline")!, sphere, arm]) {
		for (const part of scene.children) {
			if (!(
				part instanceof Mesh ||
				part instanceof Points ||
				part instanceof LineSegments
			))
				continue;
			const particle = part instanceof Points;
			const hologram = scene === sphere;
			const instrument = scene === arm;
			const material = new ShaderMaterial({
				uniforms,
				vertexColors: true,
				side: DoubleSide,
				defines: particle
					? hologram
						? { PARTICLES: 1 }
						: part.name === "stars"
							? { WINDOWS: 1, STARS: 1 }
							: { WINDOWS: 1 }
					: {},
				vertexShader: instrument
					? armVertex
					: hologram
						? projectionVertex
						: cityVertex,
				fragmentShader: instrument
					? armFragment
					: hologram
						? projectionFragment
						: cityFragment,
				transparent: instrument || hologram || particle,
				depthWrite: !particle && !hologram,
				depthTest: !hologram,
			});
			part.material.dispose();
			part.material = material;
			if (particle) part.renderOrder = 1;
			materials.add(material);
			geometries.add(part.geometry);
		}
	}
	/** The vision drawn: none until the room's shape is there. */
	const shown: Look = { vision: "none" };
	const weather = createWeather(renderer, true, shown);
	skyline.make(wake);
	const room = keepRoom(outside, arm, uniforms, shapeOf, wake);
	const near = view.exterior.near;
	let dry = true;
	// Which vision a picture is drawn in is known only as it begins (../../parts/post.ts).
	outside.onBeforeRender = () => {
		const anew = weather.vision !== "none";
		room.show(anew);
		// Drops on the glass refract the picture around them, the part behind the room included.
		roomMask.visible = !anew && dry;
		const from = anew ? view.room.near : near;
		if (view.exterior.near !== from) {
			view.exterior.near = from;
			view.exterior.updateProjectionMatrix();
		}
	};
	return {
		takeRoom: room.take,
		perform(time: number, engaged: boolean) {
			return { pose: work.step(time, engaged), view: view.room };
		},
		resize(width: number, height: number, pixels: number) {
			const w = Math.max(1, width),
				h = Math.max(1, height);
			renderer.setPixelRatio(pixels);
			renderer.setSize(w, h, false);
			uniforms.uAspect.value = w / h;
			const tan = view.resize(w / h);
			uniforms.uTanHalf.value = tan;
			uniforms.uFocalPx.value = canvas.height / (2 * tan);
			weather.resize(w, h, pixels);
		},
		draw(sky: Atmosphere, clock: number, dt: number, still: boolean) {
			const u = uniforms;
			if (look.vision !== "none") room.need();
			shown.vision = room.there ? look.vision : "none";
			const cloud = sky.cloud * sky.thick;
			const day = (1 - sky.night) * (1 - 0.53 * cloud);
			u.uDay.value = day;
			u.uWarmth.value = day * Math.max(0, 1 - Math.abs(sky.elevation - 3) / 21);
			// The dome faces the sunrise on the left and the sunset on the right.
			const facing = ([across, up]: Vec3): Vec3 => {
				const x = across * 0.68;
				return [x, up, -Math.sqrt(Math.max(0, 1 - x * x - up * up))];
			};
			const { sun, moon, month, over } = sky.sky;
			heaven.update(
				skyOf(plainAir, { sun: facing(sun), moon: facing(moon), month }, over),
			);
			u.uSunDir.value.set(...facing(sky.sun));
			u.uSunColour.value.setRGB(...sky.sunColour);
			u.uSunStrength.value = sky.sunStrength;
			u.uSkyAmbient.value.setRGB(...sky.skyAmbient);
			u.uFog.value.setRGB(...sky.horizon);
			u.uNight.value = sky.night;
			u.uGlint.value = sky.glint;
			u.uFogDistance.value = sky.visibility;
			u.uCloud.value = sky.cloud;
			u.uThick.value = sky.thick;
			u.uHaze.value = sky.haze;
			u.uTower.value = sky.tower;
			u.uSnowLine.value = sky.snowLine;
			u.uCover.value = sky.cover;
			u.uLit.value = sky.lit;
			u.uClock.value = clock;
			skyline.come(clock, still);
			u.uMeasure.value = still ? 0 : work.measure;
			u.uTrace.value = still ? 0 : work.trace;
			arm.rotation.y = restAngle + 0.43 * (1 - u.uMeasure.value);
			sphere.rotation.y = phase + clock * 0.075;
			// The lamps inside the glass also illuminate the falling drops and flakes.
			const reflected = 0.22 + 0.23 * sky.night;
			const skyAmbient: Atmosphere["skyAmbient"] = [
				sky.skyAmbient[0] + reflected,
				sky.skyAmbient[1] + reflected,
				sky.skyAmbient[2] + reflected,
			];
			dry = sky.rain <= 0.01 && !weather.activeDrops;
			room.turn(arm.rotation.y);
			weather.render(
				outside,
				view.exterior,
				{ ...sky, skyAmbient },
				clock,
				{
					origin: [0, 0, 0],
					velocity: [0, 0, 0],
					speed: 0,
					dt,
					still,
				},
				// The screens, the board and the windows of the city are only painted.
				[0.35, 0.5],
			);
			const { vision } = weather;
			picture.visible = arm.visible = vision === "none";
			if (vision === "none") u.uOneColour.value.w = 0;
			else u.uOneColour.value.fromArray([...projected[vision], 1]);
			// Refraction and precipitation finish before the mullions, screens and projector.
			renderer.autoClear = false;
			renderer.clearDepth();
			renderer.render(inside, view.room);
			renderer.autoClear = true;
		},
		dispose() {
			room.dispose();
			skyline.dispose();
			heaven.dispose();
			weather.dispose();
			for (const g of geometries) g.dispose();
			for (const m of materials) m.dispose();
			day.dispose();
			night.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
		},
	};
}
export type LabScene = ReturnType<typeof createScene>;
export type LabFrame = ReturnType<LabScene["perform"]>;
