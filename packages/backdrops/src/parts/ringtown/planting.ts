/** Which of the trees (../trees) grow where in the ring, and how tall they are kept there. */
import type { Block } from "../megacity/kinds";
import {
	birch,
	ginkgo,
	kaede,
	keyaki,
	maple,
	oak,
	roadsideCherry,
} from "../trees/broadleaves";
import { pine } from "../trees/conifers";
import type { Species } from "../trees/kinds";

/** A species, and metres from its foot to its top: they are cut to fit under the ceilings. */
export type Sort = { species: Species; tall: number };
/** All along one area the trees are of one sort, but in the wood. */
export const avenues = {
	homes: [
		{ species: roadsideCherry, tall: 7.6 },
		{ species: keyaki, tall: 8.6 },
		{ species: ginkgo, tall: 9 },
		{ species: maple, tall: 6.6 },
		{ species: birch, tall: 8.4 },
	],
	/** Slender ones: they stand close to the shops. */
	shops: [
		{ species: ginkgo, tall: 5.8 },
		{ species: birch, tall: 5.8 },
		{ species: kaede, tall: 5.2 },
	],
	lift: [
		{ species: keyaki, tall: 8.4 },
		{ species: oak, tall: 7.8 },
		{ species: kaede, tall: 7.6 },
		{ species: pine, tall: 7 },
	],
	woods: {
		low: [
			{ species: kaede, tall: 6.4 },
			{ species: roadsideCherry, tall: 7 },
			{ species: birch, tall: 8.6 },
			{ species: maple, tall: 7.6 },
		],
		tall: [
			{ species: oak, tall: 12 },
			{ species: keyaki, tall: 13.4 },
			{ species: birch, tall: 12.4 },
			{ species: pine, tall: 12.6 },
			{ species: ginkgo, tall: 12 },
		],
	},
} as const satisfies Record<
	string,
	readonly Sort[] | Readonly<Record<string, readonly Sort[]>>
>;

/** One of them: its foot from the block's origin, y in the world. */
export type Planted = {
	species: Species;
	tall: number;
	at: readonly [x: number, y: number, z: number];
	turn: number;
	/** What makes it unlike the next of its species. */
	seed: number;
	/** How light its colours are, about 1. */
	shade: number;
};
export type RingBlock = Block & {
	trees: readonly Planted[];
	/** Its glass, but what is let into the floor: rows like its boxes'. */
	panes: readonly number[];
	/** What one sees through between its leaves, its drops or round its edges: rows like its boxes' too. */
	airy: readonly number[];
	/** Water that falls, in cylinders: rows like its rounds'. */
	airyRounds: readonly number[];
	/** Columns of bubbles that rise: rows like its rounds'. */
	bubbles: readonly number[];
	/** The water works' lake: rows like its boxes'. */
	ponds: readonly number[];
};

/**
 * The time of the year for what grows in there, 0 to 4 from the start of March, by that on Earth. They
 * flower and turn as they do down there, but it is never cold: before the last leaves are down it is summer again.
 */
export const growing = (season: number) =>
	season > 0.2 && season < 2.7 ? season : 1.5;
