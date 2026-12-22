import { rangeHeight } from "./height";
import { mountainKinds } from "./kinds";
import { everywhere, type Stock } from "./layout";

/**
 * The mountains too far off to be drawn as ground: what is seen of them all the way round one
 * place, as a picture for each of three distances. The sky lays them behind the land.
 */

/** Pixels round the horizon and up from it, and the sine of the highest angle shown. */
export const AROUND = 4096;
export const UP = 72;
export const TOP = 0.076;
/** Metres from the place, the far mountains first. */
export const bands = [
	[17000, 24000],
	[12000, 17000],
	[8500, 12000],
] as const;
/** The land rises over this many metres from a distance's near edge, so that none is cut through. */
const RISE = 1800;
/** Metres of height for the whole range of a pixel's third number. */
export const HIGH = 1000;

export const skylineStock: readonly Stock[] = [
	{ kind: mountainKinds.range, seed: 41, cells: 512 },
	{ kind: mountainKinds.old, seed: 41, cells: 512 },
	{ kind: mountainKinds.wall, seed: 54, cells: 512 },
];
/** Lower than they are broad: far off they are a quiet edge under the sky. */
const layout = everywhere({
	seed: 977,
	cell: 4600,
	often: [0.5, 0.25, 0.25],
	size: [0.6, 1.05],
	tall: [0.24, 0.43],
});

/**
 * One distance's picture, four bytes a pixel, the horizon's row first: the way the ground faces,
 * to the right and up (it faces the eye with the rest), its height, and 255 where there is any.
 */
export function skylineBand(heights: readonly Float32Array[], band: number) {
	const [near, far] = bands[band]!;
	const out = new Uint8Array(AROUND * UP * 4);
	const land = (x: number, z: number) => {
		const t = Math.min(1, Math.max(0, (Math.hypot(x, z) - near) / RISE));
		return t * t * (3 - 2 * t) * rangeHeight(layout, heights, x, z);
	};
	for (let i = 0; i < AROUND; i++) {
		const angle = ((i + 0.5) / AROUND) * 2 * Math.PI;
		const x = Math.sin(angle);
		const z = -Math.cos(angle);
		let top = 0;
		const put = (row: number, pixel: readonly number[]) =>
			out.set(pixel, (row * AROUND + i) * 4);
		let last = [128, 255, 0, 0];
		for (let r: number = near; r < far && top < UP; r += 40) {
			const h = land(x * r, z * r);
			const reached = Math.min(UP, Math.round((h / r / TOP) * UP));
			if (reached <= top) continue;
			const e = 20;
			// To the right is (−z, x) here: along the horizon, clockwise seen from above.
			const right = (land(x * r - z * e, z * r + x * e) - h) / e;
			const away = (land(x * (r + e), z * (r + e)) - h) / e;
			const length = Math.hypot(right, 1, away);
			last = [
				Math.round(127.5 - (127.5 * right) / length),
				Math.round(255 / length),
				Math.min(255, Math.round((h / HIGH) * 255)),
				255,
			];
			while (top < reached) put(top++, last);
		}
		// Above the crest its own colour runs on, unseen, so that the edge keeps it when smoothed.
		last[3] = 0;
		while (top < UP) put(top++, last);
	}
	return out;
}

/**
 * For a sky's shader: `skylineAt` reads one distance's picture along `ray` (y up), `around` and
 * `up` being its angle round the horizon (from −z towards +x) and its sine over it.
 */
export const skylineGlsl = /* glsl */ `
uniform highp sampler2DArray uSkyline;
/** How far the pictures have come in, 0 to 1, and the way gone past them, metres. */
uniform float uSkylineShown;
uniform float uTravel;
/**
 * \`metres\`: how far off it passes; \`du\`, \`dv\`: how around and up change over a picture element.
 * Gives the ground's facing in the world, \`height\` its height, and \`cover\` 1 where there is any.
 */
vec3 skylineAt(int band, float metres, vec3 ray, float around, float up, vec2 du, vec2 dv, out float height, out float cover) {
	const float TURN = 6.2831853;
	// The nearer they are the faster they pass.
	float u = around / TURN + uTravel / (TURN * metres);
	vec4 m = textureGrad(uSkyline, vec3(u, up / ${TOP}, float(band)),
		vec2(du.x / TURN, dv.x / ${TOP}), vec2(du.y / TURN, dv.y / ${TOP}));
	float right = m.r * 2.0 - 1.0;
	float toward = sqrt(max(0.0, 1.0 - right * right - m.g * m.g));
	vec2 ahead = normalize(ray.xz + vec2(1e-5));
	height = m.b * ${HIGH}.0;
	cover = m.a;
	vec2 level = right * vec2(-ahead.y, ahead.x) - toward * ahead;
	return vec3(level.x, m.g, level.y);
}
`;
