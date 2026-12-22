import { BufferAttribute, BufferGeometry } from "three";
import { BOW, deckShape } from "../../bridge";

/** What a face of the ship is, as the ship's shader tells them apart. */
export const surfaces = { deck: 0, rim: 1, fitting: 2 } as const;

/**
 * A corner of the ship. `u`: across the deck, -1 at its left edge and 1 at its right, wherever the
 * edges are at the moment; `out`: metres further to the right than that, or for the rim straight out
 * from the edge, which turns forward in the bow; `z` ahead, `up` high.
 */
type Corner = { u: number; out: number; up: number; z: number };
type Vec3 = readonly [number, number, number];

/** How far into the bow a place is: 0 where the sides are straight, 1 at its end. */
const bowPart = (z: number) =>
	Math.min(1, Math.max(0, (z - BOW.start) / (BOW.end - BOW.start)));
/** How high the rim round the deck stands: low by the cockpit, rising into the bow. */
const rimHeight = (z: number) => 0.25 + 0.3 * bowPart(z) ** 2;
/**
 * The same for the ship's shader, with how far a place on the deck is from its edge: `fromEdge` the
 * shortest way, good near the edge, and `toEdge` along `way`, in lengths of it.
 */
export const shapeChunk = `
const float bowStart = ${BOW.start.toFixed(1)};
const float bowLong = ${(BOW.end - BOW.start).toFixed(1)};
const float bowRound = ${BOW.round.toFixed(2)};
float bowPart(float z) { return clamp((z - bowStart) / bowLong, 0.0, 1.0); }
float shape(float z) {
	return pow(max(0.0, 1.0 - pow(bowPart(z), bowRound)), 1.0 / bowRound);
}
float rim(float z) {
	float part_ = bowPart(z);
	return 0.25 + 0.3 * part_ * part_;
}
float fromEdge(vec2 p, vec2 deck) {
	float wide = p.x < 0.0 ? deck.x : deck.y;
	vec2 q = vec2(min(1.0, abs(p.x) / wide), bowPart(p.y));
	float level = pow(q.x, bowRound) + pow(q.y, bowRound);
	vec2 steep = bowRound * pow(q, vec2(bowRound - 1.0)) / vec2(wide, bowLong);
	return max(0.0, 1.0 - level) / max(length(steep), 0.05);
}
float toEdge(vec2 p, vec2 way, vec2 deck) {
	float side = way.x < 0.0 ? -1.0 : 1.0;
	vec2 size = vec2(side < 0.0 ? deck.x : deck.y, bowLong);
	vec2 from = vec2(side * p.x, p.y - bowStart) / size;
	vec2 step_ = vec2(max(abs(way.x), 0.0001), way.y) / size;
	// From the corner of the box round the deck, back to where the bow is rounded off.
	float far = (1.0 - from.x) / step_.x;
	if (step_.y > 0.0) far = min(far, (1.0 - from.y) / step_.y);
	for (int i = 0; i < 4; i++) {
		vec2 q = max(from + step_ * far, vec2(0.0));
		vec2 less = pow(q, vec2(bowRound - 1.0));
		far -= max(0.0, dot(less, q) - 1.0) / max(bowRound * dot(less, step_), 0.0001);
	}
	return max(far, 0.0);
}
`;
/** The deck is this much higher along its middle than at its edges. */
export const CROWN = 0.15;

/**
 * The ship ahead of the cockpit: the deck with its rim round the bow, and lockers along the rim. Its
 * width is set when it is drawn; everything else is fixed.
 */
export function buildHull() {
	const corners: number[] = [];
	const normals: number[] = [];
	const kinds: number[] = [];
	const bows: number[] = [];
	const put = (corner: Corner, normal: Vec3, kind: number) => {
		const part = bowPart(corner.z);
		const shape = deckShape(corner.z);
		corners.push(corner.u * shape, corner.out, corner.up, corner.z);
		bows.push(shape ** (BOW.round - 1), part ** (BOW.round - 1));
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
	// Close together where the bow turns.
	const turns = 24;
	const stations = [
		0,
		6,
		12,
		...Array.from(
			{ length: turns + 1 },
			(_, i) =>
				BOW.start +
				(BOW.end - BOW.start) *
					Math.sin((i / turns) * (Math.PI / 2)) ** (2 / BOW.round),
		),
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
				out,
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
				[-0.98, 0.2, 0],
				surfaces.rim,
			);
			face(
				[
					at(0.05, near, z),
					at(0.05, far, further),
					at(0.27, far - 0.03, further),
					at(0.27, near - 0.03, z),
				],
				[0.13, 0.99, 0],
				surfaces.rim,
			);
			face(
				[
					at(0.27, near - 0.03, z),
					at(0.27, far - 0.03, further),
					at(0.75, -1.6, further),
					at(0.75, -1.6, z),
				],
				[0.95, 0.31, 0],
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
		[1, 10.4, 0.3, 0.13, 2.6],
		[1, 14.9, 0.44, 0.22, 1.3],
		[1, 16.6, 0.36, 0.17, 1.6],
		[1, 21.8, 0.3, 0.14, 4],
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

	const geometry = new BufferGeometry();
	const set = (name: string, list: number[], size: number) =>
		geometry.setAttribute(
			name,
			new BufferAttribute(new Float32Array(list), size),
		);
	set("corner", corners, 4);
	set("facing", normals, 3);
	set("kind", kinds, 1);
	set("bow", bows, 2);
	geometry.setIndex(kinds.map((_, i) => i));
	return geometry;
}
