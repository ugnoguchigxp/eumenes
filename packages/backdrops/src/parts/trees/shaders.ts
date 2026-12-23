import { common, groundNoise } from "../climate/glsl";
import { shadowGlsl, type ShadowMap } from "../sun-shadows";
import { SPUR, TWIG } from "./mesh";
import { OWN_LEVEL } from "./mipmaps";
import { close, comes } from "./nearness";
import { ATLAS_COLS, ATLAS_ROWS, SIDE } from "./sprays";

export const num = (n: number) => n.toFixed(4);

export const SPECIES_TEX_W = 16;
export const SPECIES_TEX_H = 12;

export const IMPOSTOR_COLS = 16;
export const IMPOSTOR_ROWS = 4;
export const IMPOSTOR_W = 2048;
export const IMPOSTOR_H = 1024;
export const IMPOSTOR_CELL_W = IMPOSTOR_W / IMPOSTOR_COLS;
export const IMPOSTOR_CELL_H = IMPOSTOR_H / IMPOSTOR_ROWS;
export const IMPOSTOR_PAD = 4;

/** Shared helpers reading per-model parameters from uSpeciesData (16 x 12 RGBA32F). */
export const speciesGlsl = /* glsl */ `
uniform highp sampler2D uSpeciesData;
vec4 spRow(float m, int row) {
	return texelFetch(uSpeciesData, ivec2(int(m + 0.5), row), 0);
}
`;

/** Where a tree's parts stand, after `uClock`. */
export const treeVert = /* glsl */ `
attribute vec4 aPart;
attribute vec4 aStem;
#ifndef IMPOSTOR
attribute vec4 aTree;
attribute vec4 aLook;
#else
uniform float uModelId;
#endif
${speciesGlsl}
float own(float n) {
	// (Worked out again in ./close.ts: nothing here may hang on the last digits.)
	float p = fract(n * 0.1031);
	return fract(p * (p + 33.33));
}
vec3 swaying(vec3 at, float seed) {
	float reach = length(at.xz) + 0.22 * max(at.y - 1.5, 0.0);
	float t = uClock * 1.15 + seed;
	float gust = sin(t + at.x * 0.35 + at.y * 0.16) + 0.45 * sin(t * 2.3 + at.z * 0.8);
	return vec3(gust, -0.25 * abs(gust), 0.6 * gust) * 0.009 * reach;
}
vec3 varyPoint(vec3 p, float seed, out vec3 scaleTilt) {
	#ifdef IMPOSTOR
	scaleTilt = vec3(1.0, 1.0, 0.0);
	return p;
	#else
	float sx = 0.9 + 0.2 * own(seed + 1.13);
	float sz = 0.9 + 0.2 * own(seed + 2.71);
	float tx = (own(seed + 4.07) - 0.5) * 0.1;
	float tz = (own(seed + 5.93) - 0.5) * 0.1;
	scaleTilt = vec3(sx, sz, tx);
	return vec3(p.x * sx + tx * p.y, p.y, p.z * sz + tz * p.y);
	#endif
}
vec3 rotY(vec3 v, float turn) {
	float c = cos(turn);
	float s = sin(turn);
	return vec3(v.x * c - v.z * s, v.y, v.x * s + v.z * c);
}
`;
const treeCommonVert = `uniform float uClock;\n${treeVert}`;

/** Where the solid sprigs are (./nearness.ts): how far off a card's branch is, and how far into their reach. */
export const closeGlsl = /* glsl */ `
uniform vec3 uCloseFrom;
uniform float uCloseReach;
float closeTo(vec3 branch, vec4 tree, vec4 look) {
	vec3 st;
	vec3 at = rotY(varyPoint(branch, look.y, st), look.x) * tree.w + tree.xyz;
	return distance((modelMatrix * vec4(at, 1.0)).xyz, uCloseFrom);
}
float withinReach(float far, float seed) {
	return uCloseReach - ${num(close.spread)} * fract(seed * 53.3) - far;
}
`;

/** How far `comes` has a part in, 0 to 1, at `far` metres. */
const comingIn = ([seen, whole]: readonly [number, number]) =>
	`(1.0 - smoothstep(${num(whole)}, ${num(seen)}, far))`;

/**
 * Dissolving by coverage, in the quarters that four samples a pixel can show. The grain is fixed to the
 * tree or the card, and near a pixel in size at any distance: it neither swims over the branches nor glitters.
 */
const dissolving = /* glsl */ `
float grainAt(vec3 at) {
	float wide = max(length(dFdx(at)), length(dFdy(at)));
	vec3 p = floor(at * exp2(floor(log2(1.0 / max(wide, 1e-5)))));
	return fract(1.0e4 * sin(17.0 * p.x + 0.1 * p.y + 7.0 * p.z) * (0.1 + abs(sin(13.0 * p.y + p.x + 3.0 * p.z))));
}
float dissolved(float amount, vec3 at) {
	return floor(amount * 4.0 + grainAt(at)) * 0.25;
}
`;

const spraySampling = /* glsl */ `
uniform highp sampler2D uSprays;
float levelOf(vec2 uv) {
	vec2 cell = uv * ${num(SIDE)};
	vec2 dx = dFdx(cell);
	vec2 dy = dFdy(cell);
	return max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
}
vec4 sampleSpray(float tileIndex, vec2 localUv, float lod) {
	float clod = clamp(lod, 0.0, 7.0);
	float pad = clod < 7.0 ? (0.5 * exp2(min(7.0, ceil(clod)))) / ${num(SIDE)} : 0.5;
	vec2 uv = clamp(localUv, pad, 1.0 - pad);
	vec2 tile = vec2(mod(tileIndex, ${num(ATLAS_COLS)}), floor(tileIndex / ${num(ATLAS_COLS)}));
	return textureLod(uSprays, (tile + uv) / vec2(${num(ATLAS_COLS)}, ${num(ATLAS_ROWS)}), clod);
}
`;

export const leafColorFn = /* glsl */ `
vec3 leafColour(float modelId, float turned, float treeVar, float due, float mine) {
	vec4 phase = spRow(modelId, 0);
	vec3 colour = mix(spRow(modelId, 2).rgb, spRow(modelId, 1).rgb, phase.z);
	if (turned > 0.0) {
		float at = turned * 1.5 - due * 0.5;
		colour = mix(colour, spRow(modelId, 3).rgb, smoothstep(0.0, 0.38, at));
		colour = mix(colour, spRow(modelId, 4).rgb, smoothstep(0.3, 0.72, at));
		colour = mix(colour, spRow(modelId, 5).rgb, smoothstep(0.92, 1.35, at));
	}
	float warm = (fract(mine * 11.0) - 0.5) * 0.16 + (treeVar - 0.5) * 0.14;
	return colour * vec3(1.0 + warm, 1.0 + warm * 0.25, 1.0 - warm * 0.7);
}
`;

/**
 * Who stands under a tree sees the day through its petals, and less of it through its leaves: what their
 * shaded side is lit by besides, within `glows` metres of the eye. Beyond that a crown's shaded side stays
 * dark. (`light`: the picture's own.)
 */
const LEAF_GLOW = num(0.5);
const dayGlow = /* glsl */ `
vec3 dayThrough(float glows, float dist, float wrap, float light) {
	float under = (1.0 - smoothstep(0.5 * glows, glows, dist)) * (1.0 - wrap) * mix(0.16, 1.15, light * light);
	return (uSkyAmbient * 0.35 + uSunColour * uSunStrength * 0.42) * under;
}
`;

/** What a card and the solid sprig in its place are both lit by. */
export const sprayColourFn = /* glsl */ `
${leafColorFn}
${dayGlow}
/** \`pic\` as on a tile: light, when it falls, twig, leaf. \`tree\`: turned (under 0 a flower), its own warmth, shade, model. */
vec3 sprayColour(vec4 pic, float due, vec3 n, vec3 view, float dist, float lit, vec4 tree) {
	vec3 sky = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
	float ndl = dot(n, uSunDir);
	float wrap = max((ndl + 0.46) / 1.46, 0.0);
	float sun = wrap * uSunStrength * mix(0.16, 1.0, lit);
	float shade = 0.28 + 0.72 * lit;
	bool flower = tree.x < 0.0;
	vec3 baseCol = flower ? spRow(tree.w, 6).rgb : leafColour(tree.w, tree.x, tree.y, due, pic.g);
	vec3 light = sky * shade + uSunColour * sun;
	if (flower) {
		// Calibrated sakura exposure: pale pink-white sunlit tops, warm blush-pink shaded valleys.
		baseCol *= mix(vec3(0.76, 0.54, 0.62), vec3(1.0, 0.94, 0.96), smoothstep(0.24, 0.82, pic.r));
		vec3 even = mix(sky, vec3(dot(sky, vec3(0.3, 0.59, 0.11))), 0.5);
		light = even * (0.58 + 0.34 * lit) + uSunColour * (sun * 0.46 + uSunStrength * 0.04);
	} else {
		baseCol *= 0.42 + 0.74 * pic.r;
	}
	float through = spRow(tree.w, 1).w;
	light += dayThrough(spRow(tree.w, 10).w, dist, wrap, pic.r) * (flower ? 1.0 : ${LEAF_GLOW} * min(1.0, through * 1.75));
	baseCol *= tree.z;
	// Barré-Brisebois (GDC 2011) approximate backlit translucency.
	vec3 backDir = normalize(uSunDir + n * 0.35);
	float back = max(dot(view, -backDir), 0.0);
	float sss = through * uSunStrength * (0.14 + 0.72 * back * back * back) * mix(0.28, 1.0, lit) * pic.r * (flower ? 0.18 : 1.0);
	baseCol = baseCol * light + baseCol * uSunColour * vec3(1.12, 1.06, 0.68) * sss;
	vec3 wood = spRow(tree.w, 9).rgb * 0.7 * (sky * shade + uSunColour * sun * 0.75);
	float snow = smoothstep(0.3, 0.8, n.y * 0.55 + pic.r * 0.35 + 0.3 * lit - 0.12) * uCover;
	vec3 white = vec3(0.86, 0.88, 0.91) * (sky * shade + uSunColour * uSunStrength * max(n.y, 0.2) * 0.9);
	baseCol = mix(baseCol, white, snow * 0.9);
	wood = mix(wood, white, snow * 0.45);
	return mix(wood, baseCol, pic.a / max(max(pic.a, pic.b), 0.001));
}
`;

/**
 * How thick twigs and spurs are drawn, 0 to 1 of their radius. They are hardly a pixel wide where they come
 * in: thinned about their middles, never shortened, they stay solid, which costs far less than dissolving.
 */
const thickness = /* glsl */ `
float thicknessAt(float far) {
	if (aPart.x > ${num(TWIG / 2)}) return 1.0;
	return aPart.x > ${num((SPUR + TWIG) / 2)} ? ${comingIn(comes.twigs)} : ${comingIn(comes.spurs)};
}
`;

/**
 * FrontSide bark surface (no spray texture). Solid, with no alpha and no discard, but for the few trees
 * where a finer bark is taking the place of a coarser one: those are drawn with DISSOLVE.
 */
export const barkVertex = /* glsl */ `
${treeCommonVert}
${thickness}
#ifdef DISSOLVE
// Beyond x metres and within y this bark is seen (./nearness.ts).
uniform vec2 uSeen;
varying float vSeen;
varying vec3 vOnTree;
#endif
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vAxis;
varying vec2 vUv;
varying float vLight;
varying float vShade;
varying float vHigh;
varying float vModel;
void main() {
	vec4 tree = aTree;
	vec4 look = aLook;
	float far = length(cameraPosition.xz - (modelMatrix * vec4(tree.xyz, 1.0)).xz);
	vec3 anchor = position - normal * aStem.w;
	vec3 p = anchor + normal * aStem.w * thicknessAt(far) + swaying(anchor, look.y);
	vec3 st;
	p = rotY(varyPoint(p, look.y, st), look.x);
	vec4 world = modelMatrix * vec4(p * tree.w + tree.xyz, 1.0);
	vec3 n = normalize(vec3(normal.x / st.x, normal.y, normal.z / st.y));
	vWorld = world.xyz;
	vNormal = rotY(n, look.x);
	vAxis = rotY(normalize(aStem.xyz), look.x);
	vUv = uv;
	vLight = aPart.z;
	vShade = look.z;
	vHigh = position.y;
	vModel = look.w;
	gl_Position = projectionMatrix * viewMatrix * world;
	#ifdef DISSOLVE
	vSeen = clamp(uSeen.y - far, 0.0, 1.0) * clamp(far - uSeen.x, 0.0, 1.0);
	// Nothing of this tree is seen: no triangle of it is drawn.
	if (vSeen <= 0.0) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
	vOnTree = position;
	#endif
}
`;

/** The leaves' own shadows on the trunk and the branches, and moss up its foot: for trees one goes in among. */
const inWoods = (map: ShadowMap) => /* glsl */ `
${groundNoise}
${shadowGlsl(map, 8)}
vec3 mossed(vec3 bark, vec3 n, vec3 at, float high) {
	float round = atan(n.x, n.z);
	float up = max(high, 0.0);
	float lumps = noise2(vec2(round * 14.0, at.y * 9.0));
	float grown = smoothstep(0.42, 0.62, noise2(vec2(round * 2.2, at.y * 1.3) + at.xz * 0.05) * (1.15 - 0.22 * up) + 0.12 * lumps);
	bark *= 0.8 + 0.4 * noise2(vec2(round * 9.0, at.y * 2.2));
	vec3 moss = mix(vec3(0.17, 0.2, 0.08), vec3(0.38, 0.41, 0.18), noise2(vec2(round * 30.0, at.y * 26.0)));
	return mix(bark * vec3(0.92, 0.88, 0.82), moss, 0.85 * grown);
}
`;

/** With `woods` the trees stand as in a wood, in the shadows of that map. */
export const barkFragment = (woods?: ShadowMap) => /* glsl */ `
${common}
${woods ? inWoods(woods) : ""}
${speciesGlsl}
#ifdef DISSOLVE
${dissolving}
varying float vSeen;
varying vec3 vOnTree;
#endif
uniform highp sampler2DArray uBarkTex;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vAxis;
varying vec2 vUv;
varying float vLight;
varying float vShade;
varying float vHigh;
varying float vModel;
void main() {
	float seen = 1.0;
	#ifdef DISSOLVE
	seen = dissolved(vSeen, vOnTree);
	if (seen < 0.125) discard;
	#endif
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / max(dist, 0.001);
	vec4 r6 = spRow(vModel, 6);
	vec4 r7 = spRow(vModel, 7);
	vec4 r8 = spRow(vModel, 8);
	vec4 r9 = spRow(vModel, 9);
	vec4 r10 = spRow(vModel, 10);
	vec4 tex = texture(uBarkTex, vec3(vUv, r6.w));
	vec3 ax = normalize(vAxis);
	vec3 t = cross(ax, n);
	float tl = length(t);
	t = tl > 0.001 ? t / tl : vec3(1.0, 0.0, 0.0);
	vec3 b = normalize(cross(n, t));
	vec2 nxy = tex.gb * 2.0 - 1.0;
	float bump = mix(0.85, 0.22, smoothstep(12.0, 38.0, dist));
	n = normalize(n + (t * nxy.x + b * nxy.y) * bump);
	vec3 bark = mix(r7.rgb, r8.rgb, tex.r);
	if (r10.x > 0.0) bark *= 1.0 - 0.58 * tex.a * r10.x;
	if (r10.y > 0.0) bark = mix(bark, r7.rgb * 0.42, tex.a * r10.y * 0.72);
	if (r9.w > 0.5) bark = mix(bark, vec3(0.62, 0.63, 0.5), tex.a * 0.65);
	if (r8.w > 0.0) bark = mix(bark, r9.rgb * (0.84 + 0.32 * tex.r), smoothstep(r8.w * 0.55, r8.w * 1.3, vHigh));
	${woods ? "bark = mossed(bark, n, vWorld, vHigh);" : ""}
	bark *= 1.0 - r7.w * (1.0 - smoothstep(0.0, 1.6, vHigh));
	vec4 phase = spRow(vModel, 0);
	float lit = mix(pow(vLight, 0.72), 1.0, 0.6 * phase.x);
	vec3 sky = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
	float sun = max(dot(n, uSunDir), 0.0) * uSunStrength * mix(0.42, 1.0, lit)${woods ? " * (1.0 - 0.95 * uShadowStrength * shadowAt(vWorld, normalize(vNormal)))" : ""};
	float shade = (0.82 + 0.32 * lit) * (0.62 + 0.38 * smoothstep(-0.1, 1.2, vHigh));
	vec3 light = sky * shade + uSunColour * sun;
	vec3 colour = weathered(bark * vShade * light, n, view, light, 0.7);
	gl_FragColor = vec4(fogged(colour, dist, view), seen);
}
`;

export const barkShadowVertex = /* glsl */ `
${treeCommonVert}
void main() {
	vec3 anchor = position - normal * aStem.w;
	vec3 p = position + swaying(anchor, aLook.y);
	vec3 st;
	p = rotY(varyPoint(p, aLook.y, st), aLook.x);
	gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p * aTree.w + aTree.xyz, 1.0);
}
`;

export const barkShadowFragment = /* glsl */ `
void main() {
	gl_FragColor = vec4(1.0);
}
`;

/** Alpha-to-coverage foliage surface with V-folded tight cutout cards and Castaño mipmaps. */
export const foliageVertex = /* glsl */ `
${treeCommonVert}
${closeGlsl}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec4 vPart;
varying vec4 vSpray;
varying float vShade;
varying float vModel;
void main() {
	vec4 tree = aTree;
	vec4 look = aLook;
	vec4 phase = spRow(look.w, 0);
	vec3 from = aStem.xyz;
	vec3 p = position;
	p += normal * sin(uClock * 3.3 + aPart.w * 40.0 + look.y) * 0.02 * uv.y;
	p += swaying(from, look.y);
	vec3 st;
	p = rotY(varyPoint(p, look.y, st), look.x);
	vec4 world = modelMatrix * vec4(p * tree.w + tree.xyz, 1.0);
	vec3 n = normalize(vec3(normal.x / st.x, normal.y, normal.z / st.y));
	float fStart = spRow(look.w, 3).w;
	float fCount = spRow(look.w, 5).w;
	float lStart = spRow(look.w, 2).w;
	float lCount = spRow(look.w, 4).w;
	bool flower = fStart >= 0.0 && fract(aPart.w * 7.13) < phase.w;
	float variant = floor(fract(aPart.w * 31.7) * (flower ? fCount : lCount));
	float apart = (own(look.y + 0.37) - 0.5) * 1.1;
	float bare = phase.x + apart * phase.x * (1.0 - phase.x);
	float turned = phase.y + apart * phase.y * (1.0 - phase.y);
	vWorld = world.xyz;
	vNormal = rotY(n, look.x);
	vUv = uv;
	vSpray = vec4((flower ? fStart : lStart) + variant, own(look.y), flower ? 0.0 : bare, flower ? -1.0 : turned);
	vShade = look.z;
	vModel = look.w;
	float seen = 1.0;
	gl_Position = projectionMatrix * viewMatrix * world;
	if (aPart.x > 1.5) {
		float far = length(cameraPosition.xz - (modelMatrix * vec4(tree.xyz, 1.0)).xz);
		seen = ${comingIn(comes.crossed)};
	}
	// A solid sprig stands in its place (where a theme has them drawn: ./stock.ts, closeTreeStock).
	if (uCloseReach > 0.0 && spRow(look.w, 10).z > 0.5) {
		float into = withinReach(closeTo(from, tree, look), aPart.w);
		seen *= 1.0 - clamp((into - ${num(close.comes)}) / ${num(close.goes)}, 0.0, 1.0);
	}
	if (seen <= 0.0) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
	// What is the same all over a card is worked out here, not for each of its pixels.
	vPart = vec4(seen, aPart.y, mix(pow(aPart.z, 0.7), 1.0, 0.55 * vSpray.z), aPart.w);
}
`;

export const foliageFragment = /* glsl */ `
${common}
${speciesGlsl}
${spraySampling}
${dissolving}
${sprayColourFn}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec4 vPart;
varying vec4 vSpray;
varying float vShade;
varying float vModel;
float leavesLeft(float share, float mine) {
	return smoothstep(0.0, 0.2, share * 1.2 - mine);
}
void main() {
	float lod = levelOf(vUv);
	vec4 pic = sampleSpray(floor(vSpray.x + 0.5), vUv, lod);
	float due = vPart.y * 0.58 + pic.g * 0.42;
	float soft = mix(0.015, 0.25, smoothstep(1.5, 5.0, lod));
	float gone = mix(-soft, 1.0 + soft, vSpray.z);
	float kept = smoothstep(gone - soft, gone + soft, due);
	float leaf = clamp(pic.a * kept, 0.0, 1.0);
	// Mild twigs only while foliage is visible (winter twigs are 3D geometry).
	float twig = clamp(pic.b * (1.0 - smoothstep(0.6, 0.96, vSpray.z)), 0.0, 1.0);
	float alpha = max(leaf, twig);
	float crisp = clamp((alpha - 0.40) / max(fwidth(alpha), 0.04) + 0.5, 0.0, 1.0);
	alpha = mix(crisp, smoothstep(0.18, 0.68, alpha), smoothstep(2.4, 5.5, lod));
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / max(dist, 0.001);
	vec3 face = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
	// Seen along its plane a card is but a streak. Close by, its other plane, if any, has the whole of the spray.
	float nearby = 1.0 - smoothstep(14.0, 22.0, dist);
	float edge = spRow(vModel, 10).z * spRow(vModel, 11).z * nearby;
	float slant = smoothstep(mix(0.06, 0.2, edge), mix(0.18, 0.5, edge), abs(dot(face, view)));
	// Leaf after leaf (each has its own pic.g): of a dark spray grown thin all over one would see a ghost.
	bool leafy = vSpray.w >= 0.0;
	if (leafy) slant = mix(slant, leavesLeft(slant, pic.g), nearby);
	alpha *= slant;
	if (vPart.x < 0.999)
		alpha = leafy && nearby > 0.5 ? alpha * leavesLeft(vPart.x, pic.g) : dissolved(alpha * vPart.x, vec3(vUv, vPart.w));
	if (alpha < 0.14) discard;
	vec3 colour = sprayColour(
		vec4(pic.rg, twig, leaf), due, normalize(vNormal), view, dist, vPart.z, vec4(vSpray.w, vSpray.y, vShade, vModel)
	);
	gl_FragColor = vec4(fogged(colour, dist, view), alpha);
}
`;

export const foliageShadowVertex = /* glsl */ `
${treeCommonVert}
varying vec2 vUv;
varying float vDue;
varying float vBare;
varying float vTile;
void main() {
	vec3 p = position + swaying(aStem.xyz, aLook.y);
	vec3 st;
	p = rotY(varyPoint(p, aLook.y, st), aLook.x);
	vec4 phase = spRow(aLook.w, 0);
	float lStart = spRow(aLook.w, 2).w;
	float lCount = spRow(aLook.w, 4).w;
	vUv = uv;
	vDue = aPart.y;
	vBare = phase.x;
	vTile = lStart + floor(fract(aPart.w * 31.7) * lCount);
	gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p * aTree.w + aTree.xyz, 1.0);
}
`;

export const foliageShadowFragment = /* glsl */ `
${spraySampling}
varying vec2 vUv;
varying float vDue;
varying float vBare;
varying float vTile;
void main() {
	// (As full as the tree is from afar.)
	vec4 pic = sampleSpray(floor(vTile + 0.5), vUv, ${num(OWN_LEVEL + 1)});
	float due = vDue * 0.58 + pic.g * 0.42;
	if (pic.a * step(vBare, due) < 0.45) discard;
	gl_FragColor = vec4(1.0);
}
`;

/** GLSL3 MRT vertex/fragment shaders baking 4-view Albedo + LocalNormal/Lit/Kind impostors. */
export const impostorBakeVertex = /* glsl */ `
in vec4 aPart;
in vec4 aStem;
uniform float uModelId;
uniform highp sampler2D uSpeciesData;
out vec3 vNormal;
out vec2 vUv;
out vec4 vPart;
out float vHigh;
out vec4 vSpray;
vec4 spRow(float m, int row) {
	return texelFetch(uSpeciesData, ivec2(int(m + 0.5), row), 0);
}
void main() {
	vNormal = normal;
	vUv = uv;
	vPart = aPart;
	vHigh = position.y;
	vec4 phase = spRow(uModelId, 0);
	float fStart = spRow(uModelId, 3).w;
	float fCount = spRow(uModelId, 5).w;
	float lStart = spRow(uModelId, 2).w;
	float lCount = spRow(uModelId, 4).w;
	bool flower = fStart >= 0.0 && fract(aPart.w * 7.13) < phase.w;
	float variant = floor(fract(aPart.w * 31.7) * (flower ? fCount : lCount));
	vSpray = vec4((flower ? fStart : lStart) + variant, 0.5, flower ? 0.0 : phase.x, flower ? -1.0 : phase.y);
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const impostorBakeFragment = /* glsl */ `
precision highp float;
precision highp sampler2DArray;
#define IMPOSTOR 1
uniform float uModelId;
uniform highp sampler2D uSpeciesData;
uniform highp sampler2D uSprays;
uniform highp sampler2DArray uBarkTex;
in vec3 vNormal;
in vec2 vUv;
in vec4 vPart;
in float vHigh;
in vec4 vSpray;
layout(location = 0) out vec4 gAlbedo;
layout(location = 1) out vec4 gNormal;
vec4 spRow(float m, int row) {
	return texelFetch(uSpeciesData, ivec2(int(m + 0.5), row), 0);
}
${leafColorFn}
void main() {
	vec3 n = normalize(vNormal);
	if (vPart.x > 0.5) {
		bool flower = vSpray.w < 0.0;
		// (Blossom as it looks from as far off as this picture is seen: ./mipmaps.ts.)
		float clod = flower ? 3.0 : 0.0;
		float pad = 0.5 * exp2(clod) / ${num(SIDE)};
		vec2 uv = clamp(vUv, pad, 1.0 - pad);
		float ti = floor(vSpray.x + 0.5);
		vec2 tile = vec2(mod(ti, ${num(ATLAS_COLS)}), floor(ti / ${num(ATLAS_COLS)}));
		vec4 pic = textureLod(uSprays, (tile + uv) / vec2(${num(ATLAS_COLS)}, ${num(ATLAS_ROWS)}), clod);
		float due = vPart.y * 0.58 + pic.g * 0.42;
		float leaf = pic.a * step(vSpray.z, due);
		float twig = pic.b * (1.0 - smoothstep(0.6, 0.96, vSpray.z));
		float alpha = max(leaf, twig);
		if (alpha < 0.42) discard;
		vec3 col = flower ? spRow(uModelId, 6).rgb : leafColour(uModelId, vSpray.w, 0.5, due, pic.g);
		if (flower) col *= mix(vec3(0.76, 0.54, 0.62), vec3(1.0, 0.94, 0.96), smoothstep(0.24, 0.82, pic.r));
		else col *= 0.42 + 0.74 * pic.r;
		vec3 wood = spRow(uModelId, 9).rgb * 0.7;
		col = mix(wood, col, leaf / max(max(leaf, twig), 0.001));
		float lit = mix(pow(vPart.z, 0.7), 1.0, 0.55 * vSpray.z);
		gAlbedo = vec4(col, 1.0);
		gNormal = vec4(n * 0.5 + 0.5, 0.55 + 0.45 * clamp(lit, 0.0, 1.0));
	} else {
		vec4 r6 = spRow(uModelId, 6);
		vec4 r7 = spRow(uModelId, 7);
		vec4 r8 = spRow(uModelId, 8);
		vec4 r9 = spRow(uModelId, 9);
		vec4 r10 = spRow(uModelId, 10);
		vec4 tex = texture(uBarkTex, vec3(vUv, r6.w));
		vec3 bark = mix(r7.rgb, r8.rgb, tex.r);
		if (r10.x > 0.0) bark *= 1.0 - 0.58 * tex.a * r10.x;
		if (r10.y > 0.0) bark = mix(bark, r7.rgb * 0.42, tex.a * r10.y * 0.72);
		if (r9.w > 0.5) bark = mix(bark, vec3(0.62, 0.63, 0.5), tex.a * 0.65);
		if (r8.w > 0.0) bark = mix(bark, r9.rgb * (0.84 + 0.32 * tex.r), smoothstep(r8.w * 0.55, r8.w * 1.3, vHigh));
		bark *= 1.0 - r7.w * (1.0 - smoothstep(0.05, 1.4, vHigh));
		float lit = pow(vPart.z, 0.72);
		gAlbedo = vec4(bark, 1.0);
		gNormal = vec4(n * 0.5 + 0.5, 0.05 + 0.45 * clamp(lit, 0.0, 1.0));
	}
}
`;

/**
 * Far impostor card picking one of 4 horizontal baked views and relighting dynamically. A tree stands at `aAt`, so
 * many metres tall; nothing of it shows until its model is there. With GONE the trees end within sight: `uCardGone`.
 */
export const cardVertex = /* glsl */ `
attribute vec4 aAt;
attribute vec4 aKind;
uniform vec4 uFrames[MODELS];
uniform float uCardNear;
#ifdef GONE
// Seven trees in ten are gone about so far off, and the last between so far and so far.
uniform vec3 uCardGone;
#endif
uniform vec4 uHole;
${speciesGlsl}
// Up to how far off its crown glows, and how much.
varying vec2 vGlow;
varying vec2 vUv;
varying vec3 vWorld;
varying float vShade;
varying float vWarm;
varying float vTurn;
varying float vModel;
void main() {
	float m = aKind.x;
	vec4 frame = uFrames[int(m + 0.5)];
	vec3 base = (modelMatrix * vec4(aAt.xyz, 1.0)).xyz;
	vec3 toEye = cameraPosition - base;
	float off = length(toEye.xz);
	float stands = 1.0;
#ifdef GONE
	// (Each at its own distance, growing out of the ground: none is seen to come.)
	float own = fract(aKind.y * 0.7548);
	float gone = mod(aKind.y, 10.0) < 6.5 ? uCardGone.x * mix(0.8, 1.0, own) : mix(uCardGone.y, uCardGone.z, own);
	stands = 1.0 - smoothstep(gone * 0.84, gone, off);
#endif
	if (off < uCardNear || stands <= 0.0 || frame.z <= 0.0 || (base.x > uHole.x && base.x < uHole.z && base.z > uHole.y && base.z < uHole.w)) {
		gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
		return;
	}
	float size = aAt.w / frame.z;
	float turn = aKind.w;
	float c = cos(turn);
	float s = sin(turn);
	// Camera horizontal direction in tree-local space to pick the matching cardinal view.
	float lx = toEye.x * c + toEye.z * s;
	float lz = -toEye.x * s + toEye.z * c;
	float angle = atan(lx, lz);
	float viewIdx = mod(floor(angle / 1.5707963 + 0.5) + 4.0, 4.0);
	float cellIdx = floor(m + 0.5) * 4.0 + viewIdx;
	float col = mod(cellIdx, ${num(IMPOSTOR_COLS)});
	float row = floor(cellIdx / ${num(IMPOSTOR_COLS)});
	float wide = frame.x * 2.0 * size * (0.9 + 0.2 * fract(aKind.y * 0.618)) * mix(0.6, 1.0, stands);
	vec3 right = normalize(vec3(toEye.z, 0.0, -toEye.x));
	vec3 world = base + right * position.x * wide + vec3(0.0, position.y * frame.y * size * stands, 0.0);
	float u0 = (col * ${num(IMPOSTOR_CELL_W)} + ${num(IMPOSTOR_PAD)}) / ${num(IMPOSTOR_W)};
	float v0 = (row * ${num(IMPOSTOR_CELL_H)} + ${num(IMPOSTOR_PAD)}) / ${num(IMPOSTOR_H)};
	float uw = ${num(IMPOSTOR_CELL_W - 2 * IMPOSTOR_PAD)} / ${num(IMPOSTOR_W)};
	float vh = ${num(IMPOSTOR_CELL_H - 2 * IMPOSTOR_PAD)} / ${num(IMPOSTOR_H)};
	vUv = vec2(u0 + (position.x + 0.5) * uw, v0 + position.y * vh);
	vWorld = world;
	vShade = aKind.z;
	vWarm = (fract(sin(aKind.y * 7.233) * 9127.31) - 0.5) * 0.14;
	vTurn = turn;
	vModel = m;
	vGlow = vec2(spRow(m, 10).w, mix(${LEAF_GLOW}, 1.0, spRow(m, 0).w));
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const cardFragment = /* glsl */ `
${common}
${dayGlow}
uniform sampler2D uSheet;
uniform sampler2D uSheetNormal;
varying vec2 vGlow;
varying vec2 vUv;
varying vec3 vWorld;
varying float vShade;
varying float vWarm;
varying float vTurn;
varying float vModel;
void main() {
	vec4 albedo = texture2D(uSheet, vUv);
	if (albedo.a < 0.25) discard;
	vec4 enc = texture2D(uSheetNormal, vUv);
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
	if (isLeaf) baseCol *= vec3(1.0 + vWarm, 1.0 + vWarm * 0.25, 1.0 - vWarm * 0.7);
	vec3 sky = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
	float ndl = dot(n, uSunDir);
	float sun = (isLeaf ? max((ndl + 0.4) / 1.4, 0.0) : max(ndl, 0.0)) * uSunStrength * mix(0.28, 1.0, lit);
	float shade = isLeaf ? (0.38 + 0.62 * lit) : (0.76 + 0.28 * lit);
	vec3 light = sky * shade + uSunColour * sun;
	if (isLeaf) light += vGlow.y * dayThrough(vGlow.x, dist, max((ndl + 0.46) / 1.46, 0.0), 0.6);
	vec3 colour = baseCol * vShade * light;
	if (isLeaf) {
		float snow = smoothstep(0.32, 0.78, n.y * 0.6 + 0.3 * lit) * uCover;
		vec3 white = vec3(0.86, 0.88, 0.91) * (sky * shade + uSunColour * uSunStrength * max(n.y, 0.2) * 0.85);
		colour = mix(colour, white, snow * 0.88);
	} else {
		colour = weathered(colour, n, view, light, 0.7);
	}
	float alpha = smoothstep(0.25, 0.56, albedo.a);
	gl_FragColor = vec4(fogged(colour, dist, view), alpha);
}
`;
