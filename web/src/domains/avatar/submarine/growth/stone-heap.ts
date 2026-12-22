import { Euler, Matrix4, Plane, Quaternion, Vector3 } from "three";
import { blocks, cutStone, facesOf, moved, spanAt } from "./stone-cut";

/**
 * Boulders that have come down together, as one thing: each let fall where it comes to rest lowest
 * on those already there. The floor is y = 0, the largest boulder about 1 across.
 */

export type Stone = { planes: Plane[]; size: number; centre: Vector3 };

/** Half the width of the map of a heap's top, and its cells to a side. */
const REACH = 2;
const SIDE = 56;
/** Places and turns tried for each boulder, and how many across it are felt out as it falls. */
const TRIES = 8;
const FEEL = 9;
/** Of its size: how far the first sinks into the sand, and any other into what it lies on. */
const SETTLED = 0.24;
const BEDDED = 0.05;
/** Corners broken off each. */
const CHIPS = 4;

/** The sizes of the boulders of a heap, the largest first. */
const sizesOf = (next: () => number, many: number) =>
	Array.from({ length: many }, (_, k) =>
		k === 0 ? 1 : (0.86 - 0.5 * (k / many) ** 0.6) * (0.85 + 0.3 * next()),
	);

export function pileUp(next: () => number, many: number): Stone[] {
	const top = new Float32Array(SIDE * SIDE);
	const cell = (v: number) => Math.floor(((v + REACH) / (2 * REACH)) * SIDE);
	const topAt = (x: number, z: number) => {
		const [i, j] = [cell(x), cell(z)];
		return i < 0 || j < 0 || i >= SIDE || j >= SIDE ? 0 : top[j * SIDE + i]!;
	};
	const stones: Stone[] = [];
	const lay = (planes: Plane[], size: number, centre: Vector3) => {
		stones.push({ planes, size, centre });
		const cells = (v: number) => [
			Math.max(0, cell(v - size)),
			Math.min(SIDE - 1, cell(v + size)),
		];
		const [west, east] = cells(centre.x) as [number, number];
		const [north, south] = cells(centre.z) as [number, number];
		for (let j = north; j <= south; j++)
			for (let i = west; i <= east; i++) {
				const x = ((i + 0.5) / SIDE) * 2 * REACH - REACH;
				const z = ((j + 0.5) / SIDE) * 2 * REACH - REACH;
				const span = spanAt(planes, x, z);
				if (span) top[j * SIDE + i] = Math.max(top[j * SIDE + i]!, span[1]);
			}
	};
	/** How high the middle of a stone comes to rest, let fall upon the heap. */
	const rest = (planes: readonly Plane[], size: number, centre: Vector3) => {
		let high = -Infinity;
		for (let j = 0; j < FEEL; j++)
			for (let i = 0; i < FEEL; i++) {
				const x = centre.x + ((i + 0.5) / FEEL - 0.5) * 1.5 * size;
				const z = centre.z + ((j + 0.5) / FEEL - 0.5) * 1.5 * size;
				const span = spanAt(planes, x, z);
				if (!span) continue;
				const under = topAt(x, z);
				// Sand gives way more than rock does.
				high = Math.max(
					high,
					under - span[0] - (under > 0 ? BEDDED : SETTLED) * size,
				);
			}
		return high;
	};

	sizesOf(next, many).forEach((size, k) => {
		const half = new Vector3(
			0.5,
			0.3 + 0.16 * next(),
			0.36 + 0.14 * next(),
		).multiplyScalar(size);
		const cut = cutStone(next, CHIPS, false);
		// Every fourth is let fall near the middle, to lodge among the others.
		const inner = k % 4 === 3;
		let best: { planes: Plane[]; centre: Vector3; cost: number } | undefined;
		for (let go = 0; go < (k ? TRIES : 1); go++) {
			const angle = next() * Math.PI * 2;
			const off = k
				? inner
					? 0.2 + 0.4 * next()
					: (0.5 + size / 2) * (0.8 + 0.75 * next())
				: 0;
			const centre = new Vector3(
				Math.cos(angle) * off,
				0,
				Math.sin(angle) * off,
			);
			const lean = k ? 0.9 : 0.3;
			const turn = new Quaternion().setFromEuler(
				new Euler(
					(next() - 0.5) * lean,
					next() * Math.PI * 2,
					(next() - 0.5) * lean,
					"YXZ",
				),
			);
			const planes = moved(cut, new Matrix4().compose(centre, turn, half));
			const high = rest(planes, size, centre);
			const cost = high + 0.2 * off;
			if (best && cost >= best.cost) continue;
			best = {
				planes: moved(planes, new Matrix4().makeTranslation(0, high, 0)),
				centre: centre.clone().setY(high),
				cost,
			};
		}
		lay(best!.planes, size, best!.centre);
	});
	return stones;
}

/** The ways an eye may look at a heap from: all round, and from hardly above the sand to straight over it. */
const EYES = [70, 48, 32, 20, 10, 2].flatMap((degrees) =>
	Array.from({ length: 16 }, (_, k) => {
		const up = (degrees * Math.PI) / 180;
		const a = ((k + (degrees % 4) / 4) / 16) * Math.PI * 2;
		return new Vector3(
			Math.cos(up) * Math.cos(a),
			Math.sin(up),
			Math.cos(up) * Math.sin(a),
		);
	}),
);
/** How far from the corners of a face toward its middle it is looked at. */
const INWARD = [0.04, 0.35, 0.7];

/**
 * The faces of a heap that can be seen, for each of its stones: those an eye over the sand sees some
 * of past the others. `foot`: how far they go on under the sand.
 */
export function facesSeen(stones: readonly Stone[], foot: number) {
	const sand = new Plane(new Vector3(0, 1, 0), foot);
	const seen = (face: readonly Vector3[], out: Vector3, own: Stone) => {
		// The nearest first, as the likeliest to stand before it.
		const others = stones
			.filter((other) => other !== own)
			.sort(
				(a, b) =>
					a.centre.distanceTo(own.centre) - b.centre.distanceTo(own.centre),
			);
		const eyes = EYES.filter((way) => way.dot(out) > 0);
		const middle = face
			.reduce((sum, p) => sum.add(p), new Vector3())
			.divideScalar(face.length);
		const rim = face.flatMap((p, k) => [
			p,
			p.clone().lerp(face[(k + 1) % face.length]!, 0.5),
		]);
		return INWARD.some((t) =>
			rim.some((p) => {
				const at = p.clone().lerp(middle, t);
				return eyes.some(
					(way) => !others.some(({ planes }) => blocks(planes, at, way)),
				);
			}),
		);
	};
	return stones.map((stone) =>
		facesOf([...stone.planes, sand]).filter(
			(face, k) =>
				face.length > 2 &&
				k < stone.planes.length &&
				seen(face, stone.planes[k]!.normal.clone().negate(), stone),
		),
	);
}
