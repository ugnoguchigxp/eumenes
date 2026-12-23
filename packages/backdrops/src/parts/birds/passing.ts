import { createRandom } from "../backdrop-gl";
import type { Atmosphere } from "../climate/atmosphere";
import { mix, smooth, type V } from "../vector";
import { birdKinds, birdNames, type BirdKind, type BirdName } from "./kinds";

/**
 * Which birds are about, and where: now and then some of one kind come into the picture, go by or
 * wheel for a while, and leave it again. Each way is chosen beforehand, over whatever stands below
 * it and never near the eye. Metres and seconds, +y up; headings turn from +x towards +z.
 */

type Flat = readonly [number, number];
type Span = readonly [number, number];

/** Who looks: where the eye is, the level way it looks, half the picture's width as an angle, and how it moves over the ground. */
export type Watcher = {
	eye: V;
	forward: Flat;
	half: number;
	velocity: Flat;
};
/** The country it looks over, as far as birds care. */
export type Haunt = {
	/** Each kind's share of those that come; one left out does not come. */
	birds: Partial<Record<BirdName, number>>;
	/** How lively the sky is, 0 (no more come) to 1. */
	lively: number;
	/** The top of what stands at (x, z): the ground, the water, roofs, woods. */
	top(x: number, z: number): number;
};
/** How a theme has them come. */
export type Passage = {
	/** Seconds from some coming to the next. */
	gap: Span;
	/** How many flocks at once. */
	most: number;
	/** Metres from the eye at which they are lost to sight. */
	reach: number;
	/** Their distances (`near` and `far` in ./kinds.ts) and their numbers, times this. */
	distance: number;
	crowd: number;
	/** How high they stand in the picture: height over the eye by distance from it. */
	slope: Span;
	/**
	 * The share of the eye's own way over the ground that they are carried along with it: an eye six
	 * times as fast as a bird would have each gone by in a moment. Those carried turn with it too, so
	 * that they go by as they were meant to, wherever it turns.
	 */
	along: number;
};

/** One bird now. */
export type Bird = {
	name: BirdName;
	/** The same from one picture to the next. */
	id: number;
	at: [number, number, number];
	heading: number;
	pitch: number;
	/** Leaning to its right. */
	bank: number;
	/** Its share of its real size: it shrinks away where it is lost to sight. */
	size: number;
	/** How far into its wingbeat and its glide it is, 0 to 1, and how much of the beat shows. */
	beat: number;
	glide: number;
	flap: number;
};

/** A flock's way: straight on for `before` seconds, `round` seconds of turning, straight on again. */
export type Way = {
	from: Flat;
	y: number;
	heading: number;
	speed: number;
	before: number;
	round: number;
	/** Radians a second. */
	turn: number;
	/** It never flies lower than this, for what stands below it. */
	low: number;
};
/** Where on its way it is after `t` seconds, and which way it heads. */
export function along(way: Way, t: number) {
	const { heading, speed, turn } = way;
	const before = Math.min(t, way.before);
	const round = Math.min(Math.max(t - way.before, 0), way.round);
	const after = Math.max(t - way.before - way.round, 0);
	const left = heading + turn * round;
	const straight = before * speed;
	const on = after * speed;
	let x = way.from[0] + Math.cos(heading) * straight;
	let z = way.from[1] + Math.sin(heading) * straight;
	if (round > 0) {
		const r = speed / turn;
		x += r * (Math.sin(left) - Math.sin(heading));
		z -= r * (Math.cos(left) - Math.cos(heading));
	}
	x += Math.cos(left) * on;
	z += Math.sin(left) * on;
	return { x, z, heading: left };
}

/** Radians past the picture's edge at which a flock is out of it. */
const EDGE = 0.07;
/** Whether something `x`, `z` from the eye is in the picture, or would be if it were not so far off. */
function insight(x: number, z: number, { forward, half }: Watcher, more = 0) {
	const ahead = x * forward[0] + z * forward[1];
	const aside = z * forward[0] - x * forward[1];
	return Math.abs(Math.atan2(aside, ahead)) < half + EDGE + more;
}

/** Seconds between the places of a way that are looked at, and the longest way looked for. */
const STEP = 0.5;
const LONGEST = 90;
/** The least time in the picture that is worth coming for. */
const SHORTEST = 2.5;

/**
 * Tries one way for a flock `wide` metres across: it comes from outside the picture (or from as far
 * as one sees), goes by a place in it, and leaves. Nothing if it would come too near, be gone at
 * once, or have to fly too high in the picture to clear what stands there.
 */
export function wayBy(
	kind: BirdKind,
	wide: number,
	watcher: Watcher,
	{ top }: Pick<Haunt, "top">,
	passage: Passage,
	random: () => number,
): Way | undefined {
	const { eye, forward, half, velocity } = watcher;
	const between = ([a, b]: Span) => a + (b - a) * random();
	const near = kind.near * passage.distance;
	const far = mix(near, kind.far * passage.distance, random() ** 1.3);
	const aside = (random() * 2 - 1) * 0.7 * half;
	const [c, s] = [Math.cos(aside), Math.sin(aside)];
	/** The place it goes by, from the eye. */
	const place = [
		(forward[0] * c - forward[1] * s) * far,
		(forward[1] * c + forward[0] * s) * far,
	] as const;
	const carry = [
		velocity[0] * passage.along,
		velocity[1] * passage.along,
	] as const;
	// Carried along, it heads more or less the same way as it is carried.
	const heading = passage.along
		? Math.atan2(velocity[1], velocity[0]) + (random() * 2 - 1) * 1.2
		: random() * Math.PI * 2;
	const { speed } = kind;
	const wheels = random() < kind.wheels;
	// (The wider a flock, the wider it wheels: its outermost have the longest way.)
	const turn =
		((random() < 0.5 ? -1 : 1) * speed) / (between(kind.round) + wide * 0.6);
	/** How the ground it wheels over goes by the eye. */
	const passing = [carry[0] - velocity[0], carry[1] - velocity[1]] as const;
	// Where the eye itself goes by, it wheels on the spot; else it comes, wheels, and leaves.
	const stays = wheels && Math.hypot(...passing) > 4;
	const by = stays
		? passing
		: ([
				passing[0] + Math.cos(heading) * speed,
				passing[1] + Math.sin(heading) * speed,
			] as const);
	/** Whether all within `round` metres of a place are out of the picture, or too far off to be seen. */
	const hidden = (x: number, z: number, round: number) => {
		const d = Math.hypot(x, z);
		return (
			d > passage.reach + round ||
			!insight(x, z, watcher, Math.atan(round / Math.max(d, 1)))
		);
	};
	/** How long before it is there it comes into sight. */
	let before = 0;
	const room = wide * 0.6 + (stays ? Math.abs(speed / turn) : 0);
	while (!hidden(place[0] - by[0] * before, place[1] - by[1] * before, room)) {
		before += STEP;
		if (before > LONGEST) return;
	}
	const from: [number, number] = [
		eye[0] + place[0] - by[0] * before,
		eye[2] + place[1] - by[1] * before,
	];
	if (stays) {
		// The place is the circle's middle.
		from[0] += Math.sin(heading) * (speed / turn);
		from[1] -= Math.cos(heading) * (speed / turn);
	}
	const way: Way = {
		from,
		y: 0,
		heading,
		speed,
		before: stays ? 0 : wheels ? before : Number.POSITIVE_INFINITY,
		round: stays
			? Number.POSITIVE_INFINITY
			: wheels
				? ((1 + random() * 2.5) * 2 * Math.PI) / Math.abs(turn)
				: 0,
		turn,
		low: 0,
	};
	let shown = 0;
	/** How long it has been out of the picture since. */
	let out = 0;
	const over: [number, number][] = [];
	for (let t = 0; t < LONGEST * 1.5 && out < 4; t += STEP) {
		const { x, z, heading } = along(way, t);
		const dx = x - eye[0] + passing[0] * t;
		const dz = z - eye[2] + passing[1] * t;
		if (Math.hypot(dx, dz) < near + wide / 2) return;
		if (!hidden(dx, dz, wide * 0.6)) {
			shown += STEP;
			out = 0;
		} else if (shown) out += STEP;
		if (t % (STEP * 3) === 0)
			for (const side of over.length % 2 ? [-1, 0, 0.5] : [-0.5, 0, 1]) {
				const aside = side * (wide + kind.apart) * 0.5;
				over.push([
					x + carry[0] * t - Math.sin(heading) * aside,
					z + carry[1] * t + Math.cos(heading) * aside,
				]);
			}
	}
	if (shown < SHORTEST) return;
	let highest = Number.NEGATIVE_INFINITY;
	for (const [x, z] of over) highest = Math.max(highest, top(x, z));
	way.low = highest + kind.clear + wide * 0.12;
	way.y = Math.max(eye[1] + far * between(passage.slope), way.low);
	// (To clear what stands there it may go a little higher than it would by itself.)
	if (way.y - eye[1] > far * passage.slope[1] * 1.25) return;
	return way;
}

/** How far from the eye something `d` metres off is put, that it may never be nearer than `near`. */
export function keptOff(d: number, near: number) {
	const soft = near * 1.4;
	return d >= soft ? d : near + (soft - near) * (d / soft) ** 2;
}

/** The share of birds that are about in this light and weather: they roost at night and sit out rain and snow. */
export function aboutIn({
	night,
	rain,
	snow,
	fog,
}: Pick<Atmosphere, "night" | "rain" | "snow" | "fog">) {
	const weather = Math.max(rain, snow);
	return (
		(1 - smooth(0.25, 0.6, night)) *
		(1 - smooth(0.2, 0.9, weather)) *
		(1 - 0.7 * smooth(0.3, 1, fog))
	);
}
/** How much of the winter it is, 0 to 1, for birds that only winter here (`season` as in ../climate). */
export const wintering = (season: number) =>
	smooth(0.35, 0.65, 0.5 + 0.5 * Math.cos((Math.PI * (season - 3.6)) / 2));

/** One of a flock: its place in it, how it sways about it, and what its wings do. */
type Member = {
	id: number;
	place: V;
	sway: readonly number[];
	flapping: boolean;
	/** Seconds until it changes. */
	left: number;
	flap: number;
	beat: number;
	glide: number;
	/** Metres over its place, and how fast that grows. */
	over: number;
	rise: number;
};
type Flock = {
	name: BirdName;
	kind: BirdKind;
	way: Way;
	/** Where the eye was when it came, and the way it looked. */
	since: V;
	yaw: number;
	/** Metres the eye has left it behind, if it is carried along. */
	gone: number;
	/** Metres it has made way for the eye, and how fast it does. */
	aside: [number, number];
	push: [number, number];
	/** It flies no lower than this now. */
	low: number;
	wide: number;
	t: number;
	seen: boolean;
	/** Seconds out of the picture. */
	out: number;
	bank: number;
	members: Member[];
};

/** Below this no more come. */
const DEAD = 0.05;
/** Ways tried in one picture, and seconds until the next when none would do. */
const TRIES = 1;
const AGAIN = 0.1;
/** The most birds at once. */
export const ROOM = 48;
/** The longest step, seconds: after a longer wait they go on from where they were. */
const LONG = 0.25;
/** How long before it would come too near a flock begins to make way, and its share of its speed that it does so at the most. */
const FORESEEN = 8;
const YIELD = 0.6;
/** Metres a second it climbs over what it was not known to meet, and comes down again. */
const CLIMB = 12;
const SINK = 2;

export function createPassing(passage: Passage, seed: number) {
	let random = createRandom(seed);
	const between = ([a, b]: Span) => a + (b - a) * random();
	let flocks: Flock[] = [];
	let due = between([2, 7]);
	let nearest = Number.POSITIVE_INFINITY;
	let looking: Watcher | undefined;
	let born = 0;

	function member(kind: BirdKind, i: number, many: number): Member {
		// In a loose line across the way, no two in one place.
		const row = (i - (many - 1) / 2) * kind.apart;
		return {
			id: born++,
			place: [
				-Math.abs(row) * 0.5 + (random() - 0.5) * kind.apart * 1.4,
				(random() - 0.5) * kind.apart * 0.7,
				row * 0.7 + (random() - 0.5) * kind.apart * 0.5,
			],
			sway: [0, 1, 2, 3].map(() => random() * 2 * Math.PI),
			flapping: random() < 0.5,
			left: random() * kind.flap[0],
			flap: 0.5,
			beat: random(),
			glide: random(),
			over: 0,
			rise: 0,
		};
	}

	function pick(birds: Haunt["birds"]) {
		const shares = birdNames.map((name) => Math.max(0, birds[name] ?? 0));
		const all = shares.reduce((sum, share) => sum + share, 0);
		if (all <= 0) return;
		let at = random() * all;
		return birdNames[
			shares.findIndex((share) => share > 0 && (at -= share) <= 0)
		];
	}

	function come(watcher: Watcher, haunt: Haunt) {
		const name = pick(haunt.birds);
		if (!name) return false;
		const kind = birdKinds[name];
		const there = flocks.reduce((sum, { members }) => sum + members.length, 0);
		const most = Math.round(kind.flock[1] * passage.crowd);
		const many = Math.min(
			ROOM - there,
			Math.round(between([kind.flock[0], most])),
		);
		if (many < 1) return false;
		const wide = many * kind.apart * 0.7;
		for (let i = 0; i < TRIES; i++) {
			const way = wayBy(kind, wide, watcher, haunt, passage, random);
			if (!way) continue;
			flocks.push({
				name,
				kind,
				way,
				since: watcher.eye,
				yaw: Math.atan2(watcher.forward[1], watcher.forward[0]),
				gone: 0,
				aside: [0, 0],
				push: [0, 0],
				low: way.low,
				wide,
				t: 0,
				seen: false,
				out: 0,
				bank: 0,
				members: Array.from({ length: many }, (_, k) => member(kind, k, many)),
			});
			return true;
		}
		return false;
	}

	function beat(m: Member, kind: BirdKind, dt: number) {
		m.left -= dt;
		if (m.left <= 0) {
			m.flapping = !m.flapping;
			m.left = between(m.flapping ? kind.flap : kind.rest);
		}
		m.flap = Math.min(
			1,
			Math.max(0, m.flap + ((m.flapping ? 1 : -1) * dt) / kind.ease),
		);
		m.beat = (m.beat + dt / kind.beat) % 1;
		m.glide = (m.glide + dt / 6) % 1;
		// Up while it beats its wings, down while it does not, and never far from its place.
		const toward = (m.flapping ? 1 : -1) * kind.rise - m.over * 0.4;
		m.rise += (toward - m.rise) * (1 - Math.exp(-dt / (kind.ease * 1.5)));
		m.over += m.rise * dt;
	}

	/** Where a flock is, or will be in `soon` seconds if the eye goes on as it does. */
	function placeOf(
		{ way, since, yaw, gone, aside, push, low, t }: Flock,
		{ eye, forward, velocity }: Watcher,
		soon = 0,
	) {
		const on = along(way, t + soon);
		const x = on.x + aside[0] + push[0] * soon;
		const z = on.z + aside[1] + push[1] * soon;
		if (!passage.along)
			return {
				x,
				y: Math.max(low, way.y),
				z,
				heading: Math.atan2(
					Math.sin(on.heading) * way.speed + push[1],
					Math.cos(on.heading) * way.speed + push[0],
				),
			};
		// Its way is one past the eye: it turns as the eye has turned since.
		const turned = Math.atan2(forward[1], forward[0]) - yaw;
		const [c, s] = [Math.cos(turned), Math.sin(turned)];
		const behind = gone + (1 - passage.along) * Math.hypot(...velocity) * soon;
		const dx = x - since[0] - Math.cos(yaw) * behind;
		const dz = z - since[2] - Math.sin(yaw) * behind;
		return {
			x: eye[0] + velocity[0] * soon + dx * c - dz * s,
			y: Math.max(low, way.y + (eye[1] - since[1]) * passage.along),
			z: eye[2] + velocity[1] * soon + dx * s + dz * c,
			heading: on.heading + turned,
		};
	}

	/** Has a flock turn aside in time where the eye does not go on as it did, and would come too near. */
	function makeWay(flock: Flock, watcher: Watcher, dt: number) {
		const { way, t, aside, push, kind, wide } = flock;
		const { eye, velocity } = watcher;
		const { x, z, heading } = along(way, t);
		const [dx, dz] = [x + aside[0] - eye[0], z + aside[1] - eye[2]];
		const vx = Math.cos(heading) * way.speed - velocity[0];
		const vz = Math.sin(heading) * way.speed - velocity[1];
		const round = t > way.before && t < way.before + way.round;
		const until = Math.min(
			Math.max(0, -(dx * vx + dz * vz) / Math.max(vx * vx + vz * vz, 1e-6)),
			round ? 1.5 : FORESEEN,
		);
		const [mx, mz] = [dx + vx * until, dz + vz * until];
		const miss = Math.hypot(mx, mz);
		const short = kind.near * passage.distance + wide / 2 - miss;
		const haste =
			short > 0 && miss > 1e-3
				? Math.min(YIELD * way.speed, short / Math.max(until, 1.5)) / miss
				: 0;
		const ease = 1 - Math.exp(-dt * 1.2);
		push[0] += (mx * haste - push[0]) * ease;
		push[1] += (mz * haste - push[1]) * ease;
		aside[0] += push[0] * dt;
		aside[1] += push[1] * dt;
	}

	/** Keeps a flock over what it comes to where its way was not looked at, for the eye has gone another way. */
	function keepOver(
		flock: Flock,
		watcher: Watcher,
		{ top }: Haunt,
		dt: number,
	) {
		let need = passage.along ? Number.NEGATIVE_INFINITY : flock.way.low;
		for (const soon of [0, 2, 4]) {
			const { x, z } = placeOf(flock, watcher, soon);
			need = Math.max(need, top(x, z) + flock.kind.clear + flock.wide * 0.12);
		}
		flock.low += Math.min(CLIMB * dt, Math.max(-SINK * dt, need - flock.low));
	}

	function birdOf(flock: Flock, m: Member, watcher: Watcher): Bird {
		const { kind, t } = flock;
		const { eye } = watcher;
		const { x, y, z, heading } = placeOf(flock, watcher);
		const [c, s] = [Math.cos(heading), Math.sin(heading)];
		const sway = (i: number, seconds: number) =>
			Math.sin((t * 2 * Math.PI) / seconds + m.sway[i]!) * kind.apart * 0.22;
		const ahead = m.place[0] + sway(0, 11);
		const aside = m.place[2] + sway(1, 8.5) + sway(2, 13);
		const at: [number, number, number] = [
			x + c * ahead - s * aside,
			y + m.place[1] + sway(3, 9.5) + m.over,
			z + s * ahead + c * aside,
		];
		const off = at.map((v, i) => v - eye[i]!);
		const d = Math.hypot(...off) || 1;
		const kept = keptOff(d, kind.near * passage.distance);
		if (
			insight(off[0]!, off[2]!, watcher, -2 * EDGE) &&
			Math.abs(off[1]!) < d * passage.slope[1]
		)
			nearest = Math.min(nearest, kept);
		if (kept !== d) off.forEach((v, i) => (at[i] = eye[i]! + (v / d) * kept));
		// It heads a little the way it sways.
		const drift =
			(Math.cos((t * 2 * Math.PI) / 8.5 + m.sway[1]!) *
				kind.apart *
				0.22 *
				2 *
				Math.PI) /
			8.5 /
			kind.speed;
		return {
			name: flock.name,
			id: m.id,
			at,
			heading: heading + drift,
			pitch: Math.atan2(m.rise, kind.speed),
			bank: flock.bank,
			size: 1 - smooth(passage.reach * 0.8, passage.reach, kept),
			beat: m.beat,
			glide: m.glide,
			flap: m.flap * m.flap * (3 - 2 * m.flap),
		};
	}

	return {
		/** `dt` seconds on: moves those that are about, lets go of those that have left, and has others come. */
		update(watcher: Watcher, haunt: Haunt, seconds: number) {
			looking = watcher;
			if (seconds <= 0) return;
			const dt = Math.min(seconds, LONG);
			const { eye, velocity } = watcher;
			for (const flock of flocks) {
				flock.t += dt;
				flock.gone += (1 - passage.along) * Math.hypot(...velocity) * dt;
				if (!passage.along) makeWay(flock, watcher, dt);
				keepOver(flock, watcher, haunt, dt);
				const { way, t, kind } = flock;
				const turning = t > way.before && t < way.before + way.round;
				const lean = turning
					? Math.atan((way.speed * way.turn) / 9.8) * 0.8
					: 0;
				flock.bank += (lean - flock.bank) * (1 - Math.exp(-dt * 1.8));
				for (const m of flock.members) beat(m, kind, dt);
				const { x, z } = placeOf(flock, watcher);
				const [dx, dz] = [x - eye[0], z - eye[2]];
				const d = Math.hypot(dx, dz);
				const shown =
					d < passage.reach + flock.wide &&
					insight(dx, dz, watcher, flock.wide / Math.max(d, 1));
				if (shown) flock.seen = true;
				flock.out = shown ? 0 : flock.out + dt;
			}
			// (One that has not come into the picture by now, for the eye has turned away, will not.)
			flocks = flocks.filter(({ seen, out }) => out < (seen ? 5 : 12));
			if (haunt.lively < DEAD || flocks.length >= passage.most) return;
			due -= dt * haunt.lively;
			if (due > 0) return;
			due = come(watcher, haunt) ? between(passage.gap) : AGAIN;
		},
		/** Those that are about, each kind's together, for who looked last. */
		birds(): Bird[] {
			nearest = Number.POSITIVE_INFINITY;
			const watcher = looking;
			if (!watcher) return [];
			return birdNames.flatMap((name) =>
				flocks
					.filter((flock) => flock.name === name)
					.flatMap((flock) =>
						flock.members.map((m) => birdOf(flock, m, watcher)),
					),
			);
		},
		/** Metres to the nearest one well inside the picture when they were last asked for; Infinity with none. */
		get nearest() {
			return nearest;
		},
		/** Lets all go, for another country. */
		clear(next = seed) {
			random = createRandom(next);
			flocks = [];
			due = between([2, 7]);
		},
	};
}
export type Passing = ReturnType<typeof createPassing>;
