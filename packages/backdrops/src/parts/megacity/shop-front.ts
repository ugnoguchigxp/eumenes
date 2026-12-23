/** A shop: its open front, the board over it, its posts, the wires on them and what it sets out. */
import { Kind, Shop, Sign, inks, type ShopKind } from "./kinds";
import type { Front } from "./ground";
import { lineTint } from "./market";
import { nextKind, shopTints, type Bay } from "./shops";
import { scale, toneOf } from "./writer";

export function shop(
	front: Front,
	bay: Bay,
	at: number,
	span: number,
	seen: ShopKind[],
) {
	const { draft, side, lot, bend, floor, near, market, out, random } = front;
	const kind = nextKind(draft.road.seed, lot, side, bay.col, seen);
	const lit = shopTints[kind];
	const board = toneOf(random(), random());
	const width = Math.min(9, span - 0.5);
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
		{ sign: Sign.head, flag: board.flag, bend },
	);
	for (const end of [-1, 1]) {
		const post = at + (end * width) / 2 / lot.stretch;
		const size = market ? ([0.2, floor, 0.45] as const) : undefined;
		draft.box(
			post,
			out(0.12),
			0,
			size ?? [0.4, floor, 0.6],
			Kind.metal,
			inks.concrete,
		);
	}
	if (market && near) wiring(front, at, width);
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
	draft.glow(side, at - reach, at + reach, 0.3, floor - 0.1, lit, 0.75);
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
}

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
	draft.box(
		post - (end * 0.14) / lot.stretch,
		out(0.4),
		1 + random() * 0.9,
		[0.24, 0.32, 0.14],
		Kind.metal,
		random() < 0.3 ? inks.rail : inks.cream,
	);
}

/** What is set out before a shop: in a market low crates, a pot or a bin; elsewhere two crates. */
function wares(front: Front, at: number, width: number) {
	const { draft, lot, market, out, random } = front;
	if (!market) {
		for (let i = 0; i < 2; i++)
			if (random() < 0.55) {
				const s = at + ((random() - 0.5) * width * 0.8) / lot.stretch;
				const size = [0.5 + random() * 0.5, 0.55 + random() * 0.6] as const;
				const tint = random() < 0.2 ? inks.rail : inks.dark;
				draft.box(s, out(0.6), 0, [...size, 0.5], Kind.crate, tint);
				draft.foot(s, out(0.6), [size[0], 0.5, size[1]], tint);
			}
		return;
	}
	const roll = random();
	const here =
		at + ((random() < 0.5 ? -1 : 1) * (width / 2 - 0.55)) / lot.stretch;
	if (roll < 0.2) {
		const tint = scale(inks.rust, 0.9 + random() * 0.4);
		const two = random() < 0.6;
		draft.box(here, out(0.62), 0, [0.66, 0.34, 0.46], Kind.crate, tint);
		if (two)
			draft.box(here, out(0.6), 0.34, [0.46, 0.28, 0.4], Kind.crate, tint);
		draft.foot(here, out(0.62), [0.66, 0.46, two ? 0.62 : 0.34], tint);
	} else if (roll < 0.42) {
		draft.foot(here, out(0.62), [0.45, 0.45, 0.8], inks.leaf);
		draft.round(here, out(0.62), 0, [0.4, 0.42, 0.4], Kind.metal, inks.cream);
		for (const [off, up] of [
			[-0.09, 0.38],
			[0.1, 0.24],
		] as const)
			draft.round(
				here + off / lot.stretch,
				out(0.62),
				0.4,
				[0.3, up + random() * 0.2, 0.3],
				Kind.leaf,
				inks.leaf,
			);
	} else if (roll < 0.52)
		draft.prop("bin", here, out(0.66), 0, { tint: inks.dark, loose: true });
}
