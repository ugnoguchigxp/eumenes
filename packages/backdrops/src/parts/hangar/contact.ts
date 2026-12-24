/**
 * The dark on the floor of the scrapyard and of the halls beneath all that stands or lies there. No sun throws a shadow in the ship, and nothing there
 * moves: so it is worked out once for each block as it is built, from how near to the floor each thing comes.
 */
import { BLOCK, LAP, STRIDE, type Block } from "../megacity/kinds";
import { Kind, SCRAP, long } from "./kinds";

/** Places to a metre; metres of the way after which the picture of it begins anew (more than are ever near), and across. */
export const DARK = { fine: 8, every: 384, across: 2 * SCRAP.half } as const;
export const DARK_LONG =
	Math.max(long.scrap, long.gantry, long.floor) * DARK.fine;
export const DARK_ACROSS = DARK.across * DARK.fine;
/** What is higher over the floor than this takes no light from it that one would miss. */
const HIGH = 1.8;
/**
 * Three darks, one in the other: right where a thing stands, below what is close to the floor, and all round it.
 * Up to how many metres of room below it a thing counts, over how many places it spreads, and how dark it is.
 */
const darks = [
	{ room: 0.15, spread: 1, share: 0.8 },
	{ room: 0.6, spread: 4, share: 0.72 },
	{ room: HIGH, spread: 9, share: 0.6 },
] as const;
/** How far what lies in one block may darken the next, in places; and how much further one has to look to know how dark it is there. */
const OVER = 4 * DARK.fine;
const BESIDE = 2 * Math.max(...darks.map(({ spread }) => spread));
/** What is hotter than this (the flag of `Kind.hot`) lights the floor below it instead. */
const GLOWS = 5;
/** The files are without the faces that nobody can see: below a face that looks up a thing goes on, down to about here. */
const BELOW = 0.1;

/** A thing's corners, three numbers each, and its faces, three corners each. */
export type Form = {
	place: ArrayLike<number>;
	faces: ArrayLike<number>;
};

type Laid = Pick<Block, "boxes" | "rounds" | "props">;
/** Where a room begins, how its way runs, and how high its floor lies. */
export type Room = { from: number; heading: number; level: number };

/** The dark on one room's floor: `add` its blocks, in any order. What has no form throws none. */
export function createDark(
	formOf: (name: string) => Form | undefined,
	{ from, heading, level }: Room,
) {
	const [wide, high] = [DARK_LONG, DARK_ACROSS];
	const room = new Float32Array(wide * high).fill(HIGH);
	/** Metres along the room, of a place that is given less whole laps. */
	const along = (s: number) => {
		const on = (((s - from) % LAP) + LAP) % LAP;
		return on > LAP / 2 ? on - LAP : on;
	};
	const near = (i: number, j: number, up: number) => {
		if (i < 0 || j < 0 || i >= wide || j >= high) return;
		const at = j * wide + i;
		if (up < room[at]!) room[at] = Math.max(up, 0);
	};
	/** A thing's corners as they lie in the room: along it and across in places, and metres up. */
	let put = new Float32Array(0);
	const face = (a: number, b: number, c: number) => {
		const [ax, ay, ah] = [put[a]!, put[a + 1]!, put[a + 2]!];
		const [bx, by, bh] = [put[b]!, put[b + 1]!, put[b + 2]!];
		const [cx, cy, ch] = [put[c]!, put[c + 1]!, put[c + 2]!];
		if (ah >= HIGH && bh >= HIGH && ch >= HIGH) return;
		// (However small it is, it is somewhere.)
		near(Math.floor(ax), Math.floor(ay), ah);
		near(Math.floor(bx), Math.floor(by), bh);
		near(Math.floor(cx), Math.floor(cy), ch);
		const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
		if (Math.abs(area) < 1e-6) return;
		// Along x and across to z, what looks up goes round the other way than what looks down.
		const up = area < 0;
		const first = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5));
		const last = Math.min(wide - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
		const end = Math.min(high - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
		for (
			let j = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5));
			j <= end;
			j++
		)
			for (let i = first; i <= last; i++) {
				const x = i + 0.5 - ax;
				const y = j + 0.5 - ay;
				const q = (x * (cy - ay) - y * (cx - ax)) / area;
				const r = (y * (bx - ax) - x * (by - ay)) / area;
				if (q < 0 || r < 0 || q + r > 1) continue;
				const at = ah + q * (bh - ah) + r * (ch - ah);
				near(i, j, up ? Math.min(at, BELOW) : at);
			}
	};
	const placed = (s: number, u: number): readonly [number, number] => [
		along(s) * DARK.fine,
		(u + DARK.across / 2) * DARK.fine,
	];

	const lay = ({ boxes, rounds, props }: Laid) => {
		for (const [list, round] of [
			[boxes, false],
			[rounds, true],
		] as const)
			for (let row = 0; row < list.length; row += STRIDE) {
				const [low, w, tall, d, kind, s, u, flag, yaw] = [
					1, 4, 5, 6, 7, 12, 13, 17, 18,
				].map((k) => list[row + k]!) as [
					number,
					number,
					number,
					number,
					number,
					number,
					number,
					number,
					number,
				];
				const up = low - level;
				if (
					kind === Kind.yard ||
					(kind === Kind.hot && flag > GLOWS) ||
					up >= HIGH ||
					up + tall < 0.02
				)
					continue;
				const [x, y] = placed(s, u);
				const [c, t] = [Math.cos(yaw), Math.sin(yaw)];
				const [a, b] = [(w / 2) * DARK.fine, (d / 2) * DARK.fine];
				const [across, over] = [
					Math.abs(a * c) + Math.abs(b * t),
					Math.abs(a * t) + Math.abs(b * c),
				];
				near(Math.floor(x), Math.floor(y), up);
				for (let j = Math.floor(y - over); j <= y + over; j++)
					for (let i = Math.floor(x - across); i <= x + across; i++) {
						const [p, q] = [i + 0.5 - x, j + 0.5 - y];
						const [m, n] = [(p * c + q * t) / a, (q * c - p * t) / b];
						if (round ? m * m + n * n <= 1 : Math.max(m * m, n * n) <= 1)
							near(i, j, up);
					}
			}
		for (const { name, s, u, at, turn, size } of props) {
			if (at[1] - level >= HIGH + 4) continue;
			const form = formOf(name);
			if (!form) continue;
			const { place, faces } = form;
			const [x, y] = placed(s, u);
			const [c, t] = [Math.cos(turn + heading), Math.sin(turn + heading)];
			if (put.length < place.length) put = new Float32Array(place.length);
			for (let i = 0; i < place.length; i += 3) {
				const [a, b] = [place[i]! * size[0], place[i + 2]! * size[2]];
				put[i] = x + (a * c + b * t) * DARK.fine;
				put[i + 1] = y + (b * c - a * t) * DARK.fine;
				put[i + 2] = at[1] - level + place[i + 1]! * size[1];
			}
			for (let i = 0; i < faces.length; i += 3)
				face(faces[i]! * 3, faces[i + 1]! * 3, faces[i + 2]! * 3);
		}
	};

	return {
		/**
		 * What lies in the room's block `index`. It answers how dark each place is, 0 to 255, over all that this may
		 * have changed: `long` places from `first`, along the way first, then across from -u to u.
		 */
		add(block: Laid, index: number) {
			lay(block);
			const [from, to] = [
				index * BLOCK * DARK.fine,
				(index + 1) * BLOCK * DARK.fine,
			];
			const start = Math.max(0, from - OVER - BESIDE);
			const long = Math.min(wide, to + OVER + BESIDE) - start;
			const light = new Float32Array(long * high).fill(1);
			const field = new Float32Array(long * high);
			for (const { room: most, spread, share } of darks) {
				for (let j = 0; j < high; j++)
					for (let i = 0; i < long; i++)
						field[j * long + i] = Math.max(
							0,
							1 - room[j * wide + start + i]! / most,
						);
				let soft: Float32Array = field;
				for (let pass = 0; pass < 2; pass++)
					soft = spreadOver(
						spreadOver(soft, long, high, spread),
						high,
						long,
						spread,
					);
				for (let i = 0; i < light.length; i++)
					light[i]! *= 1 - share * soft[i]!;
			}
			const first = Math.max(0, from - OVER);
			const own = Math.min(wide, to + OVER) - first;
			const dark = new Uint8Array(own * high);
			for (let j = 0; j < high; j++)
				for (let i = 0; i < own; i++)
					dark[j * own + i] = Math.round(
						255 * (1 - light[j * long + first - start + i]!),
					);
			return { first, long: own, dark };
		},
	};
}

/** Each place's mean with `by` more to either side in its row, the rows and the columns changed for one another. */
function spreadOver(
	field: Float32Array,
	wide: number,
	high: number,
	by: number,
) {
	const spread = new Float32Array(field.length);
	const share = 1 / (2 * by + 1);
	for (let j = 0; j < high; j++) {
		const [first, last] = [j * wide, (j + 1) * wide - 1];
		let sum = field[first]! * (by + 1);
		for (let i = 1; i <= by; i++) sum += field[first + i]!;
		for (let i = 0; i < wide; i++) {
			spread[i * high + j] = sum * share;
			const [on, off] = [first + i + by + 1, first + i - by];
			sum += field[on > last ? last : on]! - field[off < first ? first : off]!;
		}
	}
	return spread;
}
