import { common, groundNoise } from "../climate/glsl";
import { shadowGlsl, type ShadowMap } from "../sun-shadows";
import {
	among,
	dayGlow,
	dissolving,
	IMPOSTOR_CELL_H,
	IMPOSTOR_CELL_W,
	IMPOSTOR_COLS,
	IMPOSTOR_H,
	IMPOSTOR_PAD,
	IMPOSTOR_W,
	LEAF_GLOW,
	leafApart,
	num,
	speciesGlsl,
	spraySampling,
} from "./shaders";
import { SIDE } from "./sprays";

/** A tree whose seed is this or more is a landmark: it does not end within sight as the others do (GONE). */
export const LANDMARK = 1000;
/** Over so many metres a tree's picture dissolves behind the tree itself. */
export const GOES = 4;
/**
 * Far impostor card picking one of 4 horizontal baked views and relighting dynamically. A tree stands at `aAt`, so
 * many metres tall; nothing of it shows until its model is there. Within `uCardNear` metres the tree itself stands
 * in its place (createTreeKit's `until`), behind which the picture has gone over the last GOES of them. With GONE the trees end within sight: `uCardGone`.
 */
export const cardVertex = /* glsl */ `
attribute vec4 aAt;
attribute vec4 aKind;
uniform vec4 uFrames[MODELS];
uniform float uCardNear;
varying float vLeft;
#ifdef GONE
// Each ends at its own distance between these two.
uniform vec2 uCardGone;
#endif
uniform vec4 uHole;
${speciesGlsl}
// Up to how far off its crown glows, and how much.
varying vec2 vGlow;
varying vec2 vUv;
// Where on the sheet the next view is, and how far it is seen too.
varying vec3 vOther;
// Where on the tree it is, in its model's metres, and the picture its leaves are on.
varying vec3 vLeaves;
varying vec3 vWorld;
varying float vShade;
varying float vWarm;
varying float vTurn;
varying float vModel;
/** Where on the sheet a place of a model's cell is, for one of its four views. */
vec2 onSheet(float m, float view, vec2 within) {
	float cell = floor(m + 0.5) * 4.0 + mod(view + 8.0, 4.0);
	vec2 corner = vec2(mod(cell, ${num(IMPOSTOR_COLS)}), floor(cell / ${num(IMPOSTOR_COLS)})) * vec2(${num(IMPOSTOR_CELL_W)}, ${num(IMPOSTOR_CELL_H)}) + ${num(IMPOSTOR_PAD)};
	return (corner + within * vec2(${num(IMPOSTOR_CELL_W - 2 * IMPOSTOR_PAD)}, ${num(IMPOSTOR_CELL_H - 2 * IMPOSTOR_PAD)})) / vec2(${num(IMPOSTOR_W)}, ${num(IMPOSTOR_H)});
}
void main() {
	float m = aKind.x;
	vec4 frame = uFrames[int(m + 0.5)];
	vec3 base = (modelMatrix * vec4(aAt.xyz, 1.0)).xyz;
	vec3 toEye = cameraPosition - base;
	float off = length(toEye.xz);
	float stands = 1.0;
#ifdef GONE
	float gone = mix(uCardGone.x, uCardGone.y, fract(aKind.y * 0.7548));
	stands = aKind.y < ${num(LANDMARK)} ? 1.0 - smoothstep(gone - 2.5, gone, off) : 1.0;
#endif
	if (off < uCardNear || stands <= 0.0 || frame.z <= 0.0 || (base.x > uHole.x && base.x < uHole.z && base.z > uHole.y && base.z < uHole.w)) {
		gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
		return;
	}
	vLeft = uCardNear > 0.0 ? clamp((off - uCardNear) / ${num(GOES)}, 0.0, 1.0) : 1.0;
	// (It thins out where it ends, over so many steps that none is seen to go.)
	vLeft *= stands;
	float size = aAt.w / frame.z;
	float turn = aKind.w;
	float c = cos(turn);
	float s = sin(turn);
	// Camera horizontal direction in tree-local space to pick the matching cardinal view.
	float lx = toEye.x * c + toEye.z * s;
	float lz = -toEye.x * s + toEye.z * c;
	float quarter = atan(lx, lz) / 1.5707963 + 0.5;
	float viewIdx = floor(quarter);
	// Where the next view takes over, both are seen for a while: the crown does not leap into another shape.
	float into = quarter - viewIdx;
	float nearest = into < 0.5 ? into : 1.0 - into;
	vOther = vec3(0.0, 0.0, 0.5 - 0.5 * smoothstep(0.0, 0.16, nearest));
	float wide = frame.x * 2.0 * size * (0.9 + 0.2 * fract(aKind.y * 0.618));
	vec3 right = normalize(vec3(toEye.z, 0.0, -toEye.x));
	vec3 world = base + right * position.x * wide + vec3(0.0, position.y * frame.y * size, 0.0);
	vec2 within = vec2(position.x + 0.5, position.y);
	vUv = onSheet(m, viewIdx, within);
	vOther.xy = onSheet(m, viewIdx + (into < 0.5 ? -1.0 : 1.0), within);
	vLeaves = vec3(position.x * frame.x * 2.0 + aKind.y * 0.37, position.y * frame.y, spRow(m, 2).w);
	vWorld = world;
	vShade = aKind.z;
	vWarm = (fract(sin(aKind.y * 7.233) * 9127.31) - 0.5) * 0.14;
	vTurn = turn;
	vModel = m;
	vGlow = vec2(spRow(m, 10).w, mix(${LEAF_GLOW}, 1.0, spRow(m, 0).w));
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

/** With `woods` the trunks stand in the shadows of that map, as those near by do; beyond it, in a wood's shade. */
export const cardFragment = (woods?: ShadowMap) => /* glsl */ `
${common}
${woods ? `${groundNoise}\n${shadowGlsl(woods, 5)}` : ""}
${dayGlow}
${among}
${spraySampling}
${leafApart}
${dissolving}
uniform sampler2D uSheet;
uniform sampler2D uSheetNormal;
varying vec2 vGlow;
varying vec2 vUv;
varying vec3 vOther;
varying vec3 vLeaves;
varying vec3 vWorld;
varying float vShade;
varying float vWarm;
varying float vTurn;
varying float vModel;
varying float vLeft;
/**
 * The leaves that the sheet is too coarse to keep, from the picture they are painted on (its middle, mirrored on and
 * on, but another place of it for each spray, by the way \`facing\` it looks): how light one is, and how far there is one
 * at all. Where they are too small to be told apart, 1 and as much as leaves an outline as it is.
 */
vec2 leavesAt(vec2 q, float lod, vec2 facing) {
	float seen = 1.0 - smoothstep(3.2, 5.2, lod);
	const vec2 none = vec2(1.0, 0.55);
	if (seen <= 0.0) return none;
	q += 1.7 * facing;
	vec2 uv = 0.28 + 0.44 * abs(2.0 * fract(q * 0.5) - 1.0);
	vec4 pic = sampleSpray(vLeaves.z, uv, lod);
	float about = sampleSpray(vLeaves.z, uv, lod + 3.0).r;
	float there = smoothstep(0.25, 0.65, pic.a);
	return mix(none, vec2(mix(0.76, (0.42 + 0.74 * apart(pic, about)) / (0.42 + 0.74 * about), there), there), seen);
}
void main() {
	vec4 albedo = texture2D(uSheet, vUv);
	vec4 enc = texture2D(uSheetNormal, vUv);
	if (vOther.z > 0.004) {
		albedo = mix(albedo, texture2D(uSheet, vOther.xy), vOther.z);
		enc = mix(enc, texture2D(uSheetNormal, vOther.xy), vOther.z);
	}
	vec2 q = mat2(0.86, 0.51, -0.51, 0.86) * vLeaves.xy / 0.75;
	${woods ? "// (Pushed about, or one would see the picture come again and again.)\n	q += 1.1 * vec2(noise2(vLeaves.xy * 0.9), noise2(vLeaves.xy * 0.9 + 31.0));" : ""}
	vec2 dx = dFdx(q);
	vec2 dy = dFdy(q);
	float own = 1.0;
	if (uAmong > 0.0 && albedo.a > 0.05 && enc.a > 0.52 * albedo.a) {
		vec2 leaves = leavesAt(q, max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))) + ${num(Math.log2(SIDE * 0.44))}), enc.xy / albedo.a);
		own = leaves.x;
		// (Its outline is leaves too.)
		float edge = 1.6 * (leaves.y - 0.55) * albedo.a * (1.0 - min(albedo.a, 1.0));
		float more = clamp(albedo.a + edge, 0.0, 1.0) / albedo.a;
		albedo *= more;
		enc *= more;
	}
	if (albedo.a < 0.2) discard;
	float cov = max(albedo.a, 0.25);
	vec3 ln = clamp(enc.rgb / cov, 0.0, 1.0) * 2.0 - 1.0;
	float lenN = length(ln);
	ln = lenN > 0.05 ? ln / lenN : vec3(0.0, 1.0, 0.0);
	float c = cos(vTurn);
	float s = sin(vTurn);
	vec3 n = normalize(vec3(ln.x * c - ln.z * s, ln.y, ln.x * s + ln.z * c));
	float encA = enc.a / cov;
	bool isLeaf = encA > 0.52;
	float lit = clamp(isLeaf ? (encA - 0.55) / 0.45 : (encA - 0.05) / 0.45, 0.0, 1.0);
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / max(dist, 0.001);
	vec3 baseCol = albedo.rgb / cov;
	if (isLeaf) baseCol *= own * vec3(1.0 + vWarm, 1.0 + vWarm * 0.25, 1.0 - vWarm * 0.7);
	vec3 sky = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
	float ndl = dot(n, uSunDir);
	float sun = (isLeaf ? max((ndl + 0.4) / 1.4, 0.0) : max(ndl, 0.0)) * uSunStrength * mix(0.28, 1.0, lit);
	${woods ? "if (!isLeaf) sun *= 1.0 - 0.95 * uShadowStrength * max(shadowAt(vWorld, n), 0.6 * smoothstep(36.0, 56.0, dist));" : ""}
	float shade = isLeaf ? mix(0.38 + 0.62 * lit, 0.62 + 0.38 * lit, uAmong) : (0.76 + 0.28 * lit);
	vec3 light = sky * shade + uSunColour * sun;
	light += strewnLight(isLeaf ? 0.07 : 0.2);
	if (isLeaf) light += vGlow.y * dayThrough(vGlow.x, dist, max((ndl + 0.46) / 1.46, 0.0), 0.6);
	vec3 colour = baseCol * vShade * light;
	if (isLeaf) {
		float snow = smoothstep(0.32, 0.78, n.y * 0.6 + 0.3 * lit) * uCover;
		vec3 white = vec3(0.86, 0.88, 0.91) * (sky * shade + uSunColour * uSunStrength * max(n.y, 0.2) * 0.85);
		colour = mix(colour, white, snow * 0.88);
	} else {
		colour = weathered(colour, n, view, light, 0.7);
	}
	float alpha = smoothstep(0.2, 0.7, albedo.a);
	if (vLeft < 0.999) alpha = dissolved(alpha * vLeft, vec3(vLeaves.xy, vModel));
	if (alpha < 0.125) discard;
	gl_FragColor = vec4(fogged(colour, dist, view), alpha);
}
`;
