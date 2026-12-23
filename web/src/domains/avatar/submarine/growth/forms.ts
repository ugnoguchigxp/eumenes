import type { BufferGeometry } from "three";
import { random } from "../noise";
import { chimney } from "./chimney";
import { Mesh } from "./forms-mesh";
import { stoneShapeNames, type RockShape, type StoneShape } from "./kinds";
import { outcropMesh, type OutcropShape } from "./outcrop";
import { stoneGeometries, stoneTop } from "./stones";

/** The unit shapes of stone, each filling -0.5 to 0.5 across and 0 to 1 high (./sizes.ts gives them their proportions). */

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

/** What stands for an outcrop far off, and only there: a crooked block of three rings. */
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
const drawn: Record<Exclude<RockShape, StoneShape>, () => BufferGeometry> = {
	mound: () => outcrop("mound"),
	stack: () => outcrop("stack"),
	lump,
	chimney,
};

/** Makes the unit shapes: one a step, as they take too long together for the page to stand still. */
export function* rockShapes(): Generator<
	void,
	Record<RockShape, BufferGeometry>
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
		RockShape,
		BufferGeometry
	>;
}

/** The same all at once. */
export function rockGeometries() {
	const making = rockShapes();
	let step = making.next();
	while (!step.done) step = making.next();
	return step.value;
}
