/**
 * What of a tree is drawn how far off, in metres from the eye to its foot, level with the ground.
 *
 * Nothing grows, shrinks or moves as one comes nearer. What is too fine for far off dissolves in over
 * a few metres' walk, and where two finenesses of the bark take turns, the one that comes is whole
 * before the one that goes begins to: the tree is never thinner in between.
 */

/** Where a part is first seen, and where it is whole. */
export const comes = {
	/** The second of a card's two crossed planes. */
	crossed: [30, 24],
	/** Branches hardly thicker than the kind's thinnest. */
	twigs: [38, 30],
	spurs: [16, 12],
} as const;
/** Twigs are the branches up to this many times the radius of the kind's thinnest. */
export const TWIG = 1.2;

/** The three barks: beyond `from` and within `to` one is seen, and a metre further in it is whole. */
export const barks = {
	close: { from: -1e6, to: comes.spurs[0] },
	full: { from: 14, to: comes.twigs[0] },
	light: { from: 36, to: 1e6 },
} as const;
export type Fineness = keyof typeof barks;

/** Where each bark is whole and nothing on it dissolves: there it can be drawn solid. */
const solid: Record<Fineness, readonly [number, number]> = {
	close: [-1e6, comes.spurs[1]],
	full: [barks.full.from + 1, comes.twigs[1]],
	light: [barks.light.from + 1, 1e6],
};

/**
 * How to draw a tree that is between `least` and `most` metres off until the trees are next listed:
 * which barks, those that dissolve apart, and whether its cards need their second plane.
 */
export function drawnAt(least: number, most: number) {
	const bark: { fineness: Fineness; dissolving: boolean }[] = [];
	for (const fineness of ["close", "full", "light"] as const) {
		const { from, to } = barks[fineness];
		if (most <= from || least >= to) continue;
		const [near, far] = solid[fineness];
		bark.push({ fineness, dissolving: least < near || most > far });
	}
	return { bark, crossed: least < comes.crossed[0] };
}
