/**
 * What of a tree is drawn how far off, in metres from the eye to its foot, level with the ground.
 *
 * Nothing grows longer or moves as one comes nearer. What is too fine for far off comes in over a few
 * metres' walk: a card's second plane dissolves in, and twigs, hardly a pixel wide there, are drawn
 * thinner. Where two finenesses of the bark take turns, the one that comes is whole before the one that
 * goes begins to dissolve: the tree is never thinner in between.
 */

/** Where a part is first seen, and where it is whole. */
export const comes = {
	/** The second of a card's two crossed planes. */
	crossed: [30, 24],
	/** Branches hardly thicker than the kind's thinnest (./mesh.ts). */
	twigs: [30, 23],
	spurs: [12, 9],
} as const;
/**
 * Solid sprigs, their flowers and leaves standing in space, take the places of the cards that are painted
 * from them (./sprigs.ts), by how far off each card's own branch is. Flower after flower the sprig comes in
 * over the card, which then dissolves behind it; its finer forms take over in the same way.
 */
export const close = {
	/** Within this of the eye, less up to `spread` for some, a sprig begins to come in. */
	reach: 12,
	spread: 1.5,
	/** A sprig is whole this much further in, and its card gone after that much again. */
	comes: 0.5,
	goes: 0.25,
	/**
	 * Its forms, the finest first: each is seen up to `to`, the last of its flowers `swap` less, and drawn at
	 * most so many times. Where more are near they are seen less far, and the furthest off stay cards.
	 */
	forms: {
		fine: { to: 3, most: 10 },
		plain: { to: 5, most: 36 },
		coarse: { to: 1e6, most: 110 },
	},
	swap: 0.5,
} as const;
/** The three barks: beyond `from` and within `to` one is seen, and a metre further in it is whole. */
export const barks = {
	close: { from: -1e6, to: comes.spurs[0] },
	full: { from: 10, to: comes.twigs[0] },
	light: { from: 28, to: 1e6 },
} as const;
export type Fineness = keyof typeof barks;

/**
 * How to draw a tree that is between `least` and `most` metres off until the trees are next listed:
 * which barks, those that may dissolve meanwhile apart (the others are drawn solid), and whether its cards
 * need their second planes. `until`: how far off whole trees are seen, where pictures take over from them.
 */
export function drawnAt(
	least: number,
	most: number,
	until: number = barks.light.to,
) {
	const bark: { fineness: Fineness; dissolving: boolean }[] = [];
	for (const fineness of ["close", "full", "light"] as const) {
		const { from } = barks[fineness];
		const to = Math.min(barks[fineness].to, until);
		if (most <= from || least >= to) continue;
		bark.push({ fineness, dissolving: least < from + 1 || most > to - 1 });
	}
	return { bark, crossed: least < comes.crossed[0] };
}
