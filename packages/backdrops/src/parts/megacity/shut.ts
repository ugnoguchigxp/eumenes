/** What a shut bay of a ground floor is where it is not a shutter: steps or a ramp up to a door, or a store's wide door. */
import type { Front } from "./ground";
import { Kind, Sign, inks, type Tint } from "./kinds";
import { scale } from "./writer";

/** Metres from the wall that steps and ramps take. */
const WIDE = 1.15;
const LANDING = 1.1;

/**
 * Up along the wall to a door over the street, by steps or by a gentle ramp, with yellow rails.
 * False when something stands in the way: nothing is built then.
 */
export function ascent(front: Front, at: number) {
	const { draft, side, lot, bend, out, random } = front;
	const steps = random() < 0.65 ? 12 : 0;
	const rise = steps ? steps * 0.19 : 0.5;
	const run = steps ? steps * 0.28 : 3.5;
	const up = random() < 0.5 ? 1 : -1;
	const u = out(WIDE / 2);
	const long = run + LANDING;
	if (!draft.claim(at, out(WIDE / 2 + 0.05), long, WIDE + 0.1)) return false;
	/** The place `x` metres up the way from its foot. */
	const on = (x: number) => at + (up * (x - long / 2)) / lot.stretch;
	const stone = scale(inks.concrete, 0.9);
	for (let i = 0; i < steps; i++)
		draft.box(
			on((i + 0.5) * 0.28),
			u,
			-0.3,
			[0.285, 0.3 + (i + 1) * 0.19, WIDE],
			Kind.metal,
			stone,
		);
	const shear = (up * rise) / run;
	if (!steps)
		draft.box(on(run / 2), u, rise / 2 - 1, [run, 1, WIDE], Kind.metal, stone, {
			shear,
			bend,
		});
	draft.box(
		on(run + LANDING / 2),
		u,
		-0.3,
		[LANDING, rise + 0.3, WIDE],
		Kind.metal,
		stone,
	);
	const rail = out(WIDE - 0.05);
	const bar = { shear, bend };
	const thin = [run, 0.06, 0.06] as const;
	for (const h of [0.5, 0.95])
		draft.box(
			on(run / 2),
			rail,
			rise / 2 + h,
			thin,
			Kind.metal,
			inks.rail,
			bar,
		);
	for (const x of [0.05, run / 2, run, long - 0.05])
		draft.round(
			on(x),
			rail,
			Math.min(x / run, 1) * rise,
			[0.08, 1, 0.08],
			Kind.metal,
			inks.rail,
		);
	draft.box(
		on(run + LANDING / 2),
		rail,
		rise + 0.95,
		[LANDING, 0.06, 0.06],
		Kind.metal,
		inks.rail,
	);
	const door = on(run + LANDING / 2);
	draft.prop("door", door, out(0.01), rise, {
		size: [0.95, 0.96, 1],
		tint: [0.3, 0.34, 0.39],
	});
	draft.prop("sconce", door, out(0.02), rise + 2.14, { tint: inks.warm });
	draft.glow(side, door - 0.6, door + 0.6, rise, rise + 2.3, inks.warm, 0.6);
	// Small lights low on the wall, to see the way by.
	for (const x of [0.2, 0.5, 0.8])
		draft.box(
			on(run * x),
			out(0.03),
			rise * x + 0.45,
			[0.26, 0.1, 0.05],
			Kind.lamp,
			inks.warm,
		);
	draft.foot(at, u, [long, WIDE, rise + 1], stone);
	return true;
}

const doors: Tint[] = [
	inks.dark,
	[0.3, 0.24, 0.22],
	[0.24, 0.29, 0.31],
	[0.38, 0.31, 0.19],
];
/** The wide door of a store by the water, its number, striped posts, a lamp over it and what waits before it. */
export function depot(front: Front, at: number, span: number) {
	const { draft, side, lot, bend, floor, out, random } = front;
	const tint = doors[Math.floor(random() * doors.length)]!;
	const width = span - 0.7;
	const high = floor + 1.1;
	draft.box(at, out(0.04), 0, [width, high, 0.16], Kind.crate, tint, { bend });
	draft.box(
		at,
		out(0.22),
		high,
		[width + 0.5, 0.4, 0.5],
		Kind.metal,
		inks.concrete,
		{ bend },
	);
	for (const end of [-1, 1])
		draft.box(
			at + (end * (width / 2 + 0.09)) / lot.stretch,
			out(0.16),
			0,
			[0.18, high * 0.45, 0.32],
			Kind.parapet,
			inks.concrete,
		);
	const mark = Math.min(2.6, width * 0.6);
	draft.box(
		at,
		out(0.15),
		high * 0.42,
		[mark, mark * 0.55, 0.06],
		Kind.sign,
		tint,
		{ sign: Sign.mark, bend },
	);
	draft.box(
		at,
		out(0.5),
		high - 0.1,
		[width * 0.55, 0.1, 0.16],
		Kind.lamp,
		inks.warm,
		{ bend },
	);
	const reach = width / 2 / lot.stretch;
	draft.glow(side, at - reach, at + reach, 0.2, high, inks.warm, 0.42);
	for (const end of [-1, 1]) {
		const s = at + (end * width * (0.2 + random() * 0.2)) / lot.stretch;
		const tall = 0.7 + random() * 0.8;
		if (random() < 0.45 || !draft.claim(s, out(0.72), 1.05, 0.85)) continue;
		draft.prop("cargo", s, out(0.72), 0, {
			size: [1, 0.86 + (tall - 0.7) * 0.4, 1],
			turn: tall < 1.1 ? Math.PI : 0,
		});
		draft.foot(
			s,
			out(0.72),
			[1.05, 0.85, 1.15 * (0.86 + (tall - 0.7) * 0.4)],
			inks.rust,
		);
	}
}
