import {
	DataArrayTexture,
	DoubleSide,
	Matrix4,
	PerspectiveCamera,
	Scene,
	ShaderMaterial,
	Vector3,
	WebGLRenderer,
} from "three";
import {
	atmosphere,
	inputsOf,
	type Atmosphere,
} from "../src/parts/climate/atmosphere";
import type { SceneryChoice } from "../src/parts/climate/choice";
import { skyFragment, skyVertex } from "../src/parts/climate/glsl";
import { createClimateUniforms } from "../src/parts/climate/three";
import type { District } from "../src/parts/megacity/kinds";
import { loadProps } from "../src/parts/megacity/load";
import { cityFinish, createSceneMegacity } from "../src/parts/megacity/three";
import { createHalfSky } from "../src/parts/sky/half";
import { createSceneSky } from "../src/parts/sky/three";
import { createWeather } from "../src/parts/weather/three";
import { cityFov } from "../src/themes/walk/city-scene";
import { createStreet } from "../src/themes/walk/street";

export type CityAsked = {
	seed: number;
	/** Metres along the road. */
	at: number;
	/** One district from end to end. */
	only?: District;
	choice: Partial<SceneryChoice>;
	/** Radians to the open side and up, from the way on. */
	look?: number;
	up?: number;
	/** Metres above the road, and to the right of its middle. */
	high?: number;
	aside?: number;
	fov?: number;
	size?: [number, number];
	clock?: number;
	/** The point of the world that the scene's places are counted from (x and z). */
	base?: [number, number];
	/** Only the rain, the sky and the picture's finish: what they cost by themselves. */
	bare?: boolean;
};

/** The street under its sky and in its weather, seen by one who walks along it. */
async function open(asked: CityAsked) {
	const [width, height] = asked.size ?? [1920, 1080];
	const renderer = new WebGLRenderer({ antialias: false });
	renderer.setPixelRatio(1);
	renderer.info.autoReset = false;
	renderer.setSize(width, height, false);
	const scene = new Scene();
	const camera = new PerspectiveCamera(
		asked.fov ?? cityFov(width / height),
		width / height,
		0.2,
		1600,
	);
	const heaven = createSceneSky(renderer);
	const climate = createClimateUniforms();
	const ray = { value: new Matrix4() };
	// (No far mountains: the towers stand before them.)
	const nothing = new DataArrayTexture(new Uint8Array(12), 1, 1, 3);
	nothing.needsUpdate = true;
	const skyMaterial = new ShaderMaterial({
		uniforms: {
			...heaven.map,
			...climate.uniforms,
			uUnproject: ray,
			uThick: { value: 0 },
			uHaze: { value: 0 },
			uRidgeSea: { value: 1 },
			uRidgeSide: { value: 1 },
			uSkyline: { value: nothing },
			uSkylineShown: { value: 0 },
			uTravel: { value: 0 },
		},
		vertexShader: skyVertex,
		fragmentShader: skyFragment,
		side: DoubleSide,
	});
	const sky = createHalfSky(renderer, heaven, skyMaterial);
	scene.add(...sky.meshes);
	const road = createStreet(asked.seed, asked.only);
	const city = createSceneMegacity(renderer, heaven, await loadProps(), road);
	const base = asked.base ?? [0, 0];
	city.rebase(...base);
	if (!asked.bare) scene.add(city.group);
	const weather = createWeather(renderer, false, undefined, cityFinish);
	weather.resize(width, height, 1);
	const lightOf = (choice: Partial<SceneryChoice>): Atmosphere =>
		atmosphere(
			inputsOf(new Date(2026, 9, 10, 18), {
				time: "dusk",
				season: "autumn",
				weather: "drizzle",
				...choice,
			}),
		);
	const light = lightOf(asked.choice);
	const forward = new Vector3();
	const turning = new Matrix4();
	return {
		renderer,
		road,
		/** One picture from `here`; `whole`: with all of the city there. */
		draw(here: number, clock: number, whole: boolean) {
			const at = road.at(here);
			const u = asked.aside ?? -0.2 * at.open;
			const eye = [
				at.x - Math.sin(at.heading) * u,
				at.y + (asked.high ?? 1.6),
				at.z + Math.cos(at.heading) * u,
			] as const;
			const ahead = road.at(here + 17);
			const yaw =
				Math.atan2(ahead.z - eye[2], ahead.x - eye[0]) +
				(asked.look ?? 0) * at.open;
			camera.position.set(eye[0] - base[0], eye[1], eye[2] - base[1]);
			camera.rotation.set(
				(asked.up ?? 0.115) + at.grade,
				-yaw - Math.PI / 2,
				0,
				"YXZ",
			);
			camera.updateMatrixWorld();
			camera.getWorldDirection(forward);
			ray.value
				.copy(camera.projectionMatrixInverse)
				.premultiply(turning.extractRotation(camera.matrixWorld));
			renderer.info.reset();
			climate.set(light, clock);
			skyMaterial.uniforms.uThick!.value = light.thick;
			skyMaterial.uniforms.uHaze!.value = light.haze;
			city.keep(here, [eye[0], eye[2]], whole);
			// (The sky's own numbers first: the city is lit by its map.)
			sky.render({
				light,
				ray: ray.value,
				eye: [...eye],
				seed: asked.seed,
				clock,
				still: false,
			});
			city.light(light, clock, camera.position, forward);
			weather.render(scene, camera, light, clock, {
				origin: eye,
				velocity: [Math.cos(at.heading), 0, Math.sin(at.heading)],
				speed: 1,
				dt: 1 / 24,
				still: false,
				tunnel: city.coveredAt(here),
			});
		},
		/** Waits until the card has drawn all it was given. */
		wait() {
			const gl = renderer.getContext();
			gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
		},
		close() {
			city.dispose();
			sky.dispose();
			heaven.dispose();
			weather.dispose();
			nothing.dispose();
			const { geometries, textures } = renderer.info.memory;
			renderer.dispose();
			renderer.forceContextLoss();
			return { geometries, textures };
		},
	};
}

const middle = (values: number[], share: number) => {
	const sorted = [...values].sort((a, b) => a - b);
	const at = Math.min(sorted.length - 1, Math.floor(sorted.length * share));
	return +sorted[at]!.toFixed(2);
};

const show = {
	/** One picture, and what is left on the card once all is let go. */
	async cityShot(asked: CityAsked) {
		const view = await open(asked);
		view.draw(asked.at, asked.clock ?? 3, true);
		const url = view.renderer.domElement.toDataURL("image/png");
		const { triangles, calls } = view.renderer.info.render;
		const error = view.renderer.getContext().getError();
		const { district } = view.road.at(asked.at);
		return { url, error, district, triangles, calls, left: view.close() };
	},
	/** Milliseconds a picture takes, each asked for in turn, over and over. */
	async cityTimes(
		list: (CityAsked & { name: string })[],
		rounds: number,
		pictures: number,
	) {
		const views = [];
		for (const asked of list) {
			const view = await open(asked);
			view.draw(asked.at, 0, true);
			view.wait();
			views.push({ asked, view, took: [] as number[] });
		}
		for (let round = 0; round < rounds; round++)
			for (let k = 0; k < views.length; k++) {
				const { asked, view, took } = views[(k + round) % views.length]!;
				const at = asked.at + round * 0.5;
				view.draw(at, round, true);
				view.wait();
				const from = performance.now();
				for (let i = 0; i < pictures; i++) view.draw(at, round + i / 24, true);
				view.wait();
				took.push((performance.now() - from) / pictures);
				await new Promise((resolve) => setTimeout(resolve));
			}
		return views.map(({ asked, view, took }) => {
			view.close();
			return {
				name: asked.name,
				least: middle(took, 0),
				middle: middle(took, 0.5),
				most: middle(took, 0.9),
			};
		});
	},
	/**
	 * Milliseconds of the page's own work a picture, going on `step` metres each time; and what the
	 * card held at the start and at the end, and holds once all is let go.
	 */
	async cityWalk(asked: CityAsked, step: number, pictures: number) {
		const view = await open(asked);
		view.draw(asked.at, 0, true);
		view.wait();
		const { memory } = view.renderer.info;
		const held = [{ ...memory }];
		const took: number[] = [];
		for (let i = 1; i <= pictures; i++) {
			const from = performance.now();
			view.draw(asked.at + i * step, i / 24, false);
			took.push(performance.now() - from);
			if (i % 8) continue;
			view.wait();
			await new Promise((resolve) => setTimeout(resolve));
		}
		held.push({ ...memory });
		return {
			middle: middle(took, 0.5),
			most: middle(took, 0.99),
			longest: middle(took, 1),
			held,
			left: view.close(),
		};
	},
};
export type CityPage = typeof show;
declare global {
	interface Window {
		city: CityPage;
	}
}
window.city = show;
