import type { Leg } from "./dive";
import { mixSeed, random } from "./noise";

/**
 * Who the boat meets on a dive, and when: on the way down and up, one animal after another
 * passes the window, each a different kind from the last and none twice in a dive, every
 * kind at the depths where it lives. The floor's pass belongs to the sight.
 */

export const encounterKinds = [
	"dolphins",
	"turtle",
	"manta",
	"whaleshark",
	"hammerheads",
	"whale",
	"sunfish",
	"squid",
	"jellies",
	"oarfish",
	"siphonophore",
	"giantsquid",
	"deepfish",
] as const;
export type EncounterKind = (typeof encounterKinds)[number];

export type Encounter = {
	kind: EncounterKind;
	start: number;
	end: number;
	seed: number;
	/** Whale: 0 long-finned, 1 square-headed (the one that hunts in the deep). Deep fish: 0 angler, 1 gulper. */
	variant: number;
	/** Whale: passes over the boat rather than across. Dolphins: circle the boat. */
	over: boolean;
	/** Whale: a calf swims with it. */
	calf: boolean;
};

/** Where each kind lives (from the depth, to the depth) and how long it stays in the window. */
export const roster: Record<
	EncounterKind,
	{ depth: readonly [number, number]; length: readonly [number, number] }
> = {
	dolphins: { depth: [2, 45], length: [24, 30] },
	turtle: { depth: [3, 50], length: [22, 30] },
	manta: { depth: [5, 60], length: [24, 32] },
	whaleshark: { depth: [6, 80], length: [30, 36] },
	hammerheads: { depth: [12, 180], length: [22, 30] },
	whale: { depth: [6, 2200], length: [32, 38] },
	sunfish: { depth: [15, 400], length: [20, 28] },
	squid: { depth: [80, 800], length: [18, 26] },
	jellies: { depth: [60, 1600], length: [24, 32] },
	oarfish: { depth: [200, 1000], length: [22, 30] },
	siphonophore: { depth: [300, 2000], length: [22, 30] },
	giantsquid: { depth: [500, 2400], length: [26, 34] },
	deepfish: { depth: [640, 4000], length: [14, 18] },
};
/** These need open water to both sides: no hills. */
export const large = new Set<EncounterKind>([
	"whale",
	"whaleshark",
	"giantsquid",
	"hammerheads",
	"manta",
	"oarfish",
]);
/** How far beyond its depths an animal met may be at the start or end of its time in view. */
const SLACK = 1.5;
/** The long-finned whale keeps to the open water above the deep. */
export const HUMPBACK_DEEPEST = 520;

const between = (next: () => number, [a, b]: readonly [number, number]) =>
	a + next() * (b - a);

export function meet(
	seed: number,
	legs: readonly Leg[],
	depthAt: (t: number) => number,
	/** Dives since the last whale; the kinds met so far, the latest last. */
	{
		whaleless,
		lately,
	}: { whaleless: number; lately: readonly EncounterKind[] },
	round: { from: number; to: number },
	/** Times kept for something else. */
	kept: readonly { start: number; end: number }[],
	/** Whether there is open water to both sides of the boat then: no hill stands there. */
	open: (t: number) => boolean,
): Encounter[] {
	const next = random(mixSeed(seed, 555));
	const found: Encounter[] = [];
	const floor = legs.find((leg) => leg.stage === "floor")!;
	const below = legs.filter(
		(leg) => leg.stage !== "surface" && leg.stage !== "breach",
	);
	const under = { start: below[0]!.start, end: below.at(-1)!.end };
	// After two dives without one, a whale wherever there is room for it; dolphins on some.
	const wantWhale = next() < 0.45 || whaleless >= 2;
	const wantDolphins = next() < 0.4;
	/**
	 * The animals swim at the boat's own height a little way to its side: near the floor
	 * they would pass through it or the sight, so they come in the open water before and after
	 * it. Fish of the deep are small and keep near the boat, but out of the sight's way.
	 */
	const clear = (kind: EncounterKind, start: number, end: number) =>
		kind === "deepfish"
			? end < round.from - 4 || start > round.to + 4
			: end < floor.start - 6 || start > floor.end + 6;
	// The middle of its time in the window at its own depths; where the boat rises or sinks
	// fast, the ends a little beyond them (it swims at the boat's height, so stays in view).
	const lives = (kind: EncounterKind, start: number, end: number) => {
		const [shallowest, deepest] = roster[kind].depth;
		const middle = depthAt((start + end) / 2);
		if (middle < shallowest || middle > deepest) return false;
		for (let t = start; t < end + 2; t += 2) {
			const depth = depthAt(Math.min(t, end));
			if (depth < shallowest / SLACK || depth > deepest * SLACK) return false;
		}
		return true;
	};
	const free = (start: number, end: number) =>
		![...found, ...kept].some((e) => start < e.end + 4 && end > e.start - 4);
	const roomy = (start: number, length: number) =>
		[0.4, 0.55, 0.7, 0.85].every((share) => open(start + length * share));
	const fits = (kind: EncounterKind, start: number, length: number) =>
		start + length <= under.end - 2 &&
		(!large.has(kind) || roomy(start, length)) &&
		free(start, start + length) &&
		clear(kind, start, start + length) &&
		lives(kind, start, start + length);
	const used = new Set<EncounterKind>();
	const push = (kind: EncounterKind, start: number, length: number) => {
		let deepest = depthAt(start + length);
		for (let t = start; t < start + length; t += 2)
			deepest = Math.max(deepest, depthAt(t));
		found.push({
			kind,
			start,
			end: start + length,
			seed: mixSeed(seed, 600 + found.length),
			variant:
				kind === "whale"
					? deepest > HUMPBACK_DEEPEST
						? 1
						: 0
					: Math.floor(next() * 2),
			over: next() < 0.5,
			calf: next() < 0.4,
		});
		used.add(kind);
	};
	const optional = encounterKinds.filter(
		(kind) => kind !== "whale" && kind !== "dolphins",
	);
	// A whale wanted takes its room before the others, out in the open water below the
	// shallows where it can, so that the dolphins, turtles and rays keep the bright water.
	if (wantWhale) {
		const length = between(next, roster.whale.length);
		const rooms: number[] = [];
		for (let start = under.start + 3; start < under.end; start += 2)
			if (fits("whale", start, length)) rooms.push(start);
		const deeper = rooms.filter((start) => depthAt(start) > 45);
		const from = deeper.length ? deeper : rooms;
		if (from.length)
			push("whale", from[Math.floor(next() * from.length)]!, length);
	}
	let t = under.start + 3;
	while (t < under.end - 12) {
		const lengths = new Map(
			encounterKinds.map((kind) => [kind, between(next, roster[kind].length)]),
		);
		const can = (kind: EncounterKind) =>
			!used.has(kind) && fits(kind, t, lengths.get(kind)!);
		// The dolphins first, where they are wanted and can come; then any other kind.
		let kind: EncounterKind | undefined;
		if (wantDolphins && can("dolphins")) kind = "dolphins";
		else {
			// One of the two not met for longest.
			const able = optional
				.filter(can)
				.sort((a, b) => lately.indexOf(a) - lately.indexOf(b));
			if (able.length)
				kind = able[Math.floor(next() * Math.min(2, able.length))];
		}
		if (!kind) {
			// Past an animal already in the window, or on a little.
			const now = [...found, ...kept].find(
				(e) => t >= e.start - 4 && t < e.end + 4,
			);
			t = now ? now.end + between(next, [5, 12]) : t + 3;
			continue;
		}
		const length = lengths.get(kind)!;
		push(kind, t, length);
		t += length + between(next, [5, 12]);
	}
	return found.sort((a, b) => a.start - b.start);
}
