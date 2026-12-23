/** What stands in the streets and hangs over them: lamps, gauges, bridges, clock gates, the mail's tube and lines of bulbs. */
import { across, LAMPS, sectionOf, type Side } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import {
	Kind,
	inks,
	lampAt,
	type Town,
	type TownRoad,
	type TownStretch,
} from "./kinds";
import { stand } from "./wares";

/** The multiples of `step` from `from` to before `to`, moved on by `off`. */
function* every(step: number, from: number, to: number, off = 0) {
	for (let s = Math.ceil((from - off) / step) * step + off; s < to; s += step)
		yield s;
}
/** Metres between two things that span the street; they stand clear of the lamps by the rest. */
const SPANS = 36;
const SPAN_OFF = 9;
/** Metres from the closed side's houses to the mail's tube. */
const MAIL = 0.62;
/** Half as long as a gate is, and a little: a street must be straight there. */
const GATE = 4;

const wallsAt = (road: TownRoad, s: number) => {
	const here = road.at(s);
	const section = sectionOf(road, here);
	return {
		here,
		section,
		left: -across(section, here.open, -1),
		right: across(section, here.open, 1),
	};
};

/** The street lamps, where the ground is lit by them, and now and then a steam gauge on the other side. */
export function lamps(draft: Town, from: number, to: number) {
	const { road } = draft;
	for (const s of every(LAMPS, from, to)) {
		const { open, district } = road.at(s);
		const lamp = open * lampAt[district];
		draft.round(s, lamp, 3.9, [0.52, 0.95, 0.52], Kind.lantern, inks.amber);
		// By the water the post stands at the edge, and holds its lantern out over the way.
		const u = district === "quai" ? open * 2.5 : lamp;
		if (u !== lamp) {
			draft.box(
				s,
				(u + lamp) / 2,
				4.86,
				[0.06, 0.07, Math.abs(u - lamp) + 0.1],
				Kind.iron,
				inks.copper,
			);
			draft.round(s, u, 3.8, [0.1, 1.3, 0.1], Kind.brass, inks.copper);
		}
		draft.claim(s, u, 0.6, 0.6);
		draft.round(s, u, 0, [0.42, 3.9, 0.42], Kind.post, inks.copper);
		draft.box(s, u, 3.55, [0.9, 0.05, 0.05], Kind.iron, inks.copper);
		draft.foot(s, u, [0.42, 0.42, 4.8], inks.iron);
	}
	for (const s of every(54, from, to, 27)) {
		const { open } = road.at(s);
		const u = -open * 3.5;
		draft.claim(s, u, 1, 1.2);
		draft.round(s, u, 0, [0.5, 2.5, 0.5], Kind.post, inks.brass);
		draft.round(s, u, 2.4, [0.6, 1.5, 0.6], Kind.brass, inks.copper);
		draft.box(s, u, 2.6, [0.72, 1.05, 1.05], Kind.clock, inks.brass);
		draft.round(s, u, 3.88, [0.72, 0.45, 0.72], Kind.dome, inks.verdigris);
		draft.foot(s, u, [0.5, 0.5, 4.2], inks.iron);
		draft.vent(s, u, 4.2, 1.8);
	}
}

/** Benches with their backs to the houses, water for the horses that are gone, and the post, whose box empties into the tube. */
export function wares(draft: Town, from: number, to: number) {
	const { road } = draft;
	for (const s of every(18, from, to, 5)) {
		const random = randomOf(road.seed, s, 517);
		const { here, section } = wallsAt(road, s);
		if (here.bend) continue;
		const side = random() < 0.5 ? 1 : -1;
		const u = side * (across(section, here.open, side) - 0.55);
		if (section.beyond !== "square" || side !== here.open) {
			if (section.beyond === "canal" && side === here.open) continue;
			if (random() < 0.55) stand(draft, "bench", s, u);
		} else stand(draft, "bench", s, side * 4.6, { turn: Math.PI });
	}
	for (const s of every(72, from, to, 31)) {
		const { here, section } = wallsAt(road, s);
		if (here.bend) continue;
		const on = section.beyond === "canal" ? -1 : 1;
		const edge = on < 0 ? section.closed : Math.min(section.right, 5.8);
		const square = section.beyond === "square";
		// (On the square beyond its lamps, clear of the rails.)
		const u = here.open * on * (square ? 4.7 : edge - 1.1);
		stand(draft, square ? "pump" : "hydrant", s, u);
	}
	for (const s of every(72, from, to, 58)) {
		const { here, section } = wallsAt(road, s);
		if (here.bend) continue;
		const side = -here.open as Side;
		const wall = across(section, here.open, side);
		if (!stand(draft, "postbox", s, side * (wall - 0.5))) continue;
		const pipe = side * (wall - MAIL);
		draft.round(s, pipe, 1.45, [0.14, 6.1, 0.14], Kind.brass, inks.brass);
		draft.round(s, pipe, 7.3, [0.24, 0.24, 0.24], Kind.brass, inks.copper);
	}
}

/** Sets aside what the two piers of an arch take, `deep` metres along the road and `thick` out from the walls. */
export function piers(
	draft: Town,
	s: number,
	[left, right]: readonly [number, number],
	deep: number,
	thick: number,
) {
	draft.hold(s, left + thick / 2, deep, thick);
	draft.hold(s, right - thick / 2, deep, thick);
}
/** An iron footbridge from house to house. */
function bridge(draft: Town, s: number, mid: number, span: number) {
	draft.box(s, mid, 8.3, [2.4, 0.22, span], Kind.iron, inks.copper);
	for (const off of [-1.2, 1.2]) {
		draft.box(s + off, mid, 8.52, [0.04, 1.05, span], Kind.railing, inks.iron);
		draft.box(s + off, mid, 5.3, [0.16, 3, span], Kind.truss, inks.copper);
	}
	for (const k of [-0.25, 0.25]) {
		draft.box(s, mid + k * span, 7.6, [0.03, 0.72, 0.03], Kind.iron, inks.iron);
		draft.round(
			s,
			mid + k * span,
			6.85,
			[0.4, 0.8, 0.4],
			Kind.lantern,
			inks.amber,
		);
	}
	draft.cover(s - 1.2, s + 1.2, 0.8);
}
/** An arch over the street with a round clock tower on it. */
function gate(draft: Town, s: number, mid: number, span: number) {
	const stone = inks.stones[1];
	piers(draft, s, [mid - span / 2, mid + span / 2], 2.6, 1.5);
	draft.box(s, mid, 0, [2.6, 12.6, span], Kind.gate, stone);
	draft.box(s, mid, 12.6, [3.2, 0.4, span], Kind.stone, scale(stone, 1.2));
	for (const off of [-1.5, 1.5])
		draft.box(s + off, mid, 13, [0.04, 1, span], Kind.railing, inks.iron);
	draft.round(s, mid, 13, [4.4, 4.2, 4.4], Kind.turret, scale(stone, 1.1));
	draft.round(s, mid, 17.2, [5, 3.1, 5], Kind.dome, inks.verdigris);
	draft.round(s, mid, 20.2, [0.9, 2.6, 0.9], Kind.spire, inks.brass);
	draft.box(s, mid, 10, [2.94, 2.2, 2.2], Kind.clock, inks.brass);
	draft.box(s, mid, 8.4, [0.03, 1.1, 0.03], Kind.iron, inks.iron);
	draft.round(s, mid, 7.35, [0.62, 1.1, 0.62], Kind.lantern, inks.amber);
	draft.cover(s - 1.3, s + 1.3, 1);
}
/** Where the way comes into a closed street from another one: a low gate, unless something spans it there anyhow. */
export function threshold(draft: Town, seg: TownStretch) {
	const { road } = draft;
	const s = seg.from + 2;
	const { section, left, right } = wallsAt(road, s);
	const spanned = Math.abs(((s - SPAN_OFF + SPANS / 2) % SPANS) - SPANS / 2);
	if (!seg.begins || seg.from <= 0 || section.beyond !== "wall") return;
	if (seg.bend || spanned < 12) return;
	const [mid, span] = [(left + right) / 2, right - left];
	const stone = inks.stones[3];
	piers(draft, s, [left, right], 1.8, 1.5);
	draft.box(s, mid, 0, [1.8, 9.4, span], Kind.gate, stone);
	draft.box(s, mid, 9.4, [2.3, 0.35, span], Kind.stone, scale(stone, 1.2));
	for (const off of [-1, 1])
		draft.box(s + off, mid, 9.75, [0.04, 1, span], Kind.railing, inks.iron);
	draft.box(s, mid, 7.9, [0.03, 1.1, 0.03], Kind.iron, inks.iron);
	draft.round(s, mid, 6.85, [0.62, 1.1, 0.62], Kind.lantern, inks.amber);
	draft.cover(s - 0.9, s + 0.9, 1);
}
/** A bridge and a gate by turns, where the street is straight between two walls; in a lane only bridges, and in `portes` only gates. */
export function spans(draft: Town, from: number, to: number) {
	const { road } = draft;
	for (const s of every(SPANS, from, to, SPAN_OFF)) {
		const { section, left, right } = wallsAt(road, s);
		const straight = road
			.stretches(Math.max(0, s - GATE), s + GATE)
			.every(
				({ bend, district }) =>
					!bend && sectionOf(road, { district }) === section,
			);
		if (section.beyond !== "wall" || !straight) continue;
		const { district } = road.at(s);
		const gated =
			district === "portes" ||
			(district !== "ruelle" && !(Math.round((s - SPAN_OFF) / SPANS) & 1));
		(gated ? gate : bridge)(draft, s, (left + right) / 2, right - left);
	}
}

/** The brass tube the mail is blown through, along the closed side's houses. */
export function mail(draft: Town, seg: TownStretch, from: number, to: number) {
	const { road } = draft;
	const side = -seg.open as Side;
	const u = side * (across(sectionOf(road, seg), seg.open, side) - MAIL);
	const { bend } = seg;
	const count = Math.max(1, Math.round((to - from) / 3));
	const step = (to - from) / count;
	for (let i = 0; i < count; i++) {
		const s = from + (i + 0.5) * step;
		draft.round(
			s,
			u,
			7.5,
			[step * (1 - bend * u) + 0.02, 0.38, 0.38],
			Kind.tube,
			inks.brass,
			{ bend, shear: road.at(s).grade },
		);
		draft.box(
			s,
			u + side * 0.3,
			7.42,
			[0.07, 0.09, 0.62],
			Kind.iron,
			inks.iron,
		);
	}
}

/** Bulbs on lines from house to house, hanging low in the middle. */
export function strings(draft: Town, from: number, to: number) {
	const { road } = draft;
	for (const s of every(12, from, to, 3)) {
		const random = randomOf(road.seed, s, 91);
		const { section, left, right } = wallsAt(road, s);
		if (section.beyond !== "wall" || random() < 0.35) continue;
		const count = 14;
		const top = 7 + random() * 3;
		const sag = 1.3 + random();
		const skew = (random() - 0.5) * 7;
		const at = (i: number) => {
			const t = i / count;
			return {
				s: s + skew * (t - 0.5),
				u: left + (right - left) * t,
				h: top - sag * 4 * t * (1 - t),
			};
		};
		for (let i = 0; i < count; i++) {
			const [a, b] = [at(i), at(i + 1)];
			const long = Math.hypot(b.s - a.s, b.u - a.u);
			draft.box(
				(a.s + b.s) / 2,
				(a.u + b.u) / 2,
				(a.h + b.h) / 2,
				[long, 0.022, 0.022],
				Kind.iron,
				inks.iron,
				{ yaw: Math.atan2(b.u - a.u, b.s - a.s), shear: (b.h - a.h) / long },
			);
			if (i % 2)
				draft.round(
					a.s,
					a.u,
					a.h - 0.16,
					[0.1, 0.15, 0.1],
					Kind.bulb,
					inks.amber,
				);
		}
	}
}
