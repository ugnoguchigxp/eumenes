import { mix, smooth } from "../vector";
import { blades, type BladeName } from "./blades";
import { seated } from "./cards";
import type { Species, Year } from "./kinds";
import type { TreeModel } from "./mesh";
import { foliageAt } from "./seasons";
import { PETAL } from "./sprig-forms";

/**
 * What trees let go: petals as the blossom ends, and leaves once they have turned. What falls, from which
 * trees, in what colour and when is all the trees' own; the weather only blows it about (../climate/wind.ts).
 * ./shed-three.ts draws it.
 */

/** How much a kind lets go of, 0 to 1. */
export type Shedding = { petals: number; leaves: number };

/**
 * What a kind lets go at `season` (0 to 4 from the start of March). Not how fast its crown is thinning: a few
 * petals come down from the first open flower on, and most just before the crown begins to show it; leaves
 * come loose as they turn. So there is blossom in the air while the trees are at their best.
 */
export function sheddingAt(year: Year, season: number): Shedding {
	const s = ((season % 4) + 4) % 4;
	const { bloom, bare, turned } = foliageAt(year, s);
	const over = year.bloom?.[2] ?? 0;
	return {
		petals: bloom * (0.1 + 0.9 * smooth(over - 0.1, over + 0.04, s)),
		leaves: year.fall ? (1 - bare) * smooth(0.35, 1, turned) : 0,
	};
}

/** What the pictures show, one to a layer. */
export const shapes = ["petal", "palm", "fan", "ovate", "needle"] as const;
export type ShedShape = (typeof shapes)[number];
/**
 * How each comes down: metres a second at the slowest and the fastest; how many of them a tree has room for at
 * once; and how many times its size it is drawn further off, where a petal of its own size is lost to the eye.
 */
export const falls = {
	/** Turns over and over, glinting. */
	petal: { speed: [1.4, 1.8], many: 3200, grown: 2 },
	/** Nearly level, round and round in a wide spiral. */
	palm: { speed: [1.0, 1.5], many: 400, grown: 1.3 },
	/** Its stalk down, spinning. */
	fan: { speed: [1.2, 1.7], many: 400, grown: 1.3 },
	/** Swings from side to side, tilting as it goes. */
	ovate: { speed: [1.0, 1.5], many: 400, grown: 1.3 },
	/** A larch's: gold dust. */
	needle: { speed: [0.9, 1.3], many: 400, grown: 1.3 },
} as const satisfies Record<
	ShedShape,
	{ speed: readonly [number, number]; many: number; grown: number }
>;
/** Seconds from one that a tree's place for them lets go to the next: all are down by then. */
export const PERIOD = 12;
/** From so far off, in metres to the trunk, fewer are seen; from so far very few; and none at all. */
export const seen = { all: 12, few: 25, none: 36, share: 0.5 } as const;
/** So many trees at the most shed at once: a tree in flower has more to let go than one in leaf. */
export const most = { petals: 20, leaves: 32 } as const;

/** What a kind lets fall: its shape, from the shortest to the longest in metres, and how wide one is for its length. */
export type Fallen = {
	shape: ShedShape;
	long: readonly [number, number];
	wide: number;
};

/** A petal's foot and tip in shares of the flower, and how wide it is on either side (./sprig-forms.ts). */
const [FOOT, TIP] = [0.03, Math.max(...PETAL.map(([along]) => along))];
const HALF = Math.max(...PETAL.map(([, aside]) => aside));
/** What falls from `species` as its petals or its leaves; nothing if it has none. */
export function fallenOf(
	{ spray, flowers }: Pick<Species, "spray" | "flowers">,
	what: keyof Shedding,
): Fallen | undefined {
	if (what === "petals") {
		if (!flowers || !("flower" in flowers)) return undefined;
		const [least, largest] = flowers.flower;
		const share = TIP - FOOT;
		return {
			shape: "petal",
			long: [least * share, largest * share],
			wide: (2 * HALF) / share,
		};
	}
	if ("leaf" in spray) {
		const { shape, leaf, wide } = spray;
		return { shape: shapeOf(shape), long: leaf, wide };
	}
	if ("needle" in spray)
		return {
			shape: "needle",
			long: spray.needle,
			wide: (3 * spray.thick) / spray.needle[1],
		};
	return undefined;
}
const shapeOf = (blade: BladeName): ShedShape =>
	blade === "palm" || blade === "fan" ? blade : "ovate";

/** From how many places a model lets go. */
export const PLACES = 256;
/**
 * Where on `model` they come from, four numbers each: the middle of a sprig, in metres from the tree's foot,
 * and how far round it. The last to fall come first, so that of a crown half bare the first half still has leaves.
 */
export function placesOf(
	{ cards }: Pick<TreeModel, "cards">,
	{ foliage }: Pick<Species, "foliage">,
) {
	const { long, rise } = seated(foliage);
	const last = [...cards].sort((a, b) => b.due - a.due);
	const places = new Float32Array(PLACES * 4);
	for (let i = 0; i < PLACES; i++) {
		const card = last[Math.floor(((i + 0.5) / PLACES) * last.length)];
		if (!card) break;
		const out = rise * long * card.size;
		places.set(
			[
				...card.at.map((x, c) => x + card.dir[c]! * out),
				0.4 * long * card.size,
			],
			i * 4,
		);
	}
	return places;
}

/** The side of a layer of the pictures, in picture elements. */
export const PICTURE = 128;
/** How much of a layer, along the leaf, is before its foot (its stalk) and past its tip; and how far aside, 1 at its widest. */
export const frame = { before: 0.22, past: 0.08, aside: 1.08 } as const;

/** A shape's outline from foot to tip and back, along it (0 to 1) and aside (-1 to 1). */
function outlineOf(shape: ShedShape): (readonly [number, number])[] {
	const half: (readonly [number, number])[] =
		shape === "petal"
			? PETAL.map(([along, aside]) => [
					(along - FOOT) / (TIP - FOOT),
					aside / HALF,
				])
			: shape === "needle"
				? [
						[0.1, 1],
						[0.8, 1],
						[1, 0],
					]
				: [...blades[shape].half.fine];
	const other = half
		.slice(0, -1)
		.reverse()
		.map(([along, aside]) => [along, -aside] as const);
	return [[0, 0], ...half, ...other];
}
/** Those with a stalk to be seen, and half how wide it is. */
const stalks: Partial<Record<ShedShape, number>> = {
	palm: 0.03,
	fan: 0.035,
	ovate: 0.05,
};

/** How much of each picture element the shapes cover, 0 to 255, layer after layer; rows run along the leaf. */
export function shedPictures() {
	const all = new Uint8Array(PICTURE * PICTURE * shapes.length);
	const long = 1 + frame.before + frame.past;
	/** Rows looked at to one of picture elements. */
	const fine = 4;
	shapes.forEach((shape, layer) => {
		const outline = outlineOf(shape);
		const stalk = stalks[shape];
		for (let y = 0; y < PICTURE; y++) {
			const row = new Float64Array(PICTURE);
			for (let k = 0; k < fine; k++) {
				const along = ((y + (k + 0.5) / fine) / PICTURE) * long - frame.before;
				const spans = crossings(outline, along);
				if (stalk && along < 0.05) spans.push([-stalk, stalk]);
				for (const [from, to] of spans) fill(row, from, to, 1 / fine);
			}
			for (let x = 0; x < PICTURE; x++)
				all[(layer * PICTURE + y) * PICTURE + x] = Math.round(
					Math.min(1, row[x]!) * 255,
				);
		}
	});
	return all;
}

/** Where, across it, the line `along` lies within `outline`. */
function crossings(
	outline: readonly (readonly [number, number])[],
	along: number,
) {
	const at: number[] = [];
	outline.forEach(([a, x], i) => {
		const [b, y] = outline[(i + 1) % outline.length]!;
		if (a <= along !== b <= along) at.push(mix(x, y, (along - a) / (b - a)));
	});
	at.sort((a, b) => a - b);
	return Array.from({ length: at.length >> 1 }, (_, i): [number, number] => [
		at[i * 2]!,
		at[i * 2 + 1]!,
	]);
}
/** Adds `much` for what of each picture element in `row` lies between `from` and `to`. */
function fill(row: Float64Array, from: number, to: number, much: number) {
	const place = (x: number) => (x / frame.aside / 2 + 0.5) * row.length;
	const [a, b] = [place(from), place(to)];
	for (let x = Math.max(0, Math.floor(a)); x < Math.min(row.length, b); x++)
		row[x]! += much * Math.max(0, Math.min(b, x + 1) - Math.max(a, x));
}
