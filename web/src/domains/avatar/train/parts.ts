import { Kind as Tree } from "../trees/species";

/** Kinds of tree (../trees). */
export { Tree };

/**
 * One instance is 16 numbers, read by the shader as four vec4s:
 * - x, base y, z, and a turn (radians about z for boxes; for prisms, 1 lays the ridge across);
 * - width, height, depth, and what it is (`Kind`);
 * - r, g, b and a seed for its windows;
 * - storey height, window column width, share of rooms lit at night, and `Wall` flags.
 * x is measured from the chunk's start; the scene moves the chunk under the window.
 */
export const STRIDE = 16;
/**
 * What a surface is: a wall with punched windows, plain, a house wall, a lamp, a wall of ribbon
 * windows, a glass curtain wall, a sign that glows at night, a see-through fence, the railing
 * of a row of balconies, or the leaves of a tree.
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
	/** Leaves: dappled, darker underneath. */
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
	/** Clear see-through glass (station windscreens, stair heads). */
	clear: 32,
	/** Station structures: extra under-canopy bounce lighting. */
	station: 64,
} as const;
export const shapes = ["box", "prism", "cylinder", "blob"] as const;
export type Shape = (typeof shapes)[number];
export type Chunk = {
	index: number;
	trees: Float32Array;
	/** Trees that cards show (see ground.ts), near enough for their shadows to be seen. */
	shades: Float32Array;
} & Record<Shape, Float32Array>;
export type Grid = [number, number, number, number];

/** The window looks along -z from the viaduct; the deck the train runs on is this high. */
export const DECK = 8;
/** The eye of a seated passenger. */
export const EYE = DECK + 2.4;

export function createWriter() {
	const values: Record<Shape, number[]> = {
		box: [],
		prism: [],
		cylinder: [],
		blob: [],
	};
	const trees: number[] = [];
	const shades: number[] = [];
	return {
		values,
		trees,
		shades,
		put(
			shape: Shape,
			at: [number, number, number, number],
			size: [number, number, number, number],
			look: readonly number[],
			seed = 0,
			grid: Grid = [3, 3, 0, 0],
		) {
			values[shape].push(
				...at,
				...size,
				look[0]!,
				look[1]!,
				look[2]!,
				seed,
				...grid,
			);
		},
	};
}
export type Writer = ReturnType<typeof createWriter>;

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
	out.trees.push(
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
