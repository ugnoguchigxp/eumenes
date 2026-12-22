import {
	along,
	CRUISE,
	curveTo,
	endOf,
	lengthOf,
	over,
	startTrack,
	straight,
	swing,
	TURNING,
	type Track,
} from "./course";
import { floorAt, hillsAt, type Floor, type Ground } from "./ground";
import { meet, type Encounter } from "./meetings";
import type { Layout } from "../mountains";
import { mixSeed, random } from "./noise";
import {
	floorDepth,
	MIDDLE_END,
	SHALLOW_END,
	type Call,
	type SightKind,
} from "./order";
import { shapes } from "./sight-shapes";

/**
 * One dive: from where the boat left the last sight (or the surface) to where it has passed the
 * next, or, at the end of a round, has come up and lain a minute afloat. Where it goes and how it
 * looks is all worked out at once, from the voyage's number and where it starts.
 */

/** Seconds between the samples of a dive's path. */
export const STEP = 0.5;

export type Stage =
	| "submerge"
	| "shallow"
	| "middle"
	| "deep"
	| "cruise"
	| "floor"
	| "ascent"
	| "breach"
	| "surface";

/**
 * The eye's height above the mean surface while afloat (from the top of the boat's tower, so the
 * sea is seen going away to the horizon), and its depth when it has gone under.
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

export type Leg = {
	stage: Stage;
	start: number;
	end: number;
};

/** Where a dive starts: enough to make it again. */
export type Start = {
	index: number;
	start: number;
	x: number;
	y: number;
	z: number;
	heading: number;
	/** How fast the boat goes. */
	speed: number;
	/** Where the eye looked at the end of the last dive: away from straight ahead, and up. */
	look: number;
	pitch: number;
	/** Dives since the last whale. */
	whaleless: number;
	/** The sight it has just passed; none when it starts from the surface. */
	left?: Sight;
};

export type Dive = {
	index: number;
	seed: number;
	start: number;
	end: number;
	legs: Leg[];
	sight: Sight;
	/** The floor from the last sight to this one and past it. */
	floor: Floor;
	encounters: Encounter[];
	/** When it breaks right through a shoal of fish; undefined where there is no room for one. */
	shoal: number | undefined;
	/** Each STEP: x, y, z, heading, look (yaw from the heading), pitch. */
	path: Float32Array;
	/** When the boat has the sight beside it. */
	round: { from: number; to: number };
	/** Whether it comes up at the end, and when it comes out of the water; its end if it does not. */
	surfaces: boolean;
	breach: number;
	next: Start;
};

/** Numbers to a sample of a dive's path. */
export const SAMPLE = 6;
/** The bow goes up and down, and the eye turns to a sight, no faster than this: radians a second. */
const TILTING = 0.052;
const GLANCING = 0.105;
const degrees = Math.PI / 180;
/** How long the boat takes to slow to the pace it passes its sight at, and to speed up after. */
const EASE_SECONDS = 8;
/** Straight on for the last metres before a sight: what it is made of keeps clear of that line. */
const STRAIGHT = 80;
/** As far ahead as the floor is seen, with some to spare: past a sight left behind it lies as before. */
const SEEN = 80;
/** Metres the floor falls for each metre out from the shelf's edge. */
const SHELF = 2.5;
/** No higher than this under the surface, whatever stands on the floor. */
const HIGHEST = -3.4;

const between = (next: () => number, [a, b]: readonly [number, number]) =>
	a + (b - a) * next();
const smooth = (t: number) => {
	const u = Math.min(1, Math.max(0, t));
	return u * u * (3 - 2 * u);
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The higher of two heights, meeting over a few metres. */
const higher = (a: number, b: number) =>
	Math.max(a, b) + 1.5 * Math.max(0, 1 - Math.abs(a - b) / 6) ** 2;

type Plain = Omit<Sight, "centre" | "axis" | "side" | "ground">;
function sightOf(
	seed: number,
	index: number,
	call: Call,
	after: Call | undefined,
	before: number | undefined,
	next: () => number,
): Plain {
	const { kind, deep } = call;
	const shape = shapes[kind];
	const depth = floorDepth(call, before, after, next);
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
		floorDepth: depth,
		half: shape.half(variant, pose),
		distance: shape.distance(variant, pose),
		focus: shape.focus,
		variant,
		pose,
		sleeping: kind === "ancient" && next() < 0.3,
	};
}

/** Metres along the way before the sight's middle that the pass begins, and after it that all of it lies behind. */
const leadOf = ({ half, distance }: Plain) => half + distance * 1.3 + 6;
const behindOf = (sight: Plain) =>
	Math.max(leadOf(sight), shapes[sight.kind].behind ?? 0);

/** Sets the sight down beside the way in, whose pass begins at (x, z). */
function setDown(
	plain: Plain,
	seed: number,
	at: { x: number; z: number; heading: number },
	side: number,
): Sight {
	const { x, z, heading } = at;
	const { kind, distance } = plain;
	const shape = shapes[kind];
	const lead = leadOf(plain);
	const axis: [number, number] = [Math.cos(heading), Math.sin(heading)];
	const centre: [number, number] = [
		x + axis[0] * lead - axis[1] * distance * side,
		z + axis[1] * lead + axis[0] * distance * side,
	];
	const behind = behindOf(plain);
	const depth = plain.floorDepth;
	return {
		...plain,
		centre,
		axis,
		side,
		ground: {
			seed: mixSeed(seed, 31) >>> 0,
			base: -depth,
			deep: depth > MIDDLE_END ? 1 : 0.6 * smooth((depth - 40) / 100),
			centre,
			mode: shape.mode,
			flat: shape.flat,
			axis,
			side: -side,
			origin: [x, z],
			line: behind + 12,
			keep: Math.max(shape.flat + 4, distance + 14),
			clear: Math.hypot(behind + SEEN, distance),
		},
	};
}

/** How a dive comes to its sight. */
type Way = "open" | "under" | "along" | "off";
const wayOf = (from: Start, deep: boolean): Way =>
	!from.left
		? from.index === 0
			? "open"
			: "under"
		: from.left.deep === deep
			? "along"
			: "off";

/** One dive from `from` to the sight `call`; `after` is the sight that comes next, if the boat stays down. */
export function makeDive(
	seed: number,
	layout: Layout,
	from: Start,
	call: Call,
	after: Call,
	surfaces: boolean,
): Dive {
	const { index, left } = from;
	const diveSeed = mixSeed(seed, index);
	const next = random(diveSeed);
	const way = wayOf(from, call.deep);
	const plain = sightOf(
		seed,
		index,
		call,
		surfaces ? undefined : after,
		way === "along" ? left!.floorDepth : undefined,
		next,
	);
	const shape = shapes[call.kind];
	const side = index % 2 ? -1 : 1;
	const passSpeed = Math.min(
		3.2,
		Math.max(1.2, (2 * leadOf(plain)) / between(next, [45, 65])),
	);
	const phase = [next() * 6.3, next() * 6.3];
	const track = startTrack(from);

	// The way to the sight: how long it takes, and the line on the map.
	const target = plain.floorDepth - shape.clearance;
	const fall =
		way === "along"
			? undefined
			: descend(
					from.start,
					way === "open" ? 6 : way === "under" ? UNDER : -from.y,
					target,
					way,
					next,
				);
	let sight: Sight;
	let floor: Floor;
	if (fall) {
		const metres = gone(
			from.speed,
			passSpeed,
			fall.end - from.start,
			way === "under" ? 6 : 0,
		);
		if (left) straight(track, 20);
		swing(track, metres - STRAIGHT - lengthOf(track), phase);
		straight(track, metres - lengthOf(track));
		sight = setDown(plain, seed, endOf(track), side);
		floor = {
			layout,
			...(left && { from: left.ground }),
			to: sight.ground,
			steep: SHELF,
		};
	} else {
		({ sight, floor } = alongFloor(track, plain, left!, layout, seed, side, next));
	}
	const entry = lengthOf(track);
	straight(track, leadOf(plain) + behindOf(plain) + 40);

	// Up again with time to meet what lives on the way: longer the deeper it starts.
	const rise = between(
		next,
		plain.floorDepth > MIDDLE_END
			? [95, 115]
			: plain.floorDepth > SHALLOW_END
				? [70, 85]
				: [45, 55],
	);
	const afloat = between(next, [55, 65]);
	const clock = timeOf(
		from,
		fall ? fall.end - from.start : undefined,
		way === "under" ? 6 : 0,
		entry,
		plain,
		passSpeed,
	);
	const at = clock.metres;
	const floorStart = from.start + clock.entry * STEP;
	/** The last sample of the pass. */
	const passed = at.length - 1;
	const floorEnd = from.start + passed * STEP;
	let breach = floorEnd;
	let end = floorEnd;
	if (surfaces) {
		breach = floorEnd + Math.round(rise / STEP) * STEP;
		end = breach + 6 + Math.round(afloat / STEP) * STEP;
		// Straight on at first, as on the pass, then swinging; straight again before it comes out.
		straight(track, at.at(-1)! + rise * 0.4 * CRUISE - lengthOf(track));
		swing(track, rise * 0.6 * CRUISE - 30, phase);
		straight(track, 90);
		upAndOut(at, clock.speed, breach - floorEnd, end - breach);
	}

	const heights = heightsOver(floor, track, at, entry, plain, shape.clearance, fall ? clock.entry : 0, next);
	const legs: Leg[] = fall
		? [...fall.legs]
		: [{ stage: "cruise", start: from.start, end: floorStart }];
	legs.push({ stage: "floor", start: floorStart, end: floorEnd });
	if (surfaces)
		legs.push(
			{ stage: "ascent", start: floorEnd, end: breach },
			{ stage: "breach", start: breach, end: breach + 6 },
			{ stage: "surface", start: breach + 6, end },
		);
	const y = heights.map((low, i) => {
		const t = from.start + i * STEP;
		if (i < clock.entry && fall) return higher(low, -fall.depthAt(t));
		if (i <= passed) return low;
		const u = (t - floorEnd) / (breach - floorEnd);
		if (u < 1) {
			const under = Math.max(-heights[passed]!, 3.2);
			return higher(
				Math.min(low, HIGHEST),
				-Math.exp(
					Math.log(under) + (Math.log(3) - Math.log(under)) * smooth(u),
				),
			);
		}
		return -3 + (3 + AFLOAT) * smooth((t - breach) / 6);
	});
	// On from the height the last dive ended at.
	if (from.index > 0) {
		const off = from.y - y[0]!;
		for (let i = 0; i < 16; i++) y[i]! += off * (1 - smooth(i / 14));
	}
	const { path, look, pitch } = eyeAlong(from, track, at, y, legs, sight, !!fall && target < -from.y);

	const roundTimes = roundOf(plain, passSpeed, floorStart);
	const depthAt = (t: number) =>
		-y[Math.max(0, Math.min(y.length - 1, Math.round((t - from.start) / STEP)))]!;
	const shoal = shoalOn(diveSeed, legs, depthAt, roundTimes);
	const encounters = meet(
		diveSeed,
		legs,
		depthAt,
		from.whaleless,
		roundTimes,
		shoal === undefined ? [] : [{ start: shoal - 9, end: shoal + 3 }],
		(t) => {
			const p =
				SAMPLE *
				Math.min(y.length - 1, Math.max(0, Math.round((t - from.start) / STEP)));
			const [ax, az] = [Math.sin(path[p + 3]!), Math.cos(path[p + 3]!)];
			return [-15, 15].every(
				(out) =>
					floorAt(floor, path[p]! - ax * out, path[p + 2]! + az * out) <
					path[p + 1]! - 4,
			);
		},
	);
	const last = along(track, at.at(-1)!);
	return {
		index,
		seed: diveSeed,
		start: from.start,
		end,
		legs,
		sight,
		floor,
		encounters,
		shoal,
		path,
		round: roundTimes,
		surfaces,
		breach,
		next: {
			index: index + 1,
			start: end,
			x: last.x,
			y: y.at(-1)!,
			z: last.z,
			heading: wrap(last.heading),
			speed: surfaces ? 0 : clock.speed,
			look,
			pitch,
			whaleless: encounters.some((e) => e.kind === "whale")
				? 0
				: from.whaleless + 1,
			...(!surfaces && { left: sight }),
		},
	};
}

/** When it breaks through a shoal: on its way along the floor or down to it, before the sight shows. */
function shoalOn(
	seed: number,
	legs: readonly Leg[],
	depthAt: (t: number) => number,
	round: { from: number },
) {
	const next = random(mixSeed(seed, 556));
	const cruise = legs.find(({ stage }) => stage === "cruise");
	const start = (cruise ?? legs[0]!).start + 17;
	const end = Math.min(cruise?.end ?? Infinity, round.from - 14);
	const wanted = start + (end - start) * between(next, [0.25, 0.75]);
	for (let off = 0; off < end - start; off += 1)
		for (const t of [wanted + off, wanted - off])
			if (t > start && t < end && depthAt(t) > 7) return t;
	return undefined;
}

/** When the sight is in the window. */
function roundOf(plain: Plain, passSpeed: number, start: number) {
	const view = plain.distance * 0.75;
	const lead = leadOf(plain);
	return {
		from: start + (lead - plain.half - view) / passSpeed,
		to: start + (lead + plain.half + view) / passSpeed,
	};
}

/** On along the floor: sets the sight down some way ahead, and finds the low way there. */
function alongFloor(
	track: Track,
	plain: Plain,
	left: Sight,
	layout: Layout,
	seed: number,
	side: number,
	next: () => number,
) {
	const { heading } = endOf(track);
	straight(track, 14);
	const start = endOf(track);
	// Far enough that the floor between the two falls or climbs no steeper than one in two.
	const drop = Math.abs(plain.floorDepth - left.floorDepth);
	const lead = leadOf(plain);
	const clearAhead = Math.hypot(behindOf(plain) + SEEN, plain.distance);
	const far = Math.max(
		between(next, [340, 460]),
		left.ground.clear +
			clearAhead +
			3 * drop -
			behindOf(left) -
			STRAIGHT -
			lead,
	);
	const bearing = heading + (next() - 0.5) * 0.7;
	const to = {
		x: start.x + Math.cos(bearing) * far,
		z: start.z + Math.sin(bearing) * far,
		heading: bearing + (next() - 0.5) * 0.7,
	};
	const sight = setDown(
		plain,
		seed,
		{
			x: to.x + Math.cos(to.heading) * STRAIGHT,
			z: to.z + Math.sin(to.heading) * STRAIGHT,
			heading: to.heading,
		},
		side,
	);
	const floor: Floor = {
		layout,
		from: left.ground,
		to: sight.ground,
		steep: 0,
	};
	// Low, with high ground to either side: along the valleys, not over the plains.
	const flank = [-Math.sin(bearing) * 32, Math.cos(bearing) * 32] as const;
	curveTo(
		track,
		to,
		(x, z) =>
			hillsAt(floor, x, z) -
			0.3 *
				(hillsAt(floor, x + flank[0], z + flank[1]) +
					hillsAt(floor, x - flank[0], z - flank[1])),
	);
	const end = endOf(track);
	// Onto the very line the sight was set down beside.
	track.x[lengthOf(track)] = to.x;
	track.z[lengthOf(track)] = to.z;
	track.heading[lengthOf(track)] = end.heading + wrap(to.heading - end.heading);
	straight(track, STRAIGHT);
	return { sight, floor };
}

/** From one pace to another over `EASE_SECONDS`, `t` seconds into it. */
const easing = (a: number, b: number, t: number) =>
	a + (b - a) * smooth(t / EASE_SECONDS);

/** How fast the boat goes `t` seconds into a way of `seconds` that ends at the pace of the pass. */
const paceAt = (
	first: number,
	last: number,
	t: number,
	seconds: number,
	sinks: number,
) =>
	Math.min(
		sinks ? CRUISE * smooth(t / sinks) : easing(first, CRUISE, t),
		easing(CRUISE, last, t - (seconds - EASE_SECONDS)),
	);
/** Metres gone in that way. */
function gone(first: number, last: number, seconds: number, sinks: number) {
	let sum = 0;
	for (let t = 0; t < seconds; t += STEP)
		sum += paceAt(first, last, t, seconds, sinks) * STEP;
	return sum;
}

/**
 * How far along the track the boat is at each sample, until the sight lies behind it: `seconds` to
 * the sight, or as long as `entry` metres take; then past it at its own pace. Also at which
 * sample the pass begins, and the pace at the end.
 */
function timeOf(
	from: Start,
	seconds: number | undefined,
	sinks: number,
	entry: number,
	plain: Plain,
	passSpeed: number,
) {
	const { speed } = from;
	let long = seconds;
	if (long === undefined) {
		// What the way takes beyond its two ends, each at the mean of its paces.
		const ends =
			((speed + CRUISE) / 2 + (CRUISE + passSpeed) / 2) * EASE_SECONDS;
		long =
			Math.round((2 * EASE_SECONDS + (entry - ends) / CRUISE) / STEP) * STEP;
	}
	const exact = entry / gone(speed, passSpeed, long, sinks);
	const metres = [0];
	const n = Math.round(long / STEP);
	for (let i = 0; i < n; i++)
		metres.push(
			metres[i]! + paceAt(speed, passSpeed, i * STEP, long, sinks) * exact * STEP,
		);
	const lead = leadOf(plain);
	const behind = behindOf(plain);
	let pace = passSpeed;
	let quicker = 0;
	while (metres.at(-1)! < entry + lead + behind) {
		// Once past, on at the cruising pace over what is left of its ground.
		if (metres.at(-1)! > entry + 2 * lead) {
			quicker += STEP;
			pace = easing(passSpeed, CRUISE, quicker);
		}
		metres.push(metres.at(-1)! + pace * STEP);
	}
	return { metres, entry: n, speed: pace };
}

/** On from the sight and up to the surface, slowing to lie there. */
function upAndOut(
	metres: number[],
	speed: number,
	rising: number,
	rest: number,
) {
	const n = Math.round((rising + rest) / STEP);
	for (let i = 0; i < n; i++) {
		const t = i * STEP;
		const pace =
			t < rising
				? easing(speed, CRUISE, t)
				: CRUISE * Math.max(0, 1 - (t - rising) / 6);
		metres.push(metres.at(-1)! + pace * STEP);
	}
}

/** The lowest the boat may be at each sample, over the hills and the sight's own ground. */
function heightsOver(
	floor: Floor,
	track: Track,
	metres: readonly number[],
	entry: number,
	plain: Plain,
	clearance: number,
	sinks: number,
	next: () => number,
) {
	const own = between(next, [5, 8]);
	const past = entry + leadOf(plain) + behindOf(plain);
	const need = metres.map((s) => {
		const { x, z, heading } = along(track, s);
		const c = Math.cos(heading) * 3;
		const d = Math.sin(heading) * 3;
		const ground = Math.max(
			floorAt(floor, x, z),
			floorAt(floor, x - d, z + c),
			floorAt(floor, x + d, z - c),
		);
		if (s >= entry - 6 && s <= past)
			return Math.max(
				floor.to.base + clearance,
				ground + Math.min(clearance, 5),
			);
		// Lower over the shallows, where there is less water to go in.
		return ground + Math.max(4, Math.min(own, -ground * 0.35));
	});
	return over(need, metres, sinks).map((y, i) =>
		metres[i]! <= past ? Math.min(y, HIGHEST) : y,
	);
}

/** A step on toward a value, no faster than `most` a second. */
function ease(value: number, toward: number, tau: number, most: number) {
	const step = (toward - value) * (1 - Math.exp(-STEP / tau));
	return value + Math.max(-most * STEP, Math.min(most * STEP, step));
}

/** Where the eye is and how it looks at each sample. */
function eyeAlong(
	from: Start,
	track: Track,
	metres: readonly number[],
	y: readonly number[],
	legs: readonly Leg[],
	sight: Sight,
	climbs: boolean,
) {
	const path = new Float32Array(metres.length * SAMPLE);
	// On from where the last dive looked, so that the view does not jump.
	let { look, pitch } = from;
	let k = 0;
	const here = metres.map((s) => along(track, s));
	for (let i = 0; i < metres.length; i++) {
		const t = from.start + i * STEP;
		while (k < legs.length - 1 && t >= legs[k]!.end) k++;
		const { stage, start } = legs[k]!;
		const { x, z, heading } = here[i]!;
		const j = Math.min(metres.length - 1, i + 1);
		const climb = Math.atan2(
			y[j]! - y[i]!,
			Math.max(0.6, metres[j]! - metres[i]!),
		);
		let turn = 0;
		let tilt = 0;
		let slow = 2;
		let slowly = 3;
		if (stage === "cruise") {
			// Into the turn a little, and up and down with the ground it follows.
			const ahead = here[Math.min(here.length - 1, i + 4)]!.heading;
			turn = Math.max(-0.12, Math.min(0.12, (ahead - heading) * 1.5));
			tilt = Math.max(
				-0.3,
				Math.min(0.3, nodding(t - from.start, -y[i]!) + climb * 0.7),
			);
			slow = 2.5;
		} else if (stage === "floor") {
			const focus = nearest(sight, x, z);
			const toward = wrap(Math.atan2(focus[1] - z, focus[0] - x) - heading);
			// A little toward it as it comes, and ahead again once it is well abeam.
			const share = 0.3 * (1 - smooth((Math.abs(toward) - 1.3) / 0.7));
			turn = Math.max(-0.44, Math.min(0.44, toward * share));
			tilt = pitchTo(sight, x, y[i]!, z, focus) + climb * 0.5;
			slow = 3;
		} else if (stage === "ascent") {
			tilt = 10 * degrees;
			slow = 5;
			slowly = 4;
		} else if (stage === "surface") {
			// Afloat and still, like a train at a station; the boat swings a little on the swell.
			turn = 0.2 * Math.sin((t - start + 6) / 30);
			slow = 3;
			slowly = 10;
		} else if (stage !== "submerge" && stage !== "breach")
			tilt = climbs
				? (9 + 3 * Math.sin((t * 2 * Math.PI) / 23)) * degrees
				: downward(stage, t - start);
		look = ease(look, turn, slowly, GLANCING);
		pitch = ease(pitch, tilt, slow, TILTING);
		path.set([x, y[i]!, z, heading, look, pitch], i * SAMPLE);
	}
	return { path, look, pitch };
}

/** The point of the sight's long axis nearest (x, z): the boat looks there. */
export function nearest(sight: Sight, x: number, z: number): [number, number] {
	const [ax, az] = sight.axis;
	const on = Math.max(
		-sight.half,
		Math.min(
			sight.half,
			(x - sight.centre[0]) * ax + (z - sight.centre[1]) * az,
		),
	);
	return [sight.centre[0] + ax * on, sight.centre[1] + az * on];
}

function pitchTo(
	sight: Sight,
	x: number,
	y: number,
	z: number,
	focus: [number, number],
) {
	const height = -sight.floorDepth + sight.focus - y;
	const flat = Math.hypot(focus[0] - x, focus[1] - z);
	return Math.max(-0.3, Math.min(0.31, Math.atan2(height, flat) * 0.7));
}

/**
 * Where the bow points on the way down, `t` seconds into a stage of it: a little down, slowly
 * nodding; in the bright water every forty seconds up to the surface overhead for a while.
 */
function downward(stage: Stage, t: number) {
	const nod = 4 * Math.sin((t * 2 * Math.PI) / 23);
	if (stage !== "shallow") return (-12 + nod) * degrees;
	return (-6 + nod + (24 - nod) * upward(t + 6)) * degrees;
}
/** Along the floor: ahead and a little down, over the shallows now and then up to the bright surface. */
function nodding(t: number, depth: number) {
	const nod = -5 + 2.5 * Math.sin((t * 2 * Math.PI) / 27);
	const bright = 1 - smooth((depth - 30) / 20);
	return (nod + (15 - nod) * bright * upward(t)) * degrees;
}
const upward = (t: number) =>
	smooth(((t % 40) - 18) / 8) - smooth(((t % 40) - 31) / 8);

/** Seconds the boat takes through each band of the water on its way down or up. */
const bands = [
	{ stage: "shallow", from: UNDER, to: SHALLOW_END, seconds: [55, 75] },
	{ stage: "middle", from: SHALLOW_END, to: MIDDLE_END, seconds: [55, 75] },
	{ stage: "deep", from: MIDDLE_END, to: 3000, seconds: [55, 70] },
] as const;

/** Through the open water from one depth to another, and the depth on the way at a time. */
function descend(
	start: number,
	above: number,
	target: number,
	way: Way,
	next: () => number,
) {
	const legs: Leg[] = [];
	const depths: [number, number][] = [];
	let clock = start;
	const push = (stage: Stage, seconds: number, from: number, to: number) => {
		const long = Math.round(seconds / STEP) * STEP;
		legs.push({ stage, start: clock, end: clock + long });
		depths.push([from, to]);
		clock += long;
	};
	if (way === "under") push("submerge", 6, -AFLOAT, UNDER);
	const down = target > above;
	// Two to three minutes down to the deepest floor, with time to watch each band of water;
	// what changes as often as a train's view is the animals going by.
	for (const band of down ? bands : bands.toReversed()) {
		const top = Math.max(band.from, Math.min(above, target));
		const foot = Math.min(
			band.stage === "deep" ? Infinity : band.to,
			Math.max(above, target),
		);
		const seconds =
			way === "open" && band.stage === "shallow"
				? 40
				: between(next, band.seconds) *
					Math.min(
						1,
						Math.max(
							0.45,
							Math.log(foot / top) / Math.log(band.to / band.from) + 0.2,
						),
					);
		if (foot <= top * 1.02) continue;
		push(band.stage, seconds, down ? top : foot, down ? foot : top);
	}
	if (!legs.some((leg) => leg.stage !== "submerge"))
		push(target > MIDDLE_END ? "deep" : "middle", 40, above, target);
	// The legs after `submerge` run in steps of the logarithm of depth: the light changes as fast
	// in each band, and one band joins the next without a jolt.
	const open = legs.filter((leg) => leg.stage !== "submerge");
	function depthAt(t: number) {
		const i = Math.max(
			0,
			legs.findIndex((leg) => t <= leg.end),
		);
		if (t > legs.at(-1)!.end) return target;
		const leg = legs[i]!;
		const [a, b] = depths[i]!;
		const u = Math.min(1, Math.max(0, (t - leg.start) / (leg.end - leg.start)));
		if (leg.stage === "submerge") return a + (b - a) * smooth(u);
		const first = leg === open[0];
		const last = leg === open.at(-1);
		const eased =
			first && last ? smooth(u) : last ? 1 - (1 - u) ** 2 : first ? u * u : u;
		return Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * eased);
	}
	return { legs, end: clock, depthAt };
}

