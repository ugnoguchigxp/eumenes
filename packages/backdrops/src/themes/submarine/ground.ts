import type { Layout } from "../../parts/mountains";
import { fbm2, ridge2 } from "./noise";
import { reliefAt } from "./relief";

/**
 * The shape of the sea floor, as numbers the drawing gets as uniforms: the ground a sight stands
 * on, and the floor from one sight to the next with the hills between them (./relief.ts). The
 * same formulas are written in GLSL below.
 */

/** The ground of one sight. */
export type Ground = {
	/** The voyage's, so the sand is the same whichever sight it is reckoned from. */
	seed: number;
	/** The floor's mean height (negative: below the surface). */
	base: number;
	/** 0 for pale sand in shallow water, 1 for the grey mud of the deep. */
	deep: number;
	centre: readonly [number, number];
	/** 0 plain, 1 volcano, 2 cliff wall, 3 a furrow ploughed by something that came down. */
	mode: number;
	/** The ground is smoothed within this radius of the centre, so a sight stands on it. */
	flat: number;
	/** The way the boat came in (unit, in x and z). */
	axis: readonly [number, number];
	/** Which side of the way in the cliff stands, and a point on that way. */
	side: number;
	origin: readonly [number, number];
	/** No hill stands within `keep` metres of the line `line` metres either way along `axis`. */
	line: number;
	keep: number;
	/** Within this many metres of the centre the floor lies at `base`, whatever comes before or after. */
	clear: number;
};

/** The floor on the way from one sight to the next; the first of a dive from the surface has none before it. */
export type Floor = {
	layout: Layout;
	from?: Ground;
	to: Ground;
	/** Where one lies far below the other, metres the floor falls for each metre out from the higher; else 0. */
	steep: number;
};

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** The volcano's cone: its height, foot and crater. */
export const VOLCANO = { height: 46, foot: 70, crater: 13, depth: 16 };
/**
 * The cliff stands this far to the side of the way in, and is this tall. Past `long` metres either
 * way along it, it bends back from the way (`bend` metres for each metre squared), and it is gone
 * by the second of `ends`.
 */
export const WALL = {
	near: 9,
	full: 16,
	height: 260,
	long: 60,
	bend: 0.02,
	ends: [100, 180],
};
/** Metres over which the hills come up beside a sight. */
const RISES = 60;
/** The hills keep this deep, and stand whole where the floor lies this much deeper still. */
const TOPS = 12;
const WHOLE = 78;
const LEAST = 0.08;

/** How far the hills are let up over a floor at `base`: low in the shallows, never near the surface. */
const letUp = (base: number) =>
	Math.min(1, Math.max(LEAST, (-base - TOPS) / WHOLE));

/** Sand and mud, heaped by the water: metres, more in the deep. */
function rolling(seed: number, deep: number, x: number, z: number) {
	const a1 = 1 + 0.8 * deep;
	const a2 = 1.6 + 3.4 * deep;
	return (
		a1 * (fbm2(x / 16, z / 16, seed) * 2 - 1) +
		a2 * (ridge2(x / 75, z / 75, seed) - 0.35)
	);
}
/** How much of the sand's own shape is left round a sight. */
const levelled = ({ centre, flat }: Ground, x: number, z: number) =>
	0.12 +
	0.88 * smooth(flat, flat + 28, Math.hypot(x - centre[0], z - centre[1]));

/** What a sight's ground has that no other has: its cone, cliff or furrow. */
function featureAt(ground: Ground, x: number, z: number) {
	const { seed, centre, mode, axis } = ground;
	if (mode === 0) return 0;
	const dx = x - centre[0];
	const dz = z - centre[1];
	const r = Math.hypot(dx, dz);
	if (mode === 1) {
		const u = Math.max(0, 1 - r / VOLCANO.foot);
		if (u === 0) return 0;
		return (
			VOLCANO.height * u ** 1.6 -
			VOLCANO.depth * (1 - smooth(VOLCANO.crater * 0.55, VOLCANO.crater, r)) +
			(fbm2(x / 7, z / 7, seed) * 2 - 1) * 2.5 * u
		);
	}
	const along = dx * axis[0] + dz * axis[1];
	if (mode === 2) {
		const past = Math.max(0, Math.abs(along) - WALL.long);
		const lateral =
			((x - ground.origin[0]) * -axis[1] + (z - ground.origin[1]) * axis[0]) *
				ground.side -
			WALL.bend * past * past;
		const left = 1 - smooth(WALL.ends[0]!, WALL.ends[1]!, Math.abs(along));
		if (left === 0 || lateral < WALL.near - 2) return 0;
		return (
			left *
			(WALL.height * smooth(WALL.near, WALL.full, lateral) +
				(fbm2(x / 6, z / 6, seed) * 2 - 1) *
					5 *
					smooth(WALL.near - 2, WALL.near + 3, lateral))
		);
	}
	const across = -dx * axis[1] + dz * axis[0];
	const t = Math.min(0, Math.max(-60, along));
	const d = Math.hypot(along - t, across);
	return -3.5 * Math.exp((-d * d) / 45) + 1.4 * Math.exp(-((d - 9) ** 2) / 12);
}

/** Metres above `ground.base` at (x, z), round the sight itself, where no hill stands. */
export const heightAt = (ground: Ground, x: number, z: number) =>
	rolling(ground.seed, ground.deep, x, z) * levelled(ground, x, z) +
	featureAt(ground, x, z);

/** How much of the hills a sight lets stand at (x, z), 0 to 1. */
function hillsBy(ground: Ground, x: number, z: number) {
	const dx = x - ground.centre[0];
	const dz = z - ground.centre[1];
	const along = dx * ground.axis[0] + dz * ground.axis[1];
	const across = -dx * ground.axis[1] + dz * ground.axis[0];
	const d = Math.hypot(Math.max(0, Math.abs(along) - ground.line), across);
	return smooth(ground.keep, ground.keep + RISES, d);
}

/** How far (x, z) lies from the one sight's ground (0) toward the other's (1), and out from each. */
function between(from: Ground, to: Ground, x: number, z: number) {
	const a = Math.max(
		0,
		Math.hypot(x - from.centre[0], z - from.centre[1]) - from.clear,
	);
	const b = Math.max(
		0,
		Math.hypot(x - to.centre[0], z - to.centre[1]) - to.clear,
	);
	return { a, b, t: smooth(0, 1, a / Math.max(a + b, 1e-3)) };
}

/** The floor's mean height at (x, z) and how deep its colour is. */
function bedAt({ from, to, steep }: Floor, x: number, z: number) {
	if (!from) return { base: to.base, deep: to.deep };
	const { a, b, t } = between(from, to, x, z);
	const low = Math.min(from.base, to.base);
	return {
		base: mix(
			from.base > to.base ? Math.max(low, from.base - steep * a) : from.base,
			to.base > from.base ? Math.max(low, to.base - steep * b) : to.base,
			t,
		),
		deep: mix(from.deep, to.deep, t),
	};
}

/** The hills alone at (x, z), metres over the floor: what the boat's way is chosen by. */
export function hillsAt(floor: Floor, x: number, z: number) {
	const { from, to, layout } = floor;
	const stand =
		hillsBy(to, x, z) *
		(from ? hillsBy(from, x, z) : 1) *
		letUp(bedAt(floor, x, z).base);
	return stand > 0 ? stand * reliefAt(layout, x, z) : 0;
}

/** The floor's height in the world at (x, z). */
export function floorAt(floor: Floor, x: number, z: number) {
	const { from, to } = floor;
	const { base, deep } = bedAt(floor, x, z);
	return (
		base +
		rolling(to.seed, deep, x, z) *
			levelled(to, x, z) *
			(from ? levelled(from, x, z) : 1) +
		hillsAt(floor, x, z) +
		featureAt(to, x, z) +
		(from ? featureAt(from, x, z) : 0)
	);
}

/** The uniforms of `groundGlsl` for a floor; without a sight before it, its first mode is −1. */
export function groundValues({ from, to, steep }: Floor) {
	const of = (g: Ground) => ({
		uGround0: [g.centre[0], g.centre[1], g.base, g.mode],
		uGround1: [g.flat, g.deep, g.side, g.line],
		uGround2: [g.axis[0], g.axis[1], g.origin[0], g.origin[1]],
		uGround3: [g.keep, g.clear, steep, 0],
	});
	const none = of(to);
	none.uGround0[3] = -1;
	return [from ? of(from) : none, of(to)] as const;
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/**
 * The same floor for the shaders: `bedAt` its mean height and depth of colour, and `restAt` all of
 * its shape but the hills, metres over that; `hillsStand` is how much of the hills
 * (`massifs`, ../../parts/mountains) stands. [0] is the sight left behind, [1] the one ahead.
 */
export const groundGlsl = /* glsl */ `
uniform vec4 uGround0[2];
uniform vec4 uGround1[2];
uniform vec4 uGround2[2];
uniform vec4 uGround3[2];
uniform uint uSeed;
bool passed() { return uGround0[0].w > -0.5; }
vec2 bedAt(vec2 p) {
	vec2 to = vec2(uGround0[1].z, uGround1[1].y);
	if (!passed()) return to;
	vec2 from = vec2(uGround0[0].z, uGround1[0].y);
	float a = max(0.0, length(p - uGround0[0].xy) - uGround3[0].y);
	float b = max(0.0, length(p - uGround0[1].xy) - uGround3[1].y);
	float low = min(from.x, to.x);
	vec2 left = vec2(from.x > to.x ? max(low, from.x - uGround3[0].z * a) : from.x, from.y);
	vec2 right = vec2(to.x > from.x ? max(low, to.x - uGround3[0].z * b) : to.x, to.y);
	return mix(left, right, smoothstep(0.0, 1.0, a / max(a + b, 1e-3)));
}
float levelled(int i, vec2 p) {
	float flat_ = uGround1[i].x;
	return 0.12 + 0.88 * smoothstep(flat_, flat_ + 28.0, length(p - uGround0[i].xy));
}
float hillsBy(int i, vec2 p) {
	vec2 d = p - uGround0[i].xy;
	vec2 axis = uGround2[i].xy;
	float along = max(0.0, abs(dot(d, axis)) - uGround1[i].w);
	float across = -d.x * axis.y + d.y * axis.x;
	return smoothstep(uGround3[i].x, uGround3[i].x + ${f(RISES)}, length(vec2(along, across)));
}
float hillsStand(vec2 p, float base) {
	return hillsBy(1, p) * (passed() ? hillsBy(0, p) : 1.0) * clamp((-base - ${f(TOPS)}) / ${f(WHOLE)}, ${f(LEAST)}, 1.0);
}
float featureAt(int i, vec2 p) {
	int mode = int(uGround0[i].w + 0.5);
	if (mode <= 0) return 0.0;
	vec2 d = p - uGround0[i].xy;
	vec2 axis = uGround2[i].xy;
	float r = length(d);
	if (mode == 1) {
		float u = max(0.0, 1.0 - r / ${f(VOLCANO.foot)});
		if (u == 0.0) return 0.0;
		return ${f(VOLCANO.height)} * pow(u, 1.6)
			- ${f(VOLCANO.depth)} * (1.0 - smoothstep(${f(VOLCANO.crater * 0.55)}, ${f(VOLCANO.crater)}, r))
			+ (fbm2(p / 7.0, uSeed) * 2.0 - 1.0) * 2.5 * u;
	}
	float along = dot(d, axis);
	if (mode == 2) {
		vec2 o = p - uGround2[i].zw;
		float past = max(0.0, abs(along) - ${f(WALL.long)});
		float lateral = (o.x * -axis.y + o.y * axis.x) * uGround1[i].z - ${f(WALL.bend)} * past * past;
		float left = 1.0 - smoothstep(${f(WALL.ends[0]!)}, ${f(WALL.ends[1]!)}, abs(along));
		if (left == 0.0 || lateral < ${f(WALL.near - 2)}) return 0.0;
		return left * (${f(WALL.height)} * smoothstep(${f(WALL.near)}, ${f(WALL.full)}, lateral)
			+ (fbm2(p / 6.0, uSeed) * 2.0 - 1.0) * 5.0 * smoothstep(${f(WALL.near - 2)}, ${f(WALL.near + 3)}, lateral));
	}
	float across = -d.x * axis.y + d.y * axis.x;
	float e = length(vec2(along - clamp(along, -60.0, 0.0), across));
	return -3.5 * exp(-e * e / 45.0) + 1.4 * exp(-(e - 9.0) * (e - 9.0) / 12.0);
}
float restAt(vec2 p, float deep) {
	float rolled = (1.0 + 0.8 * deep) * (fbm2(p / 16.0, uSeed) * 2.0 - 1.0)
		+ (1.6 + 3.4 * deep) * (ridge2(p / 75.0, uSeed) - 0.35);
	rolled *= levelled(1, p) * (passed() ? levelled(0, p) : 1.0);
	return rolled + featureAt(1, p) + (passed() ? featureAt(0, p) : 0.0);
}
`;
