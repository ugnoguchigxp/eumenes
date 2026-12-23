import { visionNoise } from "./patterns";

/**
 * Fire as it is, not as it is drawn: heat that is set free where something burns, is carried up by
 * the air it makes light, whirls, cools and goes out. Two small pictures hold it from one frame to
 * the next, the air's and the heat's; both lie before the eye and are carried along as the eye moves.
 *
 * - The air: Stam 1999 (stable fluids), and vorticity confinement of Fedkiw, Stam and Jensen 2001;
 *   on the screen itself as Guay, Colin and Egli 2011 do, whose few steps of pressure let the air
 *   give way, as it does towards and away from the eye.
 * - What the coarse air leaves out: curl noise (Bridson, Hourihan and Nordenstam 2007), finer again
 *   where the heat is carried, as Horvath and Geiger 2009 refine a coarse fire on the screen.
 * - Cooling by the fourth power of the heat, and the colour of glowing soot by Planck's law with an
 *   eye used to the fire: Nguyen, Fedkiw and Jensen 2002.
 */

/** Of the two pictures the fire is kept in, how high the air's is; and the heat's, at the most. */
const airHigh = 144;
const heatHigh = 540;
/** The two pictures' sizes for a picture of that size. */
export function fireSizes(width: number, height: number) {
	const of = (high: number) =>
		[Math.ceil((width / height) * high), high] as const;
	return {
		air: of(airHigh),
		heat: of(Math.min(heatHigh, Math.ceil(height / 2))),
	};
}

export const fireParts = /* glsl */ `
/** The air: how fast it goes, in heights of the picture a second; its pressure; the light of the heat near by. */
uniform sampler2D uAir;
/** The heat, 0 to 1 and a little over; and one over its depth, in metres. */
uniform sampler2D uHeat;
uniform vec2 uAirTexel;
/** The picture's width to its height. */
uniform float uAspect;
/** Seconds since the step before. */
uniform float uSince;
/** Where in the picture of the step before the same place was: uBack * (ndc, 1) + uShift * near. */
uniform mat3 uBack;
uniform vec3 uShift;
/** How large a metre is one metre before the eye, in heights of the picture. */
uniform float uMetre;

vec2 beforeAt(vec2 uv, float near) {
	vec3 p = uBack * vec3(uv * 2.0 - 1.0, 1.0) + uShift * near;
	return p.xy / max(p.z, 1e-4) * 0.5 + 0.5;
}
// How high flames reach that far off, in heights of the picture: far ones are taller than they were near by.
// (Whoever wants them as tall as they would be in the world says so before all this.)
#ifndef FIRE_REACH
#define FIRE_REACH(near) clamp(uMetre * 0.62 * sqrt(max(near, 0.0)), 0.05, 0.36)
#endif
float reachOf(float near) {
	return FIRE_REACH(near);
}
/** The curl of a noise, at eddies of size: it whirls and neither gathers nor thins. */
vec2 vCurl(vec2 at, float size, float time) {
	vec3 p = vec3(at / size, time);
	float e = 0.12;
	float o = vNoise(p);
	return vec2(vNoise(p + vec3(0.0, e, 0.0)) - o, o - vNoise(p + vec3(e, 0.0, 0.0))) / e;
}
`;

const alone = `${visionNoise}
uniform float uMoment;
${fireParts}`;

/** One step of the air: carried along by itself, lifted by the heat, and whirling. */
const airPicture = /* glsl */ `
${alone}
vec4 vision(vec2 uv) {
	vec2 t = uAirTexel;
	vec4 here = texture2D(uAir, uv);
	vec4 heat = texture2D(uHeat, uv);
	vec2 from = beforeAt(uv, heat.g) - here.xy * uSince / vec2(uAspect, 1.0);
	vec4 air = texture2D(uAir, from);
	vec2 v = air.xy;
	float reach = reachOf(heat.g);
	float rise = reach * 3.4;
	float hot = clamp(heat.r, 0.0, 1.0);
	// Hot air is light: it takes up the speed it is to rise at (Mueller's lift).
	v.y += (rise * hot - v.y) * min(1.0, uSince * (hot > 0.02 ? 12.0 * hot + 1.5 : 1.0));
	v.x *= exp(-uSince * 2.0);
	// Whirls, of a size that goes with the flames, that rise with them.
	float size = exp2(floor(log2(reach * 0.55) + 0.5));
	vec2 at = uv * vec2(uAspect, 0.6) - vec2(0.0, uMoment * rise * 0.35);
	vec2 whirl = vCurl(at, size, uMoment * 0.9) + 0.6 * vCurl(at + 7.3, size * 0.45, uMoment * 1.7);
	v += whirl * rise * uSince * (0.8 + 3.0 * hot);
	// What the coarse grid wears away of them is put back.
	vec4 l = texture2D(uAir, uv - vec2(t.x, 0.0)), r = texture2D(uAir, uv + vec2(t.x, 0.0));
	vec4 d = texture2D(uAir, uv - vec2(0.0, t.y)), u = texture2D(uAir, uv + vec2(0.0, t.y));
	vec4 ld = texture2D(uAir, uv - t), ru = texture2D(uAir, uv + t);
	vec4 lu = texture2D(uAir, uv + vec2(-t.x, t.y)), rd = texture2D(uAir, uv + vec2(t.x, -t.y));
	float curl = (r.y - l.y) - (u.x - d.x);
	float curlL = abs((here.y - ld.y) - (lu.x - ld.x)), curlR = abs((r.y - here.y) - (ru.x - rd.x));
	float curlD = abs((rd.y - ld.y) - (here.x - d.x)), curlU = abs((ru.y - lu.y) - (u.x - here.x));
	vec2 n = vec2(curlR - curlL, curlU - curlD);
	v += uSince * 6.0 * vec2(n.y, -n.x) / (length(n) + 1e-4) * curl;
	float light = max(hot * hot, mix((l.w + r.w + d.w + u.w) * 0.25, air.w, 0.3) * exp(-uSince * 5.0));
	return vec4(clamp(v, -2.0, 2.0), air.z * 0.6, light);
}
`;

/** The air's pressure evened out once more; its light spreads with it. */
const pressPicture = /* glsl */ `
${alone}
uniform float uStride;
vec4 vision(vec2 uv) {
	vec2 t = uAirTexel;
	vec4 here = texture2D(uAir, uv);
	vec4 l = texture2D(uAir, uv - vec2(t.x, 0.0)), r = texture2D(uAir, uv + vec2(t.x, 0.0));
	vec4 d = texture2D(uAir, uv - vec2(0.0, t.y)), u = texture2D(uAir, uv + vec2(0.0, t.y));
	float parts = (r.x - l.x + u.y - d.y) * 0.5;
	here.z = (l.z + r.z + d.z + u.z - parts) * 0.25;
	vec2 o = t * uStride;
	here.w = here.w * 0.4 + 0.15 * (texture2D(uAir, uv + vec2(o.x, o.y * 0.5)).w + texture2D(uAir, uv - vec2(o.x, o.y * 0.5)).w
		+ texture2D(uAir, uv + vec2(-o.x * 0.5, o.y)).w + texture2D(uAir, uv - vec2(-o.x * 0.5, o.y)).w);
	return here;
}
`;

/** The air flows from where it is pressed. */
const settlePicture = /* glsl */ `
${alone}
vec4 vision(vec2 uv) {
	vec2 t = uAirTexel;
	vec4 here = texture2D(uAir, uv);
	here.x -= (texture2D(uAir, uv + vec2(t.x, 0.0)).z - texture2D(uAir, uv - vec2(t.x, 0.0)).z) * 0.5;
	here.y -= (texture2D(uAir, uv + vec2(0.0, t.y)).z - texture2D(uAir, uv - vec2(0.0, t.y)).z) * 0.5;
	return here;
}
`;

/**
 * What burns is thin, and its flame is not: made as wide as goes with how far off it is, along uWay
 * and then across. Once a picture, and not where the heat is set free, whose few looks would leave
 * a band each.
 */
export const spreadPicture = /* glsl */ `
${alone}
uniform sampler2D uFuel;
uniform vec2 uWay;
vec4 vision(vec2 uv) {
	vec4 fuel = texture2D(uFuel, uv);
	for (int i = -12; i <= 12; i++) {
		vec2 off = uWay * float(i) / 12.0 * 0.36;
		vec4 other = texture2D(uFuel, uv + off * 0.06 / vec2(uAspect, 1.0));
		// Level for a good part of the way: the steps of the heat are not to show in it.
		other.r *= 1.0 - smoothstep(0.35, 1.0, length(off) / reachOf(other.g));
		if (other.r > fuel.r) fuel = other;
	}
	return fuel;
}
`;

/** One step of the heat: carried by the air, cooling, and set free anew by what burns (uFuel). */
const heatPicture = /* glsl */ `
${alone}
/** What burns there, and one over its depth. */
uniform sampler2D uFuel;
uniform vec2 uHeatTexel;
/**
 * Read sharper than the card does, or it would be a haze after a few steps: Catmull-Rom in five looks,
 * kept within what lies around, or its overshoot would ring (Selle et al. 2008 limit theirs so).
 */
vec4 heatAt(vec2 uv) {
	vec2 p = uv / uHeatTexel, c = floor(p - 0.5) + 0.5, f = p - c;
	vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
	vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
	vec2 w12 = w1 + w2, m = (c + w2 / w12) * uHeatTexel, a = (c - 1.0) * uHeatTexel, b = (c + 2.0) * uHeatTexel;
	vec4 sum = texture2D(uHeat, vec2(m.x, a.y)) * w12.x * w0.y + texture2D(uHeat, vec2(a.x, m.y)) * w0.x * w12.y
		+ texture2D(uHeat, m) * w12.x * w12.y
		+ texture2D(uHeat, vec2(b.x, m.y)) * w3.x * w12.y + texture2D(uHeat, vec2(m.x, b.y)) * w12.x * w3.y;
	sum /= w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
	vec2 near = c * uHeatTexel, far = (c + 1.0) * uHeatTexel;
	vec4 q = texture2D(uHeat, near), r = texture2D(uHeat, far);
	vec4 s = texture2D(uHeat, vec2(near.x, far.y)), t = texture2D(uHeat, vec2(far.x, near.y));
	return clamp(sum, min(min(q, r), min(s, t)), max(max(q, r), max(s, t)));
}
vec4 vision(vec2 uv) {
	vec2 aspect = vec2(uAspect, 1.0);
	vec2 v = texture2D(uAir, uv).xy;
	// A thin tongue rises through the air faster than so coarse an air can be seen to carry it.
	vec4 below = texture2D(uHeat, uv - (v + vec2(0.0, reachOf(texture2D(uHeat, uv).g))) * uSince / aspect);
	float near = max(below.g, texture2D(uHeat, uv - vec2(0.0, 3.0 * uHeatTexel.y)).g);
	float reach = reachOf(near);
	v.y += reach * (0.7 + 0.9 * min(below.r, 1.0));
	// The small whirls the air is too coarse for.
	float size = exp2(floor(log2(reach * 0.13) + 0.5));
	vec2 at = uv * vec2(uAspect, 0.6) - vec2(0.0, uMoment * reach * 1.4);
	v += (vCurl(at, size, uMoment * 2.6) + 0.5 * vCurl(at + 3.1, size * 0.5, uMoment * 4.0)) * reach * 0.42;
	vec2 from = beforeAt(uv, near) - v * uSince / aspect;
	vec4 heat = max(heatAt(from), 0.0);
	// It gives its heat away to its sides, and so runs out into a point.
	vec2 side = vec2(reach * 0.016 / uAspect, 0.0);
	float l = texture2D(uHeat, from - side).r, r = texture2D(uHeat, from + side).r;
	heat.r = mix(mix(heat.r, 0.5 * (l + r), min(0.6, uSince * 5.0)), min(heat.r, min(l, r)), min(0.8, uSince * 5.0));
	vec2 inside = step(vec2(0.0), from) * step(from, vec2(1.0));
	heat.r *= inside.x * inside.y;
	float y = min(heat.r, 1.2);
	heat.r = max(0.0, y - uSince * (0.62 + 1.5 * y * y * y * y));
	// What has gone by a thing that burns within the step is hot as well.
	vec4 fuel = texture2D(uFuel, uv);
	for (int i = 1; i <= 3; i++) {
		vec4 other = texture2D(uFuel, uv - v * uSince * float(i) / 4.0 / aspect);
		if (other.r > fuel.r) fuel = other;
	}
	fuel.r *= 0.77;
	return fuel.r > heat.r ? fuel : heat;
}
`;

/**
 * The colour of heat, 0 to 1 being 950 to 2150 kelvin: that of glowing soot, seen by an eye that has
 * got used to the fire. Planck's law through the eye's three curves, fitted by one exponential each.
 */
export const fireColour = /* glsl */ `
vec3 vSoot(float heat) {
	float t = 1.0 / mix(950.0, 2150.0, heat);
	float red = exp(23000.0 * (1.0 / 3000.0 - t));
	return red * 280.0 * vec3(1.0, exp(3750.0 * (1.0 / 3900.0 - t)), 0.09 * exp(12000.0 * (1.0 / 2200.0 - t)));
}
vec3 vExposed(vec3 light) {
	return pow(1.0 - exp(-light), vec3(1.0 / 1.35));
}
`;

/** The fire as it is seen: before it, its parts, its colour and what is seen of the noise. */
export const fireShown = /* glsl */ `
/** The heat there, and one over its depth: its finest rags are torn from it as it goes by. */
vec2 vFlameAt(vec2 uv) {
	float tall = reachOf(texture2D(uHeat, uv).g);
	vec2 high = uv * vec2(uAspect, 1.0) / tall - vec2(0.0, uMoment * 1.9);
	vec2 torn = vec2(vNoise(vec3(high * 9.0, uMoment * 2.0)), vNoise(vec3(high * 9.0 + 31.0, uMoment * 2.0))) - 0.5;
	vec2 heat = texture2D(uHeat, uv + torn * tall * 0.05).rg;
	// Within, it is strands that run along with it.
	float rag = vFbm(vec3(high * vec2(12.0, 3.2) + torn * 2.0, uMoment * 1.3));
	return vec2(clamp(heat.r + 0.12 - (1.5 - heat.r) * rag * 0.62, 0.0, 1.0) * smoothstep(0.01, 0.10, heat.r), heat.g);
}
vec3 vFlameLight(float heat) {
	return vSoot(heat) * smoothstep(0.05, 0.35, heat);
}
/** Sparks where it is light from the fire: in each square of the air at most one, that rises, sways and dies. */
vec3 vSparks(vec2 uv) {
	float sum = 0.0;
	for (int i = 0; i < 2; i++) {
		float k = float(i), cells = 9.0 + 6.0 * k;
		vec2 p = (uv * vec2(uAspect, 1.0) + 0.37 * k) * cells - vec2(0.0, uMoment * (1.5 + 0.4 * k));
		float own = vHash(floor(p) + 17.0 * k), life = fract(uMoment * (0.35 + 0.3 * own) + own * 7.0);
		vec2 to = vec2(0.5 + 0.3 * sin(uMoment * (1.5 + 2.0 * own) + own * 40.0), 0.5 + 0.25 * sin(own * 91.0 + uMoment));
		vec2 off = (fract(p) - to) * vec2(1.0, 0.45) / cells;
		float wide = 0.0011 + 0.0008 * fract(own * 53.0);
		sum += step(0.72, own) * sin(life * 3.1416) * smoothstep(wide * 1.6, wide * 0.3, length(off));
	}
	return vSoot(0.75) * sum * smoothstep(0.04, 0.3, texture2D(uAir, uv).w);
}
`;

/**
 * What is drawn for one step, in this order: each reads both of the fire's pictures and makes the
 * next one of the air, or of the heat. `stride`: how far apart its looks at the light are.
 */
export const fireDraws = [
	{ kind: "air", stride: 1 },
	...[1.5, 3, 4.5, 6].map((stride) => ({ kind: "press" as const, stride })),
	{ kind: "settle", stride: 1 },
	{ kind: "heat", stride: 1 },
] as const;
/** Before the first of the steps, each time: which ways what burns is made wide (spreadPicture). */
export const fuelWays = [
	[1, 0],
	[0, 1],
] as const;
export const firePictures = {
	air: airPicture,
	press: pressPicture,
	settle: settlePicture,
	heat: heatPicture,
};

/** What of the way to the next picture is gone at a step, and what the clock says then. */
type FireStep = { seconds: number; moment: number };
/**
 * The steps from the picture at `before` to the one at `clock`, in seconds; `anew` if it is to begin
 * with nothing: at first, and where the clock stands still, so that a still picture is always the
 * same. After a rest it goes on as if there had been none.
 */
export function fireSteps(clock: number, before?: number) {
	const since = before === undefined ? 0 : clock - before;
	const anew = since <= 0;
	const count = anew ? 44 : since > 1 / 36 ? 2 : 1;
	const seconds = anew ? 1 / 30 : Math.min(since, 1 / 12) / count;
	const steps: FireStep[] = Array.from({ length: count }, (_, i) => ({
		seconds,
		moment: clock - (count - 1 - i) * seconds,
	}));
	return { anew, steps };
}

/** Column by column, as the card takes them. */
type Nine = readonly number[];
/**
 * How a picture is seen. `out`: from a place in it (-1 to 1 each way, and 1) the way out into the
 * world to what is one metre before the eye; `eye`: where that is, in metres.
 */
export type Sight = { out: Nine; eye: readonly number[] };

const times = (a: Nine, [x, y, z]: readonly number[]) =>
	[0, 1, 2].map((i) => a[i]! * x! + a[i + 3]! * y! + a[i + 6]! * z!);
/** Of a matrix of three by three, column by column. */
export function inverse(m: readonly number[]) {
	const [a, b, c, d, e, f, g, h, i] = m as [
		...[number, number, number, number, number, number, number, number, number],
	];
	const by =
		1 / (a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e));
	return [
		e * i - f * h,
		c * h - b * i,
		b * f - c * e,
		f * g - d * i,
		a * i - c * g,
		c * d - a * f,
		d * h - e * g,
		b * g - a * h,
		a * e - b * d,
	].map((v) => v * by);
}
/** Where what is seen now was in the picture before: uBack and uShift of the fire. */
export function broughtBack(now: Sight, before: Sight) {
	const into = inverse(before.out);
	return {
		back: [0, 3, 6].flatMap((i) => times(into, now.out.slice(i, i + 3))),
		shift: times(
			into,
			now.eye.map((v, i) => v - before.eye[i]!),
		),
	};
}
/** How large a metre is one metre before the eye, in heights of the picture. */
export function metreIn({ out }: Sight) {
	return 0.5 / Math.hypot(out[3]!, out[4]!, out[5]!);
}
