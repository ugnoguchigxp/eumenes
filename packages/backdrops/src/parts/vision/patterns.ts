/** Noise of one, two and three places, 0 to 1. */
export const visionNoise = /* glsl */ `
float vHash(vec2 p) {
	vec3 q = fract(vec3(p.xyx) * 0.1031);
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}
float vHash3(vec3 p) {
	p = fract(mod(p, 1024.0) * 0.1031);
	p += dot(p, p.zyx + 31.32);
	return fract((p.x + p.y) * p.z);
}
float vNoise(vec3 p) {
	vec3 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	vec2 o = vec2(1.0, 0.0);
	return mix(
		mix(mix(vHash3(i), vHash3(i + o.xyy), f.x), mix(vHash3(i + o.yxy), vHash3(i + o.xxy), f.x), f.y),
		mix(mix(vHash3(i + o.yyx), vHash3(i + o.xyx), f.x), mix(vHash3(i + o.yxx), vHash3(i + o.xxx), f.x), f.y),
		f.z);
}
float vFbm(vec3 p) {
	return 0.55 * vNoise(p) + 0.28 * vNoise(p * 2.03 + 7.1) + 0.17 * vNoise(p * 4.1 + 3.7);
}
`;

/**
 * What the visions are painted with, for three.js and plain WebGL 2 alike, on the figure as well as
 * on the backdrops. Everything lies on the things themselves, in metres: it neither swims over them
 * nor sticks to the screen.
 *
 * Sizes go by powers of two, so that the signs stay about as large in the picture however far off
 * they are (Bénard, Bousseau and Thollot 2009, "Dynamic Solid Textures"). Signs laid over each other
 * in two sizes cannot be read, so whole patches change over instead, one by one.
 */
export const visionPatterns = /* glsl */ `
${visionNoise}
/**
 * Where on a net this is, in squares. The place comes in two parts to stay exact: high is a multiple
 * of 512, so that only a square larger than that has a share of it left over.
 */
vec3 vOnNet(vec3 low, vec3 high, vec3 cell) {
	return low / cell + step(700.0, cell) * fract(high / cell);
}
/** Which of its squares. */
vec2 vSquare(vec2 low, vec2 high, vec2 cell) {
	vec2 whole = floor(high / cell + mix(vec2(0.5), vec2(0.001), step(700.0, cell)));
	return mod(floor(vOnNet(low.xyy, high.xyy, cell.xyy).xy) + mod(whole, 4096.0), 4096.0);
}
float vBar(float d, float wide, float soft) {
	return 1.0 - smoothstep(wide - soft, wide + soft, abs(d));
}
/** A sign of a few straight strokes that means nothing. soft: a pixel's share of it, each way. */
float vSign(vec2 at, float id, vec2 soft) {
	float inX = vBar(at.x - 0.5, 0.30, soft.x), inY = vBar(at.y - 0.5, 0.38, soft.y);
	float wide = 0.065;
	float a = 0.0;
	a = max(a, step(0.30, fract(id * 7.13)) * vBar(at.y - 0.82, wide, soft.y) * inX);
	a = max(a, step(0.45, fract(id * 13.7)) * vBar(at.y - 0.50, wide, soft.y) * inX);
	a = max(a, step(0.55, fract(id * 29.3)) * vBar(at.y - 0.18, wide, soft.y) * inX);
	a = max(a, step(0.50, fract(id * 51.9)) * vBar(at.x - 0.27, wide, soft.x) * inY);
	a = max(a, step(0.40, fract(id * 83.1)) * vBar(at.x - 0.73, wide, soft.x) * inY);
	a = max(a, step(0.72, fract(id * 97.7)) * vBar(at.x + at.y - 1.0, wide * 1.3, max(soft.x, soft.y)) * inX * inY);
	return a;
}
/**
 * Columns of signs on a flat sheet, lit by waves that fall through them; the signs themselves stay.
 * low, high: where on the sheet (y against the fall); foot: what a pixel covers of it each way;
 * want: how many pixels wide a sign is to be; tone: how bright the thing itself is there.
 */
float vCode(vec2 low, vec2 high, vec2 foot, float want, float tone, float time, float salt) {
	float fine = max(min(foot.x, foot.y), 1e-9);
	// Seen at a slant they are drawn out, as letters on a road are, up to sixteen times.
	vec2 slant = min(log2(max(foot / fine, 1.0)), 4.0);
	vec2 drawnOut = floor(slant);
	float size = log2(fine * want), level = floor(size);
	float pick = vHash(vSquare(low, high, exp2(level + 3.0 + drawnOut)) + salt);
	level += step(pick, smoothstep(0.25, 1.0, size - level) * 0.999 - 0.0005);
	drawnOut += step(vec2(fract(pick * 7.31), fract(pick * 13.7)), smoothstep(0.25, 1.0, slant - drawnOut) * 0.999 - 0.0005);
	vec2 cell = exp2(level + drawnOut);
	vec2 id = vSquare(low, high, cell);
	vec2 soft = foot / cell;
	float own = salt + mod(level, 16.0) * 3.0 + dot(drawnOut, vec2(1.0, 5.0));
	float seed = vHash(vec2(id.x, own));
	float len = 14.0 + 26.0 * vHash(vec2(id.x, own + 3.0));
	float wave = fract((id.y + time * (4.0 + 7.0 * seed)) / len + seed * 9.0);
	float trail = exp(-3.2 * wave);
	float head = 1.0 - smoothstep(0.0, 1.4 / len, wave);
	// Now and then one of them becomes another, each in its own time.
	float turned = floor(time * 0.5 + 10.0 * vHash(id + own));
	float sign_ = vSign(fract(vOnNet(low.xyy, high.xyy, cell.xyy).xy), vHash(id + vec2(turned * 3.1, own)) + 0.013, clamp(soft, 0.02, 0.5));
	float shown = mix(sign_, 0.2, smoothstep(0.28, 0.8, max(soft.x, soft.y)));
	float gap = mix(1.0, 0.55, step(0.86, vHash(vec2(id.x, own + 5.0))));
	return shown * gap * ((0.10 + 0.95 * tone) * (0.35 + trail) + head * (0.10 + 0.6 * tone));
}
/**
 * The same on whatever faces n (its axes are those of the place). dx, dy: how far one goes over it
 * from a pixel to the next; turn: 0 to 1, how far the columns on the ground run along x, not z.
 */
float vCodeOn(vec3 low, vec3 high, vec3 n, vec3 dx, vec3 dy, float want, float tone, float time, float turn) {
	vec3 a = abs(n);
	vec3 foot = sqrt(dx * dx + dy * dy);
	float px = max(max(foot.x, foot.y), foot.z);
	foot = max(foot, px * 0.02);
	if (a.y > max(a.x, a.z)) {
		float pick = vHash(vSquare(low.xz, high.xz, vec2(exp2(floor(log2(px * want)) + 4.0))) + 3.0);
		return pick < turn * 1.002 - 0.001
			? vCode(vec2(low.z, -low.x), vec2(high.z, -high.x), foot.zx, want, tone, time, 11.0)
			: vCode(low.xz, high.xz, foot.xz, want, tone, time, 17.0);
	}
	return a.x > a.z
		? vCode(low.zy, high.zy, foot.zy, want, tone, time, 23.0)
		: vCode(low.xy, high.xy, foot.xy, want, tone, time, 37.0);
}
vec3 vCodeColour(float v) {
	vec3 c = mix(vec3(0.004, 0.020, 0.009), vec3(0.030, 0.290, 0.110), smoothstep(0.0, 0.35, v));
	c = mix(c, vec3(0.200, 0.760, 0.370), smoothstep(0.30, 0.85, v));
	return mix(c, vec3(0.780, 0.970, 0.830), smoothstep(0.85, 1.6, v));
}
/** Lines on a dark ground; near: 0 to 1. */
vec3 vLineColour(float line, float near) {
	return vec3(0.018, 0.026, 0.034)
		+ mix(vec3(0.16, 0.32, 0.40), vec3(0.60, 0.82, 0.88), 0.25 + 0.75 * near) * line * (0.35 + 0.65 * near);
}
`;
