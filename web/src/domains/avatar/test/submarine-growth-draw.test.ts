import {
	BoxGeometry,
	InstancedBufferGeometry,
	InstancedMesh,
	Mesh,
	Scene,
	ShaderMaterial,
	Vector3,
} from "three";
import { beforeAll, expect, test } from "vitest";
import { drawPictures, type PictureStock } from "../submarine/growth/cards";
import { FAR, type TuftForm } from "../submarine/growth/kinds";
import { createPartLayer, packParts } from "../submarine/growth/parts-layer";
import { createTufts } from "../submarine/growth/tufts-layer";
import { gardenHaunts, siteOf } from "../submarine/growth/site";
import { TILE } from "../submarine/growth/tile";
import { poseAt } from "../submarine/journey";
import { Parts, shapeNames, type ShapeName } from "../submarine/parts";
import { createSeaFloor } from "../submarine/scene-floor";
import { buildSight } from "../submarine/sights";
import { dives, raiseSea } from "./submarine-voyage";

let pictures: PictureStock;
beforeAll(async () => {
	const drawing = drawPictures();
	let step = drawing.next();
	while (!step.done) step = drawing.next();
	pictures = step.value;
	await raiseSea();
}, 30_000);

/** The instances each visible mesh of a scene draws, in all. */
const instances = (scene: Scene) =>
	scene.children.reduce(
		(sum, child) =>
			sum + (child instanceof InstancedMesh && child.visible ? child.count : 0),
		0,
	);

function partLayer() {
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
	/** The drawn meshes of one shape, by its geometry. */
	const drawn = (shape: ShapeName) => {
		const faces = shapes[shape].index!.count;
		return scene.children.reduce(
			(sum, child) =>
				sum +
				(child instanceof InstancedMesh &&
				child.visible &&
				child.geometry.index!.count === faces
					? child.count
					: 0),
			0,
		);
	};
	return { layer, scene, casters, drawn };
}

test("far off a plainer shape stands in or none, and only wide growth near casts shadows", () => {
	const { layer, casters, drawn } = partLayer();
	const out = new Parts();
	const near = 10;
	const far = FAR + 20;
	out.put("massive", [near, 0, 0], [1, 1, 1]);
	out.put("massive", [near, 0, 0], [0.5, 0.4, 0.5]);
	out.put("massive", [far, 0, 0], [2, 2, 2]);
	out.put("polyp", [near, 0, 0], [1, 1, 1]);
	out.put("polyp", [far, 0, 0], [1, 1, 1]);
	out.put("boulderA", [far, 0, 0], [2, 1, 2]);
	out.put("pebbleA", [near, 0, 0], [1, 1, 1]);
	layer.fill([packParts(out.list, false)], new Vector3());
	expect(drawn("massive")).toBe(2);
	expect(drawn("lump")).toBe(1);
	expect(drawn("polyp")).toBe(1);
	// A stone is its own shape at any distance.
	expect(drawn("boulderA")).toBe(1);
	expect(drawn("pebbleA")).toBe(1);
	// The one near colony a metre wide: not the small one, the pebble, or anything far.
	expect(instances(casters)).toBe(1);
	expect(layer.counts).toMatchObject({ parts: 6, shades: 1, remade: 0 });
});

test("what a sight is built of keeps its shape and its shadow however far; glass throws none", () => {
	const { layer, casters, drawn } = partLayer();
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

test("over the floor one tile is made a picture, no mesh made anew; after a jump all at once", () => {
	const scene = new Scene();
	const casters = new Scene();
	const hills = { uniforms: {}, aim: () => {} };
	const floor = createSeaFloor(scene, casters, {} as never, hills as never);
	floor.plant(pictures);
	// What grows has its shapes made a step at a time, before anything is shown.
	for (const making = floor.grow(); !making.next().done;);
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
});
