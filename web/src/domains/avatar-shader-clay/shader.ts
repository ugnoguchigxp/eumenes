import {
	FACE_BLUSH_LINES_GLSL,
	SHARED_LIGHTING_GLSL,
} from "../avatar-shader-core";

export const clayAccent =
	/^(Gold • |Pin • |Buttons • |Shoes • |gold|champ|Buckle • brass|gem|glow_Ruby|milk$|horn$|edge$|patent$|calf$|sole$|welted$|toe$)/;

// Sample in millimetres on the undeformed mesh; many avatar parts have no UVs,
// so hand-kneaded undulations and fine clay grain stay anchored across poses.
export const claySurface = /* glsl */ `
varying vec3 vBindPos;
varying vec3 vClayAxisX;
varying vec3 vClayAxisY;

float clayHash(vec3 cell) {
	vec3 p = fract(cell * vec3(0.1031, 0.1030, 0.0973));
	p += dot(p, p.yxz + 33.33);
	return fract((p.x + p.y) * p.z);
}

// C2-continuous quintic 3D value noise returning (value in [-0.5, 0.5], analytical grad).
vec4 clayNoiseGrad(vec3 p) {
	vec3 i = floor(p);
	vec3 f = fract(p);
	vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	vec3 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);

	float v000 = clayHash(i + vec3(0.0, 0.0, 0.0));
	float v100 = clayHash(i + vec3(1.0, 0.0, 0.0));
	float v010 = clayHash(i + vec3(0.0, 1.0, 0.0));
	float v110 = clayHash(i + vec3(1.0, 1.0, 0.0));
	float v001 = clayHash(i + vec3(0.0, 0.0, 1.0));
	float v101 = clayHash(i + vec3(1.0, 0.0, 1.0));
	float v011 = clayHash(i + vec3(0.0, 1.0, 1.0));
	float v111 = clayHash(i + vec3(1.0, 1.0, 1.0));

	float k0 = v000;
	float k1 = v100 - v000;
	float k2 = v010 - v000;
	float k3 = v001 - v000;
	float k4 = v000 - v100 - v010 + v110;
	float k5 = v000 - v010 - v001 + v011;
	float k6 = v000 - v100 - v001 + v101;
	float k7 = -v000 + v100 + v010 - v110 + v001 - v101 - v011 + v111;

	float val = (k0 + k1 * u.x + k2 * u.y + k3 * u.z
		+ k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x
		+ k7 * u.x * u.y * u.z) - 0.5;
	vec3 grad = du * vec3(
		k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z,
		k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x,
		k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y
	);
	return vec4(val, grad);
}
`;

// Hand-modelled puppets are never perfectly true: a smooth vector field over
// the bind pose warps every silhouette by up to two millimetres. Neighbouring
// layers (eyes, lashes, lids) move together, so nothing separates or cracks.
export const clayLumpVertex = /* glsl */ `
float clayLumpHash(vec3 cell) {
	vec3 p = fract(cell * vec3(0.1031, 0.1030, 0.0973));
	p += dot(p, p.yxz + 33.33);
	return fract((p.x + p.y) * p.z);
}

float clayLumpNoise(vec3 p) {
	vec3 i = floor(p);
	vec3 f = fract(p);
	vec3 u = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(
			mix(clayLumpHash(i), clayLumpHash(i + vec3(1.0, 0.0, 0.0)), u.x),
			mix(clayLumpHash(i + vec3(0.0, 1.0, 0.0)), clayLumpHash(i + vec3(1.0, 1.0, 0.0)), u.x),
			u.y
		),
		mix(
			mix(clayLumpHash(i + vec3(0.0, 0.0, 1.0)), clayLumpHash(i + vec3(1.0, 0.0, 1.0)), u.x),
			mix(clayLumpHash(i + vec3(0.0, 1.0, 1.0)), clayLumpHash(i + vec3(1.0, 1.0, 1.0)), u.x),
			u.y
		),
		u.z
	) - 0.5;
}

vec3 clayLumps(vec3 mm) {
	vec3 p = mm / 40.0;
	return vec3(
		clayLumpNoise(p + vec3(4.1, -2.7, 9.3)),
		clayLumpNoise(p + vec3(-6.5, 8.8, -1.4)),
		clayLumpNoise(p + vec3(1.7, 5.2, -8.6))
	) * 4.0;
}
`;

export const clayLumpDisplace = /* glsl */ `
	transformed += clayLumps(position * 1000.0) * 0.001;
`;

const clayBody = /* glsl */ `
	#ifdef AVATAR_BLUSH_STROKE
		// The cheeks carry their own blush lines (FACE_BLUSH_LINES_GLSL).
		discard;
	#endif
	float footprint = max(length(dFdx(vBindPos)), length(dFdy(vBindPos)));
	float midFade = 1.0 - smoothstep(2.20, 6.00, footprint);

	// Hand-smoothed plasticine: broad, barely-there unevenness and a few soft,
	// shallow dents. No fingerprints, grain or specks; the surface reads smooth.
	vec4 knead = clayNoiseGrad(vBindPos * 0.030);
	knead.yzw *= 0.030;
	vec4 dent = clayNoiseGrad(vBindPos * 0.065 + vec3(3.7, -8.1, 5.2));
	dent.yzw *= 0.065 * midFade;

	#ifdef AVATAR_PART_HAIR
		// A few broad, soft grooves down the hair mass. They follow the angle
		// around the head's vertical axis, so they run along the hair on every
		// side and never become horizontal stripes on the fringe.
		vec2 headPlane = vec2(vBindPos.x, vBindPos.z + 5.0);
		float headR2 = max(dot(headPlane, headPlane), 400.0);
		float headAngle = atan(headPlane.x, headPlane.y);
		vec3 angleGrad = vec3(headPlane.y / headR2, 0.0, -headPlane.x / headR2);
		const float lockK = 4.5;
		vec4 lockNoise = clayNoiseGrad(vec3(headAngle * lockK, vBindPos.y * 0.008, 3.1));
		vec3 lockGrad = lockNoise.y * lockK * angleGrad + vec3(0.0, lockNoise.z * 0.008, 0.0);
		float vShape = lockNoise.x / sqrt(lockNoise.x * lockNoise.x + 0.02);
		vec3 sculptGrad = -vShape * lockGrad * (0.45 + 0.55 * midFade);
	#else
		vec3 sculptGrad = vec3(0.0);
	#endif

	float bumpScale = 1.0;
	vec3 clayGradBind = vec3(0.0);
	float warmScatter = 0.3;

	#ifdef AVATAR_PART_EYE
		bumpScale = 0.0;
	#elif defined(AVATAR_PART_MAID_SKIN) || defined(AVATAR_PART_SKIN)
		clayGradBind = knead.yzw * 0.8 + dent.yzw * 0.10;
		warmScatter = 1.0;
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		clayGradBind = knead.yzw * 0.6 + dent.yzw * 0.08;
		warmScatter = 0.6;
	#elif defined(AVATAR_PART_HAIR)
		clayGradBind = knead.yzw * 1.0 + sculptGrad * 2.0 + dent.yzw * 0.10;
	#elif defined(CLAY_ACCENT)
		clayGradBind = knead.yzw * 0.8 + dent.yzw * 0.12;
	#else
		clayGradBind = knead.yzw * 1.4 + dent.yzw * 0.20;
	#endif

	// Transform the bind-space gradient into view space and tilt the normal.
	vec3 clayNormal = normal;
	if (bumpScale > 0.0) {
		float lx = length(vClayAxisX);
		vec3 ax = lx > 1e-6 ? vClayAxisX / lx : vec3(1.0, 0.0, 0.0);
		vec3 orthoY = vClayAxisY - ax * dot(vClayAxisY, ax);
		float ly = length(orthoY);
		vec3 fallbackY = abs(ax.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
		vec3 ay = ly > 1e-6 ? orthoY / ly : normalize(cross(fallbackY, ax));
		vec3 az = cross(ax, ay);
		vec3 gradView = clayGradBind.x * ax + clayGradBind.y * ay + clayGradBind.z * az;
		vec3 surfGrad = gradView - normal * dot(gradView, normal);
		float sgLen = length(surfGrad);
		if (sgLen > 0.35) surfGrad *= 0.35 / sgLen;
		clayNormal = normalize(normal - surfGrad);
	}

	// Bright, soft photo lighting: a large overhead source wrapping far round the
	// forms, shallow shadows and a high fill, as in a clay animation still.
	vec3 studioKey = normalize(mix(keyDir, normalize(vec3(-0.22, 0.78, 0.58)), 0.55));
	vec3 studioHalf = normalize(studioKey + viewDir);
	float studioNdl = dot(clayNormal, studioKey);
	float studioNdh = max(dot(clayNormal, studioHalf), 0.0);
	float clayWrap = clamp((studioNdl + 0.55) / 1.55, 0.0, 1.0);
	float clayDiff = clayWrap * clayWrap * (3.0 - 2.0 * clayWrap);
	float clayShadow = mix(0.62, 1.0, shadow);
	float direct = clayDiff * clayShadow;

	// The ambient hue follows the hemisphere light, which carries the chosen background colour.
	float skyMix = clamp(clayNormal.y * 0.5 + 0.5, 0.0, 1.0);
	float ambientLevel = mix(0.40, 0.55, skyMix);
	float ambientLuma = max(dot(ambientTint, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
	vec3 ambientColor = mix(vec3(1.0), ambientTint / ambientLuma, 0.30);
	vec3 lightColor = ambientColor * ambientLevel + vec3(1.00, 0.98, 0.95) * (direct * 0.72);

	vec3 paint;
	#ifdef AVATAR_PART_EYE
		// Glossy glass-bead eyes set into the clay, with an upper-lid shadow.
		vec3 eyeBase = base * 0.95;
		float lidShadow = mix(0.62, 1.0, smoothstep(0.46, -0.18, normal.y));
		float eyeShadow = mix(0.78, 1.0, shadow);
		paint = eyeBase * lidShadow * eyeShadow + totalEmissiveRadiance * 1.02;
		vec3 eyeHalf = normalize(normalize(vec3(-0.26, 0.58, 0.77)) + viewDir);
		float eyeCatch = smoothstep(0.985, 0.996, max(dot(normal, eyeHalf), 0.0));
		float eyeDome = pow(max(dot(normal, eyeHalf), 0.0), 42.0);
		paint += vec3(0.34, 0.36, 0.40) * eyeCatch + vec3(0.09, 0.095, 0.105) * eyeDome * lidShadow;
	#else
		vec3 clayBase = base;
		#ifdef AVATAR_PART_HAIR
			// Merge baked highlight locks into one solid mass of hair clay.
			float hairLuma = dot(base, vec3(0.2126, 0.7152, 0.0722));
			clayBase *= mix(1.0, 0.24 / max(hairLuma, 0.24), smoothstep(0.12, 0.50, hairLuma) * 0.90);
		#endif
		// One solid, slightly richer pigment per part, never pitch black.
		float baseLuma = dot(clayBase, vec3(0.2126, 0.7152, 0.0722));
		vec3 pigment = mix(vec3(baseLuma), clayBase, 1.15) * 0.95 + 0.012;
		pigment = max(pigment, vec3(0.0));
		float pigmentLuma = dot(pigment, vec3(0.2126, 0.7152, 0.0722));

		// Clay shadows deepen in hue instead of turning grey.
		vec3 richPigment = max(mix(vec3(pigmentLuma), pigment, 1.25), vec3(0.0));
		vec3 shadedPigment = mix(pigment, richPigment, (1.0 - clamp(direct, 0.0, 1.0)) * 0.4);
		paint = shadedPigment * lightColor + totalEmissiveRadiance * 0.90;

		// A little light scattering into the clay near the terminator.
		float terminator = smoothstep(-0.40, 0.0, studioNdl) * (1.0 - smoothstep(0.0, 0.40, studioNdl));
		paint += pigment * vec3(0.16, 0.06, 0.04) * (terminator * warmScatter * clayShadow);

		// Plasticine satin: a broad, soft, slightly milky sheen that rolls over
		// the rounded forms. It shows on dark clay too, but never as a streak.
		float sheenBody = mix(0.85, 1.0, smoothstep(0.02, 0.30, pigmentLuma));
		float sheen = (pow(studioNdh, 4.0) * 0.075 + pow(studioNdh, 18.0) * 0.030)
			* clayDiff * shadow * sheenBody;
		#ifdef CLAY_ACCENT
			sheen *= 1.4;
		#endif
		paint += mix(vec3(0.95, 0.95, 0.94), pigment, 0.25) * sheen * (1.0 + 0.20 * uAvatarPulse);

		#if defined(AVATAR_PART_MAID_SKIN) || defined(AVATAR_PART_SKIN)
			paint *= mix(vec3(1.0), vec3(1.04, 0.985, 0.965), uAvatarWarmth);
		#endif
		#ifdef AVATAR_PART_MAID_SKIN
			float noseShade = vNose * (1.0 - 0.80 * smoothstep(0.30, 0.90, studioNdl));
			paint *= mix(vec3(1.0), vec3(0.92, 0.85, 0.83), noseShade);
			paint = mix(paint, paint * vec3(0.80, 0.50, 0.52), blushLines * 0.85);
		#endif
		#ifdef CLAY_ACCENT
			paint += totalEmissiveRadiance * (0.25 * uAvatarPulse);
		#endif
	#endif
`;

const clayOutput = /* glsl */ `
	gl_FragColor = vec4(paint, diffuseColor.a);
`;

export const clayFragmentBody =
	SHARED_LIGHTING_GLSL + FACE_BLUSH_LINES_GLSL + clayBody + clayOutput;

// Unlit face paint (eyes, lashes, brows, mouth) is painted onto the clay in a
// stop-motion puppet, so it takes the same set lighting instead of glowing
// flat like a sticker. Unlit materials carry no light uniforms, so the key
// direction is the clay pass's own fixed view-space one.
export const clayPaintVertexHeader = /* glsl */ `
varying vec3 vClayPaintNormal;
`;

export const clayPaintNormalVertex = /* glsl */ `
	#ifdef USE_SKINNING
		vClayPaintNormal = normalMatrix * (skinMatrix * vec4(normal, 0.0)).xyz;
	#else
		vClayPaintNormal = normalMatrix * normal;
	#endif
`;

export const clayPaintFragment = /* glsl */ `
	vec3 paintNormal = normalize(vClayPaintNormal) * (gl_FrontFacing ? 1.0 : -1.0);
	vec3 paintKey = normalize(vec3(-0.30, 0.75, 0.58));
	float paintWrap = clamp((dot(paintNormal, paintKey) + 0.55) / 1.55, 0.0, 1.0);
	paintWrap = paintWrap * paintWrap * (3.0 - 2.0 * paintWrap);
	outgoingLight *= vec3(0.48 + 0.07 * clamp(paintNormal.y, 0.0, 1.0))
		+ vec3(1.00, 0.98, 0.95) * (paintWrap * 0.72);
	#ifdef CLAY_PAINT_EYE
		// Glass-bead eyes: one crisp window reflection over the painted iris.
		vec3 paintHalf = normalize(paintKey + vec3(0.0, 0.0, 1.0));
		float bead = smoothstep(0.975, 0.995, max(dot(paintNormal, paintHalf), 0.0));
		outgoingLight += vec3(0.30, 0.31, 0.33) * bead;
	#endif
	#include <opaque_fragment>
`;
