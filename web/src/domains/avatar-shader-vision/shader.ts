import { visionPatterns } from "@eumenes/backdrops/parts/vision/patterns";
import { FACE_BLUSH_GLSL, SHARED_LIGHTING_GLSL } from "../avatar-shader-core";

/** `vBindPos`: millimetres on the body as it was modelled, so that nothing slides when it moves. */
export const visionSurface = /* glsl */ `
varying vec3 vBindPos;
varying vec3 vBindNormal;
${visionPatterns}
`;

/**
 * The light and shade of the thing itself: how much of the light falls on it, `lit`, with its rim
 * `rim`, and how light it is, `paleness`; and `plain`, how much of that shows as it is, not under
 * lines or signs: of the mouth and of thin trimmings.
 */
const shaped = /* glsl */ `
	#ifdef VISION_UNLIT
		vec3 base = diffuseColor.rgb;
		float lit = 1.0;
		float rim = 0.0;
	#else
		${SHARED_LIGHTING_GLSL}
		float lit = smoothstep(-0.2, 0.9, key) * (0.5 + 0.5 * shadow);
		float rim = pow(1.0 - clamp(facing, 0.0, 1.0), 2.2);
	#endif
	float paleness = clamp(dot(base, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
	#if defined(VISION_MOUTH) || defined(AVATAR_PART_DETAIL)
		float plain = 0.6;
	#else
		float plain = 0.0;
	#endif
	vec3 place = vBindPos * 0.001;
`;

/** The same where lines or signs run on over the eyes as over the skin: painted, they would float on it. */
const evened = /* glsl */ `
	${shaped}
	#if (defined(AVATAR_PART_EYE) || defined(AVATAR_PART_SKIN_ACCENT)) && !defined(VISION_MOUTH)
		paleness = 0.6;
		lit = min(lit, 0.75);
	#endif
`;

const code = /* glsl */ `
	${evened}
	float tone = clamp(pow(paleness, 0.6) * (0.35 + 0.65 * lit), 0.0, 1.0);
	vec3 dx = dFdx(place), dy = dFdy(place);
	vec3 flat_ = cross(dx, dy);
	vec3 face = dot(vBindNormal, vBindNormal) > 0.01 ? normalize(vBindNormal) : flat_ / max(length(flat_), 1e-12);
	float signs = vCodeOn(place, vec3(0.0), face, dx, dy, 7.0 * uCodePixel, 0.15 + 0.85 * tone, uCodeTime, 0.0);
	float v = signs * 1.05 + tone * tone * 0.42 + rim * 0.65;
	v = mix(v, tone + 0.05, plain * 0.8);
	#ifdef VISION_STROKE
		v = 0.95;
	#endif
	gl_FragColor = vec4(vCodeColour(v), diffuseColor.a);
`;

/** What lies between the lines (./wires.ts): dark, the features a little less so. */
const wireframe = /* glsl */ `
	${evened}
	float v = paleness * (0.4 + 0.6 * lit);
	vec3 fill = vLineColour(0.0, 1.0) + vec3(0.12, 0.18, 0.20) * v * mix(0.45, 3.2, plain) + vec3(0.10, 0.17, 0.20) * rim;
	#ifdef VISION_STROKE
		fill = vLineColour(0.85, 1.0);
	#endif
	// Straight to the screen, which takes light and not levels.
	gl_FragColor = vec4(pow(fill, vec3(2.2)), diffuseColor.a);
`;

/**
 * The thing's own colours in light and shade, each of one tone: for a picture of large pieces, which
 * ./post.ts makes of it.
 */
const coloured = /* glsl */ `
	${shaped}
	${FACE_BLUSH_GLSL}
	// Here the face is read by its eyes as well: they and what is drawn on it lie less in the shade.
	#if defined(AVATAR_PART_EYE)
		plain = 1.0;
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		plain = 0.6;
	#endif
	float day = mix(smoothstep(0.30, 0.42, lit), 1.0, plain * 0.7);
	vec3 colour = base * mix(vec3(0.52, 0.50, 0.59), vec3(0.86), day) + base * rim * 0.12;
	gl_FragColor = vec4(pow(clamp(colour, 0.0, 1.0), vec3(1.0 / 2.2)), diffuseColor.a);
`;

/**
 * The thing's own colours, for the picture the cubes of a face are coloured from (./statue.ts); and, as
 * alpha, how much they count: eyes, lashes and mouth are thinner than a cube, and it is them one reads.
 */
const plain = /* glsl */ `
	vec3 base = diffuseColor.rgb;
	${FACE_BLUSH_GLSL}
	#if defined(AVATAR_PART_EYE) || defined(AVATAR_PART_SKIN_ACCENT)
		float counts = 1.0;
	#else
		float counts = 0.12;
	#endif
	gl_FragColor = vec4(pow(clamp(base, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0) * counts;
`;

/** Of each vision: its own uniforms, and what replaces the material's light. */
export const visionShaders = {
	wireframe: { surface: visionSurface, body: wireframe },
	code: {
		surface: `uniform float uCodeTime;\nuniform float uCodePixel;\n${visionSurface}`,
		body: code,
	},
	pixel: { surface: visionSurface, body: coloured },
	voxel: { surface: visionSurface, body: plain },
};
