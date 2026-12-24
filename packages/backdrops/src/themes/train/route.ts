import { createRandom } from "../../parts/backdrop-gl";
import type { TrainLandscape } from "./environment";
import { smooth } from "../../parts/vector";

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
 * as the others: the city, a residential suburb, the mountains, the fields, the sea and a stretch
 * of factories. Each is a few kilometres of the line, and the next one comes in over most of a
 * kilometre.
 */
export const landscapes = [
	"city",
	"suburb",
	"mountains",
	"fields",
	"sea",
	"industry",
] as const;
export type Landscape = (typeof landscapes)[number];
/** How built-up, how hilly, how much by the sea each landscape is, and how much of it is factories. */
type Traits = { town: number; relief: number; sea: number; works: number };
const traits: Record<Landscape, Traits> = {
	city: { town: 0.85, relief: 0.05, sea: 0, works: 0 },
	suburb: { town: 0.24, relief: 0.12, sea: 0, works: 0 },
	mountains: { town: 0, relief: 0.82, sea: 0, works: 0 },
	fields: { town: 0.03, relief: 0.08, sea: 0, works: 0 },
	sea: { town: 0.08, relief: 0.28, sea: 1, works: 0 },
	industry: { town: 0.5, relief: 0.04, sea: 0, works: 1 },
};
/** What rises high over the plain, so that hills and fields keep their distance from it. */
const tall = (kind: Landscape) => kind === "city" || kind === "industry";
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
export function landscapeAt(
	seed: number,
	x: number,
	only: TrainLandscape = "auto",
) {
	if (only !== "auto") return { kind: only, ...traits[only] };
	let k = Math.floor(x / STRETCH);
	if (x < boundary(seed, k)) k--;
	else if (x >= boundary(seed, k + 1)) k++;
	const kind = stretchOf(seed, k);
	const prevKind = stretchOf(seed, k - 1);
	const nextKind = stretchOf(seed, k + 1);
	const dPrev = x - boundary(seed, k);
	const dNext = x - boundary(seed, k + 1);
	const before = 1 - smooth(-BLEND / 2, BLEND / 2, dPrev);
	const after = smooth(-BLEND / 2, BLEND / 2, dNext);
	const own = 1 - before - after;
	const a = traits[prevKind];
	const b = traits[kind];
	const c = traits[nextKind];
	// Buffer transitions between city or factories and mountains/fields so nothing tall touches bare cliffs.
	const cityEdge = (other: Landscape) =>
		tall(kind) && (other === "mountains" || other === "fields");
	const mtnEdge = (other: Landscape) => kind === "mountains" && tall(other);
	const townBefore = cityEdge(prevKind)
		? 1 - smooth(-BLEND / 2, BLEND * 0.15, dPrev)
		: mtnEdge(prevKind)
			? 1 - smooth(-BLEND * 0.5, -BLEND * 0.05, dPrev)
			: before;
	const townAfter = cityEdge(nextKind)
		? smooth(-BLEND * 0.15, BLEND / 2, dNext)
		: mtnEdge(nextKind)
			? smooth(BLEND * 0.05, BLEND * 0.5, dNext)
			: after;
	const townOwn = Math.max(0, 1 - townBefore - townAfter);
	const reliefBefore = mtnEdge(prevKind)
		? 1 - smooth(-BLEND * 0.1, BLEND / 2, dPrev)
		: cityEdge(prevKind)
			? 1 - smooth(-BLEND / 2, -BLEND * 0.1, dPrev)
			: before;
	const reliefAfter = mtnEdge(nextKind)
		? smooth(-BLEND / 2, BLEND * 0.1, dNext)
		: cityEdge(nextKind)
			? smooth(BLEND * 0.1, BLEND / 2, dNext)
			: after;
	const reliefOwn = Math.max(0, 1 - reliefBefore - reliefAfter);
	const built = (key: "town" | "works") =>
		townBefore * a[key] + townOwn * b[key] + townAfter * c[key];
	return {
		kind,
		town: built("town"),
		relief:
			reliefBefore * a.relief + reliefOwn * b.relief + reliefAfter * c.relief,
		sea: before * a.sea + own * b.sea + after * c.sea,
		works: built("works"),
	};
}

/** So long are the parts a line by the sea all the way counts as one after another, and so far their ends wander. */
const SHORES = 3300;
/** The stretches by the sea that reach into [from, to), each with its number. */
export function shoresAt(
	seed: number,
	from: number,
	to: number,
	only: TrainLandscape = "auto",
) {
	if (only !== "auto" && only !== "sea") return [];
	const step = only === "sea" ? SHORES : STRETCH;
	const begins = (k: number) =>
		only === "sea"
			? k * SHORES + (mix(seed + 43, k) / 4294967296 - 0.5) * 500
			: boundary(seed, k);
	const found: { k: number; from: number; to: number }[] = [];
	for (let k = Math.floor(from / step) - 1; k * step - WANDER < to; k++) {
		if (only === "auto" && stretchOf(seed, k) !== "sea") continue;
		const own = { k, from: begins(k), to: begins(k + 1) };
		if (own.to > from && own.from < to) found.push(own);
	}
	return found;
}

/** How hilly the land is along the line, 0 a plain to 1 among mountains. */
export function reliefAt(
	seed: number,
	x: number,
	only: TrainLandscape = "auto",
) {
	// Each landscape's hills rise and fall a little along its length.
	const wobble = 0.12 * (noise(seed + 21, x / 900) - 0.5);
	return Math.min(1, Math.max(0, landscapeAt(seed, x, only).relief + wobble));
}
/** How built-up the land would be without stations and tunnels. */
function townAt(seed: number, x: number, only: TrainLandscape = "auto") {
	const wobble = 0.1 * (noise(seed, x / 620) - 0.5);
	return Math.max(0, landscapeAt(seed, x, only).town + wobble);
}

/**
 * The line the train runs on: stations, rivers with bridges and tunnels one after another, never
 * overlapping, and how built-up the land is at every point. Tunnels go where the land is hilly,
 * stations where people live; all of it follows from the seed.
 */
export function createRoute(seed: number, landscape: TrainLandscape = "auto") {
	const events: LineEvent[] = [];
	const random = createRandom(mix(seed, 7));
	let cursor = FIRST[0] + random() * (FIRST[1] - FIRST[0]);
	function extend(until: number) {
		while (cursor < until) {
			const roll = random();
			const hills = reliefAt(seed, cursor + 200, landscape);
			const town = townAt(seed, cursor + 90, landscape);
			const factories = landscapeAt(seed, cursor + 90, landscape).works > 0.5;
			const kind: EventKind | null = factories
				? // From a bridge the works behind stand in the open: no wall or shed on the banks.
					roll < 0.35
					? "station"
					: roll < 0.8
						? "river"
						: null
				: hills > 0.5
					? roll < 0.8
						? "tunnel"
						: roll < 0.88
							? "station"
							: null
					: town > 0.4 || roll < 0.18
						? "station"
						: roll < 0.55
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
		let value = townAt(seed, x, landscape);
		for (const event of between(x - 420, x + 420)) {
			const away = Math.max(event.start - x, x - event.end, 0);
			const near = 1 - Math.min(1, away / 420);
			if (event.kind === "tunnel") value *= 1 - 0.85 * near;
			if (event.kind === "station") value = Math.max(value, 0.62 * near);
		}
		return Math.min(1, Math.max(0, value * 1.45 - 0.04));
	}
	/** The next stop at or after `x`, or Infinity if none exists within 60 km. */
	function nextStop(x: number) {
		const limit = x + 60_000;
		for (let at = x; at <= limit; at += GAP[1] * 2) {
			for (const event of between(at, at + GAP[1] * 2))
				if (event.kind === "station") {
					const stop = (event.start + event.end) / 2;
					if (stop >= x) return stop;
				}
		}
		return Number.POSITIVE_INFINITY;
	}
	/** How much of the land at x is factories, 0 to 1. */
	const works = (x: number) => landscapeAt(seed, x, landscape).works;
	return { seed, landscape, between, urbanity, works, nextStop };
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
			const from = Math.max(distance, left + 1);
			// Braking from CRUISE takes ~220 m; only look 600 m ahead so riding never scans unboundedly.
			let stop = Number.POSITIVE_INFINITY;
			for (const event of route.between(from, from + 600)) {
				if (event.kind === "station") {
					const middle = (event.start + event.end) / 2;
					if (middle >= from) {
						stop = middle;
						break;
					}
				}
			}
			const ahead = stop - distance;
			const limit = Number.isFinite(ahead)
				? Math.min(CRUISE, Math.sqrt(2 * BRAKE * Math.max(ahead, 0)))
				: CRUISE;
			speed = speed < limit ? Math.min(limit, speed + PULL * dt) : limit;
			// The last metres are crawled, not approached for ever.
			const moved =
				Math.max(speed, Number.isFinite(ahead) && ahead > 0 ? 0.6 : 0) * dt;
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
