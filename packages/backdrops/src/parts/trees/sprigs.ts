import { createRandom } from "../backdrop-gl";
import {
	across,
	add,
	anyway,
	cross,
	leaning,
	length,
	mix,
	scale,
	sub,
	unit,
	type V,
} from "../vector";
import type { BladeName } from "./blades";

/** A sprig's place on the tree: the card that is painted from it, in metres. */
export type Room = { long: number; wide: number };

/** How a kind's sprigs of blossom are borne: flowers of their real size, a few to an umbel. */
export type Blossom = {
	umbels: number;
	/** From the smallest flower to the largest, metres across. */
	flower: readonly [number, number];
};

/** How a kind's sprigs of leaves are borne, the leaves too of their real size. */
export type Leafy = {
	leaves: number;
	/** From the shortest blade to the longest, in metres, and how wide one is for its length. */
	leaf: readonly [number, number];
	wide: number;
	shape: BladeName;
	/** From the shortest stalk to the longest, in metres. */
	stalk: readonly [number, number];
	/** How many leave the twig at the same place, round it: one if left out. */
	together?: number;
	/** How much they lie with the whole sprig, their upper sides to whoever looks at it. */
	level?: number;
	/** How deep the sprig is for its height: as round as it is long if left out. */
	deep?: number;
};

/** How a kind's sprigs of needles are borne: in tufts, each round the end of a shoot. */
export type Tufted = {
	tufts: number;
	/** From the shortest needle to the longest, in metres, and how thick two of them side by side are. */
	needle: readonly [number, number];
	thick: number;
	/** How many to a tuft, how far apart along the shoot the first and the last, and how far from its way they turn. */
	many: number;
	shoot: number;
	spread: readonly [number, number];
	/** A pine's: a flat pad, its shoots upright, for the ball that others are. */
	pad?: boolean;
	deep?: number;
};

export type Flower = {
	at: V;
	/** Where its open side looks. */
	facing: V;
	turn: number;
	size: number;
	/** 0 in the shade of the others, 1 on the outside. */
	light: number;
};

export type Leaf = {
	/** Where its stalk leaves the twig, and where the blade begins. */
	from: V;
	at: V;
	/** Which way it runs, and where its upper side looks. */
	way: V;
	facing: V;
	long: number;
	light: number;
	/** Which of them fall first: 0 the first, 1 the last. */
	due: number;
};

export type Tuft = {
	/** Where the shoot ends that bears it, and which way that looks. */
	at: V;
	way: V;
	turn: number;
	long: number;
	light: number;
	due: number;
};

/** The first `many` of a tuft's needles, each from where to where, spread all round it whatever their number. */
export function needlesOf(
	{ at, way, turn, long }: Tuft,
	{ shoot, spread }: Tufted,
	many: number,
) {
	const [a, b] = across(way);
	return Array.from({ length: many }, (_, k): readonly [V, V] => {
		const back = (k + 0.5) / many;
		const from = add(at, way, -shoot * back);
		const off = (mix(spread[0], spread[1], back) * Math.PI) / 180;
		return [from, add(from, leaning(way, a, b, off, turn + k * 2.4), long)];
	});
}

/**
 * A sprig in flower or in leaf as it stands in space, in metres: x across, y along from its foot, z to
 * whoever looks at it. The picture on the cards is painted from it, and close by it stands there itself
 * (./sprig-forms.ts).
 */
export type Sprig = {
	/** Rank 0 is the middle one, 1 those that leave it, 2 the finest. */
	twigs: { from: V; to: V; radius: number; rank: number }[];
	flowers: Flower[];
	leaves: Leaf[];
	tufts: Tuft[];
};

/** The bare twigs of a sprig, and where they bear. */
function twigged(
	{ long, wide }: Room,
	deep: number,
	seed: number,
	random: () => number,
) {
	const heart: V = [0, long / 2, 0];
	/** 0 at the heart, 1 at the uneven outside. */
	const outside = (p: V) => {
		const [x, y, z] = sub(p, heart);
		const d: V = [(x * long) / wide, y, z / deep];
		const lobes =
			0.92 +
			0.13 * Math.sin(Math.atan2(d[1], d[0]) * 3 + seed) +
			0.08 * Math.cos(d[2] * 9 + seed);
		return length(d) / (long * 0.44 * lobes);
	};
	const twigs: Sprig["twigs"] = [];
	const seats: { at: V; dir: V }[] = [];
	const grow = (
		foot: V,
		way: V,
		reach: number,
		thick: number,
		rank: number,
	) => {
		const steps = Math.max(2, Math.round(reach / 0.05));
		const bend = scale(anyway(random), 0.09);
		let at = foot;
		let dir = way;
		for (let k = 0; k < steps; k++) {
			dir = unit(add(add(dir, anyway(random), 0.13), bend));
			const to = add(at, dir, reach / steps);
			if (rank > 0 && outside(to) > 1) return;
			twigs.push({
				from: at,
				to,
				radius: thick * (1 - (0.6 * k) / steps),
				rank,
			});
			at = to;
			if (rank > 0 ? k > 0 : k > steps * 0.4) seats.push({ at, dir });
			const side = unit(cross(anyway(random), dir));
			if (rank === 0 && k > 1)
				grow(
					at,
					unit(add(side, dir, 0.5)),
					long * (0.36 + 0.26 * random()),
					thick * 0.5,
					1,
				);
			if (rank === 1 && k % 3 === 2)
				grow(
					at,
					unit(add(side, dir, 0.8)),
					0.12 + 0.12 * random(),
					thick * 0.6,
					2,
				);
		}
	};
	grow([0, 0, 0], [0, 1, 0], long * 0.84, 0.0045, 0);
	return { twigs, seats, heart, outside };
}

/** Grows a sprig in flower. */
export function blossomSprig(
	room: Room,
	{ umbels, flower }: Blossom,
	seed: number,
): Sprig {
	const random = createRandom(seed);
	const { twigs, seats, heart, outside } = twigged(room, 1, seed, random);
	const flowers: Flower[] = [];
	for (let i = 0; i < umbels; i++) {
		const { at, dir } = seats[Math.floor(random() * seats.length)]!;
		const side = unit(
			add(unit(cross(anyway(random), dir)), unit(sub(at, heart)), 0.6),
		);
		const middle = add(at, side, 0.02 + 0.05 * random());
		const light =
			mix(0.36, 1, Math.min(1, outside(middle)) ** 1.3) *
			(0.88 + 0.24 * random());
		const many = 3 + Math.floor(random() * 3);
		for (let f = 0; f < many; f++) {
			const facing = unit(add(side, anyway(random), 0.85));
			flowers.push({
				at: add(middle, facing, 0.024 + 0.012 * random()),
				facing,
				turn: random() * Math.PI * 2,
				size: mix(flower[0], flower[1], random()),
				light: Math.min(1, light * (0.94 + 0.12 * random())),
			});
		}
	}
	return { twigs, flowers, leaves: [], tufts: [] };
}

/** Grows a sprig in leaf. */
export function leafySprig(room: Room, picture: Leafy, seed: number): Sprig {
	const { leaves: many, leaf, stalk, together = 1, level = 0.5 } = picture;
	const { long, wide } = room;
	const random = createRandom(seed);
	const { twigs, seats, heart, outside } = twigged(
		room,
		picture.deep ?? 1,
		seed,
		random,
	);
	const leaves: Leaf[] = [];
	const bear = ({ at, dir }: { at: V; dir: V }, aside: V) => {
		const side = unit(add(aside, unit(sub(at, heart)), 0.6));
		const way = unit(add(add(side, dir, 0.45), anyway(random), 0.4));
		const foot = add(at, side, mix(stalk[0], stalk[1], random()));
		const size = mix(leaf[0], leaf[1], random());
		const tip = add(foot, way, size);
		if (
			Math.abs(tip[0]) > wide * 0.48 ||
			Math.abs(tip[1] - heart[1]) > long * 0.48
		)
			return;
		const out = Math.min(1, outside(add(foot, way, size * 0.5)));
		// They turn their upper sides outwards and to the light, each a little its own way.
		const to = add(anyway(random), unit(sub(at, heart)), 0.7);
		leaves.push({
			from: at,
			at: foot,
			way,
			facing: unit(cross(way, cross(add(to, [0, 0, 1], level), way))),
			long: size,
			light: Math.min(1, mix(0.34, 0.9, out ** 1.2) * (0.82 + 0.3 * random())),
			due: Math.min(1, 0.55 * out + 0.45 * random()),
		});
	};
	while (leaves.length < many) {
		const seat = seats[Math.floor(random() * seats.length)]!;
		const first = unit(cross(anyway(random), seat.dir));
		const second = cross(seat.dir, first);
		for (let k = 0; k < together && leaves.length < many; k++) {
			const turn = (k / together) * Math.PI * 2;
			bear(seat, add(scale(first, Math.cos(turn)), second, Math.sin(turn)));
		}
	}
	return { twigs, flowers: [], leaves, tufts: [] };
}

/** The twigs of a pine's pad, spread from its middle, and the seats of its upright shoots. */
function padded({ long, wide }: Room, deep: number, random: () => number) {
	const heart: V = [0, long * 0.2, 0];
	const twigs: Sprig["twigs"] = [];
	const [halfWide, halfDeep] = [wide * 0.4, long * deep * 0.4];
	const seat = (turn: number, out: number): V => [
		Math.cos(turn) * out * halfWide,
		long * (0.2 + 0.46 * (1 - out * out) + 0.12 * (random() - 0.5)),
		Math.sin(turn) * out * halfDeep,
	];
	const boughs = Array.from({ length: 9 }, (_, k) => {
		const to = seat(((k + 0.6 * random()) / 9) * Math.PI * 2, 0.62);
		const end: V = [to[0], to[1] - long * 0.22, to[2]];
		twigs.push({ from: heart, to: end, radius: 0.006, rank: 0 });
		return end;
	});
	return {
		twigs,
		/** Another seat, and the twig to it from the nearest bough. */
		next() {
			const at = seat(random() * Math.PI * 2, Math.sqrt(random()));
			const from = boughs.reduce((a, b) =>
				length(sub(at, a)) < length(sub(at, b)) ? a : b,
			);
			const [x, , z] = at;
			const way = unit(
				add([x / halfWide, 1.15, z / halfDeep], anyway(random), 0.3),
			);
			const out = Math.min(1, Math.hypot(x / halfWide, z / halfDeep));
			return {
				at,
				way,
				out: 0.35 * out + 0.65 * (at[1] / long) * 1.4,
				twig: { from, to: at, radius: 0.0032, rank: 1 },
			};
		},
	};
}

/** Grows a sprig in needles. */
export function tuftedSprig(room: Room, picture: Tufted, seed: number): Sprig {
	const { needle, deep = 1 } = picture;
	const random = createRandom(seed);
	const tufts: Tuft[] = [];
	/** Whether there is room for all of the tuft's needles. */
	const bear = (at: V, way: V, out: number) => {
		const tuft = {
			at,
			way,
			turn: random() * Math.PI * 2,
			long: mix(needle[0], needle[1], random()),
			light: Math.min(
				1,
				mix(0.34, 0.92, Math.min(1, out)) * (0.84 + 0.28 * random()),
			),
			due: Math.min(1, 0.55 * out + 0.45 * random()),
		};
		const fits = needlesOf(tuft, picture, picture.many).every(
			([, [x, y]]) =>
				Math.abs(x) < room.wide * 0.495 &&
				Math.abs(y - room.long / 2) < room.long * 0.495,
		);
		if (fits) tufts.push(tuft);
		return fits;
	};
	if (picture.pad) {
		const { twigs, next } = padded(room, deep, random);
		while (tufts.length < picture.tufts) {
			const { at, way, out, twig } = next();
			if (bear(at, way, out)) twigs.push(twig);
		}
		return { twigs, flowers: [], leaves: [], tufts };
	}
	const { twigs, seats, heart, outside } = twigged(room, deep, seed, random);
	while (tufts.length < picture.tufts) {
		const { at, dir } = seats[Math.floor(random() * seats.length)]!;
		const side = unit(cross(anyway(random), dir));
		const way = unit(add(add(side, unit(sub(at, heart)), 0.6), dir, 0.3));
		const foot = add(at, dir, (random() - 0.5) * 0.05);
		bear(add(foot, way, 0.012), way, outside(foot));
	}
	return { twigs, flowers: [], leaves: [], tufts };
}
