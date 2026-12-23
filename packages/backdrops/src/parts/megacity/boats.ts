/** Barges on the canal: tied up at the wharf over there, and one that goes to and fro along each quay. */
import {
	BLOCK,
	Kind,
	inks,
	sections,
	type Block,
	type Road,
	type Side,
	type Stretch,
	type Tint,
} from "./kinds";
import { pick } from "./market";
import { createDraft, randomOf, scale, type Draft } from "./writer";

/** Half a barge's length, and half its width. */
export const BARGE = [8.4, 2.1] as const;
/** From the road's middle to where one goes along: this side of the elevated road's pillars. */
const LANE = 9.6;
/** Metres it keeps from either end of its quay, or of the bridge that it goes beside. */
const SPARE = BARGE[0] + 3;
/** Metres a second, and the seconds it lies still at either end. */
const SPEED = 1.3;
const REST = 16;
/** No quay is longer. */
const LONGEST = 700;
/** Its deck, from the road; the water is at -1.7. */
const DECK = -0.62;
/** By this number the lamps of a room built out are on (./wall-glsl.ts). */
const LIT = 7;
const loads: Tint[] = [
	[0.38, 0.16, 0.13],
	[0.42, 0.29, 0.13],
	[0.17, 0.25, 0.33],
	[0.19, 0.27, 0.22],
];

/** A barge with its middle at `s`, `u`, `lift` higher than it lies at rest. No one is aboard. */
export function barge(
	draft: Draft,
	s: number,
	u: number,
	seed: number,
	lift = 0,
) {
	const random = randomOf(seed, 63);
	let parts = 0;
	const part = (
		along: number,
		across: number,
		h: number,
		size: readonly [number, number, number],
		tint: Tint,
		kind: number = Kind.metal,
	) =>
		draft.box(s + along, u + across, h + lift, size, kind, tint, {
			from: s,
			// (By its place its stains would change as it goes.)
			seed: kind === Kind.pod ? LIT : (seed + ++parts * 17) % 997,
		});
	const [half, beam] = BARGE;
	const hull = scale(pick(loads, random()), 0.36);
	part(0, 0, DECK - 1.5, [half * 2 - 2.4, 1.5, beam * 2], hull);
	for (const end of [-1, 1]) {
		part(end * (half - 0.7), 0, DECK - 1.2, [1.4, 1.2, beam * 1.5], hull);
		part(end * (half - 1.6), 0, DECK, [0.3, 0.5, beam * 1.3], inks.rail);
	}
	for (const side of [-1, 1]) {
		part(0, side * beam, DECK - 0.12, [half * 2 - 2.4, 0.3, 0.16], inks.rail);
		for (const along of [-4.6, 0, 4.6])
			part(
				along,
				side * (beam + 0.07),
				DECK - 0.34,
				[2.6, 0.08, 0.06],
				inks.warm,
				Kind.lamp,
			);
	}
	// Its cargo, low enough to see the other bank over it: a container, or two short ones.
	const tint = pick(loads, random());
	if (random() < 0.5) part(3.3, 0, DECK + 0.1, [6.1, 2.2, 2.4], tint);
	else {
		part(1.7, 0, DECK + 0.1, [2.9, 1.9, 2.4], tint);
		part(4.9, 0, DECK + 0.1, [2.9, 1.5, 2.4], pick(loads, random()));
	}
	// Its cabin, a band of lit windows round it, under a roof with a mast and a lamp.
	part(-4.4, 0, DECK, [3.2, 2.2, 2.7], inks.cream, Kind.pod);
	part(-4.4, 0, DECK + 2.2, [3.6, 0.16, 3.1], inks.dark);
	part(-5.4, 0, DECK + 2.36, [0.09, 1.3, 0.09], inks.dark);
	part(-5.4, 0, DECK + 3.6, [0.16, 0.16, 0.16], inks.cold, Kind.lamp);
}

const canal = (seg: Stretch) => sections[seg.district].beyond === "canal";
type Quay = { from: number; to: number; open: Side; seed: number };

/** Where the barge of a quay is at that time, in metres from the quay's first place for it. */
function goneAt(long: number, clock: number) {
	// It gathers way and loses it again over its first and last metres.
	const ease = 1.6;
	const run = (long / SPEED) * ease;
	const round = 2 * (run + REST);
	const t = ((clock % round) + round) % round;
	const there = Math.min(1, t / run);
	const back = Math.min(1, Math.max(0, (t - run - REST) / run));
	const at = there - back;
	return long * at * at * (3 - 2 * at);
}

/** The barge under way on the quay next to the eye. */
export function createBoats(road: Road) {
	let quay: Quay | undefined;
	/** The quay `here` or the next one within `far` metres, whole: how far one goes on it is settled at once. */
	function find(here: number, far: number) {
		if (quay && here < quay.to + 40) return quay;
		quay = undefined;
		const first = road
			.stretches(Math.max(0, here - 30), here + far)
			.find((seg) => canal(seg) && seg.to > here);
		if (!first) return;
		// The water beside a bridge and along the quay that it leads to is one.
		const run = [first];
		for (const seg of road.stretches(first.to + 0.01, first.from + LONGEST)) {
			const before = run.at(-1)!;
			if (!canal(seg) || (seg.begins && seg.district === before.district))
				break;
			run.push(seg);
		}
		const { from } = first;
		const { to } = run.at(-1)!;
		const { open } = run.find(({ district }) => district === "quay") ?? first;
		quay = { from, to, open, seed: road.seed + Math.round(from) };
		return quay;
	}
	return {
		/** Its boxes at that time, and where it is; nothing when no quay is near. */
		at(
			here: number,
			far: number,
			clock: number,
		): { block: Block; s: number; u: number } | undefined {
			const found = find(here, far);
			if (!found) return;
			const long = found.to - found.from - 2 * SPARE;
			if (long < 0) return;
			const start = randomOf(found.seed, 64)() * 200;
			const s = found.from + SPARE + goneAt(long, clock + start);
			// (Behind the eye the road is forgotten.)
			if (s < here - 25) return;
			const u = found.open * LANE;
			const draft = createDraft(road, Math.floor(s / BLOCK), false);
			barge(draft, s, u, found.seed, 0.05 * Math.sin(clock * 0.7));
			return { block: draft.block, s, u };
		},
	};
}
