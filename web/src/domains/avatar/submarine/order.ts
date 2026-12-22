import { mixSeed, random } from "./noise";
import { shapes } from "./sight-shapes";

/**
 * Which sights a voyage goes to, one after another, and how deep each lies. A round has all
 * eight: first those in the shallows, then those on the deep floor, so the boat goes down over
 * the edge of the shelf once and comes up to the surface once, at the end.
 */

export const sightKinds = [
	"city",
	"ancient",
	"abyss",
	"galleon",
	"warship",
	"alien",
	"volcano",
	"reef",
] as const;
export type SightKind = (typeof sightKinds)[number];

/** Where each sight can lie: in the shallows (above 600 m) or on the deep floor. */
export const sightDepths: Record<SightKind, readonly ("shallow" | "deep")[]> = {
	city: ["shallow"],
	ancient: ["shallow", "deep"],
	abyss: ["deep"],
	galleon: ["shallow", "deep"],
	warship: ["deep"],
	alien: ["deep"],
	volcano: ["deep"],
	reef: ["shallow"],
};

/** The depths at which the light changes its character. */
export const SHALLOW_END = 60;
export const MIDDLE_END = 600;

/** One sight to go to. */
export type Call = { kind: SightKind; deep: boolean };
/** Sights in a round; the boat comes up after the last. */
export const ROUND = sightKinds.length;
/** The floor lies at most this much deeper or shallower at the next sight, unless the boat leaves the floor. */
const STEPS = 120;
/** Depths no more than a step from the depths of every sight of the group. */
const SHALLOWS = [0, 150] as const;
const DEEPS = [1400, 2100] as const;

/** Where a kind that lies in both may be this time. */
export const depthOf = (kind: SightKind, roll: number) =>
	sightDepths[kind].length === 1 ? sightDepths[kind][0] === "deep" : roll < 0.5;

/** Another sight at the depths of `call`, neither its own kind nor `after`. */
export function standIn(call: Call, after: SightKind, number: number): Call {
	const others = sightKinds.filter(
		(kind) =>
			kind !== call.kind &&
			kind !== after &&
			sightDepths[kind].includes(call.deep ? "deep" : "shallow"),
	);
	return { kind: others[number % others.length]!, deep: call.deep };
}

/** The sights in rounds: each round has all eight in its own order, never one twice in a row. */
export function sightOrder(seed: number, rounds: number) {
	const order: Call[] = [];
	for (let round = 0; round < rounds; round++) {
		const next = random(mixSeed(seed, 7000 + round));
		const kinds = [...sightKinds];
		for (let i = kinds.length - 1; i > 0; i--) {
			const j = Math.floor(next() * (i + 1));
			[kinds[i], kinds[j]] = [kinds[j]!, kinds[i]!];
		}
		const calls = kinds.map((kind) => ({ kind, deep: depthOf(kind, next()) }));
		const shallow = calls.filter((call) => !call.deep);
		if (shallow[0]!.kind === order.at(-1)?.kind)
			[shallow[0], shallow[1]] = [shallow[1]!, shallow[0]!];
		order.push(...shallow, ...calls.filter((call) => call.deep));
	}
	return order;
}

type Range = readonly [number, number];
const rangeOf = ({ kind, deep }: Call): Range =>
	(deep ? shapes[kind].depth.deep : shapes[kind].depth.shallow)!;

/**
 * How deep a sight's floor lies: at its own depths, near the depth `before` it that the boat comes
 * from along the floor, and where the sight `after` it can be come to in the same way.
 */
export function floorDepth(
	call: Call,
	before: number | undefined,
	after: Call | undefined,
	next: () => number,
) {
	let [low, high] = rangeOf(call);
	const keep = ([from, to]: Range) => {
		if (from > high || to < low) return false;
		low = Math.max(low, from);
		high = Math.min(high, to);
		return true;
	};
	// Come to from the open water, it lies where every other of its group can be come to from it.
	if (before === undefined) keep(call.deep ? DEEPS : SHALLOWS);
	// Out of reach along the floor: as near as it comes.
	else if (!keep([before - STEPS, before + STEPS]))
		return before < low ? low : high;
	if (after?.deep === call.deep) {
		const [from, to] = rangeOf(after);
		keep([from - STEPS, to + STEPS]);
	}
	// Come to from the open water, a shallow one lies at the foot of the bright water or of the
	// twilight below it.
	const split = next();
	if (before === undefined && !call.deep && low < 55 && high > 120) {
		if (split < 0.5) high = 55;
		else low = 120;
	}
	return low + (high - low) * next();
}
