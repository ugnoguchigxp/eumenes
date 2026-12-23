/** What every area of the ring has: the bulkhead it begins with, its ceiling, and a few things that stand in most. */
import type { Road, Side, Tint } from "../megacity/kinds";
import { BARE, BLOCK, STRIDE, Sign, inks } from "../megacity/kinds";
import { createDraft, hash, randomOf, scale } from "../megacity/writer";
import {
	AREA,
	RING,
	roomsTo,
	GATE,
	GATE_HALF,
	HOUSE,
	Kind,
	Leaf,
	PIPES,
	accents,
	ceilings,
	districts,
	sections,
	type Area,
	type District,
	watered,
} from "./kinds";
import type { Planted, RingBlock, Sort } from "./planting";
import { MODELLED, type PropName } from "./props";

/** Far off, only what closes the view off; what light falls there comes with the block, not with its lamps. */
const sorts = {
	board: (kind: number) => kind === Kind.sign || kind === Kind.paint,
	far: (kind: number) =>
		kind === Kind.wall || kind === Kind.glass || kind === Kind.shaft,
	farRound: () => false,
};
const gaps: ReadonlySet<number> = new Set([Kind.plant, Kind.crop, Kind.fall]);
/** Where a box goes, by how it is drawn (./three.ts). */
function listOf(row: readonly number[]) {
	const [kind, high] = [row[7]!, row[5]!];
	if (kind === Kind.glass) return "panes";
	if (kind === Kind.pond) return "ponds";
	// (A pipe with two like sides is a round one: ./wall-glsl.ts.)
	const round =
		kind === Kind.pipe &&
		(Math.abs(high - row[6]!) < 0.01 || Math.abs(high - row[4]!) < 0.01);
	return round || gaps.has(kind) ? "airy" : "boxes";
}
export function draftOf(road: Road<District>, index: number, coarse: boolean) {
	const draft = createDraft<District, PropName>(road, index, coarse, sorts);
	const [{ x, z }, trees] = [road.at(index * BLOCK), [] as Planted[]];
	return {
		...draft,
		/** A tree, its foot `h` above the floor. */
		plant(s: number, u: number, h: number, { species, tall }: Sort) {
			if (coarse) return;
			const random = randomOf(road.seed, Math.round(s * 10), 61, u > 0 ? 1 : 0);
			const at = road.at(s);
			trees.push({
				species,
				tall: tall * (0.94 + 0.12 * random()),
				at: [at.x - x, at.y + h, at.z + u - z],
				turn: random() * 2 * Math.PI,
				seed: Math.floor(random() * 997),
				shade: 0.94 + 0.12 * random(),
			});
		},
		finish(): RingBlock {
			const block = draft.finish();
			const lists = {
				boxes: [],
				panes: [],
				airy: [],
				rounds: [],
				airyRounds: [],
				bubbles: [],
				ponds: [],
			} as Record<
				| "boxes"
				| "panes"
				| "airy"
				| "rounds"
				| "airyRounds"
				| "bubbles"
				| "ponds",
				number[]
			>;
			for (let i = 0; i < block.boxes.length; i += STRIDE) {
				const row = block.boxes.slice(i, i + STRIDE);
				lists[listOf(row)].push(...row);
			}
			for (let i = 0; i < block.rounds.length; i += STRIDE) {
				const row = block.rounds.slice(i, i + STRIDE);
				const kind = row[7]!;
				lists[
					kind === Kind.bubbles
						? "bubbles"
						: gaps.has(kind)
							? "airyRounds"
							: "rounds"
				].push(...row);
			}
			return { ...block, ...lists, trees };
		},
	};
}
export type Draft = ReturnType<typeof draftOf>;
/** Puts up what of `area` stands from `from` to `to`. */
export type Builder = (
	draft: Draft,
	area: Area,
	from: number,
	to: number,
) => void;

export const tones = {
	pale: [0.7, 0.71, 0.71],
	white: [0.8, 0.815, 0.82],
	hull: [0.55, 0.57, 0.59],
	grey: [0.38, 0.395, 0.41],
	dark: [0.17, 0.175, 0.185],
	orange: [0.58, 0.43, 0.31],
	blue: [0.3, 0.4, 0.46],
	/** Lamps. */
	day: [0.94, 0.95, 0.93],
	warm: [0.95, 0.78, 0.54],
	cool: [0.72, 0.84, 0.9],
} as const satisfies Record<string, Tint>;
export const bare = { flag: BARE };
export const house = { flag: HOUSE };
export const sides = [-1, 1] as const satisfies readonly Side[];
/** The multiples of `every` within the area, counted from where it begins, that lie from `from` to `to`. */
export function each(
	area: Area,
	from: number,
	to: number,
	every: number,
	put: (s: number, i: number) => void,
) {
	const count = Math.round(AREA / every);
	for (let i = 0; i < count; i++) {
		const s = area.from + i * every;
		if (s >= from && s < to) put(s, i);
	}
}
/** What there is to pick by, for one thing of an area. */
export const picking = (draft: Draft, ...keys: number[]) =>
	randomOf(draft.road.seed, ...keys);

/** How high one passes from one area into the next: no higher than either's ceiling. */
const gateHigh = (a: District, b: District) =>
	Math.min(GATE, ceilings[a] - 0.1, ceilings[b] - 0.1);

/** Where the ceiling is high enough the wall over the gate is glass: over the heads of all who are in the way one sees the next area rise, and the ring beyond it. */
const transoms: Partial<Record<District, number>> = {
	homes: 8.2,
	engine: 7.6,
	water: 4.2,
	works: 8.2,
	woods: 8.2,
};
export function transomOf(own: District) {
	const half = transoms[own];
	return half === undefined
		? undefined
		: { half, from: GATE + 3.4, to: ceilings[own] - 1 };
}
type Transom = NonNullable<ReturnType<typeof transomOf>>;
function transom(d: Draft, s: number, { half, from, to }: Transom) {
	const [parts, tiers] = [
		Math.round(half / 2.05),
		Math.max(1, Math.round((to - from) / 4.4)),
	];
	const [wide, tall] = [(half * 2) / parts, (to - from) / tiers];
	for (let i = 0; i < parts; i++)
		for (let k = 0; k < tiers; k++)
			d.box(
				s,
				-half + (i + 0.5) * wide,
				from + k * tall,
				[0.08, tall, wide],
				Kind.glass,
				tones.dark,
				{ flag: 1 },
			);
	for (let i = 0; i <= parts; i++)
		d.box(
			s,
			-half + i * wide,
			from,
			[i % 2 && i < parts ? 0.7 : 1.5, to - from, i % 2 ? 0.16 : 0.26],
			Kind.metal,
			tones.pale,
		);
	for (let k = 0; k <= tiers; k++)
		d.box(
			s,
			0,
			from + k * tall - 0.12,
			[1.5, 0.24, half * 2],
			Kind.metal,
			tones.pale,
		);
}

/**
 * The bulkhead between two areas: it closes all but a gate with slanted corners, whose edge shines in
 * the colour of what lies beyond. Its two leaves stand open to its sides.
 */
export function bulkhead(
	d: Draft,
	s: number,
	before: District,
	next: District,
) {
	const high = gateHigh(before, next);
	const half = GATE_HALF;
	// (Over it one looks along the ring's outside: it ends right above the higher ceiling.)
	const top = Math.max(ceilings[before], ceilings[next]) + 1.4;
	const light = transomOf(before);
	if (light) transom(d, s, light);
	for (const side of sides) {
		// (As far as the rooms on either side of it; what lies beyond is ./outside.ts.)
		const across = Math.max(
			...[s - 1, s + 1].map((at) => roomsTo(d.road.at(at + RING), side) + 1),
		);
		const over = (from: number, to: number, low: number, up: number) =>
			d.box(
				s,
				(side * (from + to)) / 2,
				low,
				[1.4, up - low, to - from],
				Kind.wall,
				tones.hull,
				bare,
			);
		if (light) {
			over(light.half, across, high, top);
			over(0, light.half, high, light.from);
			over(0, light.half, light.to, top);
		} else over(0, across, high, top);
		d.box(
			s,
			(side * (half + across)) / 2,
			-4,
			[1.4, high + 4, across - half],
			Kind.wall,
			tones.hull,
			bare,
		);
	}
	for (const [x, district, own] of [
		[-1, next, before],
		[1, before, next],
	] as const) {
		const line = accents[district];
		const face = s + x * 0.76;
		d.box(
			face,
			0,
			high + 0.02,
			[0.16, 0.34, half * 2 + 0.9],
			Kind.metal,
			tones.dark,
		);
		d.box(
			s + x * 0.86,
			0,
			high + 0.1,
			[0.05, 0.1, half * 2 - 1.9],
			Kind.lamp,
			line,
		);
		for (const side of sides) {
			d.box(
				face,
				side * (half + 0.2),
				0,
				[0.16, high, 0.42],
				Kind.metal,
				tones.dark,
			);
			d.box(
				s + x * 0.86,
				side * (half + 0.2),
				0.5,
				[0.05, high - 1.8, 0.1],
				Kind.lamp,
				line,
			);
			// The slanted corner.
			d.box(
				face,
				side * (half - 0.5),
				high - 1.25,
				[1.3, 0.5, 0.14],
				Kind.metal,
				tones.dark,
				{
					yaw: Math.PI / 2,
					shear: -side,
				},
			);
			// Which way it is that one goes: high on the right, low on the left. (Between walls of water there is no room for it.)
			if (own === "aquaria" || own === "waterwall") continue;
			d.box(
				s + x * 0.72,
				side * (half + 1.7),
				0,
				[0.06, side > 0 ? 1.15 : 0.4, 2.2],
				Kind.metal,
				scale(line, 0.72),
			);
		}
		if (high > 6)
			d.box(s + x * 0.8, 0, high + 0.62, [0.3, 1.05, 4.6], Kind.sign, line, {
				sign: Sign.head,
				flag: (1 + (districts.indexOf(district) % 5)) / 20,
			});
	}
	// Where the ceilings are high there is much wall over the gate: ribs, a line of light, and cloths in the colour of what lies beyond.
	for (const [x, own, beyond] of [
		[-1, before, next],
		[1, next, before],
	] as const) {
		const top = ceilings[own];
		// (In the lift's hall a screen hangs there.)
		if (top < 14) continue;
		const across = sections[own].closed + 14;
		d.box(
			s + x * 0.78,
			0,
			high + 2.5,
			[0.1, 0.12, across],
			Kind.lamp,
			tones.day,
			house,
		);
		d.box(
			s + x * 0.8,
			0,
			high + 2.62,
			[0.3, 0.3, across],
			Kind.metal,
			tones.pale,
		);
		const clear = light ? light.half + 0.4 : 0;
		for (let u = 3; u < across / 2; u += 4.5)
			for (const side of sides) {
				if (u < clear) continue;
				d.box(
					s + x * 0.85,
					side * u,
					high + 2.9,
					[0.4, top - high - 2.9, 0.4],
					Kind.metal,
					tones.pale,
				);
				if (top - high > 9 && u < 10 && x > 0 && !light)
					d.box(
						s + x * 1.1,
						side * (u + 2.25),
						high + 3.6,
						[0.06, Math.min(9, top - high - 5), 2.1],
						Kind.sign,
						scale(accents[beyond], 0.72),
						{ sign: Sign.cloth },
					);
			}
	}
	for (const side of sides) {
		// The leaf in its slot, and its guide in the floor and overhead.
		d.box(
			s,
			side * (half - 0.06),
			0,
			[0.5, high - 0.9, 0.24],
			Kind.metal,
			tones.grey,
		);
		d.glow(side, s - 1.4, s + 1.4, 0.6, high - 1.2, accents[next], 0.3);
	}
	d.box(s, 0, 0, [0.5, 0.02, half * 2], Kind.metal, tones.grey);
}

/**
 * A ceiling from `from` to `to`, `high` up: glass out to `glass` metres from its middle, with a rib
 * every 6 m, and pale sheets from there to `half`. Two rows of lamps run along it.
 */
export function ceiling(
	d: Draft,
	from: number,
	to: number,
	high: number,
	half: number,
	{ half: glass, aside }: { half: number; aside: number },
	lamp: Tint = tones.day,
	open: Side = 1,
) {
	const [s, long] = [(from + to) / 2, to - from];
	const middle = open * aside;
	for (const side of sides) {
		const wide = half - glass;
		d.box(
			s,
			middle + side * (glass + wide / 2),
			high,
			[long, 1.2, wide],
			Kind.wall,
			tones.white,
			bare,
		);
		d.box(
			s,
			middle + side * (glass + 0.45),
			high - 0.12,
			[long, 0.12, 0.34],
			Kind.lamp,
			lamp,
			house,
		);
	}
	for (let at = from; at < to - 0.1; at += 6) {
		// (Slender but for every second one: one is to look through.)
		const stout = Math.round(at / 6) % 2 === 0;
		const pane = Math.min(6, to - at);
		d.box(
			at + pane / 2,
			middle,
			high + 0.5,
			[pane, 0.08, glass * 2],
			Kind.glass,
			tones.dark,
		);
		d.box(
			at,
			middle,
			high + (stout ? 0 : 0.3),
			stout ? [0.3, 0.6, glass * 2] : [0.12, 0.24, glass * 2],
			Kind.metal,
			tones.grey,
		);
	}
	for (const side of sides)
		d.box(
			s,
			middle + side * glass,
			high - 0.05,
			[long, 0.7, 0.3],
			Kind.metal,
			tones.grey,
		);
}
/** A side of the hall, from the floor to its ceiling: a dark foot, a rail to hold on to, and the district's line. */
export function wall(
	d: Draft,
	area: Area,
	from: number,
	to: number,
	u: number,
	high: number,
	{ tint = tones.pale, rail = true }: { tint?: Tint; rail?: boolean } = {},
) {
	const [s, long] = [(from + to) / 2, to - from];
	const side = Math.sign(u);
	d.box(s, u + side * 0.6, 0, [long, high + 0.2, 1.2], Kind.wall, tint, bare);
	d.box(s, u - side * 0.03, 0, [long, 0.18, 0.08], Kind.metal, tones.dark);
	if (!rail) return;
	d.box(
		s,
		u - side * 0.02,
		1.42,
		[long, 0.14, 0.06],
		Kind.metal,
		accents[area.district],
	);
	d.box(s, u - side * 0.1, 0.95, [long, 0.06, 0.05], Kind.metal, tones.white);
}
/** The pipes under a garden's ceiling that it is watered from, with a head every three metres. */
export function sprinklers(d: Draft, area: Area, from: number, to: number) {
	const [near, far] = watered[area.district]!;
	const h = ceilings[area.district] - PIPES;
	const [mid, long] = [(from + to) / 2, to - from];
	for (const side of sides)
		for (const share of [0.12, 0.62]) {
			const u = side * (near + (far - near) * share);
			d.box(mid, u, h, [long, 0.12, 0.12], Kind.pipe, tones.blue);
			each(area, from, to, 3, (at) => {
				d.round(
					at + 1.5,
					u,
					h - 0.16,
					[0.08, 0.2, 0.08],
					Kind.metal,
					tones.pale,
				);
				d.round(
					at + 1.5,
					u,
					h - 0.2,
					[0.26, 0.05, 0.26],
					Kind.metal,
					tones.grey,
				);
			});
		}
}
/** A rail as high as one's waist along `u`, posts and two bars; a thin light at its foot. */
export function railing(
	d: Draft,
	area: Area,
	from: number,
	to: number,
	u: number,
	h = 0,
	lamp?: Tint,
) {
	const [s, long] = [(from + to) / 2, to - from];
	for (const y of [0.5, 1.04])
		d.box(
			s,
			u,
			h + y,
			[long, 0.05, y > 1 ? 0.08 : 0.04],
			Kind.metal,
			tones.pale,
		);
	each(area, from, to, 2, (at) =>
		d.box(at + 1, u, h, [0.05, 1.04, 0.05], Kind.metal, tones.grey),
	);
	if (lamp) d.box(s, u, h + 0.02, [long, 0.05, 0.07], Kind.lamp, lamp);
}
/** What is seen of a bed's earth between its leaves. */
const soil: Tint = [0.1, 0.085, 0.07];
/** A tree in its bed. */
export function tree(d: Draft, s: number, u: number, sort: Sort) {
	d.box(s, u, 0, [2.2, 0.46, 1.9], Kind.metal, tones.pale);
	d.box(s, u, 0.45, [2.08, 0.02, 1.78], Kind.metal, soil);
	heap(d, s, u, 0.4, [2.02, 0.22, 1.72], leafy, 0.8);
	// Low bushes round its foot, which from afar are no more than that heap.
	const random = picking(d, Math.round(s * 10), Math.round(u * 10), 13);
	for (const x of [-0.54, 0.54])
		for (const y of [-0.44, 0.44]) {
			const light = 0.8 + 0.35 * random();
			d.prop("shrub", s + x, u + y, 0.38, {
				size: [1.02, 0.6 + 0.25 * random(), 0.9 + 0.1 * random()],
				turn: random() < 0.5 ? Math.PI : 0,
				tint: scale(leafy.tint, light),
			});
		}
	d.hold(s, u, 2.4, 2.1);
	d.foot(s, u, [2.2, 1.9, 0.5], tones.grey);
	d.plant(s, u, 0.6, sort);
}
/** A bed of green as wide as `long` and as deep as `deep`, in a rim. */
export function bed(
	d: Draft,
	s: number,
	u: number,
	long: number,
	deep: number,
	high = 0.42,
	green: Green = leafy,
) {
	const random = picking(d, Math.round(s * 10), Math.round(u * 10), 11);
	d.box(s, u, 0, [long, high, deep], Kind.metal, tones.pale);
	d.box(s, u, high - 0.01, [long - 0.12, 0.02, deep - 0.12], Kind.metal, soil);
	heap(d, s, u, high - 0.05, [long - 0.16, 0.2, deep - 0.16], green, 0.75);
	const count = Math.max(2, Math.round(long / 0.8));
	for (let i = 0; i < count; i++) {
		// (Clipped, but not all to one height.)
		const wide = (long / count) * (1 + random() * 0.35);
		bush(
			d,
			s - long / 2 + ((i + 0.5) / count) * long * 0.94 + long * 0.03,
			u + (random() - 0.5) * 0.12,
			high,
			[wide, 0.24 + random() * 0.42, deep * (0.62 + random() * 0.24)],
			green,
			0.85 + 0.35 * random(),
		);
	}
	d.hold(s, u, long, deep);
	d.foot(s, u, [long, deep, high], tones.grey);
}
/** What grows in its beds, by its colour and which `Leaf` it is; of what blossoms the colour is its blossoms'. */
export type Green = { readonly tint: Tint; readonly flag: number };
export const leafy: Green = { tint: inks.leaf, flag: Leaf.hedge };
export const flowers: readonly Green[] = [
	leafy,
	{ tint: [0.32, 0.42, 0.23], flag: Leaf.hedge },
	{ tint: [0.66, 0.5, 0.52], flag: Leaf.blossom },
	{ tint: [0.68, 0.66, 0.56], flag: Leaf.blossom },
	{ tint: [0.52, 0.5, 0.64], flag: Leaf.blossom },
];
/** A heap of it, its foot at `h`; `shade`: how light it is besides the others. */
export function heap(
	d: Draft,
	s: number,
	u: number,
	h: number,
	size: readonly [number, number, number],
	{ tint, flag }: Green,
	shade = 1,
) {
	d.box(s, u, h, size, Kind.crop, scale(tint, shade), { flag });
}
/** Shoots that hang from a ledge whose edge is at `u` and its top at `h`, over `long` metres about `s`: longer here, shorter there, but none longer than `most` of a trail's own 0.92 m. */
export function hanging(
	d: Draft,
	s: number,
	u: number,
	h: number,
	long: number,
	r: () => number,
	most = 1.2,
) {
	const count = Math.round(long / 1.05);
	for (let k = 0; k < count; k++) {
		const [high, light] = [(0.5 + 0.5 * r()) * most, 0.9 + 0.25 * r()];
		d.prop("trail", s + ((k + 0.5) / count - 0.5) * long, u, h - 0.92 * high, {
			size: [r() < 0.5 ? 1 : 1.12, high, 1],
			tint: [light, light, light * 0.95],
		});
	}
}
/** A bush like a `heap`: near by it is modelled, from afar the heap itself (./props.ts, `GROWN`). */
export function bush(
	d: Draft,
	s: number,
	u: number,
	h: number,
	size: readonly [number, number, number],
	green: Green,
	shade = 1,
) {
	heap(d, s, u, h, size, { ...green, flag: green.flag + MODELLED }, shade);
	const [wide, high, deep] = size;
	const look = {
		// (Its foot is in the leaves that lie in the bed.)
		size: [wide / 1.05, (high + 0.08) / 0.6, deep / 0.92] as const,
		turn: hash(Math.round(s * 10), Math.round(u * 10)) & 1 ? Math.PI : 0,
	};
	const blossoms = green.flag === Leaf.blossom;
	d.prop("shrub", s, u, h - 0.06, {
		...look,
		tint: scale(blossoms ? [0.27, 0.37, 0.19] : green.tint, shade),
	});
	if (blossoms)
		d.prop("blossom", s, u, h - 0.06, {
			...look,
			tint: scale(green.tint, 0.9 + 0.2 * shade),
		});
}
/** What climbs up a wall or hangs down from an edge, of the same green all over. */
export const ivy = (tint: Tint): Green => ({ tint, flag: Leaf.ivy });
/** One of a list, by a number from 0 to 1. */
export const pick = <T>(list: readonly T[], roll: number) =>
	list[Math.floor(roll * list.length)]!;
