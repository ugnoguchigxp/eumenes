import { elementSurface } from "@eumenes/backdrops/parts/elements/glsl";
import type { Element } from "@eumenes/backdrops/parts/elements/kinds";
import { fireColour } from "@eumenes/backdrops/parts/vision/fire";
import { visionPatterns } from "@eumenes/backdrops/parts/vision/patterns";
import { FACE_BLUSH_GLSL, SHARED_LIGHTING_GLSL } from "../avatar-shader-core";

/** `vBindPos`: millimetres on the body as it was modelled, so that nothing slides when it moves. */
export const visionSurface = /* glsl */ `
varying vec3 vBindPos;
varying vec3 vBindNormal;
/** Where it is before the eye, in metres. */
varying vec3 vSeenAt;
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
	float signs = vCodeOn(place, vec3(0.0), face, dx, dy, 7.0 * uCodePixel, 0.15 + 0.85 * tone, uTime, 0.0);
	float v = signs * 1.05 + tone * tone * 0.42 + rim * 0.65;
	v = mix(v, tone + 0.05, plain * 0.8);
	#ifdef VISION_STROKE
		v = 0.95;
	#endif
	gl_FragColor = vec4(vCodeColour(v), diffuseColor.a);
`;

/** What lies between the lines (./wires.ts): dark, the face less so, and all of it with its rim. */
const wireframe = /* glsl */ `
	${evened}
	#if defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN) || defined(AVATAR_PART_EYE) || defined(AVATAR_PART_SKIN_ACCENT)
		float body = 2.0;
	#else
		float body = 1.0;
	#endif
	float tone = pow(paleness, 0.6) * (0.35 + 0.65 * lit);
	float line = mix(rim * 0.55, tone, plain * 0.8);
	#ifdef VISION_STROKE
		line = 0.85;
	#endif
	// Straight to the screen, which takes light and not levels.
	gl_FragColor = vec4(pow(vLineColour(line, 1.0) + vec3(0.10, 0.17, 0.20) * tone * body, vec3(2.2)), diffuseColor.a);
`;

/**
 * Embers: what is pale glows the most, and glowing patches wander over cloth and hair. The flames round
 * them are ./post.ts's.
 */
const embers = /* glsl */ `
	${shaped}
	${FACE_BLUSH_GLSL}
	paleness = clamp(dot(base, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
	float heat = 0.30 + 0.50 * pow(paleness, 0.45) * (0.52 + 0.48 * lit) + 0.13 * rim;
	// The face is read by its own light and dark: the skin glows evenly, and the eyes stand out from it.
	#if defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)
		heat = 0.57 + 0.25 * paleness * (0.60 + 0.40 * lit) + 0.05 * rim;
	#elif defined(AVATAR_PART_EYE) || defined(AVATAR_PART_SKIN_ACCENT)
		heat = 0.26 + 0.62 * pow(paleness, 0.7);
	#else
		float drift = vFbm(place * vec3(9.0, 6.0, 9.0) - vec3(0.0, uTime * 0.35, uTime * 0.10));
		float crack = pow(1.0 - abs(vFbm(place * 26.0 - vec3(0.0, uTime * 0.12, 0.0)) * 2.0 - 1.0), 7.0);
		heat += (drift - 0.48) * 0.34 + crack * 0.10;
	#endif
	#ifdef VISION_STROKE
		heat = 0.34;
	#endif
	gl_FragColor = vec4(min(vExposed(vSoot(clamp(heat, 0.0, 0.92))) + vec3(0.050, 0.008, 0.004), 0.97), diffuseColor.a);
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

/**
 * The figure made of an element, from its own colours in light and shade. What goes on over it is fixed to the body;
 * over the skin there is little of it, and the eyes and the mouth keep some of what they are, or nobody would know the
 * face; of the stone's cracks nothing at all. `often`: how often its pattern comes over a metre. What leaves the figure for the air round it is ./post.ts's.
 */
const madeOf = (element: Element, often: number) => /* glsl */ `
	${shaped}
	${FACE_BLUSH_GLSL}
	float calm = 0.0, kept = 0.0;
	#if defined(VISION_STROKE) || defined(VISION_MOUTH)
		calm = 1.0;
		kept = 0.35;
	#elif defined(AVATAR_PART_EYE)
		calm = 1.0;
		kept = 0.6;
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		calm = 1.0;
		kept = 0.45;
	#elif defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)
		calm = ${element === "earth" ? "1.0" : "0.88"};
		kept = 0.28;
	#endif
	vec3 flat_ = eUnit(cross(dFdx(vSeenAt), dFdy(vSeenAt)));
	#ifdef VISION_UNLIT
		vec3 looks = flat_;
	#else
		vec3 looks = normal;
	#endif
	float day = mix(smoothstep(0.05, 0.95, lit), 1.0, min(calm, 0.7));
	vec3 shown = pow(clamp(base * mix(vec3(0.42, 0.41, 0.48), vec3(0.90), day), 0.0, 1.0), vec3(1.0 / 2.2));
	const float often = ${often.toFixed(1)};
	Body body = Body(place * often, often, vBindNormal, vec3(0.0, 1.0, 0.0), vSeenAt, looks, eUnit((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), calm);
	vec3 made = mix(${element}On(body, uTime, shown), shown, kept);
	gl_FragColor = vec4(min(made, 0.97), diffuseColor.a);
`;
const element = (name: Element, often: number) => ({
	surface: `uniform float uTime;\n${visionSurface}${elementSurface(name)}`,
	body: madeOf(name, often),
});

/** Of each vision: its own uniforms, and what replaces the material's light. */
export const visionShaders = {
	wireframe: { surface: visionSurface, body: wireframe },
	code: {
		surface: `uniform float uTime;\nuniform float uCodePixel;\n${visionSurface}`,
		body: code,
	},
	flame: {
		surface: `uniform float uTime;\n${visionSurface}${fireColour}`,
		body: embers,
	},
	pixel: { surface: visionSurface, body: coloured },
	voxel: { surface: visionSurface, body: plain },
	water: element("water", 5),
	earth: element("earth", 9),
	wind: element("wind", 5),
	thunder: element("thunder", 4),
	dark: element("dark", 5),
	light: element("light", 5),
};
