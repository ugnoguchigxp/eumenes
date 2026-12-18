import { common } from "./shaders";

/**
 * The trees of tree-models.ts. Bark is lit as round tubes; each leaf card draws a spray of
 * leaves (a ragged outline with gaps), lit as part of the rounded crown it sits in, a little
 * light coming through from behind. Deciduous trees drop their leaf cards one by one through
 * autumn into winter, leaving the branches. With PICTURE the tree is drawn into the pictures the
 * far cards show: lit, but not yet in the haze.
 */
export const treeVertex = /* glsl */ `
attribute vec4 aPart;
#ifndef PICTURE
attribute vec4 aTree;
attribute vec4 aLook;
#endif
uniform float uClock;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec4 vPart;
varying vec2 vLook;
void main() {
#ifdef PICTURE
	vec4 tree = vec4(0.0, 0.0, 0.0, 1.0);
	vec4 look = vec4(0.0, 0.0, 1.0, 0.0);
#else
	vec4 tree = aTree;
	vec4 look = aLook;
#endif
	float c = cos(look.x);
	float s = sin(look.x);
	vec3 p = position;
	// Leaves and the ends of branches sway in the wind, more the higher they are.
	float sway = sin(uClock * 1.3 + look.y + p.y * 0.4) * 0.03 * p.y * aPart.x;
	p.x += sway;
	p.z += sway * 0.6;
	p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
	vec3 n = vec3(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c);
	vec4 world = modelMatrix * vec4(p * tree.w + tree.xyz, 1.0);
	vWorld = world.xyz;
	vNormal = n;
	vUv = uv;
	vPart = aPart;
	vLook = look.yz;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const treeFragment = /* glsl */ `
${common}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec4 vPart;
varying vec2 vLook;
float spray(vec2 uv, float seed) {
	// A spray of leaves: a rounded, ragged outline with small gaps between the leaves.
	vec2 q = uv * 2.0 - 1.0;
	float angle = atan(q.y, q.x);
	float rim = 0.78 + 0.14 * sin(angle * 5.0 + seed) + 0.08 * sin(angle * 11.0 + seed * 2.3);
	float r = length(q);
	vec2 cell = floor(uv * 7.0 + seed);
	vec2 f = fract(uv * 7.0 + seed) - 0.5;
	float leaf = 0.62 - length(f * vec2(1.0, 1.6)) + 0.25 * hash(vec3(cell, seed));
	float inside = rim - r;
	return min(inside * 4.0, mix(leaf * 3.0, 1.0, 1.0 - smoothstep(0.05, 0.5, r)));
}
void main() {
	float leafy = step(0.5, vPart.x);
	float species = floor(vPart.w + 0.5);
	// Seeds are whole numbers: rounded, so every pixel of a card agrees on its own.
	float tuft = floor(vPart.y + 0.5) + floor(vLook.x + 0.5);
	bool deciduous = species == 0.0 || species == 2.0;
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	float alpha = 1.0;
	vec3 colour;
	// Derivatives before any branch.
	float shape = spray(vUv, floor(vPart.y + 0.5));
	float edge = fwidth(shape);
	if (leafy > 0.5) {
		// Through autumn into winter the leaf cards fall, one by one.
		if (deciduous && hash(vec3(tuft, 3.0, 7.0)) < uBare) discard;
		alpha = clamp(shape / max(edge, 1e-4) + 0.5, 0.0, 1.0);
		if (alpha < 0.02) discard;
		vec3 leaves = species == 1.0 || species == 3.0 ? uEvergreen : broadleaf(tuft);
		if (species == 4.0) leaves = mix(uLeaf, vec3(0.6, 0.62, 0.42), 0.35);
		if (species == 2.0) leaves = mix(broadleaf(tuft), vec3(0.88, 0.76, 0.79), uBlossom);
		leaves *= vLook.y * (0.9 + 0.2 * hash(vec3(tuft, 1.0, 1.0)));
		// Lit as part of the crown: brighter outside and on the sun's side, dark deep inside;
		// a little light comes through the leaves from behind.
		float sun = max(dot(n, uSunDir), 0.0);
		float through = max(-dot(view, uSunDir), 0.0) * 0.25;
		float depth = 0.45 + 0.55 * vPart.z;
		vec3 light = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5) * depth + uSunColour * uSunStrength * (sun * depth + through);
		colour = leaves * light;
		colour = mix(colour, vec3(0.88, 0.89, 0.92) * light, uCover * smoothstep(0.2, 0.7, n.y) * step(0.5, hash(vec3(tuft, 9.0, 2.0))));
	} else {
		float sun = max(dot(n, uSunDir), 0.0) * uSunStrength;
		vec3 light = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5) + uSunColour * sun;
		vec3 bark = species == 4.0 ? vec3(0.5, 0.52, 0.38) : species == 1.0 ? vec3(0.4, 0.3, 0.26) : vec3(0.36, 0.33, 0.3);
		colour = weathered(bark * vLook.y * light, n, view, light, 1.0);
	}
#ifdef PICTURE
	// Stored premultiplied, so the smaller copies of the picture blend edges with the empty sheet
	// round them correctly; the card divides the alpha back out.
	gl_FragColor = vec4(colour * alpha, alpha);
#else
	gl_FragColor = vec4(fogged(colour, distance), alpha);
#endif
}
`;

/**
 * A tree too far to build: a card turned to the window showing a picture of one of the models,
 * drawn with the day's light and season (see forest.ts), and then the haze.
 */
export const cardVertex = /* glsl */ `
attribute vec4 aAt;
attribute vec4 aKind;
uniform vec4 uFrames[MODELS];
varying vec2 vUv;
varying vec3 vWorld;
varying float vShade;
void main() {
	int model = int(aKind.x + 0.5);
	vec4 frame = uFrames[model];
	// frame: where the picture lies in the sheet (x, width) and the model's half width and height.
	float wide = frame.z * 2.0 * aAt.w;
	float high = frame.w * aAt.w;
	vec3 base = (modelMatrix * vec4(aAt.xyz, 1.0)).xyz;
	vec3 toEye = cameraPosition - base;
	vec3 right = normalize(vec3(toEye.z, 0.0, -toEye.x));
	vec3 world = base + right * position.x * wide + vec3(0.0, position.y * high, 0.0);
	float flip = step(0.5, fract(aKind.y * 0.37));
	float u = mix(position.x + 0.5, 0.5 - position.x, flip);
	vUv = vec2(frame.x + u * frame.y, position.y);
	vWorld = world;
	vShade = aKind.z;
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const cardFragment = /* glsl */ `
${common}
uniform sampler2D uSheet;
varying vec2 vUv;
varying vec3 vWorld;
varying float vShade;
void main() {
	vec4 picture = texture2D(uSheet, vUv);
	if (picture.a < 0.02) discard;
	float distance = length(cameraPosition - vWorld);
	// The smaller pictures average the leaves with the empty sheet round them: take that black
	// back out, and from afar let the crown read as solid.
	vec3 colour = picture.rgb / max(picture.a, 0.05);
	float alpha = clamp(picture.a * (1.0 + distance / 250.0), 0.0, 1.0);
	gl_FragColor = vec4(fogged(colour * vShade, distance), alpha);
}
`;
