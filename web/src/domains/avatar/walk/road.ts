import { mixSeed, random } from "../submarine/noise";
import type { Place, World } from "./world";

/**
 * The road, laid as the walk goes on: a point every `STEP` metres, each with where the road is,
 * which way it heads and how it bends and climbs. It is steered over the land: it keeps to the
 * lie of the ground, bends round spurs and bays, wanders a little for its own sake, and shies from
 * the sea and the far sides. Up a steep slope it cannot climb straight, so it goes in hairpins:
 * long legs across the slope, joined by tight turns.
 */
export const STEP = 2;
/** Half the road's width: two lanes of 2.75 m and a strip outside each edge line. */
export const HALF = 3.4;
/** Past the asphalt: the pavement or the ditch, and a strip beyond, as far as the ground stays at the road's level. */
export const VERGE = 2.8;
/**
 * Across the road beyond the asphalt. On its right (the walker's side): the gutter's apron, a kerb
 * and the pavement. On its left: the apron, then a ditch, open or with lids on.
 */
export const APRON = 0.3;
export const KERB = 0.15;
export const PAVEMENT = 2;
export const DITCH = 0.45;
/** How far the road leans into a bend at `p`: the fall across it for each metre. */
export const bankOf = (p: RoadPoint) => clamp(p.curve * 3.5, -0.06, 0.06);
/**
 * The road's surface `u` metres right of its centre at `p`, over the centre line's height: the
 * asphalt's crown and bank, out to its edge, and on the right the pavement up on its kerb.
 */
export function surfaceAt(p: RoadPoint, u: number) {
	const at = clamp(u, -HALF, HALF);
	const asphalt = 0.03 - 0.02 * Math.abs(at) - bankOf(p) * at;
	return u > HALF + APRON ? asphalt + KERB + 0.015 : asphalt;
}
/** How far out the road's hard edge is on `side` (1: its right, with the pavement). */
export const edgeOf = (side: number) =>
	side > 0 ? HALF + APRON + PAVEMENT + 0.1 : HALF + APRON + DITCH + 0.12;

export type RoadPoint = {
	s: number;
	x: number;
	z: number;
	y: number;
	/** Radians from +x towards +z. */
	heading: number;
	/** 1/m; positive bends towards +z (to the right going +x). */
	curve: number;
	grade: number;
	/** 1 inside a hairpin turn. */
	hairpin: number;
	/** The ground's own height under the centre line, before the road was built. */
	ground: number;
	/** 1 where the road crosses a dip on a bridge instead of an embankment. */
	bridge: number;
};

/** How far ahead the road looks when choosing its way. */
const LOOK = 36;
/** The choices of way it weighs, either side of straight on. */
const CHOICES = 15;
const WIDEST = 0.95;
/** How fast a bend tightens or eases: per metre (a clothoid, as real roads are laid). */
const EASE = 0.0011;
const HAIRPIN_EASE = 0.011;
/** The grade on the legs of hairpins, and round their turns. */
const LEG_GRADE = 0.095;
const TURN_GRADE = 0.06;
/** Cells of the index that finds the road near a point. */
const CELL = 24;

const wrap = (a: number) => {
	let r = a % (2 * Math.PI);
	if (r > Math.PI) r -= 2 * Math.PI;
	if (r < -Math.PI) r += 2 * Math.PI;
	return r;
};
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const cellKey = (ix: number, iz: number) => (ix + 50000) * 100000 + iz + 50000;

type Leg = {
	kind: "leg";
	/** Which way across the slope this leg goes: 1 towards +z. */
	dir: number;
	centre: number;
	half: number;
	/** The leg's heading, and the slope it climbs. */
	aim: number;
	slope: number;
	/** The hairpin at its end. */
	radius: number;
	/** Where the climb ends, along x. */
	end: number;
};
type Mode =
	{ kind: "free" } | Leg | (Omit<Leg, "kind"> & { kind: "turn"; next: Leg });

/** Higher than this over the ground, the road goes on a bridge. */
export const BRIDGE = 7;

/**
 * A leg across a slope rising `slope` for each metre along x. Each leg and its hairpin carry
 * the road forward up the slope; the leg's heading is chosen so that the road climbs as fast
 * as the slope rises: the shallower the slope, the more the legs point up it.
 */
function leg(
	draw: () => number,
	dir: number,
	slope: number,
	centre: number,
	end: number,
): Leg {
	const half = 45 + draw() * 55;
	const radius = 13 + draw() * 5;
	const length = 2 * half;
	const turn = Math.PI * radius;
	const forward =
		(LEG_GRADE * length + TURN_GRADE * turn - 2 * radius * slope) /
		(slope * length);
	const across = Math.asin(clamp(forward, 0, 0.55));
	return {
		kind: "leg",
		dir,
		centre,
		half,
		aim: dir * (Math.PI / 2 - across),
		slope,
		radius,
		end,
	};
}

/** The ground's height a little way along the road as it now bends. */
function aheadHeight(world: World, p: RoadPoint, curve: number) {
	let sum = 0;
	let weight = 0;
	for (const d of [8, 20, 34]) {
		const turn = p.heading + curve * d * 0.5;
		const x = p.x + Math.cos(turn) * d;
		const z = p.z + Math.sin(turn) * d;
		const w = 1 / d;
		sum += world.heightAt(x, z) * w;
		weight += w;
	}
	return sum / weight;
}

/**
 * How close (x, z) comes to the road laid up to point `newest`, from 0 (more than 40 m off) to 1
 * (on it): the legs of hairpins pass each other, a road wandering free should not.
 */
function crowding(
	index: Map<number, number[]>,
	at: (n: number) => RoadPoint | undefined,
	newest: number,
	x: number,
	z: number,
) {
	let closest = 40;
	for (
		let a = Math.floor((x - 40) / CELL);
		a <= Math.floor((x + 40) / CELL);
		a++
	)
		for (
			let b = Math.floor((z - 40) / CELL);
			b <= Math.floor((z + 40) / CELL);
			b++
		) {
			const list = index.get(cellKey(a, b));
			if (!list) continue;
			for (const n of list) {
				if (n > newest) continue;
				const q = at(n);
				if (q) closest = Math.min(closest, Math.hypot(q.x - x, q.z - z));
			}
		}
	return 1 - closest / 40;
}

export function createRoad(world: World, seed: number) {
	const draw = random(mixSeed(seed, 0x40ad));
	const points: RoadPoint[] = [];
	/** Points before this one have been let go; `points[0]` is number `dropped`. */
	let dropped = 0;
	const index = new Map<number, number[]>();
	let mode: Mode = { kind: "free" };
	/** The climb the hairpins went up last: once over it, the road does not start on it again. */
	let climbed: unknown;

	let aimed = 0;
	let smoothAim = 0;

	const startZ = 0;
	const first: RoadPoint = {
		s: 0,
		x: 0,
		z: startZ,
		y: world.heightAt(0, startZ),
		heading: 0,
		curve: 0,
		grade: 0,
		hairpin: 0,
		ground: 0,
		bridge: 0,
	};
	// Start at a height the road can keep: not under the sea, not far off the ground.
	first.y = Math.max(3, first.y);
	first.ground = world.heightAt(0, startZ);
	add(first);

	function add(point: RoadPoint) {
		points.push(point);
		const n = dropped + points.length - 1;
		const key = cellKey(Math.floor(point.x / CELL), Math.floor(point.z / CELL));
		let list = index.get(key);
		if (!list) index.set(key, (list = []));
		list.push(n);
	}

	const at = (n: number) => points[n - dropped];

	/** How badly heading `way` from `p` would serve: the ground ahead, the sea, the sides, going back. */
	function cost(
		p: RoadPoint,
		way: number,
		wander: number,
		prefer: number,
		place: Place,
	) {
		let total = 0;
		const reach = 0.085;
		for (const part of [0.5, 1]) {
			const d = LOOK * part;
			const x = p.x + Math.cos(way) * d;
			const z = p.z + Math.sin(way) * d;
			const h = world.heightAt(x, z);
			// Cutting or filling more than the road can climb in the distance.
			const over = Math.max(0, Math.abs(h - p.y) - reach * d) / 6;
			total += over * over * part;
			// Water.
			if (h < 3) total += 30 + (3 - h) * 4;
			// Its own way back: a road does not loop round onto itself.
			const crowd = crowding(index, at, dropped + points.length - 41, x, z);
			total += crowd * crowd * 150;
			if (part === 1) {
				// Keep near the walk's line; the far sides are the valley walls or the far mountains.
				total += (z / 230) ** 2 * 1.2 + Math.max(0, Math.abs(z) / 320 - 1) * 40;
				// Along a coast, keep to the shore: a little way in from the cliff's edge or the beach.
				if (place.sea > 0.3) {
					const inland = place.side * z + place.shore;
					total += ((inland - 45) / 70) ** 2 * 1.4 * place.sea;
				}
				// A level the region likes, if it has one (along the coast: the cliff tops).
				if (Number.isFinite(prefer)) {
					const reached = p.y + clamp(h - p.y, -reach * d, reach * d);
					total += ((reached - prefer) / 60) ** 2 * 0.35;
				}
			}
		}
		// On the whole the road goes on: turning back is costly, past a right angle very.
		const back = Math.abs(wrap(way));
		total += 0.5 * (1 - Math.cos(way)) + Math.max(0, back - 1.6) * 30;
		// A road with nothing to steer round still bends a little now and then.
		total += ((wrap(way - p.heading) - wander) / 0.55) ** 2 * 0.22;
		// And it does not change its mind every step.
		total += ((wrap(way - p.heading) - aimed) / 0.5) ** 2 * 0.12;
		return total;
	}

	function step() {
		const p = points[points.length - 1]!;
		const place = world.placeAt(p.x);
		let target = p.curve;
		let ease = EASE;
		let steepest = 0.085;
		let hairpin = 0;
		const limit = 1 / place.radius;

		if (mode.kind === "free") {
			// Up a steep slope: start the hairpins.
			const ahead = world.placeAt(p.x + 30).region;
			if (
				ahead.kind === "climb" &&
				ahead !== climbed &&
				ahead.end - p.x > 220 &&
				Math.abs(ahead.to - ahead.from) > 40
			) {
				climbed = ahead;
				const slope =
					Math.abs(ahead.to - ahead.from) / (ahead.end - ahead.start);
				mode = leg(
					draw,
					Math.sin(p.heading) >= 0 ? 1 : -1,
					slope,
					clamp(p.z, -40, 40),
					ahead.end,
				);
			}
		}
		if (mode.kind === "free") {
			const wander =
				place.wander *
				0.6 *
				(2 * world.noise(p.s / 150, 0.5, 1) -
					1 +
					0.5 * (2 * world.noise(p.s / 47, 2.5, 1) - 1));
			const prefer =
				place.sea > 0.5
					? place.cliff + 8 + 10 * world.noise(p.s / 300, 9, 2)
					: Number.NaN;
			const ahead = world.placeAt(p.x + LOOK * 0.8);
			let best = 0;
			let lowest = Number.POSITIVE_INFINITY;
			for (let i = 0; i < CHOICES; i++) {
				const turn = -WIDEST + (2 * WIDEST * i) / (CHOICES - 1);
				const c = cost(p, p.heading + turn, wander, prefer, ahead);
				if (c < lowest) {
					lowest = c;
					best = turn;
				}
			}
			aimed = best;
			smoothAim += (best - smoothAim) * 0.3;
			target = (2 * Math.sin(smoothAim)) / LOOK;
			// Out of a hairpin: unwind it as quickly as it was wound.
			if (Math.abs(p.curve) > limit) ease = HAIRPIN_EASE;
		} else if (mode.kind === "leg") {
			// Across the slope, at the heading that climbs it at the road's grade.
			target = clamp(wrap(mode.aim - p.heading) * 0.05, -1 / 40, 1 / 40);
			steepest = LEG_GRADE + 0.015;
			// Just out of a hairpin: straighten as quickly as it was wound, not past the leg's heading.
			if (Math.abs(p.curve) > limit) ease = HAIRPIN_EASE;
			const out = mode.dir * (p.z - mode.centre) > mode.half;
			const aligned = Math.abs(wrap(mode.aim - p.heading)) < 0.25;
			// Over the top (or the foot) of the slope: the road goes its own way again.
			if (aligned && p.x > mode.end - 40) {
				mode = { kind: "free" };
				aimed = 0;
				smoothAim = 0;
			} else if (out && aligned)
				mode = {
					...mode,
					kind: "turn",
					next: leg(draw, -mode.dir, mode.slope, mode.centre, mode.end),
				};
		}
		if (mode.kind === "turn") {
			// The hairpin: tighten fast, hold, and ease out onto the next leg the other way.
			hairpin = 1;
			steepest = TURN_GRADE;
			ease = HAIRPIN_EASE;
			const sign = -mode.dir;
			const left = wrap(mode.next.aim - p.heading) * sign;
			const unwind = (p.curve * p.curve) / (2 * HAIRPIN_EASE);
			if (left <= unwind + 0.02) {
				target = 0;
				// Onto the leg once straight: leaving a hairpin still wound swings the road past the leg.
				if (Math.abs(p.curve) < 0.004 || left < -0.3) mode = mode.next;
			} else target = sign / mode.radius;
		}

		const tightest = mode.kind === "turn" ? 1 / mode.radius : limit;
		target = clamp(target, -tightest, tightest);
		const curve = p.curve + clamp(target - p.curve, -ease * STEP, ease * STEP);
		const heading = p.heading + curve * STEP;
		const mid = p.heading + curve * STEP * 0.5;
		const x = p.x + Math.cos(mid) * STEP;
		const z = p.z + Math.sin(mid) * STEP;
		// The road's height follows the ground ahead, never steeper than its grade allows, and the
		// grade itself changes gently: crests and dips are rounded.
		let ground = aheadHeight(world, p, curve);
		if (place.sea > 0.2) ground = Math.max(ground, 3);
		const wanted = clamp((ground - p.y) / 26, -steepest, steepest);
		const grade =
			p.grade + clamp(wanted - p.grade, -0.0045 * STEP, 0.0045 * STEP);
		const y = p.y + grade * STEP;
		const under = world.heightAt(x, z);
		add({
			s: p.s + STEP,
			x,
			z,
			y,
			heading,
			curve,
			grade,
			hairpin,
			ground: under,
			bridge: y - under > BRIDGE ? 1 : 0,
		});
	}

	return {
		world,
		/** Lays the road at least as far as `s`. */
		extend(s: number) {
			while (points[points.length - 1]!.s < s) step();
		},
		/** Lets go of the road before `s`: nothing behind there is drawn any more. */
		forget(s: number) {
			const keep = Math.floor(s / STEP) - dropped;
			if (keep <= 0) return;
			for (const p of points.slice(0, keep)) {
				const key = cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
				const list = index.get(key);
				if (!list) continue;
				const rest = list.filter((n) => n >= dropped + keep);
				if (rest.length) index.set(key, rest);
				else index.delete(key);
			}
			points.splice(0, keep);
			dropped += keep;
		},
		get first() {
			return points[0]!;
		},
		get last() {
			return points[points.length - 1]!;
		},
		/** The point numbered `n` (s = n × STEP), while it is kept. */
		point: at,
		/** Where the road is at `s` along it, between its points. */
		at(s: number): RoadPoint {
			const f = s / STEP;
			const n = Math.floor(f);
			const a = at(n) ?? points[0]!;
			const b = at(n + 1) ?? a;
			const t = clamp(f - n, 0, 1);
			const turn = wrap(b.heading - a.heading);
			return {
				s,
				x: a.x + (b.x - a.x) * t,
				z: a.z + (b.z - a.z) * t,
				y: a.y + (b.y - a.y) * t,
				heading: a.heading + turn * t,
				curve: a.curve + (b.curve - a.curve) * t,
				grade: a.grade + (b.grade - a.grade) * t,
				hairpin: Math.max(a.hairpin, b.hairpin),
				ground: a.ground + (b.ground - a.ground) * t,
				bridge: Math.max(a.bridge, b.bridge),
			};
		},
		/** The numbers of the points kept in the index's cells over a box, in order. */
		inBox(minX: number, minZ: number, maxX: number, maxZ: number) {
			const found: number[] = [];
			for (let a = Math.floor(minX / CELL); a <= Math.floor(maxX / CELL); a++)
				for (
					let b = Math.floor(minZ / CELL);
					b <= Math.floor(maxZ / CELL);
					b++
				) {
					const list = index.get(cellKey(a, b));
					if (list) for (const n of list) found.push(n);
				}
			return found.sort((a, b) => a - b);
		},
	};
}
export type Road = ReturnType<typeof createRoad>;

/** Eight numbers a segment: ax, az, ay, bx, bz, by, bridge, the stretch it belongs to. */
export const SEGMENT = 8;
/** How far the road reshapes the ground beside it, at most. */
export const REACH = 84;
/**
 * From this far out the reshaped ground gives way to the land as it lies, all the way by REACH:
 * a cutting into a steep mountainside rises on as a steep slope (rock, see groundFragment), and
 * does not end in a wall where the road's reach does.
 */
const LETGO = 40;

/**
 * The road's segments near a box (by `stride` points: coarser for far ground), for working out the
 * ground of a whole tile at once. Segments in a row along the road share a stretch number.
 */
export function segmentsNear(
	road: Road,
	minX: number,
	minZ: number,
	maxX: number,
	maxZ: number,
	stride = 1,
) {
	const found = road.inBox(
		minX - REACH,
		minZ - REACH,
		maxX + REACH,
		maxZ + REACH,
	);
	const out: number[] = [];
	let stretch = 0;
	let previous = Number.NEGATIVE_INFINITY;
	for (const n of found) {
		const start = n - (n % stride);
		if (start === previous) continue;
		const a = road.point(start);
		const b = road.point(start + stride) ?? road.point(start + 1);
		if (!a || !b) continue;
		if (start - previous > stride * 4) stretch++;
		previous = start;
		out.push(
			a.x,
			a.z,
			a.y,
			b.x,
			b.z,
			b.y,
			Math.max(a.bridge, b.bridge),
			stretch,
		);
	}
	return new Float64Array(out);
}

/** Per stretch: the nearest distance, the road's height there, whether it is a bridge, which side. */
const nearest: [number, number, number, number][] = [];

/**
 * The ground once the road is built, from its `natural` height: at the road's level under the road
 * and its verges, with cuttings and embankments where the road runs into or above it; nothing
 * changed under a bridge but room for the deck. `widen` keeps coarse far ground clear of the road
 * by that much more. Returns the height, and sets `shaped.distance` to the nearest road's.
 */
export function shapeGround(
	segments: Float64Array,
	x: number,
	z: number,
	natural: number,
	widen = 0,
	shaped: { distance: number; level: number; side: number } = {
		distance: 0,
		level: 0,
		side: 1,
	},
) {
	nearest.length = 0;
	let stretch = -1;
	let best = Number.POSITIVE_INFINITY;
	let bestY = 0;
	let bestBridge = 0;
	let bestSide = 1;
	const limit = (REACH + 4) * (REACH + 4);
	for (let i = 0; i < segments.length; i += SEGMENT) {
		const ax = segments[i]!;
		const az = segments[i + 1]!;
		if (segments[i + 7] !== stretch) {
			if (best < Number.POSITIVE_INFINITY)
				nearest.push([best, bestY, bestBridge, bestSide]);
			stretch = segments[i + 7]!;
			best = Number.POSITIVE_INFINITY;
		}
		const dx = x - ax;
		const dz = z - az;
		if (dx * dx + dz * dz > limit) continue;
		const ex = segments[i + 3]! - ax;
		const ez = segments[i + 4]! - az;
		const t = clamp((dx * ex + dz * ez) / (ex * ex + ez * ez || 1), 0, 1);
		const d = Math.hypot(dx - ex * t, dz - ez * t);
		if (d < best) {
			best = d;
			bestY = segments[i + 2]! + (segments[i + 5]! - segments[i + 2]!) * t;
			bestBridge = segments[i + 6]!;
			// The road's right is +z when it heads +x.
			bestSide = ex * dz - ez * dx >= 0 ? 1 : -1;
		}
	}
	if (best < Number.POSITIVE_INFINITY)
		nearest.push([best, bestY, bestBridge, bestSide]);
	nearest.sort((a, b) => b[0] - a[0]);
	let h = natural;
	const edge = HALF + VERGE + widen;
	shaped.distance = Number.POSITIVE_INFINITY;
	shaped.level = h;
	for (const [distance, y, bridge, side] of nearest) {
		if (distance > REACH) continue;
		// A rounded shoulder where the verge meets the cut or the bank, not a crease.
		const past = distance - edge;
		const off =
			past <= -1 ? 0 : past >= 1 ? past : ((past + 1) * (past + 1)) / 4;
		// Under the road, its pavement and its ditch the ground keeps well down, clear of the banked
		// surface and the ditch's floor, and comes up to the verge's level across the gravel lip.
		const tuck = 0.45 * clamp((edgeOf(side) + 0.45 - distance) / 0.4, 0, 1);
		const level = y - 0.18 - tuck - widen * 0.1;
		// Under a bridge the ground stays as it lies, kept only clear of the deck.
		if (bridge) h = Math.min(h, level - 1.5 + off * 1.15);
		// Cuttings stand steeper than embankments.
		else {
			const kept =
				level + softClamp(h - level, -off * 0.7, off * 1.15, off * 0.6);
			const t = clamp((distance - LETGO) / (REACH - 2 - LETGO), 0, 1);
			h = kept + (h - kept) * t * t * (3 - 2 * t);
		}
		shaped.distance = distance;
		shaped.level = y;
		shaped.side = side;
	}
	return h;
}

/**
 * `v` kept between `low` and `high`, eased into them over about `ease`: the top of a cutting and
 * the foot of a bank round over into the land, not a fold.
 */
function softClamp(v: number, low: number, high: number, ease: number) {
	const k = Math.min(4, ease);
	if (k < 1e-3) return clamp(v, low, high);
	const below = (a: number, b: number) => {
		const t = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
		return b + (a - b) * t - k * t * (1 - t);
	};
	return -below(-below(v, high), -low);
}

/** The ground at one point once the road is built (see shapeGround). */
export function groundAt(road: Road, x: number, z: number) {
	const segments = segmentsNear(road, x, z, x, z);
	return shapeGround(segments, x, z, road.world.heightAt(x, z));
}
