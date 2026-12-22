import type { BufferGeometry } from "three";
import { random } from "../noise";
import {
	antlers,
	candelabrum,
	coarseThicket,
	cushion,
	fingers,
	sprigs,
} from "./branching";
import {
	barnacles,
	chimney,
	mussels,
	polyp,
	slug,
	worms,
} from "./forms-animals";
import { barrel, pillar, plates, table } from "./forms-corals";
import { brain, knobs, massive, starCoral } from "./forms-heads";
import { Mesh } from "./forms-mesh";
import { stoneShapeNames, type GrowthShape } from "./kinds";
import { outcropMesh, type OutcropShape } from "./outcrop";
import { stoneGeometries, stoneProportions, stoneTop } from "./stones";

/**
 * How each shape is proportioned: its height and its depth, for a width of 1. Every unit shape
 * fills -0.5 to 0.5 across (x and z) and 0 to 1 high, so that the size a part is given is its true
 * size in metres: for a width `s`, `[s, s * height, s * depth]`. A slug is long along x; a bamboo
 * coral branches in the x–y plane.
 */
export const growthProportions: Record<
	GrowthShape,
	readonly [height: number, depth: number]
> = {
	...stoneProportions,
	mound: [0.28, 1],
	stack: [0.75, 1],
	lump: [0.75, 1],
	brain: [0.5, 0.92],
	starCoral: [0.46, 1],
	knobs: [0.62, 1],
	massive: [0.6, 0.96],
	sprigs: [0.6, 1],
	thicketA: [0.65, 1],
	thicketB: [0.72, 1],
	thicketC: [0.57, 1],
	thicketFar: [0.68, 1],
	table: [0.43, 0.95],
	plates: [0.5, 1],
	pillar: [1.4, 0.95],
	barrel: [1.1, 1],
	polyp: [0.6, 1],
	bamboo: [1.1, 0.15],
	slug: [0.42, 0.36],
	worms: [1, 0.9],
	barnacles: [0.3, 1],
	mussels: [0.5, 1],
	chimney: [2.2, 0.9],
};

/** An outcrop, drawn from the very mesh its heights are read from. */
function outcrop(shape: OutcropShape) {
	const { points: p, faces, shade } = outcropMesh(shape);
	const mesh = new Mesh();
	for (let k = 0; k < shade.length; k++)
		mesh.point(p[k * 3]!, p[k * 3 + 1]!, p[k * 3 + 2]!, shade[k]!);
	for (let f = 0; f < faces.length; f += 3)
		mesh.face(faces[f]!, faces[f + 1]!, faces[f + 2]!);
	// Broken stone: only its clefts and steps keep an edge.
	return mesh.geometry({ fit: false, crease: 1 });
}

/** What stands for a colony far off, and only there: a crooked block of three rings. */
function lump() {
	const mesh = new Mesh();
	const next = random(53);
	const loops = (
		[
			[0.45, 0],
			[0.5, 0.42],
			[0.32, 0.8],
		] as const
	).map(([r, y], i) =>
		mesh.ring(
			[0, y, 0],
			8,
			() => [r * (0.74 + 0.4 * next()), i ? (next() - 0.5) * 0.22 : 0],
			i * 0.4,
			i ? 0 : -0.3,
		),
	);
	mesh.band(loops[0]!, loops[1]!);
	mesh.band(loops[1]!, loops[2]!);
	mesh.fan(loops[2]!, mesh.point(0.06, 1, -0.04));
	return mesh.geometry();
}

/** How each shape that is not a stone is drawn. */
const drawn: Record<
	Exclude<GrowthShape, keyof typeof stoneProportions>,
	() => BufferGeometry
> = {
	mound: () => outcrop("mound"),
	stack: () => outcrop("stack"),
	lump,
	brain,
	starCoral,
	knobs,
	massive,
	sprigs,
	thicketA: cushion,
	thicketB: antlers,
	thicketC: fingers,
	thicketFar: coarseThicket,
	table,
	plates,
	pillar,
	barrel,
	polyp,
	bamboo: candelabrum,
	slug,
	worms,
	barnacles,
	mussels,
	chimney,
};

/**
 * Makes the unit shapes of what grows on the floor, each standing on y = 0: one a step, as they
 * take too long together for the page to stand still.
 */
export function* growingShapes(): Generator<
	void,
	Record<GrowthShape, BufferGeometry>
> {
	// The outcrops take longest and stand first: each then has a turn to itself.
	const shapes = {} as Record<string, BufferGeometry>;
	for (const [name, draw] of Object.entries(drawn)) {
		shapes[name] = draw();
		yield;
	}
	// A stone's form is made when first asked about, and kept; its geometry is then soon made.
	for (const shape of stoneShapeNames) {
		stoneTop(shape, 0, 0);
		yield;
	}
	return { ...stoneGeometries(), ...shapes } as Record<
		GrowthShape,
		BufferGeometry
	>;
}

/** The same all at once. */
export function growthGeometries() {
	const making = growingShapes();
	let step = making.next();
	while (!step.done) step = making.next();
	return step.value;
}
