import {
	PerspectiveCamera,
	Scene,
	WebGLRenderer,
	WebGLRenderTarget,
} from "three";
import { atmosphere, inputsOf } from "../src/parts/climate/atmosphere";
import { defaultSceneryChoice } from "../src/parts/climate/choice";
import { createClimateUniforms } from "../src/parts/climate/three";
import { createSceneSky } from "../src/parts/sky/three";
import { createTreeKit } from "../src/parts/trees/kit";
import { falls } from "../src/parts/trees/shed";
import { closeTreeStock } from "../src/parts/trees/stock";
import type { Vision } from "../src/parts/vision/kinds";
import {
	createWalk,
	defaultWalkChoice,
	type WalkChoice,
} from "../src/themes/walk";

type State = {
	/** PLANTED numbers for each tree (../src/parts/trees/kit.ts), and where the eye is, both on the land. */
	trees: number[];
	eye: [number, number, number];
	to: [number, number, number];
	season: number;
	/** Metres a second; as on a fine day if left out. */
	wind?: number;
	clock: number;
	/** Where the scene's origin is on the land. */
	base?: [number, number];
};

const [W, H] = [960, 540];
let renderer: WebGLRenderer;
let target: WebGLRenderTarget;
let kit: ReturnType<typeof createTreeKit>;
let sky: ReturnType<typeof createSceneSky>;
/** The pictures there were on the card before the trees were made. */
let before = 0;
const scene = new Scene();
const camera = new PerspectiveCamera(55, W / H, 0.1, 5000);
const climate = createClimateUniforms();

/** The picture of `state`, with what is in the air or without it, and how many things were drawn. */
function draw(state: State, visible: boolean) {
	const { trees, eye, to, season, clock, base = [0, 0] } = state;
	const [x, z] = [eye[0] - base[0], eye[2] - base[1]];
	camera.position.set(x, eye[1], z);
	camera.lookAt(to[0] - base[0], to[1], to[2] - base[1]);
	camera.updateMatrixWorld();
	const light = atmosphere(
		inputsOf(new Date(2026, 3, 10, 11), {
			...defaultSceneryChoice,
			time: "day",
			weather: "fine",
		}),
	);
	climate.set(light, 0);
	sky.update(light.sky);
	kit.season(season);
	kit.plant(
		trees.map((v, i) =>
			i % 8 === 1 ? v - base[0] : i % 8 === 3 ? v - base[1] : v,
		),
		x,
		z,
		{ about: 2, base },
	);
	kit.closeUp(camera);
	kit.blow(
		{ ...light, wind: state.wind ?? light.wind },
		clock,
		false,
		visible ? "none" : "wireframe",
	);
	renderer.setRenderTarget(target);
	renderer.render(scene, camera);
	const pixels = new Uint8Array(W * H * 4);
	renderer.readRenderTargetPixels(target, 0, 0, W, H, pixels);
	renderer.setRenderTarget(null);
	return { pixels, calls: renderer.info.render.calls };
}

/** Which picture elements differ by more than `most`. */
function apart(a: Uint8Array, b: Uint8Array, most = 6) {
	const at: number[] = [];
	for (let i = 0; i < a.length; i += 4)
		if ([0, 1, 2].some((c) => Math.abs(a[i + c]! - b[i + c]!) > most))
			at.push(i);
	return at;
}

const page = {
	async start() {
		renderer = new WebGLRenderer({ antialias: false });
		target = new WebGLRenderTarget(W, H, { samples: 4 });
		sky = createSceneSky(renderer);
		renderer.setRenderTarget(target);
		renderer.render(new Scene(), camera);
		before = renderer.info.memory.textures;
		kit = createTreeKit(
			scene,
			renderer,
			{ ...climate.uniforms, ...sky.map },
			await closeTreeStock(),
			{ sheds: true },
		);
		// (The first picture only has the shader made ready.)
		draw(
			{ trees: [], eye: [0, 2, 0], to: [9, 2, 0], season: 1.5, clock: 0 },
			true,
		);
	},
	/** How many trees shed, how many more things are drawn for it, and what of the picture it covers. */
	air(state: State) {
		const [without, whole] = [draw(state, false), draw(state, true)];
		const at = apart(without.pixels, whole.pixels);
		const mean = ({ pixels }: typeof whole, c: number) =>
			at.reduce((sum, i) => sum + pixels[i + c]!, 0) / Math.max(1, at.length);
		const warmth = (picture: typeof whole) =>
			mean(picture, 0) - mean(picture, 2);
		return {
			trees: kit.shedding,
			more: whole.calls - without.calls,
			covered: at.length,
			/** How much redder than blue it is, beyond what is behind it. */
			warmer: warmth(whole) - warmth(without),
			error: renderer.getContext().getError(),
		};
	},
	/** How many picture elements differ between two states, over what is in the air in the first. */
	between(one: State, other: State) {
		const first = draw(one, true).pixels;
		const air = apart(draw(one, false).pixels, first).length;
		return apart(first, draw(other, true).pixels, 24).length / air;
	},
	/** As `between`, the wind having turned from `wind` only `after` seconds before: to it as it was, and to the new one. */
	turned(state: State, wind: number, after: number) {
		const later = { ...state, clock: state.clock + after };
		// (Listed twice at one time, a picture has never known another wind.)
		draw({ ...state, wind }, true);
		const turned = draw(later, true).pixels;
		const as = draw({ ...later, wind }, true).pixels;
		const air = apart(draw({ ...later, wind }, false).pixels, as).length;
		const anew = draw(later, true).pixels;
		return {
			old: apart(turned, as, 24).length / air,
			anew: apart(turned, anew, 24).length / air,
		};
	},
	/**
	 * Whether trees shed in the walk along an avenue of cherries, one of the pass's (../src/themes/walk/nature),
	 * in each of the choices in turn: how many do, once some do or none does, or after 40 seconds.
	 */
	async walk(
		choices: {
			season: WalkChoice["season"];
			vision: Vision;
			some: boolean;
		}[],
	) {
		const { drawElementsInstanced } = WebGL2RenderingContext.prototype;
		let trees = 0;
		WebGL2RenderingContext.prototype.drawElementsInstanced = function (
			mode,
			count,
			type,
			offset,
			many,
		) {
			if (count === falls.petal.many * 12) trees = many;
			drawElementsInstanced.call(this, mode, count, type, offset, many);
		};
		const host = document.createElement("div");
		host.style.cssText = `position:relative;width:${W}px;height:${H}px`;
		document.body.append(host);
		const walk = createWalk(host, () => {}, { seed: 83, start: 350 });
		walk.resize();
		let seconds = 0;
		const seen: number[] = [];
		for (const { season, vision, some } of choices) {
			walk.environment({ ...defaultWalkChoice, season });
			walk.vision(vision);
			const canvas = host.querySelector("canvas")!;
			const until = performance.now() + 40_000;
			for (let kept = 0; kept < 5 && performance.now() < until;) {
				trees = 0;
				walk.render((seconds += 1 / 24), false);
				const whole = canvas.style.opacity === "";
				kept = whole && trees > 0 === some ? kept + 1 : 0;
				await new Promise((go) => setTimeout(go, 4));
			}
			seen.push(trees);
		}
		walk.dispose();
		host.remove();
		WebGL2RenderingContext.prototype.drawElementsInstanced =
			drawElementsInstanced;
		return seen;
	},
	end() {
		kit.dispose();
		return {
			geometries: renderer.info.memory.geometries,
			textures: renderer.info.memory.textures - before,
			children: scene.children.length,
		};
	},
};
export type ShedPage = typeof page;
declare global {
	interface Window {
		shed: ShedPage;
	}
}
window.shed = page;
