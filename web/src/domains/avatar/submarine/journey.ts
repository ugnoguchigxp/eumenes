import { floorAt, type Ground } from "./ground";
import { meet, type Encounter } from "./meetings";
import { mixSeed, random } from "./noise";
import { shapes } from "./sight-shapes";

/**
 * The submarine's voyage, seen from a window in its side: dive after dive, each down through
 * the water in two or three minutes, meeting one animal after another, past one sight on the
 * floor as a train passes a station, up again and a minute afloat at the surface before the
 * next. Everything here
 * is a pure function of the voyage's number and the time, so the same number makes the same
 * voyage and a still picture needs no history.
 */

/** Seconds between the samples of a dive's path. */
export const STEP = 0.5;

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

export type Stage =
	| "submerge"
	| "shallow"
	| "middle"
	| "deep"
	| "floor"
	| "ascent"
	| "breach"
	| "surface";

/** The depths at which the light changes its character. */
export const SHALLOW_END = 60;
export const MIDDLE_END = 600;
/**
 * The eye's height above the mean surface while afloat (from the top of the boat's tower, so the
 * sea is seen going away to the horizon), and its depth when a dive begins.
 */
export const AFLOAT = 2.4;
const UNDER = 4;

export type Sight = {
	kind: SightKind;
	seed: number;
	deep: boolean;
	/** Depth of the floor's mean level. */
	floorDepth: number;
	/** The middle of the sight, and the direction of its long axis (the way the boat came in). */
	centre: [number, number];
	axis: [number, number];
	/** Half the length of the sight's long axis; the boat keeps `distance` from it. */
	half: number;
	distance: number;
	/** Which side of the way in the sight lies (1: to the left). */
	side: number;
	/** How high above the floor the boat looks. */
	focus: number;
	/**
	 * What kind of this sight: for the warship 0 battleship, 1 destroyer, 2 transport; for the
	 * alien ship 0 a disc, 1 a shell; otherwise a free number for the builder.
	 */
	variant: number;
	/** The warship's lie: 0 upright, 1 on its side, 2 broken in two. */
	pose: number;
	/** An ancient city whose carvings still glow. */
	sleeping: boolean;
	ground: Ground;
};

export type { Encounter, EncounterKind } from "./meetings";

export type Leg = {
	stage: Stage;
	start: number;
	end: number;
};

/** Where a dive starts: enough to make it again. */
type Start = {
	index: number;
	start: number;
	x: number;
	z: number;
	heading: number;
	/** Where the window looked at the end of the last dive: away from straight out, and up. */
	look: number;
	pitch: number;
	/** Dives since the last whale. */
	whaleless: number;
};

export type Dive = {
	index: number;
	seed: number;
	start: number;
	end: number;
	legs: Leg[];
	sight: Sight;
	encounters: Encounter[];
	/** Each STEP: x, y, z, heading, look (yaw from the heading), pitch. */
	path: Float32Array;
	/** When the sight is in the window as the boat passes it. */
	round: { from: number; to: number };
	/** When the boat comes out of the water at the end. */
	breach: number;
	next: Start;
};

const SAMPLE = 6;
/**
 * The boat's speed through the open water, in metres a second: about ten knots. Whatever swims
 * slower is overtaken and left behind.
 */
export const CRUISE = 5.1;
/** How long the boat takes to slow to the pace it passes its sight at, and to speed up after. */
const EASE_SECONDS = 8;

/** The sights in rounds: each round has all eight in its own order, never one twice in a row. */
export function sightOrder(seed: number, rounds: number) {
	const order: SightKind[] = [];
	for (let round = 0; round < rounds; round++) {
		const next = random(mixSeed(seed, 7000 + round));
		const kinds = [...sightKinds];
		for (let i = kinds.length - 1; i > 0; i--) {
			const j = Math.floor(next() * (i + 1));
			[kinds[i], kinds[j]] = [kinds[j]!, kinds[i]!];
		}
		if (kinds[0] === order.at(-1))
			[kinds[0], kinds[1]] = [kinds[1]!, kinds[0]!];
		order.push(...kinds);
	}
	return order;
}

const between = (next: () => number, [a, b]: readonly [number, number]) =>
	a + (b - a) * next();
const smooth = (t: number) => {
	const u = Math.min(1, Math.max(0, t));
	return u * u * (3 - 2 * u);
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function makeSight(
	seed: number,
	index: number,
	kind: SightKind,
	next: () => number,
): Omit<Sight, "centre" | "axis" | "side" | "ground"> {
	const shape = shapes[kind];
	const depths = sightDepths[kind];
	const deep = depths.length === 1 ? depths[0] === "deep" : next() < 0.5;
	const range = (deep ? shape.depth.deep : shape.depth.shallow)!;
	let floorDepth = between(next, range);
	// A shallow sight lies at the foot of the bright water or of the twilight below it.
	if (!deep && range[1] > SHALLOW_END * 2)
		floorDepth =
			next() < 0.5
				? between(next, [range[0], 55])
				: between(next, [120, range[1]]);
	const variant =
		kind === "warship"
			? Math.floor(next() * 3)
			: kind === "alien"
				? Math.floor(next() * 2)
				: Math.floor(next() * 1000);
	const pose = kind === "warship" ? Math.floor(next() * 3) : 0;
	return {
		kind,
		seed: mixSeed(seed, 9100 + index),
		deep,
		floorDepth,
		half: shape.half(variant, pose),
		distance: shape.distance(variant, pose),
		focus: shape.focus,
		variant,
		pose,
		sleeping: kind === "ancient" && next() < 0.3,
	};
}

/** Dives one after another from a voyage's number. */
export function createJourney(seed: number) {
	const order: SightKind[] = [];
	const dives: Dive[] = [];
	const starts: Start[] = [
		{
			index: 0,
			start: 0,
			x: 0,
			z: 0,
			heading: 0,
			look: 0,
			pitch: 0,
			whaleless: 0,
		},
	];
	let made = 0;
	/**
	 * The window the boat looks out of, the same on every voyage: the scenery flows across it
	 * from left to right, the other way from the train's window.
	 */
	const windowSide = 1;
	/** Sights chosen by the passenger: from that dive on, every dive goes to that kind. */
	const chosen: { from: number; kind: SightKind | null }[] = [];
	/** The kinds worked out since the last choice. */
	const kinds = new Map<number, SightKind>();
	function inOrder(index: number) {
		while (order.length <= index)
			order.push(
				...sightOrder(seed, Math.floor(order.length / 8) + 1).slice(
					order.length,
				),
			);
		return order[index]!;
	}
	function kindOf(index: number): SightKind {
		const known = kinds.get(index);
		if (known) return known;
		let kind = inOrder(index);
		for (let k = chosen.length - 1; k >= 0; k--)
			if (index >= chosen[k]!.from) {
				const held = chosen[k]!.kind;
				if (held) kind = held;
				// Each in turn again after a held sight: never the same sight twice running (the
				// round never repeats one, so the one after it differs from both).
				else if (index > 0 && kindOf(index - 1) === kind)
					kind = inOrder(index + 1);
				break;
			}
		kinds.set(index, kind);
		return kind;
	}
	function make(from: Start): Dive {
		const { index } = from;
		const diveSeed = mixSeed(seed, index);
		const next = random(diveSeed);
		const first = index === 0;
		const kind = kindOf(index);
		const base = makeSight(seed, index, kind, next);
		const shape = shapes[kind];
		const target = base.floorDepth - shape.clearance;
		const { legs, descentEnd, depthAt } = descend(
			from.start,
			first,
			target,
			next,
		);

		// The sight is placed when the boat reaches the floor, beside its way on the window's side,
		// and the boat passes it in a straight line as a train passes a station.
		const passSeconds = between(next, [45, 65]);
		// Up again with time to meet what lives on the way: longer the deeper it starts.
		const ascent = between(
			next,
			base.floorDepth > MIDDLE_END
				? [95, 115]
				: base.floorDepth > SHALLOW_END
					? [70, 85]
					: [45, 55],
		);
		const afloat = between(next, [55, 65]);
		const phase = [next() * 6.3, next() * 6.3];
		const side = windowSide;
		/** The window looks out to the side, a little toward what it passes. */
		const sideways = (Math.PI / 2) * side;

		const samples: number[] = [];
		let x = from.x;
		let z = from.z;
		let heading = from.heading;
		// On from where the last dive's window looked, so that the view does not jump.
		let look = sideways + from.look;
		let pitch = from.pitch;
		let y = first ? -6 : AFLOAT;
		let sight: Sight | undefined;
		let roundFrom = 0;
		let roundTo = 0;
		let passUntil = 0;
		// The pace past the sight: through its length and its view at each end in the pass.
		const lead = base.half + base.distance * 1.3 + 6;
		const passSpeed = Math.min(3.2, Math.max(1.2, (2 * lead) / passSeconds));
		/** From one pace to another over `EASE_SECONDS` from `start`. */
		const easing = (a: number, b: number, t: number, start: number) =>
			a + (b - a) * smooth((t - start) / EASE_SECONDS);
		let ascentStart = 0;
		let ascentFrom = 0;
		let breach = 0;
		let surfaceEnd = 0;
		let lastY = y;
		const sample = () => samples.push(x, y, z, heading, look, pitch);
		const ease = (value: number, toward: number, tau: number) =>
			value + (toward - value) * (1 - Math.exp(-STEP / tau));
		const wander = (t: number) =>
			0.004 * Math.sin(t / 37 + phase[0]!) +
			0.003 * Math.sin(t / 71 + phase[1]!);
		const go = (speed: number) => {
			x += Math.cos(heading) * speed * STEP;
			z += Math.sin(heading) * speed * STEP;
		};
		for (let t = from.start; ; t += STEP) {
			if (t < descentEnd) {
				const leg = legs.find((l) => t < l.end) ?? legs.at(-1)!;
				heading += wander(t) * STEP;
				// Slowing to the pace past the sight before the floor.
				go(
					leg.stage === "submerge"
						? CRUISE * smooth((t - leg.start) / 6)
						: easing(CRUISE, passSpeed, t, descentEnd - EASE_SECONDS),
				);
				y = -depthAt(t);
				look = ease(look, sideways + 0.12 * Math.sin(t / 23 + phase[0]!), 5);
				pitch = ease(
					pitch,
					leg.stage === "shallow" ? 0.06 * Math.sin(t / 17) : -0.08,
					6,
				);
			} else if (!sight) {
				const axis: [number, number] = [Math.cos(heading), Math.sin(heading)];
				const perp: [number, number] = [-axis[1], axis[0]];
				// The sight comes into the window from one edge and goes out at the other.
				const view = base.distance * 0.75;
				const centre: [number, number] = [
					x + axis[0] * lead + perp[0] * base.distance * side,
					z + axis[1] * lead + perp[1] * base.distance * side,
				];
				const ground: Ground = {
					seed: base.seed,
					base: -base.floorDepth,
					deep:
						base.floorDepth > MIDDLE_END
							? 1
							: base.floorDepth > SHALLOW_END * 2
								? 0.6
								: 0,
					centre,
					mode: shape.mode,
					flat: shape.flat,
					axis,
					side: -side,
					origin: [x, z],
				};
				sight = { ...base, centre, axis, side, ground };
				roundFrom = t + (lead - base.half - view) / passSpeed;
				roundTo = t + (lead + base.half + view) / passSpeed;
				passUntil = t + (2 * lead) / passSpeed;
				t -= STEP;
				continue;
			} else if (t < passUntil) {
				go(passSpeed);
				const focus = nearest(sight, x, z);
				const toward = wrap(Math.atan2(focus[1] - z, focus[0] - x) - heading);
				look = ease(look, sideways + wrap(toward - sideways) * 0.35, 4);
				pitch = ease(pitch, pitchTo(sight, x, y, z, focus), 5);
				y = followFloor(sight, x, z, y, heading, shape.clearance);
			} else if (!ascentStart) {
				ascentStart = t;
				ascentFrom = -y;
				breach = t + ascent;
				surfaceEnd = breach + 6 + afloat;
				t -= STEP;
				continue;
			} else if (t < breach) {
				const u = (t - ascentStart) / ascent;
				// Straight on, as on the pass: a turn would bring a cliff's wall into the way.
				go(easing(passSpeed, CRUISE, t, ascentStart));
				const depth = Math.exp(
					Math.log(ascentFrom) +
						(Math.log(3) - Math.log(ascentFrom)) * smooth(u),
				);
				// Never through the floor: rise first where it climbs.
				y = Math.max(-depth, followFloor(sight, x, z, lastY, heading, 4, true));
				look = ease(look, sideways + 0.1 * Math.sin(t / 29), 6);
				pitch = ease(pitch, 0.1, 6);
			} else if (t < breach + 6) {
				const u = (t - breach) / 6;
				go(CRUISE * (1 - u));
				y = -3 + (3 + AFLOAT) * smooth(u);
				look = ease(look, sideways, 3);
				pitch = ease(pitch, 0, 2);
			} else if (t < surfaceEnd) {
				// Afloat and still, like a train at a station; the boat swings a little on the swell.
				y = AFLOAT;
				look = ease(look, sideways + 0.2 * Math.sin((t - breach) / 30), 10);
				pitch = ease(pitch, 0, 3);
			} else break;
			lastY = y;
			sample();
		}
		legs.push(
			{ stage: "floor", start: descentEnd, end: ascentStart },
			{ stage: "ascent", start: ascentStart, end: breach },
			{ stage: "breach", start: breach, end: breach + 6 },
			{ stage: "surface", start: breach + 6, end: surfaceEnd },
		);
		const encounters = meet(
			diveSeed,
			legs,
			depthOfLegs(samples, from.start),
			from.whaleless,
			{ from: roundFrom, to: roundTo },
		);
		const whale = encounters.some((e) => e.kind === "whale");
		return {
			index,
			seed: diveSeed,
			start: from.start,
			end: surfaceEnd,
			legs,
			sight: sight!,
			encounters,
			path: Float32Array.from(samples),
			round: { from: roundFrom, to: roundTo },
			breach,
			next: {
				index: index + 1,
				start: surfaceEnd,
				x,
				z,
				heading: wrap(heading),
				look: look - sideways,
				pitch,
				whaleless: whale ? 0 : from.whaleless + 1,
			},
		};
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
				dives[i] = make(starts[i]!);
				made++;
				starts[i + 1] = dives[i]!.next;
			}
			const dive = dives[i]!;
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
		for (const index of kinds.keys()) if (index >= from) kinds.delete(index);
		dives.length = Math.min(dives.length, from);
		starts.length = Math.min(starts.length, from + 1);
	}
	return {
		diveAt,
		kindOf,
		choose,
		/** How many dives have been worked out so far, for tests. */
		get made() {
			return made;
		},
	};
}
export type Journey = ReturnType<typeof createJourney>;

/** The point of the sight's long axis nearest (x, z): the boat looks there. */
export function nearest(sight: Sight, x: number, z: number): [number, number] {
	const [ax, az] = sight.axis;
	const along = Math.max(
		-sight.half,
		Math.min(
			sight.half,
			(x - sight.centre[0]) * ax + (z - sight.centre[1]) * az,
		),
	);
	return [sight.centre[0] + ax * along, sight.centre[1] + az * along];
}

function pitchTo(
	sight: Sight,
	x: number,
	y: number,
	z: number,
	focus: [number, number],
) {
	const height = floorAt(sight.ground, focus[0], focus[1]) + sight.focus - y;
	const flat = Math.hypot(focus[0] - x, focus[1] - z);
	return Math.max(-0.5, Math.min(0.45, Math.atan2(height, flat) * 0.7));
}

/** The boat's height over the floor: its clearance, rising early where the ground ahead climbs. */
function followFloor(
	sight: Sight,
	x: number,
	z: number,
	y: number,
	heading: number,
	clearance: number,
	only = false,
) {
	let ground = -Infinity;
	for (const ahead of [0, 6, 12, 20]) {
		const px = x + Math.cos(heading) * ahead;
		const pz = z + Math.sin(heading) * ahead;
		ground = Math.max(ground, floorAt(sight.ground, px, pz));
	}
	const want = Math.max(
		sight.ground.base + clearance,
		ground + Math.min(clearance, 5),
	);
	if (only) return ground + 3;
	// Up quickly where it must, down slowly.
	const tau = want > y ? 1.5 : 5;
	return y + (want - y) * (1 - Math.exp(-STEP / tau));
}

function depthOfLegs(samples: number[], start: number) {
	return (t: number) => {
		const i = Math.max(
			0,
			Math.min(samples.length / SAMPLE - 1, Math.round((t - start) / STEP)),
		);
		return -samples[i * SAMPLE + 1]!;
	};
}

/** The animals met on one dive: dolphins near the top, a whale in the open water, deep fish. */
export type Pose = {
	x: number;
	y: number;
	z: number;
	heading: number;
	look: number;
	pitch: number;
};

/** The boat's place at `time` within `dive`, between its samples. */
export function poseAt(dive: Dive, time: number): Pose {
	const count = dive.path.length / SAMPLE;
	const at = Math.min(count - 1, Math.max(0, (time - dive.start) / STEP));
	const i = Math.min(count - 2, Math.floor(at));
	const f = Math.max(0, Math.min(1, at - i));
	const p = dive.path;
	const v = (k: number) =>
		p[i * SAMPLE + k]! + (p[(i + 1) * SAMPLE + k]! - p[i * SAMPLE + k]!) * f;
	return { x: v(0), y: v(1), z: v(2), heading: v(3), look: v(4), pitch: v(5) };
}

/**
 * Where a voyage opened with no set start begins: at `share` (0 to 1) of the first dive's way
 * down and past its sight, never on the way up or afloat, so the window opens on the water
 * somewhere new each time.
 */
export function openingAt(dive: Dive, share: number) {
	const ascent = dive.legs.find((leg) => leg.stage === "ascent");
	const end = (ascent?.start ?? dive.breach) - 10;
	const u = Math.min(1, Math.max(0, share));
	return dive.start + Math.max(0, end - dive.start) * u;
}

export function stageAt(dive: Dive, time: number) {
	return dive.legs.find((leg) => time < leg.end) ?? dive.legs.at(-1)!;
}

/** The way down, through each band of the water the floor lies below, and the depth on it at a time. */
function descend(
	start: number,
	first: boolean,
	target: number,
	next: () => number,
) {
	const legs: Leg[] = [];
	let clock = start;
	const push = (stage: Stage, length: number) => {
		legs.push({ stage, start: clock, end: clock + length });
		clock += length;
	};
	if (!first) push("submerge", 6);
	// Two to three minutes down to the deepest floor, with time to watch each band of water;
	// what changes as often as a train's view is the animals passing the window.
	push("shallow", first ? 40 : between(next, [55, 75]));
	if (target > SHALLOW_END) push("middle", between(next, [55, 75]));
	if (target > MIDDLE_END) push("deep", between(next, [55, 70]));
	const descentEnd = clock;
	const depths: [number, number][] = legs.map((leg) => [
		leg.stage === "submerge"
			? -AFLOAT
			: leg.stage === "shallow"
				? first
					? 6
					: UNDER
				: leg.stage === "middle"
					? SHALLOW_END
					: MIDDLE_END,
		leg.stage === "submerge"
			? UNDER
			: Math.min(
					target,
					leg.stage === "shallow"
						? SHALLOW_END
						: leg.stage === "middle"
							? MIDDLE_END
							: Infinity,
				),
	]);
	// The descent legs after `submerge` run in steps of the logarithm of depth: the light
	// changes as fast in each band, and one band joins the next without a jolt.
	const descending = legs.filter((leg) => leg.stage !== "submerge");
	function depthAt(t: number) {
		for (let i = 0; i < legs.length; i++) {
			const leg = legs[i]!;
			if (t > leg.end && i < legs.length - 1) continue;
			const [a, b] = depths[i]!;
			const u = Math.min(
				1,
				Math.max(0, (t - leg.start) / (leg.end - leg.start)),
			);
			if (leg.stage === "submerge") return a + (b - a) * smooth(u);
			const position = descending.indexOf(leg);
			const last = position === descending.length - 1;
			const firstLeg = position === 0;
			const eased =
				firstLeg && last
					? smooth(u)
					: last
						? 1 - (1 - u) ** 2
						: firstLeg
							? u * u
							: u;
			return Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * eased);
		}
		return target;
	}
	return { legs, descentEnd, depthAt };
}
