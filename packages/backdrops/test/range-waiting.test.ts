import { afterEach, expect, test, vi } from "bun:test";
import { createTrain } from "../src/themes/train";
import { createWalk } from "../src/themes/walk";

/** A scene that draws nothing: only the waiting for the mountains is looked at. */
const scene = vi.hoisted(() => {
	const state = {
		made: false,
		asked: 0,
		done: undefined as (() => void) | undefined,
		failed: undefined as (() => void) | undefined,
		/** For each picture, whether everything was made for it at once. */
		drawn: [] as boolean[],
		restarted: 0,
		released: 0,
	};
	const make = (still: number) => () => ({
		get ready() {
			return state.made;
		},
		raise: (done: () => void, failed: () => void) => {
			state.asked++;
			state.done = done;
			state.failed = failed;
		},
		resize: () => {},
		draw: (...all: unknown[]) => state.drawn.push(all[still] as boolean),
		restart: () => state.restarted++,
		dispose: () => {},
		renderer,
	});
	const renderer = {
		dispose: () => {},
		forceContextLoss: () => state.released++,
	};
	return { state, make, renderer };
});
vi.mock("../src/themes/walk/renderer", () => ({
	createWalkRenderer: () => scene.renderer,
}));
vi.mock("../src/themes/walk/nature/scene", () => ({
	createNatureScene: scene.make(3),
}));
vi.mock("../src/parts/trees/stock", () => ({
	treeStock: async () => ({}),
	closeTreeStock: async () => ({}),
}));
vi.mock("../src/themes/train/scene", () => ({
	createTrainScene: scene.make(4),
}));

const { state } = scene;
afterEach(() => {
	document.body.replaceChildren();
	Object.assign(state, {
		made: false,
		asked: 0,
		done: undefined,
		failed: undefined,
		drawn: [],
		restarted: 0,
		released: 0,
	});
});

const themes = [
	["walk", createWalk],
	["train", createTrain],
] as const;

async function begun(create: (typeof themes)[number][1]) {
	const host = document.createElement("div");
	document.body.append(host);
	const wake = vi.fn();
	const layer = create(host, wake, { seed: 3 })!;
	// (The walk loads its scene for the land chosen by its first picture.)
	layer.render(0, true);
	await vi.waitFor(() => expect(wake).toHaveBeenCalledTimes(1));
	return { layer, wake, canvas: host.querySelector("canvas")! };
}
function finish() {
	state.made = true;
	state.done!();
}

test.each(themes)(
	"%s: in motion the first picture is made whole and fades in once the mountains are made",
	async (_, create) => {
		const { layer, wake, canvas } = await begun(create);
		expect(layer.render(0, false)).toBe(true);
		layer.render(0.1, false);
		expect(canvas.style.opacity).toBe("0");
		expect(state.drawn).toEqual([]);
		finish();
		expect(wake).toHaveBeenCalledTimes(2);
		layer.render(0.2, false);
		layer.render(0.45, false);
		expect(Number(canvas.style.opacity)).toBeGreaterThan(0.2);
		expect(Number(canvas.style.opacity)).toBeLessThan(0.8);
		layer.render(1, false);
		expect(canvas.style.opacity).toBe("");
		expect(state.drawn).toEqual([true, false, false]);
		expect(state.restarted).toBe(0);
		layer.dispose();
	},
);

test.each(themes)(
	"%s: under reduced motion the finished mountains wake the resting loop, and the one picture shows at once",
	async (_, create) => {
		const { layer, wake, canvas } = await begun(create);
		layer.render(0, true);
		expect(canvas.style.opacity).toBe("0");
		finish();
		expect(wake).toHaveBeenCalledTimes(2);
		layer.render(1, true);
		expect(state.drawn).toEqual([true]);
		expect(canvas.style.opacity).toBe("");
		// It is the place already chosen, not another.
		expect(state.restarted).toBe(0);
		layer.dispose();
	},
);

test.each(themes)(
	"%s: without its mountains the layer is lost, once, and its context given back",
	async (_, create) => {
		const { layer, wake } = await begun(create);
		layer.render(0, false);
		state.failed!();
		state.failed!();
		expect(layer.lost).toBe(true);
		expect(wake).toHaveBeenCalledTimes(2);
		layer.render(0.1, false);
		expect(state.drawn).toEqual([]);
		layer.dispose();
		expect(state.released).toBe(1);
	},
);

test.each(themes)(
	"%s: a layer let go while the mountains are made is not woken by them",
	async (_, create) => {
		const { layer, wake } = await begun(create);
		layer.render(0, false);
		layer.dispose();
		finish();
		state.failed!();
		expect(wake).toHaveBeenCalledTimes(1);
	},
);
