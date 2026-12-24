import { BufferAttribute, Matrix4, Vector3, type BufferGeometry } from "three";
import { fetchProps, type PropShape, type PropShapes } from "../megacity/load";
import { corners, targets } from "../megacity/morph";
import type { GoodName } from "./goods";
import {
	HINGE,
	TILT,
	rightOf,
	sides,
	type PartName,
	type Piece,
} from "./machines";
import type { SmelterName } from "./smelter";
import type { WreckName } from "./wrecks";

/** All that there is a file of. */
type FileName = PartName | GoodName | WreckName | SmelterName;
const files: Record<FileName, URL> = {
	head: new URL("./assets/head.glb?no-inline", import.meta.url),
	torso: new URL("./assets/torso.glb?no-inline", import.meta.url),
	hatch: new URL("./assets/hatch.glb?no-inline", import.meta.url),
	belly: new URL("./assets/belly.glb?no-inline", import.meta.url),
	hips: new URL("./assets/hips.glb?no-inline", import.meta.url),
	pack: new URL("./assets/pack.glb?no-inline", import.meta.url),
	bells: new URL("./assets/bells.glb?no-inline", import.meta.url),
	cabin: new URL("./assets/cabin.glb?no-inline", import.meta.url),
	barehead: new URL("./assets/barehead.glb?no-inline", import.meta.url),
	baretorso: new URL("./assets/baretorso.glb?no-inline", import.meta.url),
	barecabin: new URL("./assets/barecabin.glb?no-inline", import.meta.url),
	barepack: new URL("./assets/barepack.glb?no-inline", import.meta.url),
	barebelly: new URL("./assets/barebelly.glb?no-inline", import.meta.url),
	barehips: new URL("./assets/barehips.glb?no-inline", import.meta.url),
	platechest: new URL("./assets/platechest.glb?no-inline", import.meta.url),
	shoulder: new URL("./assets/shoulder.glb?no-inline", import.meta.url),
	upperarm: new URL("./assets/upperarm.glb?no-inline", import.meta.url),
	forearm: new URL("./assets/forearm.glb?no-inline", import.meta.url),
	hand: new URL("./assets/hand.glb?no-inline", import.meta.url),
	thigh: new URL("./assets/thigh.glb?no-inline", import.meta.url),
	shin: new URL("./assets/shin.glb?no-inline", import.meta.url),
	foot: new URL("./assets/foot.glb?no-inline", import.meta.url),
	barearm: new URL("./assets/barearm.glb?no-inline", import.meta.url),
	barehand: new URL("./assets/barehand.glb?no-inline", import.meta.url),
	barethigh: new URL("./assets/barethigh.glb?no-inline", import.meta.url),
	bareshin: new URL("./assets/bareshin.glb?no-inline", import.meta.url),
	barefoot: new URL("./assets/barefoot.glb?no-inline", import.meta.url),
	platearm: new URL("./assets/platearm.glb?no-inline", import.meta.url),
	platehand: new URL("./assets/platehand.glb?no-inline", import.meta.url),
	platethigh: new URL("./assets/platethigh.glb?no-inline", import.meta.url),
	plateshin: new URL("./assets/plateshin.glb?no-inline", import.meta.url),
	gunfoot: new URL("./assets/gunfoot.glb?no-inline", import.meta.url),
	gunhouse: new URL("./assets/gunhouse.glb?no-inline", import.meta.url),
	gunbarrels: new URL("./assets/gunbarrels.glb?no-inline", import.meta.url),
	bulkhead: new URL("./assets/bulkhead.glb?no-inline", import.meta.url),
	rack: new URL("./assets/rack.glb?no-inline", import.meta.url),
	windowpost: new URL("./assets/windowpost.glb?no-inline", import.meta.url),
	desk: new URL("./assets/desk.glb?no-inline", import.meta.url),
	chair: new URL("./assets/chair.glb?no-inline", import.meta.url),
	clamp: new URL("./assets/clamp.glb?no-inline", import.meta.url),
	hoses: new URL("./assets/hoses.glb?no-inline", import.meta.url),
	trolley: new URL("./assets/trolley.glb?no-inline", import.meta.url),
	toolbox: new URL("./assets/toolbox.glb?no-inline", import.meta.url),
	workbench: new URL("./assets/workbench.glb?no-inline", import.meta.url),
	scaffold: new URL("./assets/scaffold.glb?no-inline", import.meta.url),
	hook: new URL("./assets/hook.glb?no-inline", import.meta.url),
	trestle: new URL("./assets/trestle.glb?no-inline", import.meta.url),
	hulkbody: new URL("./assets/hulkbody.glb?no-inline", import.meta.url),
	hulkseat: new URL("./assets/hulkseat.glb?no-inline", import.meta.url),
	hulkarm: new URL("./assets/hulkarm.glb?no-inline", import.meta.url),
	hulkleft: new URL("./assets/hulkleft.glb?no-inline", import.meta.url),
	hulkright: new URL("./assets/hulkright.glb?no-inline", import.meta.url),
	wrecktorso: new URL("./assets/wrecktorso.glb?no-inline", import.meta.url),
	wreckhead: new URL("./assets/wreckhead.glb?no-inline", import.meta.url),
	wreckarm: new URL("./assets/wreckarm.glb?no-inline", import.meta.url),
	wreckleg: new URL("./assets/wreckleg.glb?no-inline", import.meta.url),
	heapa: new URL("./assets/heapa.glb?no-inline", import.meta.url),
	heapb: new URL("./assets/heapb.glb?no-inline", import.meta.url),
	litter: new URL("./assets/litter.glb?no-inline", import.meta.url),
	bale: new URL("./assets/bale.glb?no-inline", import.meta.url),
	claw: new URL("./assets/claw.glb?no-inline", import.meta.url),
	furnace: new URL("./assets/furnace.glb?no-inline", import.meta.url),
	furnacetop: new URL("./assets/furnacetop.glb?no-inline", import.meta.url),
	ladle: new URL("./assets/ladle.glb?no-inline", import.meta.url),
	mould: new URL("./assets/mould.glb?no-inline", import.meta.url),
	ingots: new URL("./assets/ingots.glb?no-inline", import.meta.url),
	slagpot: new URL("./assets/slagpot.glb?no-inline", import.meta.url),
};
export type HangarShapes = PropShapes<
	Piece | GoodName | WreckName | SmelterName
>;

const attributes = [...corners, ...targets];
/** The hatch as it hangs open. */
const opened = new Matrix4()
	.makeTranslation(0, HINGE.y, HINGE.z)
	.multiply(new Matrix4().makeRotationX(TILT))
	.multiply(new Matrix4().makeTranslation(0, -HINGE.y, -HINGE.z));

/** The shape with each of its places and ways changed; its mirror image if so `flipped`. */
function changed(
	shape: BufferGeometry,
	change: (v: Vector3, place: boolean) => void,
	flipped = false,
) {
	const out = shape.clone();
	const v = new Vector3();
	for (const name of attributes) {
		const from = shape.getAttribute(name);
		if (from.itemSize !== 3) continue;
		const values = new Float32Array(from.count * 3);
		for (let i = 0; i < from.count; i++) {
			change(
				v.fromBufferAttribute(from, i),
				name.startsWith("position") || name.startsWith("aPosition"),
			);
			v.toArray(values, i * 3);
		}
		out.setAttribute(name, new BufferAttribute(values, 3));
	}
	if (flipped) {
		// (Mirrored, a triangle runs round the other way.)
		const index = out.getIndex()!;
		for (let i = 0; i < index.count; i += 3) {
			const second = index.getX(i + 1);
			index.setX(i + 1, index.getX(i + 2));
			index.setX(i + 2, second);
		}
	}
	return out;
}
const each = (
	shape: PropShape,
	make: (one: BufferGeometry) => BufferGeometry,
): PropShape => ({
	near: make(shape.near),
	mid: make(shape.mid),
	far: make(shape.far),
});

/** The files, with what is made of them: the right halves of the pairs, and the hatch hanging open. */
export function withOthers(read: PropShapes<FileName>): HangarShapes {
	const rights = sides.map((name) => [
		rightOf(name),
		each(read[name], (one) =>
			changed(
				one,
				(v) => {
					v.x = -v.x;
				},
				true,
			),
		),
	]);
	const hatchopen = each(read.hatch, (one) =>
		changed(one, (v, place) => {
			if (place) v.applyMatrix4(opened);
			else v.transformDirection(opened);
		}),
	);
	return { ...read, ...Object.fromEntries(rights), hatchopen };
}

/** Fetches all that stands in the hangar. The caller disposes of the shapes. */
export const loadHangar = async () => withOthers(await fetchProps(files));
