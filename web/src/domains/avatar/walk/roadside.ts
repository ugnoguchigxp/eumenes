import {
	APRON,
	BRIDGE,
	DITCH,
	edgeOf,
	HALF,
	KERB,
	PAVEMENT,
	STEP,
	segmentsNear,
	shapeGround,
	surfaceAt,
	type Road,
	type RoadPoint,
} from "./road";
import { builder, type V } from "./shapes";
import type { World } from "./world";

/**
 * One stretch of road as it is drawn: the road across (asphalt, kerb and pavement, gutters and
 * ditch), and what stands beside it. Guardrails where the
 * ground falls away (on the sea's cliffs, down a steep slope, round the outside of a hairpin), a
 * bridge's deck, parapets and piers over a dip, posts with reflectors along bends, a convex
 * mirror at each hairpin and a warning sign before it. Nothing else: no houses, no poles, no one.
 */
export type Stretch = {
	/** The stretch's points are relative to here. */
	x: number;
	z: number;
	asphalt: {
		position: Float32Array;
		normal: Float32Array;
		/** Across (metres, right positive), along (metres from a multiple of FOLD), whether the centre line is whole, bridge. */
		road: Float32Array;
		/** The band (Part), whether the ditch is lidded, how far down the ditch, whether the centre line is yellow. */
		edge: Float32Array;
		index: Uint32Array;
	};
	fixtures: {
		position: Float32Array;
		normal: Float32Array;
		colour: Float32Array;
		kind: Float32Array;
		index: Uint32Array;
	};
	/** Weeds in the road's cracks and joints (see weedsOf): where each stands and its seed; and where it grows (Grows). */
	weeds: { place: Float32Array; where: Float32Array };
};

/** How the shader lights a part (see fixtureFragment). */
export const Finish = { matt: 0, steel: 1, mirror: 2, reflector: 3 } as const;

/** Colours with grey in them, calm behind the figure. */
const colours = {
	rail: [0.78, 0.79, 0.78] as V,
	brownRail: [0.44, 0.36, 0.3] as V,
	post: [0.66, 0.67, 0.66] as V,
	concrete: [0.6, 0.59, 0.56] as V,
	darkConcrete: [0.47, 0.46, 0.44] as V,
	orange: [0.74, 0.5, 0.32] as V,
	reflector: [0.8, 0.56, 0.3] as V,
	white: [0.82, 0.82, 0.8] as V,
	sign: [0.76, 0.66, 0.36] as V,
	ink: [0.16, 0.16, 0.17] as V,
	grey: [0.5, 0.5, 0.5] as V,
};

const across = (p: RoadPoint): V => [
	-Math.sin(p.heading),
	0,
	Math.cos(p.heading),
];
const along = (p: RoadPoint): V => [
	Math.cos(p.heading),
	0,
	Math.sin(p.heading),
];

/** What a band across the road is: see roadFragment. */
export const Part = {
	asphalt: 0,
	apron: 1,
	kerb: 2,
	pavement: 3,
	ditch: 4,
	lip: 5,
} as const;
/** How the centre line is painted: broken white, whole yellow (no overtaking), whole white. */
export const Line = { broken: 0, yellow: 1, white: 2 } as const;

type Corner = {
	u: number;
	lift: number;
	part: number;
	line: number;
	lidded: number;
	/** How far down a ditch's wall or floor is, 0 at its top to 1 at its floor. */
	depth: number;
};

/**
 * A guardrail's W-beam across: 35 cm of steel pressed into two ridges that stand towards the road,
 * its edges turned back. Out (towards the road) and up, in metres, from its back at 0.55 m high.
 */
const BEAM: [number, number][] = [
	[-0.012, 0.55],
	...Array.from({ length: 13 }, (_, i): [number, number] => {
		const t = i / 12;
		return [0.045 * (0.5 - 0.5 * Math.cos(4 * Math.PI * t)), 0.555 + 0.34 * t];
	}),
	[-0.012, 0.9],
];

/**
 * The road's patterns along it repeat every FOLD metres (a whole number of every period the road's
 * shader draws: lids, grates, dashes, joints, patches), so a stretch's distances along the road
 * are given from a multiple of it and stay small enough for the GPU's numbers to be exact.
 */
export const FOLD = 10920;

/** Where the asphalt's own points lie across it. */
const asphalt = [-HALF, -2.4, -1.2, 0, 1.2, 2.4, HALF];

/**
 * The road across at `p`, as bands from its left edge to its right: the ditch (open, or with
 * lids on; always lidded on a bridge), the aprons of the gutters, the asphalt, the kerb and the
 * pavement, and either side a lip of gravel down to the verge. Lifts are over the centre line.
 */
function profileOf(
	p: RoadPoint,
	line: number,
	lidded: boolean,
): [Corner, Corner][] {
	const lid = lidded || p.bridge > 0;
	const corner = (
		u: number,
		lift: number,
		part: number,
		depth = 0,
	): Corner => ({
		u,
		lift,
		part,
		line,
		lidded: lid ? 1 : 0,
		depth,
	});
	const left = surfaceAt(p, -HALF);
	const right = surfaceAt(p, HALF);
	const bands: [Corner, Corner][] = [];
	const run = (part: number, ...corners: [number, number, number?][]) => {
		for (let i = 0; i + 1 < corners.length; i++) {
			const [u0, l0, d0] = corners[i]!;
			const [u1, l1, d1] = corners[i + 1]!;
			bands.push([corner(u0, l0, part, d0), corner(u1, l1, part, d1)]);
		}
	};
	// The left: lip, the ditch's outer edge and walls (flat lids when covered), the apron.
	const ditchOut = -(HALF + APRON + DITCH);
	const ditchIn = -(HALF + APRON);
	const floor = lid ? left - 0.02 : left - 0.42;
	run(Part.lip, [ditchOut - 0.52, -0.2], [ditchOut - 0.12, left - 0.05]);
	run(Part.ditch, [ditchOut - 0.12, left - 0.02], [ditchOut, left - 0.02]);
	// The ditch itself, open or covered: the shader tells them apart by `lidded`, which (unlike a
	// part's number) changes cleanly between two points.
	run(
		Part.ditch,
		[ditchOut, left - 0.02],
		[ditchOut, floor, 1],
		[ditchIn, floor, 1],
		[ditchIn, left - 0.02],
	);
	run(Part.apron, [ditchIn, left - 0.02], [-HALF, left]);
	run(
		Part.asphalt,
		...asphalt.map((u) => [u, surfaceAt(p, u)] as [number, number]),
	);
	// The right: apron, kerb, pavement, the pavement's back edge, lip.
	const kerb = HALF + APRON;
	const top = right + KERB;
	const back = HALF + APRON + PAVEMENT;
	run(Part.apron, [HALF, right], [kerb, right - 0.03]);
	run(Part.kerb, [kerb, right - 0.03], [kerb, top], [kerb + 0.18, top]);
	run(Part.pavement, [kerb + 0.18, top], [back, top + 0.03]);
	run(
		Part.kerb,
		[back, top + 0.03],
		[back + 0.1, top + 0.03],
		[back + 0.1, right - 0.12],
	);
	run(Part.lip, [back + 0.1, right - 0.12], [back + 0.5, -0.2]);
	return bands;
}

/**
 * The centre line at point `n`: broken white on the whole; whole yellow where overtaking is not
 * allowed, through hairpins and the bends before and after them and along some stretches; now and
 * then whole white.
 */
function lineAt(road: Road, n: number) {
	for (let k = -14; k <= 14; k += 2)
		if (road.point(n + k)?.hairpin) return Line.yellow;
	const zone = road.world.noise((n * STEP) / 900, 4.2, 5);
	if (zone > 0.64) return Line.yellow;
	if (zone > 0.56) return Line.white;
	return Line.broken;
}

/** Whether the ditch is covered along here: in stretches, as the road was built. */
function ditchLidded(world: World, p: RoadPoint) {
	return world.noise(p.s / 260, 7.5, 6) > 0.5;
}

/** Points of the stretch numbered `from` to `to` (inclusive), and some either side for what spans them. */
export function buildStretch(road: Road, from: number, to: number): Stretch {
	const world = road.world;
	const pad = 12;
	const points: (RoadPoint | undefined)[] = [];
	for (let n = from - pad; n <= to + pad; n++) points.push(road.point(n));
	const get = (n: number) => points[n - from + pad];
	const own = points
		.slice(pad, pad + to - from + 1)
		.filter(Boolean) as RoadPoint[];
	const origin = own[0] ?? road.last;
	const ox = Math.round(origin.x);
	const oz = Math.round(origin.z);
	const rel = (p: V): V => [p[0] - ox, p[1], p[2] - oz];
	const offset = (p: RoadPoint, side: number, out: number, up = 0): V =>
		rel([
			p.x + across(p)[0] * side * out,
			p.y + up,
			p.z + across(p)[2] * side * out,
		]);

	// The road across: the asphalt with its crown and bank, then either side what profileOf gives.
	const position: number[] = [];
	const normal: number[] = [];
	const roadInfo: number[] = [];
	const edgeInfo: number[] = [];
	const index: number[] = [];
	const profiles = own.map((p) => {
		const n = Math.round(p.s / STEP);
		return profileOf(p, lineAt(road, n), ditchLidded(world, p));
	});
	const fold = Math.floor((from * STEP) / FOLD) * FOLD;
	const bands = profiles[0]?.length ?? 0;
	for (let band = 0; band < bands; band++) {
		const first = position.length / 3;
		for (let i = 0; i < own.length; i++) {
			const p = own[i]!;
			const profile = profiles[i]!;
			const [a, b] = profile[band]!;
			const side = across(p);
			// The band's face, square to it across the road: up, or towards the road or away.
			// Bands run left to right, walls up or down: (−rise, across) faces out of the solid.
			const du = b.u - a.u;
			const dl = b.lift - a.lift;
			const l = Math.hypot(du, dl) || 1;
			const nu = -dl / l;
			const nv = du / l;
			for (const c of [a, b]) {
				position.push(
					...rel([p.x + side[0] * c.u, p.y + c.lift, p.z + side[2] * c.u]),
				);
				normal.push(side[0] * nu, nv, side[2] * nu);
				// Along the road from the stretch's own fold, so the numbers stay small (see FOLD).
				roadInfo.push(
					c.u,
					p.s - fold,
					c.line === Line.broken ? 0 : 1,
					p.bridge,
				);
				edgeInfo.push(
					c.part,
					c.lidded,
					c.depth,
					c.line === Line.yellow ? 1 : 0,
				);
			}
		}
		for (let i = 0; i + 1 < own.length; i++) {
			const v = first + i * 2;
			index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
		}
	}

	const out = builder();
	// The ground as the road (and any other leg of it near by) has left it.
	const kept = points.filter(Boolean) as RoadPoint[];
	const xs = kept.map((p) => p.x);
	const zs = kept.map((p) => p.z);
	const segments = kept.length
		? segmentsNear(
				road,
				Math.min(...xs) - 12,
				Math.min(...zs) - 12,
				Math.max(...xs) + 12,
				Math.max(...zs) + 12,
			)
		: new Float64Array();
	// Which side needs a rail: the ground falling away beyond the verge, or the outside of a hairpin.
	const railOf = (n: number, side: number) => {
		const p = get(n);
		if (!p || p.bridge) return false;
		const s = across(p);
		const beyond = edgeOf(side) + 4;
		const x = p.x + s[0] * side * beyond;
		const z = p.z + s[2] * side * beyond;
		const ground = shapeGround(segments, x, z, world.heightAt(x, z));
		if (p.y - ground > 2.6) return true;
		if (p.hairpin && Math.sign(p.curve) === -side) return true;
		return false;
	};
	const railFrom = (side: number) => {
		const raw = points.map((_, i) => railOf(from - pad + i, side));
		// Rails run whole: gaps under 16 m are closed, rails under 12 m left out.
		const kept = raw.map((_, i) =>
			raw.slice(Math.max(0, i - 4), i + 5).some(Boolean),
		);
		return kept.map(
			(_, i) =>
				kept.slice(Math.max(0, i - 3), i + 4).every(Boolean) ||
				(kept[i] && raw[i]),
		);
	};
	// Rails of one make for kilometres, then another's: where the make changes, one rail ends and
	// the next begins.
	const brownAt = (i: number) =>
		world.noise(Math.floor(((from - pad + i) * STEP) / 4000), 0.5, 3) > 0.62;
	const changes = (i: number) => i > 0 && brownAt(i) !== brownAt(i - 1);
	for (const side of [-1, 1]) {
		const rails = railFrom(side);
		let run: RoadPoint[] = [];
		/** Where in `points` the run began. */
		let began = 0;
		const flush = (ended: number) => {
			if (run.length >= 2) {
				const rail = brownAt(began) ? colours.brownRail : colours.rail;
				const base = edgeOf(side) + 0.15;
				const toward = run.map((p) => {
					const a = across(p);
					return [-a[0] * side, 0, -a[2] * side] as V;
				});
				// Where a rail begins or ends by itself, its beam bends away from the road.
				const opens = began > 0 && (!rails[began - 1] || changes(began));
				const closes =
					ended + 1 < points.length &&
					(!rails[ended + 1] || changes(ended + 1));
				const flare = (i: number) => {
					const k = Math.min(opens ? i : 99, closes ? run.length - 1 - i : 99);
					return k === 0 ? 0.32 : k === 1 ? 0.06 : 0;
				};
				const line = run.map((p, i) => offset(p, side, base + flare(i)));
				out.sweep(line, toward, BEAM, rail, Finish.steel);
				// A reflector on the beam's bolt line every 20 m, facing the way traffic comes.
				run.forEach((p, i) => {
					if (Math.round(p.s / STEP) % 10 !== 0 || flare(i)) return;
					out.disc(
						offset(p, side, base - 0.05, 0.725),
						along(p).map((c) => -c) as V,
						0.045,
						colours.reflector,
						Finish.reflector,
						8,
					);
				});
			}
			run = [];
		};
		for (let i = pad; i <= pad + to - from; i++) {
			const p = points[i];
			if (!p) continue;
			if (rails[i]) {
				if (run.length && changes(i)) flush(i - 1);
				if (!run.length) began = i;
				run.push(p);
				const n = from - pad + i;
				// Round posts every 4 m behind the beam, each with its bracket and cap. The stretch's
				// last point is the next one's first: what stands there, the next one makes.
				if (n % 2 === 0 && i < pad + to - from) {
					const post = edgeOf(side) + 0.15 + 0.13;
					out.pole(
						offset(p, side, post, -0.25),
						0.07,
						1.25,
						colours.post,
						Finish.steel,
						10,
						true,
					);
					out.box(
						offset(p, side, edgeOf(side) + 0.15 + 0.065, 0.64),
						along(p),
						0.1,
						0.11,
						0.17,
						colours.post,
						Finish.steel,
					);
				}
			} else if (run.length) flush(i - 1);
		}
		// A rail crossing into the next stretch goes on there from the same point.
		flush(pad + to - from);
	}

	// Bridges: the deck's sides and underside, a low kerb with a steel railing on it that the view
	// shows through, and piers down to the ground.
	let deck: RoadPoint[] = [];
	const flushDeck = () => {
		if (deck.length >= 2) {
			for (const side of [-1, 1]) {
				const facing = deck.map((p) => across(p).map((c) => c * side) as V);
				const inward = facing.map((f) => f.map((c) => -c) as V);
				const outer = deck.map((p) => offset(p, side, edgeOf(side) + 0.45));
				const inner = deck.map((p) => offset(p, side, edgeOf(side) - 0.1));
				out.band(outer, -1.5, 0.28, facing, colours.concrete, Finish.matt);
				out.band(inner, -0.05, 0.28, inward, colours.concrete, Finish.matt);
				out.ribbon(
					inner.map((p) => [p[0], p[1] + 0.28, p[2]] as V),
					outer.map((p) => [p[0], p[1] + 0.28, p[2]] as V),
					[0, 1, 0],
					colours.concrete,
					Finish.matt,
				);
				const rail = deck.map((p) => offset(p, side, edgeOf(side) + 0.2));
				out.band(rail, 1.02, 1.1, inward, colours.rail, Finish.steel);
				out.band(rail, 0.62, 0.67, inward, colours.rail, Finish.steel);
			}
			out.ribbon(
				deck.map((p) => offset(p, 1, edgeOf(1) + 0.45, -1.5)),
				deck.map((p) => offset(p, -1, edgeOf(-1) + 0.45, -1.5)),
				[0, -1, 0],
				colours.darkConcrete,
				Finish.matt,
			);
		}
		deck = [];
	};
	for (let i = pad; i <= pad + to - from; i++) {
		const p = points[i];
		if (p?.bridge) {
			deck.push(p);
			const n = from - pad + i;
			if (i < pad + to - from)
				for (const side of [-1, 1])
					out.box(
						offset(p, side, edgeOf(side) + 0.2, 0.28),
						along(p),
						0.07,
						0.07,
						0.82,
						colours.rail,
						Finish.steel,
					);
			if (
				n % 14 === 0 &&
				p.y - p.ground > BRIDGE * 0.6 &&
				i < pad + to - from
			) {
				const foot = rel([p.x, p.ground - 1, p.z]);
				out.box(
					foot,
					along(p),
					1.6,
					3.2,
					p.y - 1.5 - p.ground + 1,
					colours.concrete,
					Finish.matt,
				);
			}
		} else flushDeck();
	}
	flushDeck();

	// Along bends with no rail: white posts with a reflector on the outside of the bend.
	for (let i = pad; i < pad + to - from; i++) {
		const p = points[i];
		const n = from - pad + i;
		if (!p || p.bridge || n % 5 !== 0 || Math.abs(p.curve) < 1 / 180) continue;
		const side = -Math.sign(p.curve);
		if (railOf(n, side)) continue;
		const foot = offset(p, side, edgeOf(side) + 0.3, -0.15);
		out.pole(foot, 0.035, 0.95, colours.white, Finish.matt, 5);
		out.disc(
			[foot[0], foot[1] + 0.85, foot[2]],
			along(p).map((c) => -c) as V,
			0.045,
			colours.reflector,
			Finish.reflector,
			8,
		);
	}

	hairpinSigns(road, out, from, to, offset);

	return {
		x: ox,
		z: oz,
		asphalt: {
			position: new Float32Array(position),
			normal: new Float32Array(normal),
			road: new Float32Array(roadInfo),
			edge: new Float32Array(edgeInfo),
			index: new Uint32Array(index),
		},
		fixtures: out.finish(),
		weeds: weedsOf(own, rel),
	};
}

/** Where a weed grows: in a crack or a joint of something paved, or on the gravel beside it. */
export const Grows = { crack: 0, gravel: 1 } as const;

/** A number in [0, 1) for point `n` and `slot`, always the same. */
function chance(n: number, slot: number) {
	let h = Math.imul(n ^ Math.imul(slot + 1, 0x9e3779b1), 0x85ebca6b);
	h ^= h >>> 13;
	h = Math.imul(h, 0xc2b2ae35);
	h ^= h >>> 16;
	return (h >>> 0) / 4294967296;
}

/**
 * Weeds where the road's paving meets: at the foot of the kerb, at the pavement's back edge, where
 * the left apron meets the ditch, now and then in a crack along the asphalt's left edge, and on the
 * gravel lip beyond the ditch. Off bridges. Each is placed a little along the road from its point.
 */
function weedsOf(own: RoadPoint[], rel: (p: V) => V) {
	const place: number[] = [];
	const where: number[] = [];
	const lipIn = -(HALF + APRON + DITCH + 0.12);
	const lipOut = -(HALF + APRON + DITCH + 0.52);
	const left = (p: RoadPoint) => surfaceAt(p, -HALF);
	const right = (p: RoadPoint) => surfaceAt(p, HALF);
	// Across the road, how high above its centre line, how likely at a point, where it grows.
	const slots: [number, (p: RoadPoint) => number, number, number][] = [
		[HALF + APRON - 0.05, (p) => right(p) - 0.025, 0.32, Grows.crack],
		[
			HALF + APRON + PAVEMENT - 0.06,
			(p) => right(p) + KERB + 0.03,
			0.38,
			Grows.crack,
		],
		[
			// On the gravel behind the pavement's edging, clear of it: grass cannot stand in the stone.
			HALF + APRON + PAVEMENT + 0.16,
			// (The gravel falls from the edging's foot to the verge, see the lip in `bandsOf`.)
			(p) => 0.85 * (right(p) - 0.12) - 0.15 * 0.2,
			0.82,
			Grows.gravel,
		],
		[-(HALF + APRON) + 0.05, (p) => left(p) - 0.02, 0.34, Grows.crack],
		[-HALF + 0.07, (p) => surfaceAt(p, -HALF + 0.07), 0.06, Grows.crack],
		[
			(lipIn + lipOut) / 2,
			(p) => (left(p) - 0.05 - 0.2) / 2,
			0.85,
			Grows.gravel,
		],
		[lipOut + 0.05, () => -0.19, 0.8, Grows.gravel],
	];
	// The last point is the next stretch's first: its weeds are the next stretch's.
	for (const p of own.slice(0, -1)) {
		if (p.bridge) continue;
		const n = Math.round(p.s / STEP);
		const side = across(p);
		const ahead = along(p);
		slots.forEach(([u, lift, likely, grows], slot) => {
			if (chance(n, slot) > likely) return;
			const shift = (chance(n, slot + 10) - 0.5) * STEP;
			// Out on the gravel it strays to either side; behind the edging there is little room to.
			const room = grows === Grows.crack ? 0 : u > 0 ? 0.06 : 0.3;
			const wobble = (chance(n, slot + 20) - 0.5) * room;
			const at = rel([
				p.x + side[0] * (u + wobble) + ahead[0] * shift,
				p.y + lift(p) + p.grade * shift,
				p.z + side[2] * (u + wobble) + ahead[2] * shift,
			]);
			place.push(...at, chance(n, slot + 30));
			where.push(grows);
		});
	}
	return { place: new Float32Array(place), where: new Float32Array(where) };
}

/** Each hairpin: a convex mirror at its outside, and a warning sign 40 m before it. */
function hairpinSigns(
	road: Road,
	out: ReturnType<typeof builder>,
	from: number,
	to: number,
	offset: (p: RoadPoint, side: number, out: number, up?: number) => V,
) {
	for (let n = from; n < to; n++) {
		const p = road.point(n);
		if (!p) continue;
		const before = road.point(n - 1);
		const startsTurn = p.hairpin && before && !before.hairpin;
		if (startsTurn) {
			// The middle of the turn: where the mirror can show what comes round it.
			let m = n;
			while (road.point(m + 1)?.hairpin) m++;
			const apex = road.point(Math.round((n + m) / 2));
			if (apex) {
				const side = -Math.sign(apex.curve);
				const foot = offset(apex, side, edgeOf(side) + 0.5, -0.15);
				const facing = along(apex).map((c) => -c) as V;
				const tilted: V = [
					facing[0] - across(apex)[0] * side * 0.5,
					0,
					facing[2] - across(apex)[2] * side * 0.5,
				];
				const l = Math.hypot(tilted[0], tilted[2]);
				const face: V = [tilted[0] / l, 0, tilted[2] / l];
				out.pole(foot, 0.05, 2.75, colours.orange, Finish.steel);
				const centre: V = [
					foot[0] + face[0] * 0.06,
					foot[1] + 2.95,
					foot[2] + face[2] * 0.06,
				];
				out.disc(centre, face, 0.46, colours.orange, Finish.steel, 18);
				out.disc(
					[centre[0] + face[0] * 0.03, centre[1], centre[2] + face[2] * 0.03],
					face,
					0.4,
					colours.grey,
					Finish.mirror,
					18,
				);
			}
		}
		// The sign before a hairpin (or before a sharp bend), on the right.
		const ahead = road.point(n + 20);
		const aheadBefore = road.point(n + 19);
		if (ahead && aheadBefore && ahead.hairpin && !aheadBefore.hairpin) {
			const foot = offset(p, 1, edgeOf(1) + 0.4, -0.15);
			const facing = along(p).map((c) => -c) as V;
			out.pole(foot, 0.035, 2.0, colours.grey, Finish.steel, 6);
			const centre: V = [
				foot[0] + facing[0] * 0.05,
				foot[1] + 2.15,
				foot[2] + facing[2] * 0.05,
			];
			out.diamond(centre, facing, 0.42, colours.ink, Finish.matt);
			out.diamond(
				[centre[0] + facing[0] * 0.01, centre[1], centre[2] + facing[2] * 0.01],
				facing,
				0.38,
				colours.sign,
				Finish.matt,
			);
			// The bent arrow: up, and round the way the hairpin turns.
			const turn = Math.sign(ahead.curve);
			const right: V = [-facing[2], 0, facing[0]];
			const at = (r: number, u: number): V => [
				centre[0] + right[0] * r + facing[0] * 0.03,
				centre[1] + u,
				centre[2] + right[2] * r + facing[2] * 0.03,
			];
			// A U-turn arrow: up one side, over, and down the other with its head.
			const w = 0.032;
			const r0 = -turn * 0.11;
			const r1 = turn * 0.11;
			const bar = (l: number, r: number, b: number, t: number) =>
				out.quad(
					at(l, b),
					at(r, b),
					at(r, t),
					at(l, t),
					facing,
					colours.ink,
					Finish.matt,
				);
			bar(r0 - w, r0 + w, -0.22, 0.16);
			bar(Math.min(r0, r1) - w, Math.max(r0, r1) + w, 0.16 - 2 * w, 0.16);
			bar(r1 - w, r1 + w, -0.04, 0.16);
			out.quad(
				at(r1 - 0.075, -0.04),
				at(r1 + 0.075, -0.04),
				at(r1, -0.14),
				at(r1, -0.14),
				facing,
				colours.ink,
				Finish.matt,
			);
		}
	}
}
