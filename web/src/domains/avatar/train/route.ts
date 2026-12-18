import { createRandom } from "../backdrop-gl";

/** Metres and seconds throughout. The scenery is made and dropped in pieces of this length. */
export const CHUNK = 80;
/** Cruising speed, about 80 km/h; braking and pulling away; how long the train waits at a station. */
export const CRUISE = 22;
const BRAKE = 1.1;
const PULL = 0.9;
export const DWELL = 9;
/** The first event comes soon, so the theme shows what it does; later ones 40 to 100 seconds apart. */
const FIRST = [520, 900] as const;
const GAP = [900, 2200] as const;

export type EventKind = "station" | "river" | "tunnel";
/** One stretch of the line that is not plain town or country. A station's stop is its middle. */
export type LineEvent = { kind: EventKind; start: number; end: number };

/** A small integer hash: the same seed and index always give the same number. */
export function mix(seed: number, index: number) {
	let h =
		Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(index, 0xc2b2ae35);
	h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
	h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
	return (h ^ (h >>> 15)) >>> 0;
}

/** Smooth noise along the line, 0 to 1. */
export function noise(seed: number, x: number) {
	const i = Math.floor(x);
	const f = x - i;
	const a = mix(seed, i) / 4294967296;
	const b = mix(seed, i + 1) / 4294967296;
	const t = f * f * (3 - 2 * f);
	return a + (b - a) * t;
}

/**
 * The line passes through one landscape after another, each chosen at random and each as likely
 * as the others: the city, a residential suburb, the mountains, the fields and the sea. Each is a
 * few kilometres of the line, and the next one comes in over most of a kilometre.
 */
export const landscapes = [
	"city",
	"suburb",
	"mountains",
	"fields",
	"sea",
] as const;
export type Landscape = (typeof landscapes)[number];
/** How built-up, how hilly and how much by the sea each landscape is. */
const traits: Record<Landscape, { town: number; relief: number; sea: number }> =
	{
		city: { town: 0.85, relief: 0.05, sea: 0 },
		suburb: { town: 0.24, relief: 0.12, sea: 0 },
		mountains: { town: 0, relief: 0.82, sea: 0 },
		fields: { town: 0.03, relief: 0.08, sea: 0 },
		sea: { town: 0.08, relief: 0.28, sea: 1 },
	};
/** A landscape's length along the line, how far its ends wander, and how long the change takes. */
const STRETCH = 3600;
const WANDER = 1000;
const BLEND = 900;

function boundary(seed: number, k: number) {
	return k * STRETCH + (mix(seed + 41, k) / 4294967296 - 0.5) * WANDER;
}
function stretchOf(seed: number, k: number): Landscape {
	return landscapes[mix(seed + 40, k) % landscapes.length]!;
}
/** The landscape the line is in at x, and its traits there, blended where one gives way to the next. */
export function landscapeAt(seed: number, x: number) {
	let k = Math.floor(x / STRETCH);
	if (x < boundary(seed, k)) k--;
	else if (x >= boundary(seed, k + 1)) k++;
	const kind = stretchOf(seed, k);
	const smooth = (a: number, b: number, v: number) => {
		const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
		return t * t * (3 - 2 * t);
	};
	const before = 1 - smooth(-BLEND / 2, BLEND / 2, x - boundary(seed, k));
	const after = smooth(-BLEND / 2, BLEND / 2, x - boundary(seed, k + 1));
	const own = 1 - before - after;
	const a = traits[stretchOf(seed, k - 1)];
	const b = traits[kind];
	const c = traits[stretchOf(seed, k + 1)];
	const blend = (key: "town" | "relief" | "sea") =>
		before * a[key] + own * b[key] + after * c[key];
	return {
		kind,
		town: blend("town"),
		relief: blend("relief"),
		sea: blend("sea"),
	};
}

/** How hilly the land is along the line, 0 a plain to 1 among mountains. */
export function reliefAt(seed: number, x: number) {
	// Each landscape's hills rise and fall a little along its length.
	const wobble = 0.12 * (noise(seed + 21, x / 900) - 0.5);
	return Math.min(1, Math.max(0, landscapeAt(seed, x).relief + wobble));
}
/** How built-up the land would be without stations and tunnels. */
function townAt(seed: number, x: number) {
	const wobble = 0.1 * (noise(seed, x / 620) - 0.5);
	return Math.max(0, landscapeAt(seed, x).town + wobble);
}

/**
 * The line the train runs on: stations, rivers with bridges and tunnels one after another, never
 * overlapping, and how built-up the land is at every point. Tunnels go where the land is hilly,
 * stations where people live; all of it follows from the seed.
 */
export function createRoute(seed: number) {
	const events: LineEvent[] = [];
	const random = createRandom(mix(seed, 7));
	let cursor = FIRST[0] + random() * (FIRST[1] - FIRST[0]);
	function extend(until: number) {
		while (cursor < until) {
			const roll = random();
			const hills = reliefAt(seed, cursor + 200);
			const town = townAt(seed, cursor + 90);
			const kind: EventKind | null =
				hills > 0.5 && roll < 0.8
					? "tunnel"
					: town > 0.4 || roll < 0.18
						? "station"
						: roll < 0.55 && hills < 0.5
							? "river"
							: null;
			// Open country with nothing on the line for a while.
			if (!kind) {
				cursor += GAP[0] + random() * (GAP[1] - GAP[0]);
				continue;
			}
			const length =
				kind === "station"
					? 180
					: kind === "tunnel"
						? 160 + random() * (200 + 500 * hills)
						: 50 + random() * 110;
			events.push({ kind, start: cursor, end: cursor + length });
			cursor += length + GAP[0] + random() * (GAP[1] - GAP[0]);
		}
	}
	/** Events that reach into [from, to), in order. */
	function between(from: number, to: number) {
		extend(to + GAP[1]);
		const found: LineEvent[] = [];
		for (const event of events) {
			if (event.start >= to) break;
			if (event.end > from) found.push(event);
		}
		return found;
	}
	/** 0 is open country, 1 the middle of a city. Tunnels lie in the hills; stations in town. */
	function urbanity(x: number) {
		let value = townAt(seed, x);
		for (const event of between(x - 420, x + 420)) {
			const away = Math.max(event.start - x, x - event.end, 0);
			const near = 1 - Math.min(1, away / 420);
			if (event.kind === "tunnel") value *= 1 - 0.85 * near;
			if (event.kind === "station") value = Math.max(value, 0.62 * near);
		}
		return Math.min(1, Math.max(0, value * 1.45 - 0.04));
	}
	/** The next stop at or after `x`. */
	function nextStop(x: number) {
		for (let at = x; ; at += GAP[1] * 2) {
			for (const event of between(at, at + GAP[1] * 2))
				if (event.kind === "station") {
					const stop = (event.start + event.end) / 2;
					if (stop >= x) return stop;
				}
		}
	}
	return { seed, between, urbanity, nextStop };
}
export type Route = ReturnType<typeof createRoute>;

/**
 * Where the train is and how fast it goes: cruising, braking into each station so it stops at the
 * platform's middle, waiting there, and pulling away again.
 */
export function createRide(route: Route, start = 0) {
	let distance = start;
	let speed = CRUISE;
	let wait = 0;
	/** The stop the train stood at last; it pulls away from it without braking again. */
	let left = Number.NEGATIVE_INFINITY;
	return {
		get distance() {
			return distance;
		},
		get speed() {
			return speed;
		},
		/** True while the train stands at a platform. */
		get waiting() {
			return wait > 0;
		},
		step(seconds: number) {
			let dt = Math.min(Math.max(seconds, 0), 0.25);
			if (wait > 0) {
				wait -= dt;
				speed = 0;
				if (wait > 0) return;
				dt = -wait;
				wait = 0;
			}
			const stop = route.nextStop(Math.max(distance, left + 1));
			const ahead = stop - distance;
			const limit = Math.min(CRUISE, Math.sqrt(2 * BRAKE * Math.max(ahead, 0)));
			speed = speed < limit ? Math.min(limit, speed + PULL * dt) : limit;
			// The last metres are crawled, not approached for ever.
			const moved = Math.max(speed, ahead > 0 ? 0.6 : 0) * dt;
			if (moved >= ahead && ahead >= 0) {
				distance = stop;
				speed = 0;
				wait = DWELL;
				left = stop;
				return;
			}
			distance += moved;
		},
	};
}
export type Ride = ReturnType<typeof createRide>;
