import { afterEach, expect, test, vi } from "bun:test";
import { createAerial } from "../src/themes/flight";
import { setIsle, setMassif, stock } from "../src/themes/flight/ground";
import { isleStock } from "../src/themes/flight/isles";
import { createStanding } from "../src/themes/flight/standing";
import { HEIGHTS } from "../src/parts/mountains/maps";

/** A scene that draws nothing: only the waiting for the mountains is looked at. */
const scene = vi.hoisted(() => ({
	made: false,
	done: undefined as (() => void) | undefined,
	/** Countries still to be made, and what is called when their making fails. */
	unmade: new Set<string>(),
	failed: new Map<string, () => void>(),
	drawn: 0,
}));
vi.mock("../src/themes/flight/scene", () => ({
	createFlightScene: () => ({
		raise: (done: () => void, failed: () => void, land: string) => {
			scene.done = done;
			scene.failed.set(land, failed);
		},
		ready: (land: string) => scene.made && !scene.unmade.has(land),
		resize: () => {},
		draw: () => {
			scene.drawn++;
		},
		dispose: () => {},
		loseContext: () => {},
	}),
}));

afterEach(() => {
	document.body.replaceChildren();
	scene.made = false;
	scene.drawn = 0;
	scene.unmade.clear();
	scene.failed.clear();
});

async function flight(random?: () => number) {
	const host = document.createElement("div");
	document.body.append(host);
	const wake = vi.fn();
	const layer = createAerial(host, wake, { seed: 2, random });
	layer.environment({ time: "day", land: "glacier" });
	await vi.waitFor(() => expect(wake).toHaveBeenCalledTimes(1));
	return { layer, wake, canvas: host.querySelector("canvas")! };
}
function finish() {
	stock.forEach((_, i) => setMassif(i, new Float32Array(HEIGHTS * HEIGHTS)));
	isleStock.forEach((_, i) => setIsle(i, new Float32Array(HEIGHTS * HEIGHTS)));
	scene.made = true;
	scene.done!();
}

test("under reduced motion the finished mountains wake the resting loop, and the one picture shows at once", async () => {
	const { layer, wake, canvas } = await flight();
	layer.render(0, true);
	expect(canvas.style.opacity).toBe("0");
	expect(scene.drawn).toBe(0);
	finish();
	expect(wake).toHaveBeenCalledTimes(2);
	layer.render(1, true);
	expect(scene.drawn).toBe(1);
	expect(canvas.style.opacity).toBe("");
	layer.dispose();
});

test("in motion the country fades in once its mountains are made", async () => {
	const { layer, canvas } = await flight();
	layer.render(0, false);
	layer.render(0.1, false);
	expect(canvas.style.opacity).toBe("0");
	finish();
	layer.render(0.2, false);
	layer.render(0.5, false);
	expect(Number(canvas.style.opacity)).toBeGreaterThan(0.2);
	expect(Number(canvas.style.opacity)).toBeLessThan(0.8);
	layer.render(1, false);
	expect(canvas.style.opacity).toBe("");
	expect(layer.country).toBe("glacier");
	layer.dispose();
});

test("a country that cannot be made while another is flown is left out by `auto`; the one flown is missed", async () => {
	// Runs evenly through all the choices.
	let n = 0;
	const { layer } = await flight(() => (n++ * 0.618) % 1);
	layer.render(0, false);
	finish();
	layer.render(0.1, false);
	expect(layer.lost).toBe(false);
	scene.unmade.add("desert");
	layer.environment({ time: "day", land: "auto" });
	layer.render(0.2, false);
	scene.failed.get("desert")!();
	expect(layer.lost).toBe(false);
	scene.failed.clear();
	const seen = new Set<string>();
	for (let t = 0.25; t < 1000; t += 0.25) {
		layer.render(t, false);
		seen.add(layer.country);
	}
	// It is not asked for again, nor flown to.
	expect(scene.failed.size).toBe(0);
	expect(seen).toEqual(new Set(["clouds", "ocean", "glacier", "volcano"]));
	// Chosen all the same it is tried once more, and then its failing is the layer's.
	layer.environment({ time: "day", land: "desert" });
	for (let t = 1000; t < 1002; t += 0.25) layer.render(t, false);
	expect(layer.country).toBe("desert");
	scene.failed.get("desert")!();
	expect(layer.lost).toBe(true);
	layer.dispose();
}, 20_000);

test("lava whose making failed is made again when the volcanoes are asked for again, with the mountains there already", async () => {
	const started: string[] = [];
	let broken = true;
	class Thread {
		onmessage?: (event: unknown) => void;
		onerror?: (error: unknown) => void;
		private lava: boolean;
		constructor(url: URL) {
			this.lava = String(url).includes("lava");
			started.push(this.lava ? "lava" : "mountains");
		}
		postMessage({ index }: { index: number }) {
			queueMicrotask(() => {
				if (this.lava && broken) this.onerror?.(new Error("broken"));
				else
					this.onmessage?.({
						data: {
							index,
							made: this.lava
								? new Uint8Array(3)
								: { levels: [], height: new Float32Array(HEIGHTS * HEIGHTS) },
						},
					});
			});
		}
		terminate() {}
	}
	const own = globalThis.Worker;
	globalThis.Worker = Thread as unknown as typeof Worker;
	try {
		// A context that takes everything.
		const gl = new Proxy({} as WebGL2RenderingContext, {
			get: (_, name) =>
				name === "isContextLost"
					? () => false
					: name === String(name).toUpperCase()
						? 1
						: () => ({}),
		});
		const standing = createStanding(gl, null);
		const [done, failed] = [vi.fn(), vi.fn()];
		standing.make("volcano", done, failed);
		await vi.waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
		expect(standing.whole("volcano")).toBe(false);
		const mountains = started.filter((one) => one === "mountains").length;
		broken = false;
		standing.make("volcano", done, failed);
		await vi.waitFor(() => expect(done).toHaveBeenCalledTimes(1));
		expect(standing.whole("volcano")).toBe(true);
		// The mountains are not made over again for it.
		expect(started.filter((one) => one === "mountains").length).toBe(mountains);
	} finally {
		globalThis.Worker = own;
	}
});
