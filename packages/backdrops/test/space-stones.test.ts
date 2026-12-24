import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { afterEach, expect, test, vi } from "bun:test";
import { InstancedMesh, Mesh } from "three";
import { deckOutline, usualBridge } from "../src/themes/space/bridge";
import { eye } from "../src/themes/space/layout";
import { arrange } from "../src/themes/space/stage";
import { brokenIn, createStones } from "../src/themes/space/stones";
import { createSystem, type StarSystem } from "../src/themes/space/systems";
import { createVoyage, type SpaceFrame } from "../src/themes/space/voyage";

const real = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = real;
	vi.restoreAllMocks();
});
/** Answers the models from the disk; those named come to nothing. */
function serve(missing: readonly string[] = []) {
	const asked: string[] = [];
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		const name = basename(new URL(String(input)).pathname, ".glb");
		asked.push(name);
		if (missing.includes(name)) return new Response("", { status: 404 });
		return new Response(
			readFileSync(
				join(import.meta.dirname, `../src/parts/craft/assets/${name}.glb`),
			),
		);
	}) as typeof fetch;
	return asked;
}

const bridge = usualBridge(16 / 9);
const still: SpaceFrame = { ...createVoyage(1, true).step(0, true) };
function visit(has: (system: StarSystem) => boolean) {
	for (let index = 0; index < 200; index++) {
		const system = createSystem(1, index, true);
		if (system.showpiece || !has(system)) continue;
		const { layout, extras } = arrange(
			1,
			system,
			bridge.camera,
			deckOutline(bridge),
		);
		const frame = { ...still, system, jumps: index, age: 10 };
		return { system, layout, extras, frame };
	}
	throw new Error("no such system");
}
const belted = visit(({ extras }) =>
	extras.some(({ kind }) => kind === "belt"),
);
const struck = visit((system) => brokenIn(system) >= 0);
const unbelted = visit(({ extras }) => !extras.length);

function draw(
	stones: ReturnType<typeof createStones>,
	{ system, layout, extras, frame }: ReturnType<typeof visit>,
	change: Partial<SpaceFrame> = {},
) {
	const now = { ...frame, ...change };
	stones.adopt(now);
	stones.draw(
		now,
		system,
		layout,
		extras.belt,
		bridge.camera,
		eye(layout, now),
		1,
	);
	const meshes: Mesh[] = [];
	stones.group.traverseVisible((node) => {
		if (node instanceof Mesh) meshes.push(node);
	});
	return meshes;
}
const many = (meshes: Mesh[]) =>
	meshes.reduce(
		(sum, mesh) => sum + (mesh instanceof InstancedMesh ? mesh.count : 0),
		0,
	);

test("once the models are there a belt has all of its rocks, and a broken moon takes the ball's place", async () => {
	const asked = serve();
	const stones = createStones();
	expect(draw(stones, belted)).toEqual([]);
	expect(stones.instead(struck.system)).toBe(-1);
	await stones.load();
	expect(asked).toHaveLength(5);
	expect(many(draw(stones, belted))).toBe(belted.extras.belt!.rocks.length);
	const moons = draw(stones, struck).filter(
		(mesh) => !(mesh instanceof InstancedMesh),
	);
	expect(moons).toHaveLength(1);
	expect(stones.instead(struck.system)).toBe(brokenIn(struck.system));
	expect(stones.instead(belted.system)).toBe(brokenIn(belted.system));
	stones.dispose();
});

test("models that come while the viewer coasts are first used inside the next tunnel", async () => {
	serve();
	const stones = createStones();
	const coasting = { moving: true, arrival: 1 };
	draw(stones, belted, coasting);
	await stones.load();
	expect(draw(stones, belted, coasting)).toEqual([]);
	stones.adopt({ ...belted.frame, moving: true, arrival: 0 });
	expect(many(draw(stones, belted, coasting))).toBeGreaterThan(20);
	stones.dispose();
});

test("no rock of a belt is left once a system without one follows, however late a model came", async () => {
	const { promise, resolve } = Promise.withResolvers<void>();
	serve();
	const served = globalThis.fetch;
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		if (String(input).includes("shattermoon")) await promise;
		return served(input);
	}) as typeof fetch;
	const stones = createStones();
	const loading = stones.load();
	while (many(draw(stones, belted)) < belted.extras.belt!.rocks.length)
		await Bun.sleep(1);
	// The last model comes while the viewer is still there, and is taken up on the way to the next.
	resolve();
	await loading;
	expect(many(draw(stones, unbelted))).toBe(0);
	expect(many(draw(stones, belted))).toBe(belted.extras.belt!.rocks.length);
	stones.dispose();
});

test("without a single model space is there all the same, and one that is missing is made up for", async () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	serve([
		"asteroid-a",
		"asteroid-b",
		"asteroid-c",
		"asteroid-d",
		"shattermoon",
	]);
	const none = createStones();
	await none.load();
	expect(warn).toHaveBeenCalledTimes(5);
	expect(draw(none, belted)).toEqual([]);
	expect(draw(none, struck)).toEqual([]);
	expect(none.instead(struck.system)).toBe(-1);
	none.dispose();
	serve(["asteroid-b", "shattermoon"]);
	const some = createStones();
	await some.load();
	expect(many(draw(some, belted))).toBe(belted.extras.belt!.rocks.length);
	expect(some.instead(struck.system)).toBe(-1);
	some.dispose();
});
