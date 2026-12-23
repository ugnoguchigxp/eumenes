import {
	Box3,
	BoxGeometry,
	type BufferAttribute,
	type BufferGeometry,
	InstancedBufferGeometry,
	InstancedMesh,
	Matrix4,
	Mesh,
	Scene,
	ShaderMaterial,
	Vector3,
} from "three";
import { beforeAll, expect, test, vi } from "bun:test";
import {
	FAR,
	type ModelledShape,
	type TuftForm,
	TILE,
} from "../src/themes/submarine/growth/kinds";
import { loadModelled } from "../src/themes/submarine/growth/modelled";
import {
	createPartLayer,
	packParts,
} from "../src/themes/submarine/growth/parts-layer";
import type { PictureStock } from "../src/themes/submarine/growth/pictures";
import { tallBox } from "../src/themes/submarine/growth/sizes";
import { createTufts } from "../src/themes/submarine/growth/tufts-layer";
import { gardenHaunts, siteOf } from "../src/themes/submarine/growth/site";
import {
	createJourney,
	nextOf,
	poseAt,
	type Pose,
} from "../src/themes/submarine/journey";
import {
	Parts,
	shapeNames,
	type ShapeName,
} from "../src/themes/submarine/parts";
import { createSeaFloor } from "../src/themes/submarine/scene-floor";
import { buildSight } from "../src/themes/submarine/sights";
import { creatureOf } from "./creature-files";
import { dives, raiseSea } from "./submarine-voyage";

const pictures: PictureStock = {
	data: new Uint8Array(2 * 2 * 4 * 6),
	width: 2,
	height: 2,
	layers: 6,
};
/** The files that cannot be read. */
const missing = new Set<string>();
vi.mock("../src/parts/creatures/load", async (original) => ({
	...(await original<typeof import("../src/parts/creatures/load")>()),
	tryCreature: async <T>(
		id: Parameters<typeof creatureOf>[0],
		make: (creature: Awaited<ReturnType<typeof creatureOf>>) => T,
	) => (missing.has(id) ? undefined : make(await creatureOf(id))),
}));
vi.mock("../src/themes/submarine/growth/pictures", async (original) => ({
	...(await original<
		typeof import("../src/themes/submarine/growth/pictures")
	>()),
	readPictures: () =>
		Promise.resolve(missing.has("plants") ? undefined : pictures),
}));
beforeAll(raiseSea, 30_000);

/** The instances each visible mesh of a scene draws, in all. */
const instances = (scene: Scene) =>
	scene.children.reduce(
		(sum, child) =>
			sum + (child instanceof InstancedMesh && child.visible ? child.count : 0),
		0,
	);

async function partLayer() {
	const shapes = Object.fromEntries(
		shapeNames.map((name, i) => [name, new BoxGeometry(1, 1, 1, 1, 1, i + 1)]),
	) as unknown as Record<ShapeName, BoxGeometry>;
	const scene = new Scene();
	const casters = new Scene();
	const material = () => new ShaderMaterial();
	const layer = createPartLayer(scene, casters, shapes, {
		solid: material(),
		glass: material(),
		shadow: material(),
	});
	const modelled = await loadModelled({} as never);
	layer.add(modelled);
	const count = (geometry: BufferGeometry) =>
		scene.children.reduce(
			(sum, child) =>
				sum +
				(child instanceof InstancedMesh &&
				child.visible &&
				child.geometry.index!.count === geometry.index!.count
					? child.count
					: 0),
			0,
		);
	/** How many of one shape are drawn, by its geometry: as it is, and as its far shape. */
	const drawn = (shape: ShapeName) =>
		count(modelled[shape as ModelledShape]?.near ?? shapes[shape]);
	const plain = (shape: ModelledShape) => count(modelled[shape]!.far!);
	return { layer, scene, casters, drawn, plain };
}

test("far off a plainer shape stands in or none, and only wide growth near casts shadows", async () => {
	const { layer, casters, drawn, plain } = await partLayer();
	const out = new Parts();
	const near = 10;
	const far = FAR + 20;
	out.put("coral-table", [near, 0, 0], [1, 0.5, 1]);
	out.put("coral-table", [near, 0, 0], [0.5, 0.2, 0.5]);
	out.put("coral-table", [far, 0, 0], [2, 1, 2]);
	out.put("mound", [far, 0, 0], [9, 2, 9]);
	out.put("anemone", [near, 0, 0], [1, 1, 1]);
	out.put("anemone", [far, 0, 0], [1, 1, 1]);
	out.put("boulderA", [far, 0, 0], [2, 1, 2]);
	out.put("pebbleA", [near, 0, 0], [1, 1, 1]);
	layer.fill([packParts(out.list, false)], new Vector3());
	expect(drawn("coral-table")).toBe(2);
	expect(plain("coral-table")).toBe(1);
	expect(drawn("lump")).toBe(1);
	expect(drawn("anemone")).toBe(1);
	// A stone is its own shape at any distance.
	expect(drawn("boulderA")).toBe(1);
	expect(drawn("pebbleA")).toBe(1);
	// The one near colony a metre wide: not the small one, the pebble, or anything far.
	expect(instances(casters)).toBe(1);
	expect(layer.counts).toMatchObject({ parts: 7, shades: 1, remade: 0 });
});

test("a rounded coral shows its valleys where it is large, and is plain where it is small", async () => {
	const { layer, drawn, plain } = await partLayer();
	const out = new Parts();
	out.put("coral-massive-2", [10, 0, 0], [2, 1.1, 2]);
	out.put("coral-massive-2", [10, 0, 0], [0.6, 0.3, 0.6]);
	layer.fill([packParts(out.list, false)], new Vector3());
	expect(drawn("coral-massive-2")).toBe(1);
	expect(plain("coral-massive-2")).toBe(1);
});

test("a creature stands as large as its part says, whatever the size in its file", async () => {
	const { layer, scene } = await partLayer();
	const out = new Parts();
	const size = tallBox("whale-rib", 2);
	out.put("whale-rib", [3, 1, 2], size);
	layer.fill([packParts(out.list, true)], new Vector3());
	const mesh = scene.children.find(
		(child): child is InstancedMesh =>
			child instanceof InstancedMesh && child.visible && child.count > 0,
	)!;
	const box = new Box3().setFromBufferAttribute(
		mesh.geometry.getAttribute("position") as BufferAttribute,
	);
	const matrix = new Matrix4();
	mesh.getMatrixAt(0, matrix);
	box.applyMatrix4(matrix);
	expect(box.min.y).toBeCloseTo(1, 1);
	expect(box.max.y).toBeCloseTo(3, 1);
	expect(box.max.x - box.min.x).toBeLessThan(size[0] * 1.02);
	expect(box.max.z - box.min.z).toBeLessThan(size[2] * 1.02);
});

test("a kind whose file cannot be read is not drawn, and all else as before", async () => {
	const out = new Parts();
	out.put("crab", [5, 0, 0], [1, 1, 1]);
	out.put("anemone", [5, 0, 0], [1, 1, 1]);
	out.put("boulderA", [5, 0, 0], [1, 1, 1]);
	missing.add("crab");
	try {
		const { layer, scene, drawn } = await partLayer();
		layer.fill([packParts(out.list, false)], new Vector3());
		expect(instances(scene)).toBe(2);
		expect([drawn("anemone"), drawn("boulderA")]).toEqual([1, 1]);
	} finally {
		missing.clear();
	}
});

test("what a sight is built of keeps its shape and its shadow however far; glass throws none", async () => {
	const { layer, casters, drawn } = await partLayer();
	const out = new Parts();
	out.put("cylinder", [200, 0, 0], [0.4, 0.4, 0.4]);
	out.put("box", [200, 0, 0], [1, 1, 1]);
	out.put("dome", [5, 0, 0], [9, 9, 9], { glass: true });
	out.put("barnacles", [200, 0, 0], [1, 1, 1]);
	layer.fill([packParts(out.list, true)], new Vector3());
	expect(drawn("cylinder")).toBe(1);
	expect(drawn("barnacles")).toBe(0);
	expect(instances(casters)).toBe(2);
});

test("a kelp far off is drawn plainer, sea grass there not at all", () => {
	const scene = new Scene();
	const tufts = createTufts(scene, {} as never, pictures);
	const at = (form: TuftForm, x: number) => ({
		form,
		at: [x, 0, 0] as [number, number, number],
		size: 1,
		yaw: 0,
		look: 7,
		tint: 0,
	});
	const chunk = tufts.pack([
		at("kelp", 10),
		at("kelp", FAR + 30),
		at("blades", 10),
		at("blades", FAR + 30),
	]);
	tufts.fill([chunk], new Vector3(), 8);
	const counts = scene.children.map((child) =>
		child instanceof Mesh && child.visible
			? (child.geometry as InstancedBufferGeometry).instanceCount
			: 0,
	);
	// In the order of `tuftForms`: blades first, the kelp and its far form last.
	expect([counts[0], counts.at(-2), counts.at(-1)]).toEqual([1, 1, 1]);
	expect(tufts.counts.tufts).toBe(3);
});

test("over the floor one tile is made a picture, no mesh made anew; after a jump all at once", async () => {
	const scene = new Scene();
	const casters = new Scene();
	const hills = { uniforms: {}, aim: () => {} };
	const floor = createSeaFloor(scene, casters, {} as never, hills as never);
	await floor.load();
	const dive = dives(7, 4)[3]!;
	// The fish of the gardens come with the sight's, in the one list made for the dive.
	const own = buildSight(dive.sight);
	const gardens = gardenHaunts(siteOf(dive, own.parts));
	expect(floor.use(dive).haunts).toHaveLength(
		own.haunts.length + gardens.length,
	);
	expect(floor.use(dive).haunts).toBe(floor.use(dive).haunts);
	const eye = new Vector3();
	const show = (time: number, still = false) => {
		const pose = poseAt(dive, time);
		eye.set(pose.x, pose.y, pose.z);
		floor.show(dive, eye, true, true, time, still);
		return floor.counts;
	};
	const from = dive.start + 30;
	// Laid before the first picture: the sight, then a tile a step.
	const start = poseAt(dive, from);
	const laying = floor.lay(dive, start.x, start.z);
	laying.next();
	expect(floor.counts.made).toBe(0);
	laying.next();
	expect(floor.counts.made).toBe(1);
	while (!laying.next().done);
	const first = show(from);
	expect(first.tiles).toBe(25);
	expect(first.made).toBe(25);
	let made = first.made;
	const begun = eye.clone();
	let time = from;
	while (eye.distanceTo(begun) < 4 * TILE && time < dive.end - 1) {
		time += 0.25;
		const now = show(time);
		expect(now.made - made).toBeLessThanOrEqual(1);
		made = now.made;
	}
	expect(made).toBeGreaterThan(25);
	expect(floor.counts.remade).toBe(0);
	// Far on in the voyage: everything round the eye is wanted at once.
	const before = floor.counts.made;
	const after = show(time + 120);
	expect(after.tiles).toBe(25);
	expect(after.made - before).toBeGreaterThan(9);
	floor.dispose();
}, 30_000);

/** Where each thing drawn within 35 m ahead of `eye` stands: parts and tufts, by their mesh. */
function ahead(scene: Scene, eye: Pose) {
	const [ux, uz] = [
		Math.cos(eye.heading + eye.look),
		Math.sin(eye.heading + eye.look),
	];
	const seen = new Set<string>();
	const take = (mesh: Mesh, at: ArrayLike<number>, from: number) => {
		const [x, y, z] = [at[from]!, at[from + 1]!, at[from + 2]!];
		const [dx, dz] = [x - eye.x, z - eye.z];
		const along = dx * ux + dz * uz;
		if (
			along > 1 &&
			Math.abs(dz * ux - dx * uz) < along &&
			Math.hypot(dx, y - eye.y, dz) < 35
		)
			seen.add(`${mesh.id} ${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)}`);
	};
	for (const mesh of scene.children) {
		if (!(mesh instanceof Mesh) || !mesh.visible) continue;
		if (mesh instanceof InstancedMesh)
			for (let i = 0; i < mesh.count; i++)
				take(mesh, mesh.instanceMatrix.array, i * 16 + 12);
		else if (mesh.geometry instanceof InstancedBufferGeometry) {
			const at = mesh.geometry.getAttribute("aAt");
			for (let i = 0; i < mesh.geometry.instanceCount; i++)
				take(mesh, at.array, i * at.itemSize);
		}
	}
	return seen;
}

test("where one dive gives way to the next over the one floor, what is seen ahead stays", async () => {
	let switches = 0;
	let things = 0;
	for (const seed of [7, 11, 23]) {
		const journey = createJourney(seed);
		const scene = new Scene();
		const hills = { uniforms: {}, aim: () => {} };
		const floor = createSeaFloor(
			scene,
			new Scene(),
			{} as never,
			hills as never,
		);
		await floor.load();
		let dive = journey.diveAt(0);
		for (let i = 0; i < 8; i++) {
			const eye = new Vector3();
			const show = (now: typeof dive, time: number) => {
				const pose = poseAt(now, time);
				floor.show(
					now,
					eye.set(pose.x, pose.y, pose.z),
					true,
					true,
					time,
					false,
				);
				return floor.counts.made;
			};
			// The next dive is worked out a while before this one ends, as in the voyage.
			let made = show(dive, dive.end - 25);
			const next = journey.diveAt(dive.end + 0.01);
			for (let time = dive.end - 24.75; time < dive.end; time += 0.25) {
				const now = show(dive, time);
				expect(now - made).toBeLessThanOrEqual(1);
				made = now;
			}
			if (next.floor.from === dive.sight.ground) {
				const pose = poseAt(next, next.start);
				const before = ahead(scene, pose);
				expect(show(next, next.start + 0.02) - made).toBeLessThanOrEqual(1);
				const after = ahead(scene, pose);
				const same = [...after].filter((thing) => before.has(thing)).length;
				const most = Math.max(before.size, after.size);
				expect(same).toBeGreaterThanOrEqual(most * 0.98);
				switches++;
				things += most;
			}
			dive = next;
		}
		expect(floor.counts.remade).toBe(0);
		floor.dispose();
	}
	// The comparison is of something: most switches go on over the floor, some past much growth.
	expect(switches).toBeGreaterThan(12);
	expect(things).toBeGreaterThan(5000);
}, 120_000);

test("a dive chosen anew is the one laid ahead", () => {
	const journey = createJourney(7);
	const dive = journey.diveAt(0);
	const known = journey.diveAt(dive.end + 0.01);
	expect(nextOf(dive)).toBe(known);
	journey.choose("galleon", 0);
	expect(nextOf(dive)).toBeUndefined();
	const anew = journey.diveAt(dive.end + 0.01);
	expect(nextOf(dive)).toBe(anew);
	expect(anew).not.toBe(known);
});
