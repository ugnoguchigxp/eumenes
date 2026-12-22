import { crustGlsl } from "../growth/crust-glsl";
import { noiseGlsl } from "../noise";
import { litGlsl } from "../optics/glsl";
import { wearGlsl } from "../wear";

/** Every part of every sight, one instanced draw a shape: lit, fogged, and some of them glowing. */
export const partShaders = {
	vertex: /* glsl */ `
attribute vec4 aGlow;
attribute vec3 aEmit;
/** Its sway at the foot and more toward the top; how thickly it is grown over, and with what. */
attribute vec4 aSway;
/** The light and shade of a shape's own corners, as a share of the part's colour less 1; 0 where a shape has none. */
attribute vec3 aShade;
/** For stone, how open to the light each corner lies, above 0; 0 for every other shape (../growth/stones.ts). */
attribute float aOpen;
uniform float uTime;
uniform vec3 uEye;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColour;
varying vec3 vEmit;
varying vec4 vGlow;
varying vec3 vLocal;
varying float vSmall;
varying float vThin;
varying vec2 vCrust;
/** Where growth is read from: metres in the part's own frame, and the face's normal there. */
varying vec3 vSkinAt;
varying vec3 vSkinNormal;
/** The metres the part is across, along its own axes. */
varying vec3 vSpan;
/** From the eye, and 'aOpen'. */
varying vec4 vStone;
void main() {
	mat4 m = modelMatrix * instanceMatrix;
	vec4 w = m * vec4(position, 1.0);
	float amp = max(0.0, aSway.x + aSway.y * position.y);
	if (amp > 0.0) {
		vec2 origin = (m * vec4(0.0, 0.0, 0.0, 1.0)).xz;
		w.xz += amp * 0.3 * vec2(sin(uTime * 0.6 + origin.x * 0.21), cos(uTime * 0.47 + origin.y * 0.17));
	}
	vec3 scale = vec3(length(m[0].xyz), length(m[1].xyz), length(m[2].xyz));
	vNormal = normalize(mat3(m) * (normal / (scale * scale)));
	vLocal = position * scale;
	// A quarter over the skin's number for some parts: a coral of the other kind (see skinned).
	vCrust = aSway.zw + vec2(0.0, 0.25 * step(0.55, fract(dot(instanceMatrix[3].xyz, vec3(0.31, 0.57, 0.73)))));
	// Its own frame neither stretches on a tilted face nor slides as it sways. Each part starts
	// elsewhere in it, or parts alike would be grown over alike.
	vSkinAt = vLocal + fract(instanceMatrix[3].xyz * vec3(0.137, 0.291, 0.173)) * 23.0;
	vSkinNormal = normal / scale;
	vSpan = scale;
	vSmall = step(max(scale.x, max(scale.y, scale.z)), 1.6);
	// A rod, a mast or a single plank: no seams of plates or planks drawn on it.
	vThin = step(min(scale.x, scale.z), 1.2);
	vWorld = w.xyz;
	vStone = vec4(w.xyz - uEye, aOpen);
	vColour = instanceColor * (1.0 + aShade);
	vEmit = aEmit;
	vGlow = aGlow;
	gl_Position = projectionMatrix * viewMatrix * w;
}
`,
	fragment: /* glsl */ `
${noiseGlsl}
${litGlsl}
uniform float uGlass;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColour;
varying vec3 vEmit;
varying vec4 vGlow;
varying vec3 vLocal;
varying float vSmall;
varying float vThin;
varying vec2 vCrust;
varying vec3 vSkinAt;
varying vec3 vSkinNormal;
varying vec3 vSpan;
varying vec4 vStone;
${wearGlsl}
${crustGlsl}
/**
 * What weather and breaking have left on a stone's flat faces: hollows, knobs and cracks a hand or a
 * foot across, read as growth is, on the plane of the part's own frame the face looks most along.
 * Turns 'n' by them, and answers how dark the stone lies in them. 'dx' and 'dy': how that frame
 * runs over the picture, 'px' and 'py' how the world does; what is too fine to be seen there is not
 * worked out.
 */
float pitted(inout vec3 n, vec3 dx, vec3 dy, vec3 px, vec3 py) {
	const float PLAIN = 0.87;
	float footprint = max(length(dx), length(dy));
	float broadly = grownSeen(0.9, footprint);
	if (broadly <= 0.0) return PLAIN;
	vec3 way = abs(cross(dx, dy));
	vec2 at = vSkinAt.xy;
	vec2 ux = dx.xy;
	vec2 uy = dy.xy;
	if (way.x > max(way.y, way.z)) { at = vSkinAt.zy; ux = dx.zy; uy = dy.zy; }
	else if (way.y > way.z) { at = vSkinAt.xz; ux = dx.xz; uy = dy.xz; }
	vec3 broad = grainAt(at * 2.6, 95u);
	vec2 slope = broad.yz * 0.5 * broadly;
	float dark = 0.62 + 0.5 * broad.x;
	float near = grownSeen(0.26, footprint);
	if (near > 0.0) {
		vec3 fine = grainAt(at * 9.0 + broad.x, 96u);
		slope += fine.yz * 0.34 * near;
		dark += 0.26 * near * (fine.x - 0.5);
	}
	float split = grownSeen(0.5, footprint);
	if (split > 0.0) {
		// Joints: cracks that run much the same way, wander a little, and give out.
		float joint = abs(fract(at.x * 0.7 + at.y * 0.25 + 0.55 * noise2(at * 1.1, 97u)) - 0.5);
		float crack = 1.0 - smoothstep(0.0, 0.016 + footprint, joint);
		if (crack > 0.0) dark *= 1.0 - 0.4 * split * crack * smoothstep(0.45, 0.65, noise2(at * 0.9 + 5.0, 98u));
	}
	// Bent against the way they rise in the world, however the stone is turned.
	vec3 r1 = cross(py, n);
	vec3 r2 = cross(n, px);
	float det = dot(px, r1);
	n = normalize(abs(det) * n - sign(det) * (dot(slope, ux) * r1 + dot(slope, uy) * r2));
	return mix(PLAIN, dark, broadly);
}
/**
 * 1 at the edge of a flat face of the part's box, 0 a hand's breadth in: the joints between laid
 * blocks, the rims of decks and capitals, where growth gathers. A curved face has no edge.
 */
float atRim() {
	vec3 a = abs(normalize(vSkinNormal));
	int k = a.x > max(a.y, a.z) ? 0 : a.y > a.z ? 1 : 2;
	vec3 u = vLocal / vSpan;
	vec3 d = vec3(0.5 - abs(u.x), min(u.y, 1.0 - u.y), 0.5 - abs(u.z)) * vSpan;
	if (a[k] < 0.999 || d[k] > 0.02) return 0.0;
	d[k] = 1e3;
	float wander = 0.16 * (noise2(vSkinAt.xz * 7.0 + vSkinAt.y * 5.0, 104u) - 0.5);
	return 1.0 - smoothstep(0.03, 0.2, min(d.x, min(d.y, d.z)) + wander);
}
/**
 * Growth over the part. It is read on the planes of the part's own frame: on the one the face
 * looks most along, and where it looks between two, on both, so that no seam shows on a curve.
 */
vec3 grownOver(vec3 albedo, inout vec3 n, mat2x3 world, vec3 skinX, vec3 skinY) {
	vec3 weight = pow(abs(normalize(vSkinNormal)), vec3(12.0));
	weight /= weight.x + weight.y + weight.z;
	// Living growth gathers at the edges; the mud of the deep lies thinnest there.
	float amount = vCrust.x;
	if (vCrust.y < 2.5) amount += 0.5 * atRim();
	else if (vCrust.y < 3.5 && n.y > 0.7) amount *= 1.0 - 0.6 * atRim();
	vec3 colour = vec3(0.0);
	vec3 bent = vec3(0.0);
	float total = 0.0;
	for (int k = 0; k < 3; k++) {
		if (weight[k] < 0.06) continue;
		vec2 at = k == 0 ? vSkinAt.zy : k == 1 ? vSkinAt.xz : vSkinAt.xy;
		mat2 along = k == 0 ? mat2(skinX.zy, skinY.zy) : k == 1 ? mat2(skinX.xz, skinY.xz) : mat2(skinX.xy, skinY.xy);
		vec3 on = n;
		colour += weight[k] * skinned(albedo, on, at, amount, vCrust.y, -vWorld.y, world, along);
		bent += weight[k] * on;
		total += weight[k];
	}
	n = normalize(bent);
	return colour / total;
}
void main() {
	if (uBreach > 0.5 && aboveLine(vWorld - uEye) > 0.0) discard;
	vec3 n = normalize(vNormal);
	if (!gl_FrontFacing) n = -n;
	// A stone's faces are flat, their edges a little worn. Which way a face looks is read off the
	// picture (from the eye, where the numbers are small), so that its corners carry it for no face.
	vec3 px = dFdx(vStone.xyz);
	vec3 py = dFdy(vStone.xyz);
	vec3 facet = cross(px, py);
	vec3 skinX = dFdx(vSkinAt);
	vec3 skinY = dFdy(vSkinAt);
	bool stony = vStone.w > 0.0;
	float pits = 1.0;
	if (stony) {
		facet = normalize(dot(facet, vStone.xyz) > 0.0 ? -facet : facet);
		n = normalize(mix(n, facet, 0.8));
		pits = pitted(n, skinX, skinY, px, py);
	}
	float glow = vGlow.x;
	float pattern = vGlow.y;
	float phase = vGlow.z;
	// A slow pulse, never a flash: seven seconds a beat.
	float pulse = phase < 0.0 ? 1.0 : 0.55 + 0.45 * sin(uTime * 0.9 + phase);
	float mask = 1.0;
	if (pattern > 0.5 && pattern < 1.5) {
		// Lit windows on the walls: a grid of panes, some dark.
		vec2 g = vec2(vLocal.x + vLocal.z, vLocal.y) / vec2(1.5, 1.3);
		vec2 cell = floor(g);
		vec2 f = g - cell;
		float lit = step(0.42, hash2(ivec2(cell) + ivec2(int(vWorld.x), int(vWorld.z)), 5u));
		mask = lit * step(0.18, f.x) * step(f.x, 0.82) * step(0.22, f.y) * step(f.y, 0.78) * (1.0 - abs(n.y));
		pulse = 1.0;
	} else if (pattern > 1.5 && pattern < 2.5) {
		float c = abs(sin(vLocal.x * 2.3 + sin(vLocal.y * 1.7) * 1.5) * sin(vLocal.y * 2.1 + sin(vLocal.z * 1.9) * 1.4));
		mask = smoothstep(0.82, 0.96, c);
	} else if (pattern > 2.5 && pattern < 3.5) {
		// The seams between its hull's panels: rings round its middle and spokes out from it.
		float rings = smoothstep(0.965, 0.995, abs(sin(length(vLocal.xz) * 0.55)));
		float spokes = smoothstep(0.985, 1.0, abs(sin(atan(vLocal.z, vLocal.x) * 12.0)));
		mask = max(vSmall, max(rings * 0.8, spokes * 0.5));
	} else if (pattern > 3.5 && pattern < 4.5) {
		mask = 0.55 + 0.45 * fbm2(vLocal.xz * 0.4 + vec2(uTime * 0.03, -uTime * 0.02), 11u);
	} else if (pattern > 4.5) {
		// A lit hall: twelve dark ribs from top to bottom, its light strongest low down, the
		// cap dark.
		vec3 q = normalize(vLocal);
		float rib = smoothstep(0.9, 0.985, abs(cos(atan(q.z, q.x) * 6.0)));
		float lower = 0.6 + 0.4 * (1.0 - smoothstep(-0.4, 0.7, q.y));
		float cap = 1.0 - 0.75 * smoothstep(0.7, 0.92, q.y);
		// Brighter than a lamp of its size: a whole hall full of light.
		mask = (1.0 - rib * 0.85) * lower * cap * 1.4;
		pulse = 1.0;
	}
	vec3 emit = vEmit * glow * mask * pulse;
	float wear = vGlow.w;
	vec3 albedo = wear > 1.0 ? rotted(vColour, n, wear - 1.0) : wear > 0.0 ? rusted(vColour, n, wear) : vColour;
	// Nothing that has lain in the sea is of one even colour.
	if (glow <= 0.0) albedo *= 0.84 + 0.32 * noise2(vLocal.xz * 2.3 + vLocal.y * vec2(1.7, -1.3), 31u);
	albedo *= pits;
	if (vCrust.x > 0.0 && vCrust.y > 0.5) {
		vec3 grown = grownOver(albedo, n, mat2x3(px, py), skinX, skinY);
		// Rust comes through what grows on it, or that looks like paper cut out and pasted on.
		albedo = wear > 0.0 && wear <= 1.0 ? mix(albedo, grown, mix(0.12, 0.38, smoothstep(0.5, 0.9, n.y))) : grown;
	}
	// Silt on what looks up, and little light in the cracks of a heap and at its foot.
	if (stony) albedo = mix(albedo, vec3(0.4, 0.375, 0.33), 0.2 * smoothstep(0.7, 0.97, n.y)) * vStone.w;
	vec3 colour = lightWater(albedo, n, vWorld, emit);
	if (uGlass > 0.5) {
		// The glass of a dome: mostly clear, catching light at its rim.
		vec3 view = normalize(uEye - vWorld);
		float rim = pow(1.0 - abs(dot(n, view)), 2.5);
		gl_FragColor = vec4(colour + vec3(0.04, 0.06, 0.07) * rim, 0.16 + rim * 0.6);
		return;
	}
	gl_FragColor = vec4(colour, 1.0);
}
`,
};

/** For the maps of depths the shadows are read from: only where a thing is matters. */
export const depthOnly = "void main() { gl_FragColor = vec4(1.0); }";
