import { TILE } from "./ground";

/**
 * The open ocean's wind sea, after Tessendorf ("Simulating Ocean Water"): a random sea drawn in
 * the frequency domain from an oceanographic spectrum (JONSWAP, spread about the wind as
 * Mitsuyasu found), moved on in time by the waves' own speeds, and brought back to heights, sideways
 * shifts (so the crests come sharp) and slopes by an inverse FFT on the GPU every frame.
 *
 * Three patches of the sea, each a different size and turned against the others, so the patterns
 * never line up; each repeats a whole number of times across a tile of ground, turned or not (the
 * turns are by right triangles of whole sides), so the sea has no seam between tiles.
 */

/** Points along a side of each patch. */
export const FFT_SIZE = 128;
const G = 9.81;

export type Cascade = {
	/** Metres along a side. */
	size: number;
	/** How far it is turned, as the sides of a right triangle (cos, sin) = (a, b) / c. */
	turn: readonly [number, number, number];
	/** The wavelengths it holds, metres: from (longest) to (shortest). */
	from: number;
	to: number;
	/**
	 * Metres from the eye that its waves are drawn to one by one (fading out over the last
	 * third); past it, too small to tell apart, they are drawn as roughness only.
	 */
	reach: number;
	/** How strongly its waves show in the sea's light: the short ones less, so the sea does not look all ripples. */
	lit: number;
	/**
	 * How far the waves must have drawn the surface together to break (its Jacobian below this)
	 * and leave foam. At the spectrum's own height it hardly ever goes below 0.6, or 0.7 for the
	 * short waves: these are where about one point in ten breaks.
	 */
	breaks: number;
};

export const cascades: readonly Cascade[] = [
	{
		size: TILE / 16,
		turn: [1, 0, 1],
		from: 1e9,
		to: 4.5,
		reach: 1800,
		lit: 1,
		breaks: 0.8,
	},
	{
		size: TILE / 60,
		turn: [3, 4, 5],
		from: 4.5,
		to: 1.1,
		reach: 500,
		lit: 0.5,
		breaks: 0.85,
	},
];

/**
 * The foam the breaking waves leave: how fast it gathers (a second, for each 1 the surface is
 * drawn together past breaking), and the seconds in which it thins to a third. So about one point
 * in a hundred of the sea holds 1.3, one in ten 0.7, half of it under 0.25.
 */
export const seaFoam = { gathers: 7, lasts: 6.5 };

/**
 * The mean square slope (along both axes) of the wind's waves from `from` down to `to` metres
 * long: what they give as roughness where they are not drawn wave by wave.
 */
export function slopeBetween(from: number, to: number) {
	const w0 = Math.sqrt((G * 2 * Math.PI) / Math.min(from, 1e6));
	const w1 = Math.sqrt((G * 2 * Math.PI) / to);
	const n = 2000;
	let sum = 0;
	for (let i = 0; i < n; i++) {
		const w = w0 + ((w1 - w0) * (i + 0.5)) / n;
		sum += (w ** 4 / G ** 2) * jonswap(w);
	}
	return (sum * (w1 - w0)) / n;
}

/** The wind over the sea: metres a second, the reach it has blown over (metres) and its heading. */
export const seaWind = {
	speed: 15,
	fetch: 120000,
	angle: Math.atan2(0.33, 0.944),
};

/** How far the waves shift the water sideways toward their crests, as a share of the spectrum's: sharper crests. */
export const SEA_CHOP = 1.3;

/** The waves' speeds are rounded so the sea repeats exactly after this many seconds. */
export const SEA_PERIOD = 256;

/** ln Γ(x), Lanczos. */
function lnGamma(x: number): number {
	const c = [
		676.5203681218851, -1259.1392167224028, 771.32342877765313,
		-176.61502916214059, 12.507343278686905, -0.13857109526572012,
		9.9843695780195716e-6, 1.5056327351493116e-7,
	];
	if (x < 0.5)
		return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
	x -= 1;
	let a = 0.99999999999980993;
	const t = x + 7.5;
	for (let i = 0; i < 8; i++) a += c[i]! / (x + i + 1);
	return (
		0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a)
	);
}

/** JONSWAP: the sea's energy at angular frequency w, m² s. */
export function jonswap(w: number) {
	const { speed: u, fetch: f } = seaWind;
	const alpha = 0.076 * ((u * u) / (f * G)) ** 0.22;
	const peak = 22 * ((G * G) / (u * f)) ** (1 / 3);
	const sigma = w <= peak ? 0.07 : 0.09;
	const r = Math.exp(-((w - peak) ** 2) / (2 * sigma * sigma * peak * peak));
	return (
		((alpha * G * G) / w ** 5) * Math.exp(-1.25 * (peak / w) ** 4) * 3.3 ** r
	);
}

/** How the energy at w spreads about the wind (Mitsuyasu), for an angle d off it; over d it sums to 1. */
function spread(w: number, d: number) {
	const { speed: u, fetch: f } = seaWind;
	const peak = 22 * ((G * G) / (u * f)) ** (1 / 3);
	const sp = 11.5 * ((peak * u) / G) ** -2.5;
	const s = Math.max(
		1,
		w <= peak ? sp * (w / peak) ** 5 : sp * (w / peak) ** -2.5,
	);
	// ∫ cos^2s(d / 2) over a turn = 2 √π Γ(s + ½) / Γ(s + 1).
	const norm =
		Math.exp(lnGamma(s + 1) - lnGamma(s + 0.5)) / (2 * Math.sqrt(Math.PI));
	return norm * Math.abs(Math.cos(d / 2)) ** (2 * s);
}

/** A small seeded random source, the same sea for the same seed. */
function randomOf(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * The patch's starting sea in the frequency domain, FFT order: per point, h0(k) and the conjugate
 * of h0(-k), (re, im, re, im). Its heights' variance is the spectrum's over the patch's band.
 */
export function spectrumOf(cascade: Cascade, seed: number) {
	const n = FFT_SIZE;
	const random = randomOf(seed);
	const gauss = () => {
		const a = Math.max(random(), 1e-12);
		const b = random();
		const r = Math.sqrt(-2 * Math.log(a));
		return [
			r * Math.cos(2 * Math.PI * b),
			r * Math.sin(2 * Math.PI * b),
		] as const;
	};
	const dk = (2 * Math.PI) / cascade.size;
	const turn = Math.atan2(cascade.turn[1], cascade.turn[0]);
	const kFrom = (2 * Math.PI) / cascade.from;
	const kTo = (2 * Math.PI) / cascade.to;
	const h0 = new Float32Array(n * n * 2);
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++) {
			const [g1, g2] = gauss();
			const kx = (i < n / 2 ? i : i - n) * dk;
			const kz = (j < n / 2 ? j : j - n) * dk;
			const k = Math.hypot(kx, kz);
			if (k < kFrom || k >= kTo || k === 0) continue;
			const w = Math.sqrt(G * k);
			// Energy per unit of k (both axes): over ω and the angle, by dω/dk = g / 2ω and 1/k.
			const d = Math.atan2(kz, kx) + turn - seaWind.angle;
			const s = (jonswap(w) * spread(w, d) * (G / (2 * w))) / k;
			const amp = Math.sqrt((s * dk * dk) / 2);
			h0[(j * n + i) * 2] = (g1 * amp) / Math.SQRT2;
			h0[(j * n + i) * 2 + 1] = (g2 * amp) / Math.SQRT2;
		}
	const out = new Float32Array(n * n * 4);
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++) {
			const at = (j * n + i) * 2;
			const minus = (((n - j) % n) * n + ((n - i) % n)) * 2;
			out.set(
				[h0[at]!, h0[at + 1]!, h0[minus]!, -h0[minus + 1]!],
				(j * n + i) * 4,
			);
		}
	return out;
}

/**
 * One pass of the inverse FFT (Stockham, radix 2) along one axis, as the shader does it: the
 * value at output o, from the input `x` (re, im pairs), at the stage whose span is `span`.
 */
export function butterfly(x: Float64Array, o: number, span: number) {
	const n = x.length / 2;
	const low = o % span;
	const j = Math.floor(o / (2 * span)) * span + low;
	const sign = o % (2 * span) >= span ? -1 : 1;
	const angle = (Math.PI * low) / span;
	const [wr, wi] = [Math.cos(angle), Math.sin(angle)];
	const [ar, ai] = [x[2 * j]!, x[2 * j + 1]!];
	const [br, bi] = [x[2 * (j + n / 2)]!, x[2 * (j + n / 2) + 1]!];
	return [
		ar + sign * (wr * br - wi * bi),
		ai + sign * (wr * bi + wi * br),
	] as const;
}

const header = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

/** The sea at time t in the frequency domain: four complex spectra packed two by two, so each comes back real. */
export const evolveFragment = /* glsl */ `${header}
uniform sampler2D uStart;
uniform float uSize;
uniform float uTime;
layout(location = 0) out vec4 outA;
layout(location = 1) out vec4 outB;
vec2 mul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
/** a + i b, for spectra a and b of real fields. */
vec2 pack(vec2 a, vec2 b) { return vec2(a.x - b.y, a.y + b.x); }
void main() {
	ivec2 at = ivec2(gl_FragCoord.xy);
	vec2 n = vec2(at.x < ${FFT_SIZE / 2} ? at.x : at.x - ${FFT_SIZE}, at.y < ${FFT_SIZE / 2} ? at.y : at.y - ${FFT_SIZE});
	vec2 k = n * (6.2831853 / uSize);
	float kl = max(length(k), 1e-6);
	// Rounded to whole turns in the sea's period, so it repeats without a jump.
	float w0 = 6.2831853 / ${SEA_PERIOD}.0;
	float w = floor(sqrt(${G} * kl) / w0) * w0;
	float ph = w * uTime;
	vec2 e = vec2(cos(ph), sin(ph));
	vec4 s = texelFetch(uStart, at, 0);
	// Each wave runs along its k (as the swell does: e^{i(k·x - ωt)}), and the water moves toward
	// its crests, so they are sharp and the troughs broad (as a Gerstner wave's: x - k̂ A sin).
	vec2 h = mul(s.xy, vec2(e.x, -e.y)) + mul(s.zw, e);
	vec2 ih = vec2(-h.y, h.x);
	vec2 dx = ih * (k.x / kl);
	vec2 dz = ih * (k.y / kl);
	vec2 sx = ih * k.x;
	vec2 sz = ih * k.y;
	vec2 dxx = -h * (k.x * k.x / kl);
	vec2 dzz = -h * (k.y * k.y / kl);
	vec2 dxz = -h * (k.x * k.y / kl);
	outA = vec4(pack(dx, h), pack(dz, sx));
	outB = vec4(pack(sz, dxx), pack(dzz, dxz));
}
`;

export const butterflyFragment = /* glsl */ `${header}
uniform sampler2D uA;
uniform sampler2D uB;
uniform int uSpan;
uniform int uAcross;
layout(location = 0) out vec4 outA;
layout(location = 1) out vec4 outB;
vec2 mul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
void main() {
	ivec2 at = ivec2(gl_FragCoord.xy);
	int o = uAcross == 1 ? at.x : at.y;
	int low = o % uSpan;
	int j = (o / (2 * uSpan)) * uSpan + low;
	float side = (o % (2 * uSpan)) >= uSpan ? -1.0 : 1.0;
	ivec2 i0 = at;
	ivec2 i1 = at;
	if (uAcross == 1) { i0.x = j; i1.x = j + ${FFT_SIZE / 2}; } else { i0.y = j; i1.y = j + ${FFT_SIZE / 2}; }
	float angle = 3.14159265 * float(low) / float(uSpan);
	vec2 w = vec2(cos(angle), sin(angle));
	vec4 a0 = texelFetch(uA, i0, 0);
	vec4 a1 = texelFetch(uA, i1, 0);
	vec4 b0 = texelFetch(uB, i0, 0);
	vec4 b1 = texelFetch(uB, i1, 0);
	outA = vec4(a0.xy + side * mul(w, a1.xy), a0.zw + side * mul(w, a1.zw));
	outB = vec4(b0.xy + side * mul(w, b1.xy), b0.zw + side * mul(w, b1.zw));
}
`;

/**
 * The patch's fields for drawing: the shift (x, height, z) and the foam; and the slopes with their
 * squares, so a coarser level of the texture still knows how rough the sea it averages was.
 *
 * Foam, after Acerola's account of Tessendorf's waves: where the shift folds the surface in on
 * itself (its Jacobian goes below `uBias`, the crest breaking) foam is added, and everywhere it
 * fades by `uFade` a frame, so it lingers behind the breaking crests and thins out. It is
 * gathered for a sea of one roughness; drawing reads it more or less strongly by the sea's own.
 */
export const resolveFragment = /* glsl */ `${header}
uniform sampler2D uA;
uniform sampler2D uB;
uniform sampler2D uFoam;
uniform float uFade;
uniform float uAdd;
uniform float uBias;
uniform float uChop;
layout(location = 0) out vec4 outShift;
layout(location = 1) out vec4 outSlope;
void main() {
	ivec2 at = ivec2(gl_FragCoord.xy);
	vec4 a = texelFetch(uA, at, 0);
	vec4 b = texelFetch(uB, at, 0);
	// a: (dx, h), (dz, sx); b: (sz, dxx), (dzz, dxz).
	float jacobian = (1.0 + uChop * b.y) * (1.0 + uChop * b.z) - uChop * uChop * b.w * b.w;
	float foam = texelFetch(uFoam, at, 0).w * uFade + clamp(uBias - jacobian, 0.0, 1.0) * uAdd;
	outShift = vec4(a.x, a.y, a.z, min(foam, 4.0));
	outSlope = vec4(a.w, b.x, a.w * a.w, b.x * b.x);
}
`;

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/**
 * GLSL for drawing the sea from the patches: their textures, and where a point of the world falls
 * in each, turned to the patch, and a patch's vector turned back to the world.
 */
/**
 * How far from the eye the sea's waves are drawn, metres: whole near by, lower (to low of their
 * height) by near, and none by far, where the sea is roughness alone. Each step goes over long
 * enough that no line shows where it is.
 */
export const seaReach = { near: 450, low: 0.45, far: 1800 };

export const oceanSampleGlsl = /* glsl */ `
/** How much of the sea's waves show h metres from the eye (across the ground). */
float seaShown(float h) {
	return mix(1.0, ${f(seaReach.low)}, smoothstep(${f(seaReach.near / 3)}, ${f(seaReach.near)}, h))
		* (1.0 - smoothstep(${f(seaReach.far / 2)}, ${f(seaReach.far)}, h));
}
${cascades.map((_, i) => `uniform sampler2D uShift${i};\nuniform sampler2D uSlope${i};`).join("\n")}
${cascades
	.map(({ size, turn: [a, b, c] }, i) => {
		const cs = a / c;
		const sn = b / c;
		return `vec2 seaAt${i}(vec2 p) { return vec2(dot(p, vec2(${f(cs)}, ${f(sn)})), dot(p, vec2(${f(-sn)}, ${f(cs)}))) / ${size.toFixed(6)}; }
vec2 seaBack${i}(vec2 v) { return vec2(v.x * ${f(cs)} - v.y * ${f(sn)}, v.x * ${f(sn)} + v.y * ${f(cs)}); }`;
	})
	.join("\n")}
/**
 * The wind sea's shift at p (x, height, z, metres), each patch read no finer than a grid
 * size metres across can hold, and not at all where that averages it away.
 */
vec3 seaShift(vec2 p, float size, float amount) {
	vec3 d = vec3(0.0);
	${cascades
		.map(
			({ size }, i) => `if (size < ${(size / 2).toFixed(3)}) {
		vec4 s = textureLod(uShift${i}, seaAt${i}(p), log2(max(2.0 * size / ${(size / FFT_SIZE).toFixed(6)}, 1.0)));
		d += vec3(seaBack${i}(s.xz).x, s.y, seaBack${i}(s.xz).y);
	}`,
		)
		.join("\n\t")}
	// The water shifts sideways no farther than at the spectrum's own height, so a high sea's
	// crests sharpen without folding over.
	return d * vec3(min(amount, 1.0), amount, min(amount, 1.0));
}
`;
