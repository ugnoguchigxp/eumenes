/**
 * A dark lane between two halves of a house, open to the sky: past the houses' backs, over a way
 * that crosses it and between the houses behind them, to the lit front of a shop in the next street.
 */
import type { Front } from "./ground";
import { Kind, LANE_LAMP, Shop, Sign, inks } from "./kinds";
import { lineTint } from "./market";
import { shopTints } from "./shops";
import { scale } from "./writer";

/** Metres behind the house that the way across takes, and how deep the houses behind that are. */
const ACROSS = 2.8;
const BEHIND = 8;

/** Metres from the house's front to the lane's other end. `deep`: how deep the house is. */
export function laneLong(deep: number) {
	return deep + ACROSS + BEHIND + 2;
}

/** `wide`: metres from wall to wall. The house's halves on either side are its own (./ground.ts). */
export function lane(front: Front, at: number, wide: number) {
	const { draft, side, lot, deep, near, out, random } = front;
	const end = laneLong(deep);
	/** What lies in a lane has its light from there (./wall-glsl.ts). */
	const flag = end;
	// The street's own ground ends a metre behind the line of the houses, which this one may keep off.
	const [first, last] = [lot.u + side * 0.9, out(-end - 0.3)];
	draft.box(
		at,
		(first + last) / 2,
		-0.31,
		[wide + 4, 0.3, Math.abs(last - first)],
		Kind.wall,
		inks.dark,
		{ shear: draft.road.at(at).grade, flag },
	);
	/** The `s` of what is `off` metres from the wall on its left (-1) or right. */
	const by = (end: number, off: number) =>
		at + (end * (wide / 2 - off)) / lot.stretch;
	const wall = scale(inks.concrete, 0.85);
	for (const end of [-1, 1])
		draft.box(
			by(end, -2.5),
			out(-deep - ACROSS - BEHIND / 2),
			-4,
			[5, 20 + random() * 14, BEHIND],
			Kind.wall,
			wall,
			{ flag },
		);
	draft.box(
		at,
		out(-end - 2),
		-4,
		[wide + 9, 22 + random() * 14, 4],
		Kind.wall,
		wall,
		{ flag },
	);
	// The shop at its other end.
	const kind = random() < 0.6 ? Shop.eatery : Shop.lodging;
	const board = front.tone(random(), random() * 0.6);
	draft.shop(
		at,
		out(-end + 0.12),
		0,
		[wide + 1, 2.7, 0.3],
		kind,
		shopTints[kind],
	);
	draft.box(
		at,
		out(-end + 0.3),
		2.75,
		[wide + 1, 1, 0.3],
		Kind.sign,
		board.colour,
		{
			sign: Sign.head,
			flag: board.flag,
		},
	);
	if (!near) return;
	// Half way in, a lamp over a door.
	const lit = random() < 0.5 ? -1 : 1;
	const lamp = -end * LANE_LAMP;
	draft.box(
		by(lit, 0.14),
		out(lamp),
		2.7,
		[0.26, 0.12, 0.5],
		Kind.lamp,
		inks.warm,
	);
	draft.box(
		by(lit, 0.05),
		out(lamp),
		0,
		[0.1, 2.15, 0.95],
		Kind.crate,
		inks.rust,
		{ flag },
	);
	// A lit board some way in, over one's head, to be read from the street.
	if (random() < 0.75) {
		const board = front.tone(random(), random());
		const size = [0.95 + random() * 0.4, 1.5 + random() * 1.3, 0.18] as const;
		const from = -1.6 - random() * 3;
		draft.box(
			by(-lit, 0.05 + size[0] / 2),
			out(from),
			2.9 + random() * 1.2,
			size,
			Kind.sign,
			board.colour,
			{
				sign: Sign.wide,
				flag: board.flag,
			},
		);
	}
	// Pipes up the corners, and some across from wall to wall.
	for (const [from, end] of [
		[-0.6, -1],
		[-0.9, -1],
		[-3.4, 1],
		[-deep + 0.8, -1],
	] as const) {
		const thick = 0.1 + random() * 0.12;
		draft.round(
			by(end, thick),
			out(from),
			0,
			[thick, 14 + random() * 8, thick],
			Kind.pipe,
			lineTint(random()),
			{ flag },
		);
	}
	for (let from = 1.5 + random() * 2; from < deep; from += 2.4 + random() * 3)
		draft.box(
			at,
			out(-from),
			4.6 + random() * 6,
			[wide, 0.1, 0.12],
			Kind.pipe,
			lineTint(random()),
			{ flag },
		);
	// Air conditioners on both walls, and crates along their feet.
	for (let from = 1.8; from < deep - 1; from += 2.2) {
		const end = random() < 0.5 ? -1 : 1;
		if (random() < 0.75)
			draft.box(
				by(end, 0.2),
				out(-from),
				3 + Math.floor(random() * 3) * 1.9,
				[0.4, 0.7, 0.9],
				Kind.metal,
				inks.cream,
				{ flag },
			);
		if (random() < 0.5) {
			const tall = 0.4 + random() * 0.7;
			draft.box(
				by(-end, 0.32),
				out(-from - 0.6),
				0,
				[0.55, tall, 0.8],
				Kind.crate,
				inks.dark,
				{ flag },
			);
		}
	}
}
