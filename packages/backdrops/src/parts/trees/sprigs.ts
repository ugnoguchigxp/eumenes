import { createRandom } from "../backdrop-gl";
import {
	add,
	anyway,
	cross,
	length,
	mix,
	scale,
	sub,
	unit,
	type V,
} from "../vector";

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
	/** Where the blade begins, which way it runs, and where its upper side looks. */
	at: V;
	way: V;
	facing: V;
	long: number;
	light: number;
	/** Which of them fall first: 0 the first, 1 the last. */
	due: number;
};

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
};

/** The bare twigs of a sprig `long` metres from foot to tip, as round as it is long, and where they bear. */
function twigged(long: number, seed: number, random: () => number) {
	const heart: V = [0, long / 2, 0];
	/** 0 at the heart, 1 at the uneven outside. */
	const outside = (p: V) => {
		const d = sub(p, heart);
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
	long: number,
	{ umbels, flower }: Blossom,
	seed: number,
): Sprig {
	const random = createRandom(seed);
	const { twigs, seats, heart, outside } = twigged(long, seed, random);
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
	return { twigs, flowers, leaves: [] };
}

/** Grows a sprig in leaf. */
export function leafySprig(
	long: number,
	{ leaves: many, leaf }: Leafy,
	seed: number,
): Sprig {
	const random = createRandom(seed);
	const { twigs, seats, heart, outside } = twigged(long, seed, random);
	const leaves: Leaf[] = [];
	while (leaves.length < many) {
		const { at, dir } = seats[Math.floor(random() * seats.length)]!;
		const side = unit(
			add(unit(cross(anyway(random), dir)), unit(sub(at, heart)), 0.6),
		);
		const way = unit(add(add(side, dir, 0.45), anyway(random), 0.4));
		const foot = add(at, side, 0.012 + 0.02 * random());
		const size = mix(leaf[0], leaf[1], random());
		const tip = add(foot, way, size);
		if (Math.max(Math.abs(tip[0]), Math.abs(tip[1] - heart[1])) > long * 0.48)
			continue;
		const out = Math.min(1, outside(add(foot, way, size * 0.5)));
		// They turn their upper sides outwards and to the light, each a little its own way.
		const to = add(anyway(random), unit(sub(at, heart)), 0.7);
		leaves.push({
			at: foot,
			way,
			facing: unit(cross(way, cross(add(to, [0, 0, 1], 0.5), way))),
			long: size,
			light: Math.min(1, mix(0.34, 0.9, out ** 1.2) * (0.82 + 0.3 * random())),
			due: Math.min(1, 0.55 * out + 0.45 * random()),
		});
	}
	return { twigs, flowers: [], leaves };
}
