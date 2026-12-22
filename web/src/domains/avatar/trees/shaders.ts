import { common } from "../train/shaders";
import { GROWN, KEPT } from "./mesh";
import { SIDE, VARIANTS } from "./sprays";

const number = (n: number) => n.toFixed(4);

/** What the near trees' surfaces and their shadows share: where a point stands, and how it sways. */
const standing = /* glsl */ `
attribute vec4 aPart;
attribute vec4 aStem;
#ifndef PICTURE
attribute vec4 aTree;
attribute vec4 aLook;
#endif
uniform float uClock;
uniform vec4 uPhase;
/** Leaves and flowers: the first of their pictures (flowers: less than 0 where there are none). */
uniform vec2 uLayers;
varying vec2 vUv;
/** Sprays: 1, when their leaves go, how well lit, a number of their own. Bark: 0, a number, lit, the way along. */
varying vec4 vPart;
/** Sprays: which picture; the tree's own number; its share of leaves gone and how far they have turned. */
varying vec4 vSpray;

float own(float n) {
	return fract(sin(n * 12.9898) * 43758.5453);
}
/** Branches and what grows on them give to the wind together, the far ends most. */
vec3 swaying(vec3 at, float seed) {
	float reach = length(at.xz) + 0.22 * max(at.y - 1.5, 0.0);
	float t = uClock * 1.15 + seed;
	float gust = sin(t + at.x * 0.35 + at.y * 0.16) + 0.45 * sin(t * 2.3 + at.z * 0.8);
	return vec3(gust, -0.25 * abs(gust), 0.6 * gust) * 0.0095 * reach;
}
vec3 placed(vec4 tree, vec4 look, float grown) {
	bool spray = aPart.x > 0.5;
	vec3 from = spray ? aStem.xyz : position - aStem.xyz;
	vec3 p = position;
	if (spray) {
		p = from + (position - from) * grown;
		p += normal * sin(uClock * 3.3 + aPart.w * 40.0 + look.y) * 0.022 * uv.y;
	}
	p += swaying(from, look.y);
	float c = cos(look.x);
	float s = sin(look.x);
	p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
	vUv = uv;
	vPart = aPart;
	// Trees of a kind keep a little apart through the year: none before the first leaf goes, nor
	// after the last.
	float apart = (own(look.y + 0.37) - 0.5) * 1.1;
	float bare = uPhase.x + apart * uPhase.x * (1.0 - uPhase.x);
	float turned = uPhase.y + apart * uPhase.y * (1.0 - uPhase.y);
	bool flower = uLayers.y >= 0.0 && fract(aPart.w * 7.13) < uPhase.w;
	float variant = floor(fract(aPart.w * 31.7) * ${number(VARIANTS)});
	vSpray = vec4((flower ? uLayers.y : uLayers.x) + variant, look.y, flower ? 0.0 : bare, flower ? -1.0 : turned);
	return p * tree.w + tree.xyz;
}
`;

export const treeVertex = /* glsl */ `
${standing}
uniform vec2 uThin;
varying vec3 vWorld;
varying vec3 vNormal;
/** Bark: from the axis out to here. */
varying vec3 vOff;
varying float vShade;
varying float vHigh;
void main() {
#ifdef PICTURE
	vec4 tree = vec4(0.0, 0.0, 0.0, 1.0);
	vec4 look = vec4(0.0, 0.0, 1.0, 0.0);
#else
	vec4 tree = aTree;
	vec4 look = aLook;
#endif
	float grown = 1.0;
	// Bare twigs hide nothing behind them, so that every one drawn costs: far off fewer do.
	float kept = mix(${number(KEPT)}, 0.2, smoothstep(0.92, 1.0, uPhase.x));
#ifdef FULL
	// Going away, the last-ranked sprays shrink to nothing and the others grow to cover for them,
	// until what is left is the light model's.
	vec3 foot = (modelMatrix * vec4(tree.xyz, 1.0)).xyz;
	float far = smoothstep(uThin.x, uThin.y, length(cameraPosition.xz - foot.xz));
	float last = mix(1.0, kept, far);
	grown = mix(1.0, ${number(GROWN)}, far) * clamp(1.0 - (aStem.w - last) / 0.08, 0.0, 1.0);
#elif !defined(PICTURE)
	grown = clamp(1.0 - (aStem.w - kept) / 0.08, 0.0, 1.0);
#endif
	vec4 world = modelMatrix * vec4(placed(tree, look, grown), 1.0);
	float c = cos(look.x);
	float s = sin(look.x);
	vWorld = world.xyz;
	vNormal = vec3(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c);
	vOff = aStem.xyz;
	vShade = look.z;
	vHigh = position.y;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/** A spray's picture with the leaves that are gone taken out: x the leaves' cover, y the twigs'. */
const leaves = /* glsl */ `
uniform highp sampler2DArray uSprays;
varying vec2 vUv;
varying vec4 vPart;
varying vec4 vSpray;
/** 0 for the leaf that goes first of all the tree's, 1 for the last. */
float dueOf(vec4 picture) {
	return vPart.y * 0.58 + picture.g * 0.42;
}
/** How many times the picture is halved here: 0 close by. */
float levelOf() {
	vec2 cell = vUv * ${number(SIDE)};
	vec2 dx = dFdx(cell);
	vec2 dy = dFdy(cell);
	return max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
}
vec2 coverOf(vec4 picture, float level) {
	// Each leaf goes at its own time. Where a picture element holds many leaves their numbers have
	// run together: there the spray thins evenly instead.
	float soft = mix(0.012, 0.3, smoothstep(1.0, 4.0, level));
	float gone = mix(-soft, 1.0 + soft, vSpray.z);
	float kept = smoothstep(gone - soft, gone + soft, dueOf(picture));
	// Thin twigs fade in the averaging, far off altogether; give them that back.
	return vec2(picture.a * kept, picture.b * min(3.2, 1.0 + 0.15 * level + 0.032 * level * level * level));
}
`;

export const treeFragment = /* glsl */ `
${common}
${leaves}
uniform vec4 uPhase;
uniform vec3 uFresh;
uniform vec3 uFull;
uniform vec3 uTurn[3];
uniform vec3 uFlower;
uniform float uThrough;
uniform vec3 uBarkDark;
uniform vec3 uBarkPale;
uniform vec3 uBarkUpper;
/** Furrows round and along to a metre, bands, plates; rings, the height the upper colour takes over, the dark foot. */
uniform vec4 uBark;
uniform vec3 uBarkMore;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vOff;
varying float vShade;
varying float vHigh;

float own(float n) {
	return fract(sin(n * 7.233) * 9127.31);
}
float noise3(vec3 p) {
	vec3 i = floor(p);
	vec3 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	vec4 low = vec4(hash(i), hash(i + vec3(1, 0, 0)), hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)));
	vec4 high = vec4(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)));
	vec4 m = mix(low, high, f.z);
	return mix(mix(m.x, m.y, f.x), mix(m.z, m.w, f.x), f.y);
}

/**
 * How far the bark stands out here, 0 in a furrow to 1. Each finer grain comes in once the eye is
 * near enough for it to be a few picture elements wide ('step': how far q goes in one).
 */
const mat3 askew = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);
float reliefOf(vec3 q, float step, float coarse) {
	float h = coarse * 0.68 + 0.16;
	// (Only those that show are worked out.)
	float second = 1.0 - smoothstep(0.1, 0.24, step);
	if (second > 0.0) h += (noise3(askew * q * 2.9 + 5.0) - 0.5) * 0.32 * second;
	float third = 1.0 - smoothstep(0.035, 0.085, step);
	if (third > 0.0) h += (noise3(askew * askew * q * 7.1 + 11.0) - 0.5) * 0.24 * third;
	float fourth = 1.0 - smoothstep(0.012, 0.032, step);
	if (fourth > 0.0) h += (noise3(askew * q * 17.0 + 3.0) - 0.5) * 0.12 * fourth;
	return h;
}
vec3 barkOf(float distance, inout vec3 n) {
	float radius = length(vOff);
	float thin = 1.0 - smoothstep(0.012, 0.04, radius);
	vec2 round = vOff.xz + vOff.y * vec2(0.7, -0.6);
	float along = vPart.w;
	vec3 colour = mix(uBarkDark, uBarkPale, 0.55);
	float near = 1.0 - smoothstep(12.0, 32.0, distance);
	if (near > 0.0) {
		vec3 q = vec3(round * uBark.x + vPart.y * 17.0, along * uBark.y);
		float coarse = noise3(q);
		float relief = reliefOf(q, max(length(dFdx(q)), length(dFdy(q))), coarse);
		float grain = smoothstep(0.2, 0.78, relief);
		// The light catches the ridges: the surface tilts with the relief.
		vec3 dx = dFdx(vWorld);
		vec3 dy = dFdy(vWorld);
		vec3 a = cross(dy, n);
		vec3 b = cross(n, dx);
		float area = dot(dx, a);
		vec3 slope = sign(area) * (dFdx(relief) * a + dFdy(relief) * b);
		float depth = 0.03 * near * smoothstep(0.02, 0.09, radius);
		n = normalize(abs(area) * n - depth * slope);
		vec3 furrowed = mix(uBarkDark, uBarkPale, grain);
		// Dark cracks between plates.
		float crack = 1.0 - smoothstep(0.0, 0.12, abs(coarse - 0.5));
		furrowed *= 1.0 - 0.62 * crack * uBark.w;
		// Short dark bands across.
		if (uBark.z > 0.0) {
			float band = smoothstep(0.62, 0.76, noise3(vec3(round * 7.0 + vPart.y * 9.0, along * 17.0)));
			furrowed = mix(furrowed, uBarkDark * 0.42, band * uBark.z * 0.72);
		}
		colour = mix(colour, furrowed, near);
	}
	if (uBarkMore.y > 0.0) colour = mix(colour, uBarkUpper * (0.85 + 0.3 * colour.g / uBarkPale.g), smoothstep(uBarkMore.y * 0.55, uBarkMore.y * 1.3, vHigh));
	// A culm's nodes: a pale ring with a dark line under it.
	float node = abs(fract(along + 0.5) - 0.5);
	float ring = uBarkMore.x * (1.0 - smoothstep(0.018, 0.05, node));
	colour = mix(colour, vec3(0.62, 0.63, 0.5), ring * 0.7);
	colour = mix(colour, uBarkUpper * 0.82, thin * (1.0 - uBarkMore.x));
	return colour * (1.0 - uBarkMore.z * (1.0 - smoothstep(0.05, 1.5, vHigh + 0.3 * noise3(vec3(round * 9.0, vHigh * 3.0)))));
}

/** Green to the first colour, to the full one, to the last, each leaf at its own pace. */
vec3 leafColour(float due, float mine) {
	vec3 green = mix(uFull, uFresh, uPhase.z);
	float at = vSpray.w * 1.5 - due * 0.5;
	vec3 colour = mix(green, uTurn[0], smoothstep(0.0, 0.38, at));
	colour = mix(colour, uTurn[1], smoothstep(0.3, 0.72, at));
	colour = mix(colour, uTurn[2], smoothstep(0.92, 1.35, at));
	// No two trees, nor two leaves, quite alike.
#ifdef PICTURE
	// (A picture is of no one tree: each card has its own share of this, see cardVertex.)
	float tree = 0.5;
#else
	float tree = own(vSpray.y);
#endif
	float warm = (fract(mine * 11.0) - 0.5) * 0.16 + (tree - 0.5) * 0.14;
	return colour * vec3(1.0 + warm, 1.0 + warm * 0.25, 1.0 - warm * 0.7);
}

void main() {
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	vec4 picture = texture(uSprays, vec3(clamp(vUv, 0.002, 0.998), floor(vSpray.x + 0.5)));
	float level = levelOf();
	vec2 cover = coverOf(picture, level);
	// Bare, the crown lets the light in.
	float lit = mix(pow(vPart.z, 0.7), 1.0, 0.65 * vSpray.z);
	vec3 sky = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
	float alpha = 1.0;
	vec3 colour;
	if (vPart.x > 0.5) {
		float leaf = clamp(cover.x, 0.0, 1.0);
		float twig = clamp(cover.y, 0.0, 1.0);
		alpha = max(leaf, twig);
#ifndef PICTURE
		// Close by a crisp edge about as wide as a picture element, for the multisampling to cover;
		// further off the leaves' own cover, each spray's a little different so that those one behind
		// another do not leave the same gaps.
		float crisp = clamp((alpha - 0.45) / max(fwidth(alpha), 0.0001) * 0.8 + 0.5, 0.0, 1.0);
		float loose = alpha * (0.95 + 0.6 * fract(vPart.w * 57.3));
		alpha = mix(crisp, loose, smoothstep(1.2, 3.0, level));
		// Seen edge on a spray would be a hard line: let it go.
		vec3 face = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
		alpha *= smoothstep(0.02, 0.09, abs(dot(face, view)));
#else
		// A leaf hides what is behind it or is not there: half there, it would leave a hole in the crown.
		alpha = leaf > twig ? step(0.5, alpha) : smoothstep(0.14, 0.86, alpha);
#endif
		if (alpha < 0.12) discard;
		float sun = max(dot(n, uSunDir) * 0.86 + 0.14, 0.0) * uSunStrength * mix(0.12, 1.0, lit);
		float shade = 0.32 + 0.68 * lit;
		// (Fine twigs far off run together into a haze that takes the light all through.)
		vec3 wood = uBarkUpper * mix(0.62, 1.0, smoothstep(2.0, 5.0, level)) * (sky * shade + uSunColour * sun * 0.8);
		bool flower = vSpray.w < 0.0;
		vec3 green = flower ? uFlower : leafColour(dueOf(picture), picture.g);
		vec3 light = sky * shade + uSunColour * sun;
		if (flower) {
			// Petals scatter the light among them: a cloud of flowers is pale all through, its shade
			// never deep nor as blue as the sky that lights it. Their hearts and buds are pinker.
			green *= mix(vec3(0.94, 0.74, 0.79), vec3(1.0), smoothstep(0.42, 0.74, picture.r)) * (0.86 + 0.2 * picture.r);
			vec3 even = mix(sky, vec3(dot(sky, vec3(0.3, 0.59, 0.11))), 0.6);
			light = even * (1.4 + 0.1 * lit) + uSunColour * (sun * 0.42 + uSunStrength * 0.18);
		} else green *= 0.42 + 0.72 * picture.r;
		green *= vShade;
		// Against the sun the leaves glow with what comes through them.
		float against = pow(max(-dot(view, uSunDir), 0.0), 3.0);
		float glow = uThrough * uSunStrength * (0.07 + 0.6 * against) * mix(0.2, 1.0, lit) * picture.r * (flower ? 0.3 : 1.0);
		green = green * light + green * uSunColour * vec3(1.12, 1.06, 0.66) * glow;
		// Snow on what lies open to the sky.
		float snow = smoothstep(0.3, 0.8, n.y * 0.55 + picture.r * 0.35 + 0.3 * lit - 0.12) * uCover;
		vec3 white = vec3(0.86, 0.88, 0.91) * (sky * shade + uSunColour * uSunStrength * max(n.y, 0.2) * 0.9);
		green = mix(green, white, snow * 0.9);
		wood = mix(wood, white, snow * 0.45);
		// Leaves lie over the twigs that bear them.
		colour = mix(wood, green, leaf / max(max(leaf, twig), 0.001));
	} else {
		vec3 bark = barkOf(distance, n);
		sky = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
		float sun = max(dot(n, uSunDir), 0.0) * uSunStrength * mix(0.45, 1.0, lit);
		float shade = (0.85 + 0.3 * lit) * (0.6 + 0.4 * smoothstep(-0.1, 1.2, vHigh));
		vec3 light = sky * shade + uSunColour * sun;
		colour = weathered(bark * vShade * light, n, view, light, 0.7);
	}
#ifdef PICTURE
	gl_FragColor = vec4(colour * alpha, alpha);
#else
	gl_FragColor = vec4(fogged(colour, distance, view), alpha);
#endif
}
`;

export const treeShadowVertex = /* glsl */ `
${standing}
void main() {
	gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(placed(aTree, aLook, 1.0), 1.0);
}
`;

export const treeShadowFragment = /* glsl */ `
${leaves}
void main() {
	if (vPart.x > 0.5) {
		// The twigs as they are, without what coverOf adds for the eye: a bare crown's shade is thin.
		vec4 picture = texture(uSprays, vec3(vUv, floor(vSpray.x + 0.5)));
		if (max(coverOf(picture, levelOf()).x, picture.b * 1.6) < 0.45) discard;
	}
	gl_FragColor = vec4(1.0);
}
`;

/**
 * A far tree: a card turned to the eye with its model's picture from the sheet that TreeKit.paint
 * draws. `uFrames[model]` is where the picture lies and how wide (half) and high it stands.
 */
export const cardVertex = /* glsl */ `
attribute vec4 aAt;
attribute vec4 aKind;
uniform vec4 uFrames[MODELS];
uniform vec2 uCellUv;
/** Nearer than this, or in this square of ground, another draws the tree. (Left unset they cut none.) */
uniform float uCardNear;
uniform vec4 uHole;
varying vec2 vUv;
varying vec3 vWorld;
varying float vShade;
varying float vWarm;
void main() {
	vec4 frame = uFrames[int(aKind.x + 0.5)];
	vec3 base = (modelMatrix * vec4(aAt.xyz, 1.0)).xyz;
	vec3 toEye = cameraPosition - base;
	if (length(toEye.xz) < uCardNear || (base.x > uHole.x && base.x < uHole.z && base.z > uHole.y && base.z < uHole.w)) {
		gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
		return;
	}
	float wide = frame.z * 2.0 * aAt.w * (0.9 + 0.22 * fract(aKind.y * 0.618));
	vec3 right = normalize(vec3(toEye.z, 0.0, -toEye.x));
	vec3 world = base + right * position.x * wide + vec3(0.0, position.y * frame.w * aAt.w, 0.0);
	float flip = step(0.5, fract(aKind.y * 0.37));
	vec2 at = clamp(vec2(mix(position.x + 0.5, 0.5 - position.x, flip), position.y), 0.002, 0.998);
	vUv = frame.xy + at * uCellUv;
	vWorld = world;
	vShade = aKind.z;
	// How warm this tree's green is, as leafColour has it.
	vWarm = (fract(sin(aKind.y * 7.233) * 9127.31) - 0.5) * 0.14;
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const cardFragment = /* glsl */ `
${common}
uniform sampler2D uSheet;
varying vec2 vUv;
varying vec3 vWorld;
varying float vShade;
varying float vWarm;
void main() {
	vec4 picture = texture2D(uSheet, vUv);
	if (picture.a < 0.05) discard;
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 colour = picture.rgb / max(picture.a, 0.14);
	colour *= vec3(1.0 + vWarm, 1.0 + vWarm * 0.25, 1.0 - vWarm * 0.7);
	float alpha = clamp(picture.a * (1.0 + distance / 260.0), 0.0, 1.0);
	gl_FragColor = vec4(fogged(colour * vShade, distance, toEye / distance), alpha);
}
`;
