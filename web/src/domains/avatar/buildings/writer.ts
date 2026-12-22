import { Kind as Tree } from "../trees/species";

/** Kinds of tree (../trees). */
export { Tree };

/**
 * One box, roof or cylinder is 18 numbers, read by the shader (./glsl.ts) as four vec4s and a vec2:
 * - x, base y, z, and a turn (radians about z for boxes; for prisms, 1 lays the ridge across);
 * - width, height, depth, and what it is (`Kind`);
 * - r, g, b and a seed for its windows;
 * - storey height, window column width, share of rooms lit at night, and `Wall` flags;
 * - the cosine and the sine of how far the whole building is turned about y.
 */
export const STRIDE = 18;
/**
 * What a surface is: a wall with punched windows, plain, a house wall, a lamp, a wall of ribbon
 * windows, a glass curtain wall, a sign that glows at night, a see-through fence, or the railing
 * of a row of balconies.
 */
export const Kind = {
	building: 0,
	plain: 1,
	house: 2,
	lamp: 3,
	ribbon: 4,
	glass: 5,
	sign: 6,
	fence: 7,
	balcony: 8,
} as const;
/** Kinds with windows: the walls the town is made of. */
export const walledKinds: readonly number[] = [
	Kind.building,
	Kind.house,
	Kind.ribbon,
	Kind.glass,
];
/** Bits of a wall's fourth grid number. */
export const Wall = {
	/** A lit shop front on the ground floor. */
	shop: 1,
	/** Balconies on every floor: the wall under each slab is in shade. */
	balconies: 2,
	/** Windows from the ground floor up (upper tiers, houses). */
	fromGround: 4,
	/** Old: rain streaks under the windows and down from the roof. */
	weathered: 8,
	/** Homes: curtains in many windows. */
	homes: 16,
	/** With `Kind.glass`: clear, to be seen through (windscreens, stair heads). */
	clear: 32,
	/** For the theme's own use: its GLSL is told of it (see `Surroundings` in ./glsl.ts). */
	theme: 64,
} as const;
export const shapes = ["box", "prism", "cylinder"] as const;
export type Shape = (typeof shapes)[number];
export type Grid = [number, number, number, number];

type Four = [number, number, number, number];

/** Where what is written next goes: a place, and a turn about y (radians, from z towards x). */
export type Stand = {
	at: readonly [x: number, y: number, z: number];
	yaw: number;
};
export type Writer = {
	/** What has been written, by shape: see `STRIDE`. */
	values: Record<Shape, number[]>;
	/** The trees in the yards, for ../trees: see `TREE_STRIDE`. */
	trees: number[];
	put(
		shape: Shape,
		at: Four,
		size: Four,
		look: readonly number[],
		seed?: number,
		grid?: Grid,
	): void;
	plant(
		x: number,
		ground: number,
		z: number,
		tall: number,
		turn: number,
		seed: number,
		species: number,
		shade: number,
	): void;
	/** A writer into the same lists that sets all it is given down there, turned so. */
	turned(stand: Stand): Writer;
};
/** Buildings are written square to the axes, facing +z; `turned` puts them anywhere else. */
export function createWriter(): Writer {
	return writerAt({ box: [], prism: [], cylinder: [] }, [], {
		at: [0, 0, 0],
		yaw: 0,
	});
}
function writerAt(
	values: Writer["values"],
	trees: number[],
	{ at: [x0, y0, z0], yaw }: Stand,
): Writer {
	const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
	const east = (x: number, z: number) => x0 + x * c + z * s;
	const south = (x: number, z: number) => z0 - x * s + z * c;
	return {
		values,
		trees,
		put(shape, [x, y, z, turn], size, look, seed = 0, grid = [3, 3, 0, 0]) {
			values[shape].push(
				east(x, z),
				y0 + y,
				south(x, z),
				turn,
				...size,
				look[0]!,
				look[1]!,
				look[2]!,
				seed,
				...grid,
				c,
				s,
			);
		},
		plant(x, ground, z, tall, turn, ...look) {
			trees.push(
				east(x, z),
				y0 + ground,
				south(x, z),
				tall,
				turn - yaw,
				...look,
			);
		},
		turned: ({ at: [x, y, z], yaw: more }) =>
			writerAt(values, trees, {
				at: [east(x, z), y0 + y, south(x, z)],
				yaw: yaw + more,
			}),
	};
}

export function shade(
	colour: readonly number[],
	random: () => number,
	amount = 0.06,
) {
	const k = 1 + (random() * 2 - 1) * amount;
	return colour.map((c) => Math.min(1, c * k));
}
export function pick<T>(list: readonly T[], random: () => number) {
	return list[Math.floor(random() * list.length)]!;
}
export function between(
	range: readonly [number, number],
	random: () => number,
) {
	return range[0] + random() * (range[1] - range[0]);
}
export function seedOf(random: () => number) {
	return Math.floor(random() * 997);
}

/** Each tree is eight numbers: x, the ground's height, z, height, turn, seed, kind, shade. */
export const TREE_STRIDE = 8;

/** A tree of kind `species` standing at `ground`, about `scale` times 7 m tall (see ../trees). */
export function tree(
	out: Writer,
	x: number,
	z: number,
	random: () => number,
	scale = 1,
	ground = 0,
	species: number = Tree.broad,
) {
	out.plant(
		x,
		ground,
		z,
		scale * (6 + random() * 2),
		random() * Math.PI * 2,
		Math.floor(random() * 997),
		species,
		0.88 + random() * 0.24,
	);
}
