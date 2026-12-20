import {
	Color,
	DoubleSide,
	LineSegments,
	MathUtils,
	Mesh,
	PlaneGeometry,
	Points,
	Scene,
	ShaderMaterial,
	Texture,
	Vector2,
	Vector3,
	WebGLRenderer,
	type BufferGeometry,
	type Group,
	type Material,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { skyFragment, skyVertex } from "../train/shaders";
import { createWeather } from "../train/weather";
import { createLabPerformance } from "./performance";
import { createLabView } from "./view";
import type { Atmosphere } from "../train/sky";
import {
	armVertex,
	armFragment,
	cityFragment,
	cityVertex,
	projectionFragment,
	projectionVertex,
	roomFragment,
	roomVertex,
} from "./shaders";

async function asset(name: string, signal: AbortSignal) {
	const response = await fetch(`/ai-lab/${name}`, { signal });
	if (!response.ok) throw new Error(`AI lab asset unavailable: ${name}`);
	return response;
}

/** The only textures are the two exposures of the same view. Drop a late decode on a theme switch. */
async function exposure(name: string, signal: AbortSignal) {
	const blob = await (await asset(name, signal)).blob();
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

export async function loadLab(canvas: HTMLCanvasElement, signal: AbortSignal) {
	const bytes = asset("outlook.glb", signal).then((r) => r.arrayBuffer());
	const geometry = bytes.then((data) => new GLTFLoader().parseAsync(data, ""));
	const assets = await Promise.allSettled([
		geometry,
		exposure("day.webp", signal),
		exposure("night.webp", signal),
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
		return createScene(canvas, model.value.scene, day.value, night.value);
	} catch (error) {
		day.value.dispose();
		night.value.dispose();
		throw error;
	}
}

function createScene(
	canvas: HTMLCanvasElement,
	model: Group,
	day: Texture,
	night: Texture,
) {
	const { pitch, tanHalfWidth } = model.userData;
	const sphere = model.getObjectByName("sphere")!;
	const arm = model.getObjectByName("arm")!;
	const work = createLabPerformance();
	const view = createLabView(pitch);
	const outside = new Scene();
	const inside = new Scene();
	inside.add(sphere, arm);
	outside.add(model);
	const uniforms = {
		uRoomDay: { value: day },
		uRoomNight: { value: night },
		uCropUV: { value: new Vector2(1, 1) },
		uPan: { value: 0 },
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
		uSkyTop: { value: new Color() },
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
		uTravel: { value: 0 },
	};
	const quad = new PlaneGeometry(2, 2);
	const materials = new Set<Material>();
	const geometries = new Set<BufferGeometry>([quad]);
	function plane(scene: Scene, vertexShader: string, fragmentShader: string) {
		const material = new ShaderMaterial({
			uniforms,
			vertexShader,
			fragmentShader,
			defines: { STAR_CATALOGUE: 1 },
			depthWrite: false,
			depthTest: false,
			transparent: scene === inside,
		});
		materials.add(material);
		const mesh = new Mesh(quad, material);
		mesh.frustumCulled = false;
		mesh.renderOrder = -1;
		scene.add(mesh);
	}
	plane(outside, skyVertex, skyFragment);
	plane(inside, roomVertex, roomFragment);
	for (const scene of [model, sphere, arm]) {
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
	const renderer = new WebGLRenderer({
		canvas,
		alpha: false,
		antialias: true,
		powerPreference: "low-power",
	});
	const weather = createWeather(renderer);
	// A narrow screen can only show part of the dome. Follow the last steps
	// beside the desk by cropping the same window in all three passes.
	function frameRoom(near: number, resized = false) {
		const aspect = uniforms.uAspect.value;
		const width = uniforms.uCropUV.value.x;
		const aisle = Math.min(0.172, Math.max(0, (1.04 - aspect) * 0.36));
		const desk = Math.min(0.316, (1 - width) * 0.46);
		const pan = MathUtils.lerp(aisle, desk, near);
		if (!resized && uniforms.uPan.value === pan) return;
		uniforms.uPan.value = pan;
		view.resize(aspect, uniforms.uTanHalf.value, (2 * pan) / width);
	}
	return {
		perform(time: number, engaged: boolean) {
			const pose = work.step(time, engaged);
			frameRoom(1 - MathUtils.smoothstep(pose.y, 2.58, 3.92));
			return { pose, view: view.room };
		},
		resize(width: number, height: number, pixels: number) {
			const w = Math.max(1, width),
				h = Math.max(1, height);
			renderer.setPixelRatio(pixels);
			renderer.setSize(w, h, false);
			const aspect = w / h;
			const ratio = aspect / (16 / 9);
			const tan = tanHalfWidth / Math.max(aspect, 16 / 9);
			uniforms.uCropUV.value.set(Math.min(1, ratio), Math.min(1, 1 / ratio));
			uniforms.uAspect.value = aspect;
			uniforms.uTanHalf.value = tan;
			uniforms.uFocalPx.value = (h * pixels) / (2 * tan);
			frameRoom(0, true);
			weather.resize(w, h, pixels);
		},
		draw(sky: Atmosphere, clock: number, dt: number, still: boolean) {
			if (still) frameRoom(0);
			const u = uniforms;
			const cloud = sky.cloud * sky.thick;
			const day = (1 - sky.night) * (1 - 0.53 * cloud);
			u.uDay.value = day;
			u.uWarmth.value = day * Math.max(0, 1 - Math.abs(sky.elevation - 3) / 21);
			// The dome faces the sunrise on the left and the sunset on the right.
			const x = sky.sun[0] * 0.68;
			const y = Math.sin((Math.abs(sky.elevation) * Math.PI) / 180);
			u.uSunDir.value.set(x, y, -Math.sqrt(Math.max(0, 1 - x * x - y * y)));
			u.uSunColour.value.setRGB(...sky.sunColour);
			u.uSunStrength.value = sky.sunStrength;
			u.uSkyAmbient.value.setRGB(...sky.skyAmbient);
			u.uFog.value.setRGB(...sky.horizon);
			u.uNight.value = sky.night;
			u.uSkyTop.value.setRGB(...sky.skyTop);
			// Keep the blue of the original dome on clear nights.
			const blue = sky.night * (1 - cloud) * (1 - sky.haze);
			u.uSkyTop.value.r *= 1 - 0.8 * blue;
			u.uFog.value.r *= 1 - 0.68 * blue;
			u.uFog.value.g += 0.08 * blue;
			u.uSkyTop.value.b += 0.22 * blue;
			u.uSkyTop.value.g += 0.09 * blue;
			u.uFog.value.b += 0.21 * blue;
			u.uFogDistance.value = sky.visibility;
			u.uCloud.value = sky.cloud;
			u.uThick.value = sky.thick;
			u.uHaze.value = sky.haze;
			u.uTower.value = sky.tower;
			u.uSnowLine.value = sky.snowLine;
			u.uCover.value = sky.cover;
			u.uLit.value = sky.lit;
			u.uClock.value = clock;
			u.uMeasure.value = still ? 0 : work.measure;
			u.uTrace.value = still ? 0 : work.trace;
			arm.rotation.y = 0.43 * (1 - u.uMeasure.value);
			sphere.rotation.y = clock * 0.075;
			// The lamps inside the glass also illuminate the falling drops and flakes.
			const reflected = 0.22 + 0.23 * sky.night;
			const skyAmbient: Atmosphere["skyAmbient"] = [
				sky.skyAmbient[0] + reflected,
				sky.skyAmbient[1] + reflected,
				sky.skyAmbient[2] + reflected,
			];
			weather.render(outside, view.exterior, { ...sky, skyAmbient }, clock, {
				origin: [0, 0, 0],
				velocity: [0, 0, 0],
				speed: 0,
				dt,
				still,
			});
			// Refraction and precipitation finish before the mullions, screens and projector.
			renderer.autoClear = false;
			renderer.clearDepth();
			renderer.render(inside, view.room);
			renderer.autoClear = true;
		},
		dispose() {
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
