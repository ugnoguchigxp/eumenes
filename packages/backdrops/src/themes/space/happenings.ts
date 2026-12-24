import { add, times } from "./camera";
import { shown, type Layout, type Mask } from "./layout";
import { showerOf, type Fall } from "./shower";
import { diceFor } from "./sights";
import type { StarSystem } from "./systems";
import type { Traffic } from "./traffic";

/**
 * What happens once while the viewer coasts through a system: an arch of fire rises from the star,
 * meteors fall into the night of a world, a moon crosses its face, a gate lights up as the ship
 * goes through, or a flock of rocks passes.
 */
export type Happening = {
	kind: "flare" | "meteors" | "transit" | "gate-light" | "rock-flock";
	/** Seconds of coasting when it begins, and how long it lasts. */
	start: number;
	length: number;
	seed: number;
	/** The meteors of a shower. */
	falls?: readonly Fall[];
};
type Kind = Happening["kind"];

const lengths: Record<Kind, number> = {
	flare: 28,
	meteors: 10,
	transit: 30,
	"gate-light": 8,
	"rock-flock": 6,
};
/** The ship is in the middle of its gate this many seconds into the coasting (see `escort`). */
export const THROUGH_GATE = 24 * Math.LN2;
/** The gate's light swells this long before, and fades as slowly once the ship is out. */
export const GATE_SWELL = 2;
/** A star smaller than this would show no more than a spark of its fire. */
const fiery = 0.04;
/** A gate farther off than this shows its ship as a few pixels. */
const nearGate = 3;
/** A second one follows only after one no longer than this. */
const brief = 10;
/** The kinds of world into whose air something can be seen to fall. */
const airy = new Set(["terran", "desert", "ice", "haze"]);

/**
 * What happens in a system, one or two of them, the same each time. All of it is over before the
 * shortest stay ends, and it never makes the viewer wait. Nothing happens at a showpiece.
 */
export function happeningsOf(
	seed: number,
	system: StarSystem,
	layout: Layout,
	plan: Traffic,
	mask: Mask,
): Happening[] {
	const { index, showpiece, swarm, sun, composition, worlds } = system;
	if (showpiece) return [];
	const { random, between } = diceFor("happenings", seed, index);
	// The first number has said whether a moon may cross (see `enrich`).
	random();
	const star = layout.sun.inFrame ? shown(plan.camera, layout.sun) : null;
	const own = worlds.find((world) => world.role === "main")!;
	const falls =
		own.air && composition !== "far" && airy.has(own.kind)
			? showerOf(seed, system, layout, plan.camera, mask, index ? 20 : 8)
			: [];
	const can: Record<Kind, boolean> = {
		flare:
			!!star &&
			star.r >= fiery &&
			!swarm &&
			(sun.kind === "star" || sun.kind === "red-dwarf"),
		meteors: falls.length > 0,
		transit: !!layout.crossing,
		"gate-light":
			plan.landmark === "Gate" && !!plan.ship && plan.distance <= nearGate,
		"rock-flock": false,
	};
	// The first stay is a short one: only what is soon over.
	if (!index) can.flare = can.transit = can["gate-light"] = false;
	if (!Object.values(can).some(Boolean)) can["rock-flock"] = true;
	const kinds = (Object.keys(can) as Kind[]).filter((kind) => can[kind]);
	// The moon that is to cross already stands before its world.
	const first = can.transit
		? "transit"
		: kinds[Math.floor(random() * kinds.length)]!;
	const after = random() < 0.5;
	const [soon, later] = [random(), random()];
	const made = (kind: Kind, start: number): Happening => ({
		kind,
		start: kind === "gate-light" ? THROUGH_GATE - GATE_SWELL : start,
		length: lengths[kind],
		seed: between(0, 1),
		...(kind === "meteors" && { falls }),
	});
	const list = [made(first, index ? 8 + 6 * soon : 6 + 2 * soon)];
	if (index && after && lengths[first] <= brief) {
		if (first === "gate-light" && can.meteors)
			list.push(made("meteors", 24 + 6 * later));
		if (first === "meteors" && can["gate-light"]) {
			// The gate has its own time: the meteors come after it.
			list[0]!.start = 24 + 6 * later;
			list.unshift(made("gate-light", 0));
		}
	}
	return list;
}

/** One of this kind while it lasts: how far it has come, 0 to 1, and how many seconds. */
export function going(
	happenings: readonly Happening[],
	kind: Kind,
	seconds: number,
) {
	const one = happenings.find((happening) => happening.kind === kind);
	const since = one ? seconds - one.start : -1;
	return one && since >= 0 && since <= one.length
		? {
				since,
				part: since / one.length,
				length: one.length,
				seed: one.seed,
				falls: one.falls,
			}
		: null;
}

/** How bright a gate shines at this moment, 0 to 1. */
export function gateGlow(happenings: readonly Happening[], seconds: number) {
	const gate = going(happenings, "gate-light", seconds);
	if (!gate) return 0;
	const swell = Math.min(
		1,
		gate.since / GATE_SWELL,
		(gate.length - gate.since) / GATE_SWELL,
	);
	return swell * swell * (3 - 2 * swell);
}

/** Even for most of the way, and gently from rest to rest: 0 to 1. */
function glide(part: number) {
	const ramp = 0.14;
	const at = Math.min(1, Math.max(0, part));
	const way = (t: number) => (t < ramp ? (t * t) / (2 * ramp) : t - ramp / 2);
	return at < 0.5 ? way(at) / (1 - ramp) : 1 - way(1 - at) / (1 - ramp);
}

/**
 * Where everything stands after so many seconds of coasting: the same as at first but for a moon
 * that crosses the face of its world. All that is drawn follows this one answer.
 */
export function layoutAt(
	layout: Layout,
	happenings: readonly Happening[],
	seconds: number,
): Layout {
	const { crossing } = layout;
	const transit = happenings.find(({ kind }) => kind === "transit");
	if (!crossing || !transit || seconds <= transit.start) return layout;
	const part = glide((seconds - transit.start) / transit.length);
	return {
		...layout,
		worlds: layout.worlds.map((body, at) =>
			at === crossing.world
				? { ...body, at: add(body.at, times(crossing.by, part)) }
				: body,
		),
	};
}
