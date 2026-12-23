/**
 * A house at street level: what of its body the alleys leave, and its front bay by bay, shops and
 * shut ones.
 */
import {
	BARE,
	Kind,
	Sign,
	inks,
	type ShopKind,
	type Side,
	type Tint,
} from "./kinds";
import { store } from "./across";
import { CRATE, casings, lineTint, pick } from "./market";
import { lane, laneLong } from "./lane";
import { shop } from "./shop-front";
import { ascent, depot } from "./shut";
import type { Bay, groundOf, Lot } from "./shops";
import { scale, type Draft, type Tone } from "./writer";

/** An alley's mouth: how wide it is and how far into the house it goes, in metres. */
const ALLEY = { wide: 1.9, deep: 3.6 };

const doors: Tint[] = [
	[0.42, 0.44, 0.46],
	[0.24, 0.33, 0.37],
	[0.33, 0.31, 0.38],
	[0.44, 0.34, 0.24],
];
const cabinets: Tint[] = [
	[0.5, 0.52, 0.53],
	[0.3, 0.33, 0.38],
	[0.28, 0.38, 0.41],
	[0.42, 0.42, 0.44],
];

/** What the frontage knows of the house it is filling. */
export type Front = {
	draft: Draft;
	side: Side;
	lot: Lot;
	bend: number;
	/** Of its wall. */
	u: number;
	/** How high its ground floor is, and how deep the house. */
	floor: number;
	deep: number;
	/** Small things show. */
	near: boolean;
	market: boolean;
	neon: boolean;
	sAt(col: number, cols: number, off?: number): number;
	out(from: number): number;
	half(cols: number): number;
	random: () => number;
	/** The colours that boards have there. */
	tone: (roll: number, solid: number) => Tone;
};
export type Ground = ReturnType<typeof groundOf>;

/** The house's body, with a recess where an alley opens, and in two halves where a lane leads through. */
export function body(front: Front, ground: Ground, height: number, wall: Tint) {
	const { draft, side, lot, bend, u, deep } = front;
	const { wide, cell } = ground;
	const lane = ground.bays.find((bay) => bay.as === "lane");
	const flag = lane && laneLong(deep);
	const middle = (lot.from + lot.to) / 2;
	/** A piece of the house from `from` to `to` metres along its wall, `inset` metres behind it. */
	const piece = (
		from: number,
		to: number,
		inset: number,
		foot: number,
		tall: number,
	) => {
		const at = u + (side * (inset + deep)) / 2;
		const width = ((to - from) * (1 - bend * at)) / (1 - bend * u);
		draft.box(
			middle + (from + to) / 2 / lot.stretch,
			at,
			foot,
			[width + 0.02, tall, deep - inset],
			Kind.wall,
			wall,
			{ bend, flag },
		);
	};
	/** The house from its foot up between two places on its wall. */
	const part = (first: number, last: number) => {
		const mouths = ground.bays
			.filter((bay) => bay.as === "alley")
			.map((bay) => (bay.col + bay.cols / 2) * cell - wide / 2)
			.filter((middle) => middle > first && middle < last);
		if (!mouths.length) return piece(first, last, 0, -4, height + 4);
		const lintel = front.floor + 0.25;
		piece(first, last, 0, lintel, height - lintel);
		let from = first;
		for (const middle of mouths) {
			piece(from, middle - ALLEY.wide / 2, 0, -4, lintel + 4);
			piece(
				middle - ALLEY.wide / 2,
				middle + ALLEY.wide / 2,
				ALLEY.deep,
				-4,
				lintel + 4,
			);
			from = middle + ALLEY.wide / 2;
		}
		piece(from, last, 0, -4, lintel + 4);
	};
	if (!lane) return part(-wide / 2, wide / 2);
	part(-wide / 2, lane.col * cell - wide / 2);
	part((lane.col + lane.cols) * cell - wide / 2, wide / 2);
}

export function groundFloor(
	front: Front,
	ground: Ground,
	wall: Tint,
	seen: ShopKind[],
) {
	for (const bay of ground.bays) {
		const at = front.sAt(bay.col, bay.cols);
		const span = bay.cols * ground.cell;
		if (bay.as === "shop") shop(front, bay, at, span, seen);
		else if (bay.as === "alley") alley(front, at, span);
		else if (bay.as === "lane") lane(front, at, span);
		else if (bay.as === "plant") plant(front, at, span);
		else if (bay.as === "depot") depot(front, at, span);
		else if (bay.as === "store") store(front, at, span);
		else if (bay.as !== "ascent" || !ascent(front, at))
			shutter(front, bay, at, span, wall);
	}
}

/**
 * What keeps a shut front from being dark: a door with a lit light over it, or a small
 * upright board standing out from the wall.
 */
function entrance(front: Front, at: number, span: number) {
	const { draft, side, lot, out, random } = front;
	const roll = random();
	const aside = ((random() - 0.5) * Math.max(0, span - 1.6)) / lot.stretch;
	// A door where nothing stands before it.
	const way = (roll < 0.5 ? [aside, -aside] : []).find((off) =>
		draft.claim(at + off, out(0.3), 1, 0.5),
	);
	const off = way ?? aside;
	if (way !== undefined) {
		const tint = roll < 0.3 ? inks.warm : inks.cold;
		draft.prop("door", at + off, out(0.12), 0, {
			size: [Math.max(0.86, Math.min(1, span * 0.6)), 1, 1],
			tint: pick(doors, random()),
		});
		draft.prop("sconce", at + off, out(0.14), 2.26, { tint });
		draft.glow(side, at + off - 0.6, at + off + 0.6, 0.6, 2.6, tint, 0.55);
		return;
	}
	const board = front.tone(random(), random() * 0.3);
	draft.box(
		at + off,
		out(0.62),
		1.35,
		[0.2, 1.7, 0.6],
		Kind.sign,
		board.colour,
		{ sign: Sign.tall, flag: board.flag },
	);
	draft.glow(side, at + off - 0.5, at + off + 0.5, 1.3, 3.1, board.mean, 0.9);
}

/** A shut front: the shutter, and near by its lamp, paper on it and what leans against it. */
function shutter(front: Front, bay: Bay, at: number, span: number, wall: Tint) {
	const { draft, side, bend, floor, near, market, out, random } = front;
	draft.box(
		at,
		out(0.05),
		0,
		[span * 0.84, near ? floor - 0.1 : floor + 0.2, 0.2],
		Kind.crate,
		inks.dark,
		{ bend },
	);
	if (near)
		draft.box(
			at,
			out(0.14),
			floor - 0.1,
			[span * 0.88, 0.26, 0.3],
			Kind.metal,
			inks.concrete,
			{ bend },
		);
	// A stall before it gives light enough.
	if (near && !bay.stall) entrance(front, at, span);
	if (!near) return;
	draft.prop("sconce", at, out(0.02), floor + 0.22, {
		tint: inks.warm,
		spare: () =>
			draft.box(
				at,
				out(0.2),
				floor + 0.25,
				[1.1, 0.12, 0.35],
				Kind.lamp,
				inks.warm,
			),
	});
	draft.glow(side, at - 0.6, at + 0.6, floor - 0.1, floor + 0.4, inks.warm, 1);
	for (let i = 0; i < bay.cols; i++) {
		const roll = random();
		const here = front.sAt(bay.col + i, 1, (random() - 0.5) * 0.3);
		if (!market && roll < 0.3) {
			const tall = 1.36 + random() * 0.44;
			if (draft.claim(here, out(0.3), 0.9, 0.45)) {
				draft.prop("cabinet", here, out(0.08), 0, {
					size: [0.96, tall / 1.55, 1],
					tint: pick(cabinets, random()),
				});
				draft.foot(here, out(0.3), [0.9, 0.45, tall], inks.concrete);
			}
		} else if (roll < 0.5)
			cooler(front, here, 1.5 + random() * 0.5, scale(inks.cream, 0.8));
		if (roll > 0.35)
			draft.box(
				here,
				out(0.16),
				0.5 + random() * 0.7,
				[0.62, 0.93, 0.02],
				Kind.paint,
				wall,
				{ sign: Sign.poster },
			);
	}
}

/** A small air conditioner low on the front, where nothing else stands. */
function cooler(front: Front, s: number, h: number, tint: Tint) {
	const { draft, out } = front;
	// (Nor over a door or right behind a machine: they would look like one thing.)
	if (!draft.claim(s, out(0.32), 0.94, 0.5)) return false;
	draft.prop("cooler", s, out(0.06), h, {
		loose: true,
		size: [0.85, 0.85, 0.85],
		tint,
		spare: () => draft.box(s, out(0.3), h, [0.9, 0.7, 0.45], Kind.metal, tint),
	});
	return true;
}

/** A narrow way in between the houses: its jambs, and deep in it a lamp over a door. */
function alley(front: Front, at: number, span: number) {
	const { draft, side, lot, bend, floor, near, out, random } = front;
	const jamb = ALLEY.wide / 2 / lot.stretch;
	// What of the bay is not the mouth is shut.
	const rest = (span - ALLEY.wide) / 2;
	for (const end of [-1, 1]) {
		draft.box(
			at + end * jamb,
			out(0.08),
			0,
			[0.14, floor + 0.25, 0.24],
			Kind.metal,
			inks.concrete,
		);
		if (rest > 0.6)
			draft.box(
				at + end * (jamb + rest / 2 / lot.stretch),
				out(0.04),
				0,
				[rest * 0.86, floor - 0.2, 0.14],
				Kind.crate,
				inks.dark,
				{ bend },
			);
	}
	// The street's own ground ends a metre behind the line of the houses, which this one may keep off.
	const [first, last] = [lot.u + side * 0.9, out(-ALLEY.deep)];
	draft.box(
		at,
		(first + last) / 2,
		-0.31,
		[ALLEY.wide, 0.3, Math.abs(last - first)],
		Kind.wall,
		inks.dark,
		{ shear: draft.road.at(at).grade, flag: BARE },
	);
	const back = out(-ALLEY.deep + 0.08);
	draft.prop("door", at, back, 0, { tint: doors[0]! });
	draft.prop("sconce", at, back, 2.26, { tint: inks.warm });
	draft.glow(side, at - jamb, at + jamb, 0.4, 2.6, inks.warm, 0.35);
	// A lamp over the mouth, to be seen from along the street.
	draft.prop("sconce", at, out(0.02), floor + 0.02, { tint: inks.warm });
	if (!near) return;
	for (const [from, end] of [
		[-0.9, -1],
		[-2.2, 1],
	] as const)
		draft.round(
			at + end * (jamb - 0.14),
			out(from),
			0,
			[0.14, floor + 0.2, 0.14],
			Kind.pipe,
			lineTint(random()),
		);
	const crate = at + (random() < 0.5 ? -0.5 : 0.5);
	const depth = out(-1.4 - random());
	const two = random() < 0.5;
	draft.prop("crate", crate, depth, 0, { tint: inks.concrete });
	if (two)
		draft.prop("crate", crate, depth, CRATE, {
			tint: [0.36, 0.27, 0.2],
			turn: 0.12,
		});
	draft.foot(crate, depth, [0.62, 0.7, two ? 2 * CRATE : CRATE], inks.dark);
	draft.box(
		at,
		out(0.2),
		floor - 0.12,
		[1.5, 0.05, 0.06],
		Kind.cable,
		inks.dark,
	);
}

/** A machine room behind louvres, with its door, pipes and air conditioners. */
function plant(front: Front, at: number, span: number) {
	const { draft, lot, bend, floor, near, out, random } = front;
	const width = span * 0.86;
	draft.box(
		at,
		out(0.02),
		0,
		[width, floor + 0.1, 0.12],
		Kind.metal,
		scale(inks.concrete, 0.85),
		{ bend },
	);
	const door = at + ((random() - 0.5) * (width - 1.2)) / lot.stretch;
	draft.hold(door, out(0.3), 1, 0.5);
	draft.prop("door", door, out(0.07), 0, { tint: pick(doors, random()) });
	draft.prop("sconce", door, out(0.08), 2.26, { tint: inks.cold });
	draft.glow(front.side, door - 0.6, door + 0.6, 0.8, 2.6, inks.cold, 0.5);
	if (!near) return;
	for (const h of [floor - 0.7, floor - 0.45, floor - 0.2])
		draft.box(at, out(0.12), h, [width, 0.08, 0.1], Kind.metal, inks.dark, {
			bend,
		});
	// Cabinets, and a duct over them, and air conditioners where there is room left.
	const somewhere = () => at + ((random() - 0.5) * (width - 1)) / lot.stretch;
	for (let i = 0, set = 0; i < 6 && set < 2; i++) {
		const here = somewhere();
		if (!draft.claim(here, out(0.32), 1, 0.5)) continue;
		set++;
		draft.prop("cabinet", here, out(0.07), 0, {
			size: [0.86 + random() * 0.2, 0.86 + random() * 0.12, 0.86],
			tint: random() < 0.3 ? inks.rail : pick(cabinets, random()),
		});
	}
	draft.box(
		at,
		out(0.3),
		floor - 1.05,
		[width * 0.8, 0.24, 0.26],
		Kind.pipe,
		lineTint(random()),
		{ bend },
	);
	for (let i = 0; i < 3; i++)
		draft.round(
			at + ((random() - 0.5) * width * 0.9) / lot.stretch,
			out(0.18),
			0,
			[0.1, floor + 0.2, 0.1],
			Kind.pipe,
			lineTint(random()),
		);
	for (let i = 0, set = 0; i < 6 && set < 2; i++)
		if (
			cooler(front, somewhere(), 0.2 + random() * 0.3, pick(casings, random()))
		)
			set++;
}
