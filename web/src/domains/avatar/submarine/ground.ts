import { fbm2, ridge2 } from "./noise";

/**
 * The shape of the sea floor around one dive's sight, as numbers the drawing gets as uniforms.
 * The height is in metres above `base`; the same formula is written in GLSL below.
 */
export type Ground = {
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
};

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** The volcano's cone: its height, foot and crater. */
export const VOLCANO = { height: 46, foot: 70, crater: 13, depth: 16 };
/** The cliff stands this far to the side of the way down, and is this tall. */
export const WALL = { near: 9, full: 16, height: 260 };

/** Metres above `ground.base` at (x, z). */
export function heightAt(ground: Ground, x: number, z: number) {
	const { seed, deep, centre, mode, flat, axis } = ground;
	const a1 = 1 + 0.8 * deep;
	const a2 = 1.6 + 3.4 * deep;
	let h =
		a1 * (fbm2(x / 16, z / 16, seed) * 2 - 1) +
		a2 * (ridge2(x / 75, z / 75, seed) - 0.35);
	const dx = x - centre[0];
	const dz = z - centre[1];
	const r = Math.hypot(dx, dz);
	h *= 0.12 + 0.88 * smooth(flat, flat + 28, r);
	if (mode === 1) {
		const u = Math.max(0, 1 - r / VOLCANO.foot);
		h +=
			VOLCANO.height * u ** 1.6 -
			VOLCANO.depth * (1 - smooth(VOLCANO.crater * 0.55, VOLCANO.crater, r)) +
			(fbm2(x / 7, z / 7, seed) * 2 - 1) * 2.5 * u;
	} else if (mode === 2) {
		const lateral =
			((x - ground.origin[0]) * -axis[1] + (z - ground.origin[1]) * axis[0]) *
			ground.side;
		h +=
			WALL.height * smooth(WALL.near, WALL.full, lateral) +
			(fbm2(x / 6, z / 6, seed) * 2 - 1) *
				5 *
				smooth(WALL.near - 2, WALL.near + 3, lateral);
	} else if (mode === 3) {
		const along = dx * axis[0] + dz * axis[1];
		const across = -dx * axis[1] + dz * axis[0];
		const t = Math.min(0, Math.max(-60, along));
		const d = Math.hypot(along - t, across);
		h += -3.5 * Math.exp((-d * d) / 45) + 1.4 * Math.exp(-((d - 9) ** 2) / 12);
	}
	return h;
}

/** The floor's height in the world at (x, z). */
export const floorAt = (ground: Ground, x: number, z: number) =>
	ground.base + heightAt(ground, x, z);

/** Uniforms: uGround0 (centre, base, mode), uGround1 (flat, deep, side), uGround2 (axis, origin), uSeed. */
export const groundGlsl = /* glsl */ `
uniform vec4 uGround0;
uniform vec4 uGround1;
uniform vec4 uGround2;
uniform uint uSeed;
float groundHeight(vec2 p) {
	float deep = uGround1.y;
	float a1 = 1.0 + 0.8 * deep;
	float a2 = 1.6 + 3.4 * deep;
	float h = a1 * (fbm2(p / 16.0, uSeed) * 2.0 - 1.0) + a2 * (ridge2(p / 75.0, uSeed) - 0.35);
	vec2 d = p - uGround0.xy;
	float r = length(d);
	h *= 0.12 + 0.88 * smoothstep(uGround1.x, uGround1.x + 28.0, r);
	int mode = int(uGround0.w + 0.5);
	vec2 axis = uGround2.xy;
	if (mode == 1) {
		float u = max(0.0, 1.0 - r / ${VOLCANO.foot.toFixed(1)});
		h += ${VOLCANO.height.toFixed(1)} * pow(u, 1.6)
			- ${VOLCANO.depth.toFixed(1)} * (1.0 - smoothstep(${(VOLCANO.crater * 0.55).toFixed(3)}, ${VOLCANO.crater.toFixed(1)}, r))
			+ (fbm2(p / 7.0, uSeed) * 2.0 - 1.0) * 2.5 * u;
	} else if (mode == 2) {
		vec2 o = p - uGround2.zw;
		float lateral = (o.x * -axis.y + o.y * axis.x) * uGround1.z;
		h += ${WALL.height.toFixed(1)} * smoothstep(${WALL.near.toFixed(1)}, ${WALL.full.toFixed(1)}, lateral)
			+ (fbm2(p / 6.0, uSeed) * 2.0 - 1.0) * 5.0 * smoothstep(${(WALL.near - 2).toFixed(1)}, ${(WALL.near + 3).toFixed(1)}, lateral);
	} else if (mode == 3) {
		float along = dot(d, axis);
		float across = -d.x * axis.y + d.y * axis.x;
		float t = clamp(along, -60.0, 0.0);
		float e = length(vec2(along - t, across));
		h += -3.5 * exp(-e * e / 45.0) + 1.4 * exp(-(e - 9.0) * (e - 9.0) / 12.0);
	}
	return h;
}
`;
