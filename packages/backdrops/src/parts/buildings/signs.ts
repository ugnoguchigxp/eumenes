import { createRandom } from "../backdrop-gl";
import { frontOf, roofOf, type Plan, type Type } from "./plan";
import { designs, designsOf, type DesignKind } from "./sign-sheet";
import type { Lot } from "./town";
import { between, Kind, pick, shade, type Writer } from "./writer";

/**
 * The signs of a town: which building has what, and the pieces they are made of. The faces are
 * designs of one sheet (./sign-sheet.ts) in the colours of a scheme, painted by ./sign-glsl.ts.
 */

type Colour = readonly [number, number, number];
/** What a sign is painted in: the ground, one more colour, and the middle tone of a picture. */
export type Scheme = { ground: Colour; accent: Colour; tint: Colour };
const white: Colour = [0.87, 0.87, 0.84];
const cream: Colour = [0.86, 0.81, 0.71];
/** Brick, mustard, celadon, grape and steel blue, each with 40% grey in it. */
const brick: Colour = [0.62, 0.36, 0.3];
const mustard: Colour = [0.69, 0.56, 0.31];
const celadon: Colour = [0.43, 0.6, 0.54];
const grape: Colour = [0.46, 0.37, 0.52];
const steel: Colour = [0.28, 0.38, 0.47];
const pine: Colour = [0.2, 0.31, 0.27];
const scheme = (ground: Colour, accent: Colour, tint: Colour): Scheme => ({
	ground,
	accent,
	tint,
});
const light = [
	scheme(white, brick, [0.74, 0.55, 0.48]),
	scheme(cream, steel, [0.52, 0.6, 0.66]),
	scheme(white, celadon, [0.6, 0.72, 0.66]),
	scheme(cream, brick, [0.76, 0.58, 0.46]),
	scheme(white, grape, [0.65, 0.58, 0.7]),
	scheme(white, mustard, [0.78, 0.69, 0.5]),
	scheme(cream, pine, [0.52, 0.62, 0.52]),
	scheme(white, steel, [0.56, 0.64, 0.7]),
];
const dark = [
	scheme([0.19, 0.19, 0.2], brick, [0.5, 0.42, 0.37]),
	scheme([0.16, 0.21, 0.3], mustard, [0.38, 0.47, 0.57]),
	scheme([0.29, 0.22, 0.18], cream, [0.56, 0.45, 0.35]),
	scheme(pine, cream, [0.42, 0.54, 0.45]),
];
const coloured = [
	scheme(brick, cream, [0.8, 0.6, 0.5]),
	scheme(mustard, [0.29, 0.22, 0.18], [0.84, 0.75, 0.55]),
	scheme(celadon, pine, [0.68, 0.78, 0.7]),
	scheme(grape, cream, [0.67, 0.59, 0.7]),
	scheme(steel, mustard, [0.54, 0.63, 0.7]),
];
export const schemes: readonly Scheme[] = [...light, ...dark, ...coloured];
/** Half are light, a quarter dark, a quarter of a colour. */
function schemeOf(random: () => number) {
	const roll = random();
	return schemes.indexOf(
		pick(roll < 0.5 ? light : roll < 0.75 ? dark : coloured, random),
	);
}
/** One whose ground shows on a dark pane or wall, and whose accent shows on a pale one. */
const aloud = (random: () => number) => schemes.indexOf(pick(light, random));
/** Those a hoarding's picture stands out from. */
const hoardings = [
	light[0]!,
	light[1]!,
	light[3]!,
	...dark.slice(1),
	coloured[0]!,
	coloured[4]!,
];

/** How it is lit at night: from within, by lamps above it, or not at all. */
export const Lamp = { within: 0, above: 1, none: 2 } as const;
function lampOf(random: () => number) {
	const roll = random();
	return roll < 0.6 ? Lamp.within : roll < 0.8 ? Lamp.above : Lamp.none;
}
/** Bits of a sign's fourth grid number; `Wall.theme` there is the theme's own (./writer.ts). */
export const Sign = {
	/** The design the other way round. */
	mirrored: 1,
	/** No board: what is written stands on the wall or the pane by itself. */
	cut: 2,
	/** With `cut`: in the scheme's ground colour, for a dark wall or a pane; else in its accent. */
	pale: 8,
	/** Cloth: no frame, and never lit from within. */
	cloth: 4,
} as const;

export type Face = {
	design: number;
	scheme: number;
	lamp: number;
	mirrored?: boolean;
};
export type Signs = {
	/** Shops one above another on a frame that stands out from the wall, at one end of the front. */
	sleeve?: { side: -1 | 1; out: number; from: number; faces: Sized[] };
	/** Boards side by side along the wall between two floors, letters on it by themselves, a cloth down it. */
	boards?: Placed[];
	letters?: Placed;
	banner?: Placed;
	/** On the panes of one floor, from column `first` on. */
	stickers?: (Face & { floor: number; first: number; count: number })[];
	/** A hoarding with a picture on the roof's edge towards the line. */
	hoarding?: Sized & { w: number };
	/** A pole at the plot's corner with boards one above another. */
	pole?: { x: number; z: number; tall: number; boards: Sized[] };
};
type Sized = Face & { h: number };
type Placed = Sized & { x: number; y: number; w: number };

/** Where a hoarding begins above its roof, and how thick a sign is. */
const LEGS = 1.1;
const THICK = 0.25;
/** From one board along a wall to the next. */
const BESIDE = 0.2;
/** How high a board along a wall is: there are windows over it and under it. */
const [LOWEST, TALLEST] = [0.7, 1.1];
/** An eye that looks level along -z: its height, and how fast what it sees rises with the way back. */
export type Sight = { eye: number; rise: number };

const shape = (design: number) => designs[design]![3] / designs[design]![2];
/** Which signs a building may have, by what it is: the share of those that do. */
type Share = {
	sleeve?: number;
	board?: number;
	letters?: number;
	stickers?: number;
	banner?: number;
	hoarding?: number;
};
const shares: Partial<Record<Type, Share>> = {
	tenants: { sleeve: 0.9, board: 0.4, stickers: 0.6, hoarding: 0.3 },
	stairs: { sleeve: 0.8, stickers: 0.75, board: 0.2, hoarding: 0.25 },
	pencil: { sleeve: 0.75, board: 0.3, hoarding: 0.2 },
	concrete: { sleeve: 0.4, board: 0.36, banner: 0.08, hoarding: 0.3 },
	rounded: { sleeve: 0.45, letters: 0.45, hoarding: 0.26 },
	office: { letters: 0.55, sleeve: 0.12, hoarding: 0.24 },
	glazed: { letters: 0.55, sleeve: 0.2 },
	stepped: { board: 0.3, sleeve: 0.25 },
	parking: { sleeve: 0.8, board: 0.5 },
	tower: { letters: 0.2 },
	flats: { letters: 0.16 },
	school: { banner: 1 },
	hall: { banner: 0.7 },
	hospital: { letters: 1 },
};
/** Whether letters on its walls must be pale to be seen. */
const darkWalled = ({ type, wall }: Plan) =>
	type === "rounded" ||
	type === "glazed" ||
	type === "tower" ||
	(type !== "flats" && type !== "hospital" && wall[1]! < 0.52);

/** Hangs signs on the buildings of a stretch, those of one row in turn. */
export function signsOn(
	lots: readonly Lot[],
	plans: readonly (Plan | null)[],
	sight?: Sight,
) {
	plans.forEach((plan, i) => {
		if (!plan) return;
		const lot = lots[i]!;
		const random = createRandom(lot.seed ^ 0x51ab3c7d);
		const beside = [i - 1, i + 1].map((k) =>
			lots[k]?.row === lot.row ? (plans[k] ?? null) : null,
		) as [Plan | null, Plan | null];
		// No design of the house before, nor, while there are others, one of its own again.
		const theirs = facesOf(beside[0]?.signs).map((f) => f.design);
		const own = new Set<number>();
		const face = (kind: DesignKind, more: Partial<Face> = {}): Face => {
			const free = designsOf[kind].filter((d) => !theirs.includes(d));
			const fresh = free.filter((d) => !own.has(d));
			const design = pick(fresh.length ? fresh : free, random);
			own.add(design);
			return {
				design,
				scheme: schemeOf(random),
				lamp: lampOf(random),
				...more,
			};
		};
		if (lot.district === "suburb") {
			// Only along the main road, and there on poles.
			if (!lot.corner) return;
			if (lot.front < -35 && lot.front > -130 && random() < 0.5)
				plan.signs.pole = pole(lot, lot.corner, face, random);
		}
		if (plan.rear || (lot.ground === undefined && lot.district === "country"))
			return;
		const share = shares[plan.type] ?? {};
		// A shop in an office street is quieter than one among shops.
		const loud =
			lot.district === "shopping" || lot.ground
				? 1
				: lot.district === "dense"
					? 0.7
					: 0.85;
		const has = (kind: keyof Share) => random() < (share[kind] ?? 0) * loud;
		const front = frontOf(plan);
		const { signs } = plan;
		if (has("sleeve")) signs.sleeve = sleeve(plan, beside, face, random);
		if (has("board") && front.top > plan.storey * 2.5)
			signs.boards = boards(plan, face, random);
		if (has("letters") && plan.floors > 2) {
			signs.letters = along(
				plan,
				Math.min(plan.floors - 1, plan.floors > 9 ? 6 : 99),
				random() < 0.6 ? "board" : "long",
				face,
				random,
			);
			if (signs.letters) signs.letters.scheme = aloud(random);
		}
		if (has("banner")) signs.banner = banner(plan, face, random);
		if (has("stickers")) signs.stickers = stickers(plan, face, random);
		if (has("hoarding"))
			signs.hoarding = hoarding(
				lot,
				plan,
				plans.slice(0, i),
				sight,
				face,
				random,
			);
	});
}
type Draw = (kind: DesignKind, more?: Partial<Face>) => Face;

/** Every face there is among a building's signs. */
export function facesOf(signs: Signs = {}): Face[] {
	const { sleeve, boards = [], stickers = [], pole, ...one } = signs;
	return [
		...(sleeve?.faces ?? []),
		...boards,
		...stickers,
		...(pole?.boards ?? []),
		...Object.values(one).filter((face) => face !== undefined),
	];
}

/** At an end no neighbour stands forward of, from the first floor up to the roof. */
function sleeve(
	plan: Plan,
	beside: readonly [Plan | null, Plan | null],
	face: Draw,
	random: () => number,
): Signs["sleeve"] {
	const own = plan.z + plan.d / 2;
	const free = ([-1, 1] as const).filter((side) => {
		const next = beside[side < 0 ? 0 : 1];
		// The stairs or the round corner are in the way at one end.
		const flat =
			!(plan.type === "stairs" || plan.type === "rounded") ||
			side !== plan.hand;
		return flat && !(next && next.z + next.d / 2 > own + 0.3);
	});
	if (!free.length) return;
	const { top } = frontOf(plan);
	const out = between([0.96, 1.2], random);
	const from = plan.storey + 0.1;
	const faces: Sized[] = [];
	let y = from;
	// One shop to a floor, as many as there are floors, but not up a tower.
	while (faces.length < 6) {
		const left = top - 0.5 - y;
		const kinds = (["tall", "short"] as const).filter(
			(kind) => shape(designsOf[kind][0]!) * out <= left,
		);
		if (!kinds.length) break;
		const one = face(pick(kinds, random));
		const h = shape(one.design) * out;
		// Shops of one house are lit alike, or one of them is shut.
		if (faces[0] && random() < 0.75) one.lamp = faces[0].lamp;
		faces.push({ ...one, h });
		y += h + 0.1;
	}
	if (!faces.length) return;
	return { side: pick(free, random), out, from, faces };
}

/** Along the wall about the height of floor `level`. */
function along(
	plan: Plan,
	level: number,
	kind: "board" | "long",
	face: Draw,
	random: () => number,
): Placed | undefined {
	const front = frontOf(plan);
	let one = face(kind);
	if (front.w * 0.88 < 0.7 / shape(one.design)) one = face("board");
	const h = Math.min(
		between([LOWEST, TALLEST], random),
		front.w * 0.88 * shape(one.design),
	);
	if (h < 0.6) return;
	const w = h / shape(one.design);
	// Between the windows of two floors: over the heads of the lower, under the sills of the upper.
	const y = plan.storey * (level + 0.09) - h / 2;
	const x =
		front.x +
		(random() - 0.5) * (front.w * 0.94 - w) * (random() < 0.5 ? 0 : 1);
	return { ...one, x, y, w, h };
}

/** Boards of one look, a shop's beside the next one's, over half the wall to nine tenths of it. */
function boards(
	plan: Plan,
	face: Draw,
	random: () => number,
): Placed[] | undefined {
	const kind = random() < 0.5 ? "board" : "long";
	const first = along(plan, 2, kind, face, random);
	if (!first) return;
	const front = frontOf(plan);
	const wide = front.w * between([0.5, 0.85], random);
	const row = [first];
	let w = first.w;
	// Half the designs of a kind at most, which leaves some for the house beside.
	const most = designsOf[kind].length / 2;
	while (w < wide && row.length < most) {
		const { design } = face(kind);
		const own = first.h / shape(design);
		if (((w + BESIDE + own) * LOWEST) / first.h > front.w * 0.9) break;
		row.push({ ...first, design, w: own });
		w += BESIDE + own;
	}
	// Short of half the wall they are larger ones, as far as there is room between the windows.
	const grown = Math.min(
		(front.w * 0.9) / w,
		Math.max(1, Math.min(TALLEST / first.h, front.w / 2 / w)),
	);
	for (const one of row) {
		one.y -= (one.h * (grown - 1)) / 2;
		one.w *= grown;
		one.h *= grown;
	}
	if (row.length === 1) return row;
	let x = front.x - (w * grown) / 2;
	for (const one of row) {
		one.x = x + one.w / 2;
		x += one.w + BESIDE * grown;
	}
	return row;
}

function banner(
	plan: Plan,
	face: Draw,
	random: () => number,
): Placed | undefined {
	const front = frontOf(plan);
	const h = Math.min(between([6, 8.8], random), front.top - plan.storey - 0.8);
	if (h < 6) return;
	const one = face("banner", { lamp: Lamp.none });
	const w = h / shape(one.design);
	return {
		...one,
		// Where a school's stairs or a town hall's tower do not stand.
		x: front.x - plan.hand * front.w * between([0.15, 0.4], random),
		y: front.top - 0.8 - h,
		w,
		h,
	};
}

/** One mark to a pane, over the windows of a floor or two. */
function stickers(
	plan: Plan,
	face: Draw,
	random: () => number,
): Signs["stickers"] {
	const { w } = frontOf(plan);
	// The panes are 0.2 to 0.8 of each column, counted from the building's middle (./glsl.ts).
	const first = Math.ceil((-w / 2 + 0.2) / plan.column - 0.2);
	const last = Math.floor((w / 2 - 0.2) / plan.column - 0.8);
	const room = last - first + 1;
	if (room < 2) return;
	const out: NonNullable<Signs["stickers"]> = [];
	for (let floor = 1; floor < Math.min(5, plan.floors); floor++)
		if (random() < 0.45) {
			const count = Math.min(room, 3 + Math.floor(random() * 4));
			out.push({
				...face("mark", { scheme: aloud(random) }),
				floor,
				first: first + Math.floor(random() * (room - count + 1)),
				count,
			});
		}
	return out;
}

/** On a roof's edge towards the line, only where an eye on the line sees the whole of it. */
function hoarding(
	lot: Lot,
	plan: Plan,
	before: readonly (Plan | null)[],
	sight: Sight | undefined,
	face: Draw,
	random: () => number,
): Signs["hoarding"] {
	const one = face("hoarding", { mirrored: random() < 0.5 });
	one.scheme = schemes.indexOf(pick(hoardings, random));
	const w = Math.min(plan.w * 0.96, between([6.5, 11.2], random));
	const h = Math.max(3, w * shape(one.design));
	if (w < 5 || plan.type === "stepped" || plan.floors > 8) return;
	const bottom = roofOf(plan) + LEGS;
	const away = -(plan.z + plan.d / 2);
	if (!sight) return lot.band === 0 ? { ...one, w, h } : undefined;
	if (bottom + h > sight.eye + sight.rise * away) return;
	// From straight before it, over what stands in between.
	const covered = before.some((other) => {
		if (!other || other.type === "vacant") return false;
		// Shares of the way there: to its front and to its back.
		const near = -(other.z + other.d / 2) / away;
		const far = Math.min(1, near + other.d / away);
		if (near >= 1) return false;
		if (Math.abs(other.x - plan.x) > other.w / 2 + (w / 2) * far) return false;
		const line = Math.min(
			...[near, far].map((share) => sight.eye + (bottom - sight.eye) * share),
		);
		return highest(other) > line;
	});
	return covered ? undefined : { ...one, w, h };
}
/** The top of all there is on a building that hides what is behind. */
export function highest(plan: Plan) {
	const { hoarding } = plan.signs;
	// Tanks, stair houses and lifts on a roof; a hospital's tower and a town hall's.
	const more = plan.type === "hospital" || plan.type === "hall" ? 7.5 : 4;
	return roofOf(plan) + (hoarding ? LEGS + hoarding.h : more);
}

function pole(
	lot: Lot,
	side: -1 | 1,
	face: Draw,
	random: () => number,
): Signs["pole"] {
	const boards = Array.from({ length: 1 + Math.floor(random() * 3) }, () => ({
		...face("short"),
		h: 2,
	}));
	return {
		x: (side < 0 ? lot.x0 : lot.x1) - side * 2.2,
		z: lot.front - 0.8,
		tall: between([8, 12], random),
		boards,
	};
}

const iron = [0.33, 0.34, 0.36];
/** A sign's face as a box: painted on its two broad sides. */
export function plate(
	out: Writer,
	at: readonly [number, number, number],
	size: readonly [number, number, number],
	{ design, scheme, lamp, mirrored }: Face,
	bits = 0,
) {
	out.put("box", [...at, 0], [...size, Kind.sign], schemes[scheme]!.ground, 0, [
		design,
		scheme,
		lamp,
		bits | (mirrored ? Sign.mirrored : 0),
	]);
}
const bar = (
	out: Writer,
	at: readonly [number, number, number],
	size: readonly [number, number, number],
	look: readonly number[] = iron,
	turn = 0,
) => out.put("box", [...at, turn], [...size, Kind.plain], look);

/** What a lit sign throws on the wall behind it, a rectangle of light `w` by `h` about (x, y). */
function glow(
	out: Writer,
	plan: Plan,
	{ scheme, lamp }: Face,
	x: number,
	y: number,
	w: number,
	h: number,
	reach: number,
) {
	if (lamp === Lamp.none) return;
	const front = frontOf(plan);
	const x0 = Math.max(front.x - front.w / 2, x - w / 2 - reach);
	const x1 = Math.min(front.x + front.w / 2, x + w / 2 + reach);
	const y0 = Math.max(0, y - reach);
	const y1 = Math.min(front.top, y + h + reach);
	const { ground } = schemes[scheme]!;
	const strength = lamp === Lamp.within ? 1 : 0.6;
	out.put(
		"box",
		[(x0 + x1) / 2, y0, front.z + 0.03, 0],
		[x1 - x0, y1 - y0, 0.02, Kind.glow],
		ground.map((c) => c * strength),
		x - (x0 + x1) / 2,
		[w / 2, h / 2, y + h / 2 - y0, reach],
	);
}

/** Puts up all a building's signs. */
export function hang(out: Writer, plan: Plan, random: () => number) {
	const { sleeve, boards, letters, banner, stickers, hoarding, pole } =
		plan.signs;
	const front = frontOf(plan);
	const wall = front.z;
	if (sleeve) {
		const x = front.x + sleeve.side * (front.w / 2 - 0.25);
		const middle = wall + 0.24 + sleeve.out / 2;
		let y = sleeve.from;
		for (const one of sleeve.faces) {
			plate(out, [x, y, middle], [THICK, one.h, sleeve.out], one);
			glow(out, plan, one, x, y, 0.3, one.h, 1.9);
			y += one.h + 0.1;
		}
		const tall = y - sleeve.from + 0.1;
		bar(out, [x, sleeve.from - 0.1, wall + 0.19], [0.1, tall, 0.08]);
		if (plan.near)
			for (const at of [sleeve.from - 0.1, y - 0.06])
				bar(
					out,
					[x, at, wall + 0.12 + sleeve.out / 2],
					[0.12, 0.07, sleeve.out + 0.24],
				);
	}
	for (const board of boards ?? []) {
		plate(out, [board.x, board.y, wall + 0.12], [board.w, board.h, 0.2], board);
		glow(out, plan, board, board.x, board.y, board.w, board.h, 0.9);
		if (board.lamp === Lamp.above && plan.near)
			lamps(out, board.x, board.y + board.h, wall + 0.1, board.w, 0.55);
	}
	if (letters)
		plate(
			out,
			[letters.x, letters.y, wall + 0.08],
			[letters.w, letters.h, 0.02],
			letters,
			Sign.cut | (darkWalled(plan) ? Sign.pale : 0),
		);
	if (banner) {
		plate(
			out,
			[banner.x, banner.y, wall + 0.12],
			[banner.w, banner.h, 0.03],
			banner,
			Sign.cloth,
		);
		for (const y of [banner.y - 0.05, banner.y + banner.h])
			bar(out, [banner.x, y, wall + 0.1], [banner.w + 0.14, 0.05, 0.07]);
	}
	for (const { floor, first, count, ...one } of stickers ?? [])
		for (let i = first; i < first + count; i++) {
			const size = Math.min(plan.column * 0.52, plan.storey * 0.46, 1.2);
			plate(
				out,
				[
					front.x + (i + 0.5) * plan.column,
					(floor + 0.59) * plan.storey - size / 2,
					wall + 0.03,
				],
				[size, size, 0.01],
				one,
				Sign.cut | Sign.pale,
			);
		}
	if (hoarding) raise(out, plan, hoarding);
	if (pole) {
		const { x, z, tall, boards } = pole;
		out.put(
			"cylinder",
			[x, 0, z, 0],
			[0.34, tall, 0.34, Kind.plain],
			shade([0.62, 0.62, 0.6], random),
		);
		let y = tall;
		for (const one of boards) {
			y -= one.h;
			plate(out, [x, y, z + 0.3], [3, one.h, THICK], one);
			y -= 0.12;
		}
	}
}

/** Arms over a sign's upper edge with a lamp at the end of each. */
function lamps(
	out: Writer,
	x: number,
	top: number,
	z: number,
	w: number,
	reach: number,
) {
	const count = Math.max(2, Math.round(w / 2.6));
	for (let i = 0; i < count; i++) {
		const at = x + ((i + 0.5) / count - 0.5) * w;
		bar(out, [at, top + 0.12, z + reach / 2], [0.05, 0.05, reach]);
		out.put(
			"box",
			[at, top + 0.02, z + reach, 0],
			[0.42, 0.12, 0.2, Kind.lamp],
			[0.86, 0.82, 0.72],
		);
	}
}

/** A hoarding: legs and struts on the roof, a walk along its foot, and the picture before them. */
function raise(out: Writer, plan: Plan, one: NonNullable<Signs["hoarding"]>) {
	const { w, h } = one;
	const top = roofOf(plan);
	const z = plan.z + plan.d / 2 - 0.45;
	const foot = top + LEGS;
	plate(out, [plan.x, foot, z], [w, h, 0.3], one);
	const legs = Math.max(2, Math.round(w / 2.6));
	const back = Math.min(1.9, plan.d * 0.4);
	const bay = (w * 0.92) / (legs - 1);
	for (let i = 0; i < legs; i++) {
		const x = plan.x + (i / (legs - 1) - 0.5) * w * 0.92;
		bar(out, [x, top, z - 0.24], [0.16, LEGS + h * 0.94, 0.16]);
		bar(out, [x, top, z - back], [0.14, LEGS + h * 0.6, 0.14]);
		if (!plan.near) continue;
		for (const y of [top + LEGS * 0.9, foot + h * 0.56])
			bar(out, [x, y, z - back / 2 - 0.1], [0.1, 0.1, back - 0.2]);
		// Struts between the legs, leaning one way and then the other.
		if (i < legs - 1) {
			const lean = Math.atan2(bay, LEGS) * (i % 2 ? 1 : -1);
			bar(
				out,
				[x + (i % 2 ? bay : 0), top, z - 0.24],
				[0.09, Math.hypot(bay, LEGS), 0.09],
				iron,
				lean,
			);
		}
	}
	if (!plan.near) return;
	bar(out, [plan.x, foot - 0.12, z + 0.32], [w, 0.07, 0.4], [0.42, 0.43, 0.44]);
	if (one.lamp === Lamp.above) lamps(out, plan.x, foot + h, z + 0.12, w, 0.9);
}
