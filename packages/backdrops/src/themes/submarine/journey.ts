import { makeDive, SAMPLE, STEP, type Dive, type Start } from "./dive";
import { mixSeed, random } from "./noise";
import {
	depthOf,
	ROUND,
	sightOrder,
	standIn,
	type Call,
	type SightKind,
} from "./order";
import { seaLayout } from "./relief";

/**
 * The voyage of a small craft under the sea, seen from its bow: from sight to sight along the hills
 * and valleys of the floor, over the edge of the shelf into the deep once in a round of eight, and up to
 * the surface for a minute once, at its end. Everything here is a pure function of the voyage's
 * number and the time (once the hills are made, ./relief.ts), so the same number makes the same
 * voyage and a still picture needs no history.
 */

/** How far it leans into a turn: as many seconds of it, and no more than eight degrees. */
const LEAN = 3;
const LEAN_MOST = 0.14;

/** Of each dive, the one worked out to come after it. */
const following = new WeakMap<Dive, Dive>();
/** The dive to come after `dive`, once it has been worked out (`prepare`, a while before). */
export const nextOf = (dive: Dive) => following.get(dive);

/** Whether the one floor goes on from a dive to the next: not once the boat has come up between them. */
export const goesOn = (before: Dive, after: Dive) =>
	after.floor.from === before.sight.ground;

export function createJourney(seed: number) {
	const layout = seaLayout(seed);
	/** Where in a round it begins: a voyage may start in the shallows or over the deep. */
	const offset = Math.floor(random(mixSeed(seed, 6999))() * ROUND);
	const order: Call[] = [];
	const dives: Dive[] = [];
	const starts: Start[] = [
		{
			index: 0,
			start: 0,
			x: 0,
			y: -6,
			z: 0,
			heading: 0,
			speed: 0,
			look: 0,
			pitch: 0,
			whaleless: 0,
			lately: [],
		},
	];
	let made = 0;
	/** Sights chosen by the passenger: from that dive on, every dive goes to that kind. */
	const chosen: { from: number; kind: SightKind | null }[] = [];
	/** The calls worked out since the last choice. */
	const calls = new Map<number, Call>();
	function inOrder(index: number) {
		const at = index + offset;
		if (order.length <= at)
			order.push(
				...sightOrder(seed, Math.floor(at / ROUND) + 1).slice(order.length),
			);
		return order[at]!;
	}
	/** The boat comes up after the last sight of each round. */
	const surfacesAfter = (index: number) =>
		(index + offset) % ROUND === ROUND - 1;
	function callOf(index: number): Call {
		const known = calls.get(index);
		if (known) return known;
		let call = inOrder(index);
		for (let k = chosen.length - 1; k >= 0; k--)
			if (index >= chosen[k]!.from) {
				const held = chosen[k]!.kind;
				if (held) {
					// At the depths the boat is at already, where that sight lies there too.
					const before =
						index > 0 && !surfacesAfter(index - 1)
							? callOf(index - 1).deep
							: undefined;
					const roll = random(mixSeed(seed, 8000 + index))();
					call = {
						kind: held,
						deep: depthOf(held, before === undefined ? roll : before ? 0 : 1),
					};
				}
				// Each in turn again after a held sight. Where that one's turn is now, another of the
				// same depths takes its place this once: the round goes on in its order.
				else if (
					index === chosen[k]!.from &&
					index > 0 &&
					callOf(index - 1).kind === call.kind
				)
					call = standIn(call, inOrder(index + 1).kind, seed + index);
				break;
			}
		calls.set(index, call);
		return call;
	}
	/** The dive that holds `time` (seconds since the voyage began). */
	function diveAt(time: number) {
		const t = Number.isFinite(time) ? Math.max(0, time) : 0;
		// Start from the latest dive known to begin by then: only a dive not yet made, or one
		// let go and asked for again, is made.
		let i = starts.length - 1;
		while (i > 0 && starts[i]!.start > t) i--;
		while (true) {
			if (!dives[i]) {
				dives[i] = makeDive(
					seed,
					layout,
					starts[i]!,
					callOf(i),
					callOf(i + 1),
					surfacesAfter(i),
				);
				made++;
				starts[i + 1] = dives[i]!.next;
			}
			const dive = dives[i]!;
			const before = dives[i - 1];
			if (before) following.set(before, dive);
			if (t < dive.end) {
				// Old dives' paths are let go; their starts are kept to make them again.
				for (let j = 0; j < i - 2; j++)
					if (dives[j]) dives[j] = undefined as never;
				return dive;
			}
			i++;
		}
	}
	/**
	 * From the dive after the one at `time`, every dive goes to `kind` (null: each sight in turn
	 * again). The dive under way goes on as it is; only dives not yet begun are made again.
	 * `unseen`: nothing has been shown yet, so the dive at `time` is made again too.
	 */
	function choose(kind: SightKind | null, time: number, unseen = false) {
		const now = diveAt(time).index;
		const from = unseen ? now : now + 1;
		const last = chosen.at(-1);
		if (!unseen && (last?.kind ?? null) === kind) return;
		while (chosen.length && chosen.at(-1)!.from >= from) chosen.pop();
		chosen.push({ from, kind });
		for (const index of calls.keys()) if (index >= from) calls.delete(index);
		const kept = dives[from - 1];
		if (kept) following.delete(kept);
		dives.length = Math.min(dives.length, from);
		starts.length = Math.min(starts.length, from + 1);
	}
	return {
		diveAt,
		/** Works out the dive after the one at `time` a while before it begins, in a frame of its own. */
		prepare(time: number) {
			const { end, index } = diveAt(time);
			if (end - time < 25 && !dives[index + 1]) diveAt(end + 1e-3);
		},
		kindOf: (index: number) => callOf(index).kind,
		choose,
		/** How many dives have been worked out so far, for tests. */
		get made() {
			return made;
		},
	};
}
export type Journey = ReturnType<typeof createJourney>;

/** How high the picture before the boat's window is, degrees. */
export const FOV = 55;

/** Where the boat is and how it looks. */
export type Pose = {
	x: number;
	y: number;
	z: number;
	heading: number;
	look: number;
	pitch: number;
	/** How far it leans into its turn: to the right above zero. */
	roll: number;
};

/** The boat's place at `time` within `dive`, between its samples. */
export function poseAt(dive: Pick<Dive, "path" | "start">, time: number): Pose {
	const count = dive.path.length / SAMPLE;
	const at = Math.min(count - 1, Math.max(0, (time - dive.start) / STEP));
	const i = Math.min(count - 2, Math.floor(at));
	const f = Math.max(0, Math.min(1, at - i));
	const p = dive.path;
	const v = (k: number) =>
		p[i * SAMPLE + k]! + (p[(i + 1) * SAMPLE + k]! - p[i * SAMPLE + k]!) * f;
	/** How fast it turns between a sample and the next. */
	const turn = (j: number) => {
		const k = Math.min(count - 2, Math.max(0, j));
		return (p[(k + 1) * SAMPLE + 3]! - p[k * SAMPLE + 3]!) / STEP;
	};
	const turning =
		f < 0.5
			? turn(i - 1) + (turn(i) - turn(i - 1)) * (f + 0.5)
			: turn(i) + (turn(i + 1) - turn(i)) * (f - 0.5);
	return {
		x: v(0),
		y: v(1),
		z: v(2),
		heading: v(3),
		look: v(4),
		pitch: v(5),
		roll: Math.max(-LEAN_MOST, Math.min(LEAN_MOST, turning * LEAN)),
	};
}

/**
 * Where a voyage opened with no set start begins: at `share` (0 to 1) of the first dive's way
 * down and past its sight, never on the way up or afloat, so the view opens on the water
 * somewhere new each time.
 */
export function openingAt(dive: Dive, share: number) {
	const end = dive.legs.find((leg) => leg.stage === "floor")!.end - 10;
	const u = Math.min(1, Math.max(0, share));
	return dive.start + Math.max(0, end - dive.start) * u;
}

export function stageAt(dive: Dive, time: number) {
	return dive.legs.find((leg) => time < leg.end) ?? dive.legs.at(-1)!;
}
