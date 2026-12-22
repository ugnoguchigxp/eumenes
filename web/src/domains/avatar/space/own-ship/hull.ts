import { BufferAttribute, BufferGeometry } from "three";
import { DECK_LENGTH, deckShape } from "../../bridge";

/** What a face of the ship is, as the ship's shader tells them apart. */
export const surfaces = { deck: 0, rim: 1, fitting: 2, spine: 3 } as const;

/**
 * A corner of the ship. `u`: across the deck, -1 at its left edge and 1 at its right, wherever the
 * edges are at the moment; `out`: metres further to the right than that; `z` ahead, `up` high.
 */
type Corner = { u: number; out: number; up: number; z: number };
type Vec3 = readonly [number, number, number];

/** How high the rim round the deck stands: low by the cockpit, rising into the bow. */
export function rimHeight(z: number) {
	const part = Math.min(1, Math.max(0, (z - 30) / 60));
	return 0.25 + 0.4 * part * part;
}
/** The deck is this much higher along its middle than at its edges. */
export const CROWN = 0.15;

/**
 * The ship ahead of the cockpit: the deck with its rim, lockers along the rim, a spine that rises
 * towards the bow, and the stem. Its width is set when it is drawn; everything else is fixed.
 */
export function buildHull() {
	const corners: number[] = [];
	const normals: number[] = [];
	const kinds: number[] = [];
	const put = (corner: Corner, normal: Vec3, kind: number) => {
		const shape = deckShape(Math.min(corner.z, DECK_LENGTH));
		corners.push(corner.u * shape, corner.out, corner.up, corner.z);
		normals.push(...normal);
		kinds.push(kind);
	};
	/** Four corners in order round the face, seen from outside. */
	const face = (
		[a, b, c, d]: readonly [Corner, Corner, Corner, Corner],
		normal: Vec3,
		kind: number,
	) => {
		for (const corner of [a, b, c, a, c, d]) put(corner, normal, kind);
	};
	const stations = [
		...Array.from({ length: 13 }, (_, i) => i * 2.5),
		...Array.from({ length: 12 }, (_, i) => 35 + i * 5),
	];
	const across = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
	const pairs = <T>(list: readonly T[]) =>
		list.slice(1).map((to, i) => [list[i]!, to] as const);

	for (const [z, further] of pairs(stations)) {
		for (const [left, right] of pairs(across)) {
			const at = (u: number, ahead: number): Corner => ({
				u,
				out: 0,
				up: CROWN * (1 - u * u),
				z: ahead,
			});
			const tilt = CROWN * (left + right) * 0.25;
			face(
				[at(left, z), at(right, z), at(right, further), at(left, further)],
				[tilt, 1, 0],
				surfaces.deck,
			);
		}
		for (const side of [-1, 1]) {
			const at = (out: number, up: number, ahead: number): Corner => ({
				u: side,
				out: side * out,
				up,
				z: ahead,
			});
			const near = rimHeight(z);
			const far = rimHeight(further);
			// Its inner face leans outwards a little; the top slopes away; the flank falls off below.
			face(
				[
					at(0, 0, z),
					at(0, 0, further),
					at(0.05, far, further),
					at(0.05, near, z),
				],
				[-side * 0.98, 0.2, 0],
				surfaces.rim,
			);
			face(
				[
					at(0.05, near, z),
					at(0.05, far, further),
					at(0.27, far - 0.03, further),
					at(0.27, near - 0.03, z),
				],
				[side * 0.13, 0.99, 0],
				surfaces.rim,
			);
			face(
				[
					at(0.27, near - 0.03, z),
					at(0.27, far - 0.03, further),
					at(0.75, -1.6, further),
					at(0.75, -1.6, z),
				],
				[side * 0.95, 0.31, 0],
				surfaces.rim,
			);
		}
	}

	/** A box standing on the deck: its middle, its size, and how much smaller its top is. */
	const block = (
		u: number,
		out: number,
		z: number,
		wide: number,
		high: number,
		long: number,
		slope: number,
		kind: number,
	) => {
		const at = (x: number, up: number, ahead: number): Corner => ({
			u,
			out: out + (x * wide * (up ? 1 - slope : 1)) / 2,
			up: up * high,
			z: z + (ahead * long * (up ? 1 - slope * 0.5 : 1)) / 2,
		});
		const lean = slope * 0.6;
		face(
			[at(-1, 1, -1), at(1, 1, -1), at(1, 1, 1), at(-1, 1, 1)],
			[0, 1, 0],
			kind,
		);
		face(
			[at(-1, 0, -1), at(1, 0, -1), at(1, 1, -1), at(-1, 1, -1)],
			[0, lean, -1],
			kind,
		);
		face(
			[at(1, 0, 1), at(-1, 0, 1), at(-1, 1, 1), at(1, 1, 1)],
			[0, lean, 1],
			kind,
		);
		face(
			[at(-1, 0, 1), at(-1, 0, -1), at(-1, 1, -1), at(-1, 1, 1)],
			[-1, lean, 0],
			kind,
		);
		face(
			[at(1, 0, -1), at(1, 0, 1), at(1, 1, 1), at(1, 1, -1)],
			[1, lean, 0],
			kind,
		);
	};
	// Lockers, vents and boxes for tools stand along the rim, never on the way to the bow.
	const lockers = [
		[-1, 9.6, 0.34, 0.16, 1.5],
		[-1, 11.7, 0.42, 0.22, 2.2],
		[-1, 16.8, 0.3, 0.14, 1.2],
		[-1, 18.7, 0.46, 0.24, 2.1],
		[-1, 23.6, 0.3, 0.16, 3.4],
		[-1, 31.5, 0.44, 0.26, 2.6],
		[-1, 38.6, 0.32, 0.2, 4.2],
		[-1, 47, 0.3, 0.24, 2.4],
		[1, 10.4, 0.3, 0.13, 2.6],
		[1, 14.9, 0.44, 0.22, 1.3],
		[1, 16.6, 0.36, 0.17, 1.6],
		[1, 21.8, 0.3, 0.14, 4],
		[1, 28.2, 0.46, 0.25, 1.9],
		[1, 34.4, 0.34, 0.18, 3.6],
		[1, 42.6, 0.36, 0.25, 2.2],
	] as const;
	for (const [side, z, wide, high, long] of lockers)
		block(
			side,
			-side * (wide / 2 + 0.05),
			z,
			wide,
			high,
			long,
			0.2,
			surfaces.fitting,
		);

	// The spine: out of the deck before the bow, up to the stem.
	const ridge = [
		[50, 0.02],
		[54, 0.3],
		[66, 0.42],
		[78, 0.56],
		[DECK_LENGTH - 1, 0.72],
	] as const;
	for (const [[z, low], [further, high]] of pairs(ridge)) {
		const at = (u: number, up: number, ahead: number): Corner => ({
			u,
			out: 0,
			up: up ? up + CROWN : 0,
			z: ahead,
		});
		face(
			[
				at(-0.2, low, z),
				at(0.2, low, z),
				at(0.2, high, further),
				at(-0.2, high, further),
			],
			[0, 1, -0.02],
			surfaces.spine,
		);
		for (const side of [-1, 1])
			face(
				[
					at(side * 0.42, 0, z),
					at(side * 0.2, low, z),
					at(side * 0.2, high, further),
					at(side * 0.42, 0, further),
				],
				[side * 0.72, 0.69, 0],
				surfaces.spine,
			);
	}
	block(0, 0, DECK_LENGTH + 1, 0.55, 0.95, 5, 0.5, surfaces.spine);

	const geometry = new BufferGeometry();
	const set = (name: string, list: number[], size: number) =>
		geometry.setAttribute(
			name,
			new BufferAttribute(new Float32Array(list), size),
		);
	set("corner", corners, 4);
	set("facing", normals, 3);
	set("kind", kinds, 1);
	geometry.setIndex(kinds.map((_, i) => i));
	return geometry;
}
