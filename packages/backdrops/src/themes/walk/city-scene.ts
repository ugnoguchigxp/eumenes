import {
	DataArrayTexture,
	DoubleSide,
	Matrix4,
	PerspectiveCamera,
	Scene,
	ShaderMaterial,
	Vector3,
	type WebGLRenderer,
} from "three";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import { skyFragment, skyVertex } from "../../parts/climate/glsl";
import { createClimateUniforms } from "../../parts/climate/three";
import { drawAhead } from "../../parts/compile-ahead";
import type { Side } from "../../parts/megacity/kinds";
import type { SceneTown } from "../../parts/megacity/town";
import type { Finish } from "../../parts/post";
import { createHalfSky } from "../../parts/sky/half";
import { createSceneSky, type SceneSky } from "../../parts/sky/three";
import type { Look } from "../../parts/vision/kinds";
import { createWeather } from "../../parts/weather/three";
import type { Street } from "./street";
import { createWalker, type Pose } from "./walker";
import { cityWay } from "./way";

/**
 * Degrees from the top of the picture to its bottom: less than in open country, for the boards to
 * crowd one before the other. An upright picture shows as much as there, or its sides were lost.
 */
export const cityFov = (aspect: number) =>
	46 + 9 * Math.min(1, Math.max(0, (1.3 - aspect) / 0.5));
/** Which town the road leads through: what draws it, and how its pictures are finished. */
export type TownView<D extends string> = {
	create(
		renderer: WebGLRenderer,
		heaven: SceneSky,
		road: Street<D>,
	): SceneTown<D> & {
		/** Where it is still reading some of what it draws: kept once that is there. */
		loaded?: Promise<unknown>;
		/** Under a roof of its own: 0 to 1, how much of the sun falls on one who walks there. */
		sunny?: () => number;
		/** As a town's; what the weather is out of doors may show under its roof too. */
		light(
			light: Atmosphere,
			clock: number,
			place: Vector3,
			forward: Vector3,
			outdoors: Atmosphere,
		): void;
	};
	finish: Readonly<Finish>;
	/** Degrees from the top of the picture to its bottom, by its width to its height. */
	fov(aspect: number): number;
	/**
	 * It is all under a roof of its own: no sky is drawn over it. What the hour and the weather out
	 * of doors come to for its streets, and for one who walks there.
	 */
	enclosed?: Readonly<
		Record<
			"street" | "figure",
			(light: Atmosphere, sunny?: number) => Atmosphere
		>
	>;
};
/** The scene's origin is moved to the walker after this many metres, so the numbers stay small. */
const REBASE = 1500;

/** The walk's picture in a town: its street under the sky, in its weather. */
export function createCityScene<D extends string>(
	renderer: WebGLRenderer,
	first: Street<D>,
	{ create, finish, fov, enclosed }: TownView<D>,
	look?: Readonly<Look>,
) {
	let road = first;
	const scene = new Scene();
	const camera = new PerspectiveCamera(fov(1), 1, 0.2, 1600);
	camera.rotation.order = "YXZ";
	const heaven = createSceneSky(renderer);
	const climate = createClimateUniforms();
	// (No far mountains: the towers stand before them.)
	const nothing = new DataArrayTexture(new Uint8Array(12), 1, 1, 3);
	nothing.needsUpdate = true;
	const skyUniforms = {
		...heaven.map,
		...climate.uniforms,
		uUnproject: { value: new Matrix4() },
		uThick: { value: 0 },
		uHaze: { value: 0 },
		uRidgeSea: { value: 1 },
		uRidgeSide: { value: 1 },
		uSkyline: { value: nothing },
		uSkylineShown: { value: 0 },
		uTravel: { value: 0 },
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
	if (!enclosed) scene.add(...sky.meshes);
	const city = create(renderer, heaven, road);
	scene.add(city.group);
	const weather = createWeather(renderer, false, look, finish);

	const base: [number, number] = [0, 0];
	const forward = new Vector3();
	const turning = new Matrix4();
	const ray = skyUniforms.uUnproject.value;
	let ready = false;
	let raising = false;
	let disposed = false;
	function draw(
		pose: Pose,
		clock: number,
		outside: Atmosphere,
		still: boolean,
		dt = 0,
	) {
		const light = enclosed?.street(outside) ?? outside;
		const { eye, walked } = pose;
		if (Math.hypot(eye[0] - base[0], eye[2] - base[1]) > REBASE) {
			base[0] = Math.round(eye[0] / 100) * 100;
			base[1] = Math.round(eye[2] / 100) * 100;
			city.rebase(...base);
		}
		road.forget(walked);
		camera.position.set(eye[0] - base[0], eye[1], eye[2] - base[1]);
		// three.js looks down −z; the walk's yaw turns from +x towards +z.
		camera.rotation.set(pose.pitch, -pose.yaw - Math.PI / 2, pose.roll);
		camera.updateMatrixWorld();
		camera.getWorldDirection(forward);
		ray
			.copy(camera.projectionMatrixInverse)
			.premultiply(turning.extractRotation(camera.matrixWorld));
		climate.set(light, clock);
		skyUniforms.uThick.value = light.thick;
		skyUniforms.uHaze.value = light.haze;
		city.keep(walked, [eye[0], eye[2]], still);
		// (The sky's own numbers first: the city is lit by its map.)
		if (!enclosed)
			sky.render({ light, ray, eye, seed: road.seed, clock, still });
		city.light(light, clock, camera.position, forward, outside);
		weather.render(
			scene,
			camera,
			light,
			clock,
			{
				origin: eye,
				velocity: pose.velocity,
				speed: pose.speed,
				dt,
				still,
				tunnel: city.coveredAt(walked),
			},
			// The boards' signs are only painted on them.
			[0, 0.5],
		);
	}
	return {
		resize(w: number, h: number, pixels: number) {
			const [width, height] = [w, h].map((n) => Math.max(1, Math.round(n)));
			renderer.setPixelRatio(pixels);
			renderer.setSize(width!, height!, false);
			camera.aspect = width! / height!;
			camera.fov = fov(camera.aspect);
			camera.updateProjectionMatrix();
			weather.resize(width!, height!, pixels);
		},
		/** Whether the card has made all it needs to draw the city. */
		get ready() {
			return ready;
		},
		/** Has the card make it, while the page goes on, for a picture in `light`. */
		raise(
			done: () => void,
			failed: () => void,
			light: Atmosphere,
			from: number,
		) {
			if (raising) return;
			raising = true;
			const pose = createWalker(cityWay(road), from).pose(0, true);
			const make = async () => {
				if (!disposed)
					await drawAhead(renderer, () => draw(pose, 0, light, true));
			};
			// (What there is first, while the rest is still read or made.)
			void (async () => {
				await make();
				if (!city.loaded) return;
				await city.loaded;
				await make();
			})().then(
				() => {
					if (disposed) return;
					ready = true;
					done();
				},
				() => {
					if (!disposed) failed();
				},
			);
		},
		/** One picture from `pose`, in `light`, at `clock` seconds; with `still` all of the city is made at once. */
		draw,
		/** The light and the weather on one who walks there, as they are in there. */
		on: (light: Atmosphere) => enclosed?.figure(light, city.sunny?.()) ?? light,
		/** What the walls on the `side` throw on one who walks there. */
		lightAt: (s: number, side: Side) => city.lightAt(s, side),
		/** Lets the old streets go and draws `next` from the next picture on. */
		restart(next: Street<D>) {
			road = next;
			city.along(road);
		},
		dispose() {
			disposed = true;
			city.dispose();
			sky.dispose();
			weather.dispose();
			nothing.dispose();
		},
	};
}
export type CityScene<D extends string> = ReturnType<typeof createCityScene<D>>;
