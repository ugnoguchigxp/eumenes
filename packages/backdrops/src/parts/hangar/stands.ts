/** What stands in a hall's bays: the machines, what holds them, what was taken off them, and the bridges to their hatches. */
import { BLOCK, type Side } from "../megacity/kinds";
import { randomOf } from "../megacity/writer";
import type { Bay, Hall } from "./bays";
import { between, railing, sides } from "./built";
import {
	ASIDE,
	BAY,
	DECK_HALF,
	DEEP,
	HIGH,
	Kind,
	OUTER,
	Stands,
	inks,
	long,
	type Hangar,
} from "./kinds";
import { LIP, piecesOf, plateOf } from "./machines";

/** The steps up to a hatch, from the gantry's edge: where they begin, how high they go, how many they are. (As steep as on a ship: right behind them the hatch hangs open.) */
const STEPS = { from: 2.6, rise: 1.66, count: 8 } as const;
/** Before a closed hatch they are less steep, and a landing goes on to it. */
const GENTLE = 3.96;
/** Metres off the middle of the way at which a machine's closed hatch begins. */
const HATCH = 4.86;
/** Of what hangs beside a machine: metres off the way, and how high its middle is. */
const HUNG = { aside: 4.5, high: 0.7 } as const;
/** How long the hook is that it hangs from, how far to either side the ends of its bar are and how high over the armour; and where its chain ends below the ceiling. */
const HOOK = { long: 3.02, half: 0.5, over: 0.45 } as const;
const CHAINED = HIGH - 2.4;
/** The feet of a machine: metres to either side of its middle, to their edges, to the heel. */
const FEET = { aside: 3.36, inner: 2.39, outer: 4.33, heel: -1.55 } as const;

/** The bridge from the gantry to a machine's hatch, right before it: steps, and as they end the hatch hangs open, or a landing goes on to it. */
function bridge(d: Hangar, s: number, side: Side, open: boolean) {
	const { from, rise, count } = STEPS;
	const end = open ? ASIDE - LIP.z - 0.02 : HATCH;
	const to = open ? end - 0.04 : GENTLE;
	const at = (u: number) => side * u;
	const run = to - from;
	const yaw = (side * Math.PI) / 2;
	// Below it a plate and two brackets, down to the gantry's side.
	d.box(
		s,
		at((DECK_HALF + to) / 2),
		-0.09,
		[2, 0.09, to - DECK_HALF],
		Kind.plate,
		inks.plate,
	);
	for (const k of [-0.92, 0.92]) {
		d.box(
			s + k,
			at((DECK_HALF + to) / 2),
			-0.42,
			[0.12, 0.34, to - DECK_HALF],
			Kind.beam,
			inks.steel,
		);
		d.box(
			s + k,
			at(to - 0.06),
			-0.42,
			[0.12, rise + 0.3, 0.12],
			Kind.beam,
			inks.steel,
		);
	}
	for (let i = 0; i < count; i++)
		d.box(
			s,
			at(from + (run * (i + 0.5)) / count),
			(rise * (i + 1)) / count - 0.04,
			[1.7, 0.04, run / count + 0.05],
			Kind.grating,
			inks.steel,
		);
	for (const k of [-0.9, 0.9]) {
		d.box(
			s + k,
			at(from + run / 2),
			rise / 2 - 0.16,
			[run, 0.22, 0.06],
			Kind.beam,
			inks.ochre,
			{ yaw, shear: rise / run },
		);
		for (const [up, thick] of [
			[1.02, 0.07],
			[0.52, 0.045],
		] as const)
			d.box(
				s + k,
				at(from + run / 2),
				rise / 2 + up,
				[run, thick, thick],
				Kind.tube,
				inks.rail,
				{ yaw, shear: rise / run },
			);
		for (const share of [0.02, 0.98])
			d.round(
				s + k,
				at(from + run * share),
				rise * share - 0.05,
				[0.06, 1.12, 0.06],
				Kind.pipe,
				inks.rail,
			);
	}
	// The landing.
	if (end - to < 0.2) {
		d.box(s, at(to), rise - 0.1, [1.86, 0.1, 0.1], Kind.stripe, inks.hazard);
		return;
	}
	d.box(
		s,
		at((to + end) / 2),
		rise - 0.09,
		[1.9, 0.09, end - to],
		Kind.plate,
		inks.plate,
	);
	d.box(s, at(end), rise - 0.3, [1.9, 0.3, 0.07], Kind.stripe, inks.hazard);
	for (const k of [-0.9, 0.9]) {
		d.box(
			s + k,
			at((to + end) / 2),
			rise - 0.36,
			[0.1, 0.28, end - to],
			Kind.beam,
			inks.steel,
		);
		railing(d, ...between(side, to, end), s + k, rise, {
			high: 1.02,
			every: 0.6,
			thick: 0.07,
			across: true,
		});
	}
}

type Place = readonly [s: number, u: number, h: number];
/** A chain drawn tight from one place to another that lies lower and not right below it. */
function sling(d: Hangar, [s0, u0, h0]: Place, [s1, u1, h1]: Place) {
	const run = Math.hypot(s1 - s0, u1 - u0);
	const shear = (h1 - h0) / run;
	const thick = 0.045 * Math.hypot(1, shear);
	d.box(
		(s0 + s1) / 2,
		(u0 + u1) / 2,
		(h0 + h1 - thick) / 2,
		[run, thick, 0.045],
		Kind.tube,
		inks.dark,
		{ yaw: Math.atan2(u1 - u0, s1 - s0), shear },
	);
}

/** What stands in the hall's bays that lie in this block, on its floor. With `bridged` a gantry goes between them. */
export function stands(
	d: Hangar,
	from: number,
	s0: number,
	s1: number,
	{ bays, gates }: Hall,
	bridged: boolean,
) {
	for (const bay of bays) {
		const s = from + bay.at;
		if (s >= s0 && s < s1) stand(d, s, bay, bridged);
	}
	// The floor, a plate to each pair of bays.
	for (let s = s0 + BAY / 2; s < s1; s += BAY) {
		const flag = sides.reduce((sum, side) => {
			const machine = bays.some(
				(bay) => bay.side === side && from + bay.at === s && bay.machine,
			);
			const gate = gates.some(
				(one) => one.side === side && Math.abs(from + one.at - s) < BLOCK / 2,
			);
			return (
				sum +
				(machine ? (side < 0 ? Stands.left : Stands.right) : 0) +
				(gate ? (side < 0 ? Stands.gateLeft : Stands.gateRight) : 0)
			);
		}, 0);
		d.box(s, 0, -DEEP - 0.4, [BAY, 0.4, 2 * OUTER], Kind.slab, inks.floor, {
			flag,
		});
	}
}

function stand(
	d: Hangar,
	s: number,
	{ side, at, machine, tone }: Bay,
	bridged: boolean,
) {
	const random = randomOf(d.road.seed, s, side, 53);
	/** A place in the machine: aside from its middle (its own left is +), and to its front. */
	const on = (x: number, z: number) =>
		[s - side * x, side * (ASIDE - z)] as const;
	for (const way of sides) {
		// Four clamps to a foot. They are there without a machine too.
		for (const z of [-0.75, 1.25])
			for (const [x, turn] of [
				[FEET.inner - 0.32, 1],
				[FEET.outer + 0.32, -1],
			] as const)
				d.prop("clamp", ...on(way * x, z), -DEEP, {
					turn: (way * turn * Math.PI) / 2,
					tint: inks.own,
				});
		if (machine)
			d.prop("hoses", ...on(way * FEET.aside, FEET.heel), -DEEP, {
				tint: inks.own,
			});
	}
	if (!machine) return;
	for (const piece of piecesOf(machine))
		d.prop(piece, s, side * ASIDE, -DEEP, { tint: tone });
	if (bridged) bridge(d, s, side, machine.open);
	else if (machine.open) {
		// Beside an open hatch a line hangs down with a stirrup on it: so one gets up there from the floor.
		const [at, u] = on(0.86, 2.36);
		const low = -DEEP + 0.7;
		for (const k of [-0.17, 0.17])
			d.round(
				at + k,
				u,
				low,
				[0.03, LIP.y - DEEP + 0.5 - low, 0.03],
				Kind.pipe,
				inks.dark,
			);
		d.box(at, u, low - 0.05, [0.4, 0.05, 0.12], Kind.plate, inks.ochre);
	}
	// Between it and the next there is room for what was taken off it, and for tools.
	const beside = s + BAY / 2;
	if (at + BAY / 2 >= long.gantry) return;
	const off = [...machine.off].flatMap((slot) => plateOf(slot) ?? []);
	const whole = off.length > 6;
	/** Puts armour up with its middle there, its foot `h` high, on a hook by four chains. */
	const hang = (
		{ piece, x, z, low, high, eyes }: (typeof off)[number],
		aside: number,
		h: number,
	) => {
		d.prop(piece, beside + side * x, side * (aside + z), h - low, {
			tint: tone,
		});
		const bar = h + high - low + HOOK.over;
		for (const [x, up, front] of eyes)
			sling(
				d,
				[beside - side * Math.sign(x) * HOOK.half, side * aside, bar],
				[beside - side * x, side * (aside - front), h + up],
			);
		const top = bar + HOOK.long;
		d.prop("hook", beside, side * aside, top, { tint: inks.own });
		d.round(
			beside,
			side * aside,
			top - 0.05,
			[0.07, CHAINED - top + 0.05, 0.07],
			Kind.pipe,
			inks.dark,
		);
		// Its hoist, on a rail that goes from one of the ceiling's girders to the next.
		d.box(
			beside,
			side * aside,
			CHAINED,
			[0.7, 0.34, 0.42],
			Kind.crate,
			inks.ochre,
		);
		d.box(
			beside,
			side * aside,
			HIGH - 2.07,
			[8.6, 0.22, 0.2],
			Kind.beam,
			inks.steel,
		);
	};
	const above = off.find(({ low }) => low > 10);
	const below = whole ? undefined : off.find(({ low }) => low < 10);
	if (above && !whole)
		hang(above, HUNG.aside, HUNG.high - (above.high - above.low) / 2);
	if (below) {
		// (Between the clamps of the one machine and of the next.)
		d.prop("trestle", beside, side * (ASIDE - 0.25), -DEEP, {
			size: [1, 1, 0.9],
			tint: inks.own,
		});
		hang(below, ASIDE - 0.25, -DEEP + 0.8);
	}
	const roll = random();
	if (below || roll < 0.3) {
		d.prop("trolley", beside, side * 5.72, -DEEP, {
			turn: (random() - 0.5) * 0.24,
			tint: inks.own,
		});
		return;
	}
	if (roll < 0.6) {
		// (Its narrow side to the way: along it there is no room between the clamps of the one and of the next.)
		d.prop("scaffold", beside + (random() - 0.5) * 0.2, side * ASIDE, -DEEP, {
			turn: ((random() < 0.5 ? 1 : -1) * Math.PI) / 2,
			tint: inks.own,
		});
		d.prop("toolbox", beside + 0.3, side * 5.32, -DEEP, {
			turn: (random() - 0.5) * 0.1,
			tint: inks.own,
		});
		return;
	}
	d.prop("workbench", beside, side * 6.6, -DEEP, {
		turn: (random() - 0.5) * 0.16,
		tint: inks.own,
	});
	d.prop("toolbox", beside + 0.45, side * 5.6, -DEEP, {
		turn: random() * 3,
		tint: inks.own,
	});
}
