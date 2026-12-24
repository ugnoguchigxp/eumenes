/** A shop: its open front, the board over it, its posts, the wires on them and what it sets out. */
import { Kind, Shop, Sign, inks, type ShopKind, type Tint } from "./kinds";
import type { Front } from "./ground";
import { CRATE, lineTint, pick } from "./market";
import { nextKind, shopTints, shopWidth, type Bay } from "./shops";
import { BOUTIQUE_BAND } from "./store-sheet";
import { standing } from "./neon";
import { scale, type Tone } from "./writer";

/** Which pictograms the boards of a trade show: a bowl; tools or a wheel; a cross; a bed (./signs.ts, from 40). */
const trades: Partial<Record<ShopKind, readonly number[]>> = {
	[Shop.eatery]: [1],
	[Shop.workshop]: [2, 3],
	[Shop.clinic]: [0],
	[Shop.lodging]: [4],
};
/** A clinic's board is a pale one, whatever its street's colours are. */
const clinicBoard: Tone = {
	colour: [0.45, 0.54, 0.51],
	flag: 1,
	mean: [0.4, 0.48, 0.45],
};

export function shop(
	front: Front,
	bay: Bay,
	at: number,
	span: number,
	seen: ShopKind[],
) {
	const { draft, side, lot, bend, floor, near, market, out, random } = front;
	const { district } = draft.road.at(at);
	const cell = span / bay.cols;
	const { seed } = draft.road;
	const kind = nextKind(seed, district, lot, side, bay, cell, seen);
	const width = shopWidth(bay, cell);
	if (kind >= Shop.convenience) return deep(front, bay, kind, at, width);
	const lit = shopTints[kind];
	const drawn = front.tone(random(), random());
	const board = kind === Shop.clinic ? clinicBoard : drawn;
	const trade = trades[kind]!;
	const mark = trade[Math.floor(random() * trade.length)]!;
	const band = Math.min(1.35, width * 0.24);
	const counter = market && kind === Shop.eatery && random() < 0.5;
	draft.shop(at, out(-0.15), 0, [width, floor - 0.1, 0.4], kind, lit, {
		bend,
		flag: counter ? 1 : 0,
	});
	draft.box(
		at,
		out(0.3),
		floor,
		[width + 0.2, band, 0.45],
		Kind.sign,
		board.colour,
		{ sign: Sign.head, flag: board.flag + (mark + 1) / 20, bend },
	);
	for (const end of [-1, 1]) {
		const post = at + (end * width) / 2 / lot.stretch;
		const size = [near ? 0.2 : 0.4, floor, near ? 0.45 : 0.6] as const;
		draft.box(post, out(0.12), 0, size, Kind.metal, inks.concrete);
	}
	if (near) wiring(front, at, width);
	if (near && !bay.stall && random() < 0.45)
		draft.box(
			at,
			out(0.62),
			floor - 0.42,
			[width + 0.1, 0.07, 1.15],
			Kind.awning,
			random() < 0.5 ? [0.36, 0.15, 0.14] : [0.2, 0.24, 0.25],
			{ bend },
		);
	else
		draft.box(
			at,
			out(0.3),
			floor - 0.16,
			[width * 0.8, 0.07, 0.12],
			Kind.lamp,
			lit,
			{ bend },
		);
	const reach = front.half(bay.cols);
	draft.glow(
		side,
		at - reach,
		at + reach,
		0.3,
		floor - 0.1,
		lit,
		kind === Shop.clinic ? 0.6 : 0.75,
	);
	draft.glow(
		side,
		at - reach,
		at + reach,
		floor,
		floor + band,
		board.mean,
		0.75,
	);
	if (near && !bay.stall) wares(front, at, width);
	// Over a wide road only what stands high enough to be seen from here.
	if (!near)
		for (const end of [-1, 1])
			if (random() < 0.5)
				standing(front, at + (end * width * 0.44) / lot.stretch);
}

/** What the boards over the deep stores throw on the street. */
const boards: Partial<Record<ShopKind, Tint>> = {
	[Shop.convenience]: [0.62, 0.66, 0.64],
	[Shop.boutique]: [0.3, 0.25, 0.18],
	[Shop.cafe]: [0.34, 0.24, 0.15],
	[Shop.drugstore]: [0.66, 0.6, 0.4],
};
/** A deep store (./store-glsl.ts): its front, the board that is its own, and what stands before it. */
function deep(
	front: Front,
	bay: Bay,
	kind: ShopKind,
	at: number,
	width: number,
) {
	const { draft, side, lot, bend, floor, near, out } = front;
	const lit = shopTints[kind];
	const reach = front.half(bay.cols);
	const stone = kind === Shop.boutique;
	const band = stone ? BOUTIQUE_BAND : Math.min(1.25, width * 0.2);
	const glow = (low: number, high: number, tint: Tint, share: number) =>
		draft.glow(side, at - reach, at + reach, low, high, tint, share);
	glow(0.2, floor - 0.1, lit, kind === Shop.convenience ? 0.85 : 0.7);
	glow(floor, floor + band, boards[kind]!, 0.9);
	if (stone) {
		// Its stone stands before the wall in one piece, the windows let into it.
		draft.shop(at, out(0.1), 0, [width, floor + band, 0.5], kind, lit, {
			bend,
		});
	} else {
		draft.shop(at, out(-0.15), 0, [width, floor - 0.1, 0.4], kind, lit, {
			bend,
		});
		draft.shop(at, out(0.3), floor, [width + 0.1, band, 0.45], kind, lit, {
			bend,
			flag: 2,
		});
		const post: Tint = kind === Shop.cafe ? inks.dark : [0.5, 0.51, 0.52];
		for (const end of [-1, 1])
			draft.box(
				at + (end * width) / 2 / lot.stretch,
				out(0.12),
				0,
				[near ? 0.2 : 0.4, floor, near ? 0.45 : 0.6],
				Kind.metal,
				post,
			);
		draft.box(
			at,
			out(0.34),
			floor - 0.08,
			[width * 0.94, 0.05, 0.1],
			Kind.lamp,
			lit,
			{ bend },
		);
	}
	if (!near) return;
	if (!stone) wiring(front, at, width);
	if (!bay.stall) before(front, kind, at, width);
}

/** What stands before a deep store: green by a boutique's door, tables, bins, or stacks of cases. */
function before(front: Front, kind: ShopKind, at: number, width: number) {
	const { draft, lot, out, random } = front;
	const along = (metres: number) => at + metres / lot.stretch;
	const pot = (metres: number, from: number, tint: Tint) => {
		const s = along(metres);
		if (!draft.claim(s, out(from), 0.85, 0.6)) return;
		draft.prop("potted", s, out(from), 0, { tint, turn: random() * 6 });
		draft.foot(s, out(from), [0.45, 0.45, 0.8], inks.leaf);
	};
	if (kind === Shop.boutique) {
		const tint: Tint = random() < 0.5 ? [0.56, 0.52, 0.46] : [0.14, 0.13, 0.15];
		for (const end of [-1, 1]) pot(end * 1.32, 0.72, tint);
		return;
	}
	if (kind === Shop.cafe) {
		const tint = pick(glazes, random());
		for (const end of [-1, 1]) {
			const middle = end * (width / 2 - 1.35);
			const s = along(middle);
			if (random() < 0.8 && draft.claim(s, out(0.9), 2, 0.72)) {
				draft.prop("table", s, out(0.9), 0, {
					tint: [0.5, 0.4, 0.31],
					turn: random() * 6,
				});
				for (const seat of [-1, 1])
					draft.prop("stool", along(middle + seat * 0.76), out(0.9), 0, {
						tint: [0.36, 0.42, 0.38],
						turn: random() * 6,
					});
			}
			pot(end * (width / 2 - 0.02), 0.8, tint);
		}
		return;
	}
	const end = random() < 0.5 ? -1 : 1;
	if (kind === Shop.convenience) {
		for (const from of [0.45, 1.27]) {
			const s = along(end * (width / 2 - from));
			if (draft.claim(s, out(0.72), 0.78, 0.66))
				draft.prop("bin", s, out(0.42), 0, {
					tint: from < 1 ? inks.dark : [0.32, 0.38, 0.4],
				});
		}
		return;
	}
	for (const [metres, high] of [
		[end * (width / 2 - 0.5), 3],
		[end * (width / 2 - 1.3), 2],
		[-end * (width / 2 - 0.5), 2],
	] as const) {
		const s = along(metres);
		if (draft.claim(s, out(0.68), 0.74, 0.66))
			crates(front, s, high, pick(cases, random()));
	}
}
const cases: Tint[] = [
	[0.62, 0.58, 0.42],
	[0.38, 0.52, 0.46],
	[0.58, 0.42, 0.44],
];

/** A pipe up one of a shop's posts, a cable along it and a small box. */
function wiring(front: Front, at: number, width: number) {
	const { draft, lot, floor, out, random } = front;
	const end = random() < 0.5 ? -1 : 1;
	const post = at + (end * (width / 2 + 0.16)) / lot.stretch;
	draft.round(
		post,
		out(0.3),
		0,
		[0.08, floor + 1.4, 0.08],
		Kind.pipe,
		lineTint(random()),
	);
	const box = post - (end * 0.15) / lot.stretch;
	const high = 1 + random() * 0.8;
	const tint = random() < 0.3 ? inks.rail : inks.cream;
	// (A machine may stand right before it.)
	if (draft.claim(box, out(0.42), 0.3, 0.16))
		draft.prop("meter", box, out(0.34), high, { tint });
}

const glazes: Tint[] = [
	[0.55, 0.56, 0.57],
	[0.27, 0.36, 0.4],
	[0.36, 0.3, 0.4],
	[0.28, 0.29, 0.34],
];

/** Crates set down before a shop, their long sides along it: the top one may hold fruit. */
function crates(
	{ draft, out, random }: Front,
	s: number,
	high: number,
	tint: Tint,
) {
	for (let i = 0; i < high; i++) {
		const name = i === high - 1 && random() < 0.5 ? "produce" : "crate";
		draft.prop(name, s, out(0.64), i * CRATE, {
			tint: i ? scale(tint, 0.8) : tint,
			turn: Math.PI / 2 + (random() - 0.5) * 0.12,
		});
	}
	draft.foot(s, out(0.64), [0.7, 0.62, high * CRATE], tint);
}

/** What is set out before a shop: in a neon street lit boards; in a market low crates, a pot or a bin; elsewhere two crates. */
function wares(front: Front, at: number, width: number) {
	const { draft, lot, market, neon, out, random } = front;
	if (neon) {
		for (const end of [-1, 1])
			if (random() < 0.45)
				standing(front, at + (end * width * 0.44) / lot.stretch);
		return;
	}
	if (!market) {
		for (let i = 0; i < 2; i++)
			if (random() < 0.55) {
				// One to either side of the middle.
				const off = (i ? 1 : -1) * random() * width * 0.4;
				const s = at + off / lot.stretch;
				const high = random() < 0.55 ? 2 : 1;
				const tint = random() < 0.2 ? inks.rail : inks.concrete;
				if (!draft.claim(s, out(0.64), 0.74, 0.66)) continue;
				crates(front, s, high, tint);
			}
		return;
	}
	const roll = random();
	const here =
		at + ((random() < 0.5 ? -1 : 1) * (width / 2 - 0.55)) / lot.stretch;
	// (A bin stands from its back on, the others about their middles.)
	if (!draft.claim(here, out(0.82), 0.92, 0.94)) return;
	if (roll < 0.2) {
		const tint = scale(inks.rust, 0.9 + random() * 0.4);
		crates(front, here, random() < 0.6 ? 2 : 1, tint);
	} else if (roll < 0.42) {
		draft.foot(here, out(0.62), [0.45, 0.45, 0.8], inks.leaf);
		draft.prop("potted", here, out(0.62), 0, {
			tint: pick(glazes, random()),
			turn: random() * 6,
		});
	} else if (roll < 0.52)
		draft.prop("bin", here, out(0.66), 0, { tint: inks.dark, loose: true });
}
