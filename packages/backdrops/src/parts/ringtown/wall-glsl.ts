import { boxVaryings, boxVertexOf } from "../megacity/box-glsl";
import { streetLight } from "../megacity/light-glsl";
import { bendGlsl, bentVertex, roomLit } from "./bend";
import { HOUSE, Kind, RADIUS, SHAFT } from "./kinds";
import { spaceGlsl } from "./space-glsl";

const is = (kind: keyof typeof Kind) => `kind == ${Kind[kind]}`;

/**
 * The city's box and cylinder, but a cylinder of leaves is a ball: its rings (./three.ts) are drawn
 * in towards its top and its foot.
 */
export const ringVertex = bentVertex(
	boxVertexOf({
		shape: /* glsl */ `
	vec3 p = position * aSize.xyz;
	vec3 n = normalize(normal / aSize.xyz);
#ifdef ROUND
	if (abs(aSize.w - ${Kind.leaf}.0) < 0.5) {
		float up = position.y * 2.0 - 1.0;
		p.xz *= sqrt(max(1.0 - up * up, 0.0));
		n = normalize(vec3(p.x, (position.y - 0.5) * aSize.y, p.z) / (aSize.xyz * aSize.xyz));
	}
#endif
`,
	}),
);

/** Sheets of pale stuff set edge to edge, each a little its own; here and there one has slots, a hatch or its number's plate. */
const hull = /* glsl */ `
vec3 hullWall(vec3 colour, vec2 m, vec2 fw, float fine, float seed, vec4 dirt) {
	vec2 cell = vec2(3.0, 1.65);
	vec2 q = m / cell;
	vec2 id = floor(q);
	vec2 at = fract(q) * cell;
	vec2 to = min(at, cell - at);
	float pick = hash(vec3(id, seed));
	float whole = 1.0 - smoothstep(0.2, 0.7, max(fw.x / cell.x, fw.y / cell.y));
	colour *= 1.0 + 0.07 * (hash(vec3(id, seed + 2.0)) - 0.5) * whole;
	vec2 cut = 1.0 - smoothstep(vec2(0.006), vec2(0.012) + fw, to);
	float seam = max(cut.x, cut.y) * min(1.0, 0.02 / max(max(fw.x, fw.y), 1e-3) + 0.25);
	// (The edge below a seam catches the light.)
	float rim = smoothstep(0.03, 0.012, abs(cell.y - at.y - 0.03));
	colour *= 1.0 - 0.36 * seam * whole + 0.1 * rim * fine;
	// Rounded corners, and a bolt in each.
	vec2 bolt = to - 0.11;
	colour *= 1.0 - 0.35 * smoothstep(0.028, 0.02, length(bolt)) * fine + 0.2 * smoothstep(0.02, 0.012, length(bolt + vec2(0.0, 0.01))) * fine;
	vec2 in_ = abs(at - cell * 0.5);
	if (pick > 0.94) {
		float slots = step(in_.x, 0.8) * step(in_.y, 0.34);
		colour *= mix(1.0, 0.45 + 0.6 * smoothstep(0.3, 0.55, abs(fract(at.y / 0.085) - 0.5) * 2.0), slots * fine) * mix(1.0, 0.82, slots * (1.0 - fine));
	} else if (pick > 0.87) {
		float edge = length(max(in_ - vec2(0.72, 0.32), 0.0)) - 0.1;
		colour *= 1.0 - 0.45 * smoothstep(0.016 + fw.x, 0.006, abs(edge)) * whole;
		colour *= 1.0 - 0.6 * step(abs(at.y - 0.65), 0.018) * step(abs(at.x - 1.75), 0.09) * fine;
	}
	// Hands and carts have worn it as high as they reach; dust lies along the seams.
	float low = smoothstep(1.7, 0.2, m.y);
	return colour * (0.975 + 0.04 * dirt.r + 0.03 * (dirt.a - 0.5) * fine) * (1.0 - 0.05 * low * smoothstep(0.45, 0.75, dirt.b));
}
`;

const waters = /* glsl */ `
/** Still water between the lamps, lit from below at its edge. */
vec3 waterFace(vec2 p, vec3 view, vec3 light, float edge, float dist) {
	float t = uClock * 0.5;
	// (A wave no wider than a picture element would only glitter.)
	float e = max(fwidth(p.x), fwidth(p.y));
	float near = 1.0 - smoothstep(0.006, 0.03, e);
	vec2 slope = vec2(noise2(p * 1.7 + vec2(t, -t * 0.7)) - 0.5, noise2(p * 1.9 + vec2(7.0 - t * 0.8, t)) - 0.5) * 0.09 * (1.0 - smoothstep(0.08, 0.35, e));
	slope += vec2(noise2(p * 5.3 + vec2(-t * 1.6, t)) - 0.5, noise2(p * 5.9 + vec2(t, 3.0 + t * 1.3)) - 0.5) * 0.06 * near;
	vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
	vec3 ray = reflect(view, n);
	ray.y = max(ray.y, 0.02);
	float fresnel = 0.03 + 0.97 * pow(1.0 - clamp(-view.y, 0.0, 1.0), 5.0);
	// The net of light on its ground.
	vec2 q = p * 1.1 + slope * 2.0;
	float net = abs(noise2(q + vec2(t * 0.6, 0.0)) - noise2(q * 1.3 + vec2(3.0, t * 0.7)));
	net = pow(1.0 - min(net * 2.4, 1.0), 3.0);
	vec3 deep = vec3(0.07, 0.27, 0.31) * (0.5 + 0.5 * light) + vec3(0.14, 0.34, 0.34) * net * near + vec3(0.14, 0.44, 0.48) * exp(-edge * 0.55);
	// The rows of lamps under the ceiling, and the pale walls.
	float high = 18.0 / ray.y;
	float row = abs(fract((p.y + ray.z * high) / 7.0) - 0.5) * 7.0;
	vec3 above = uRoom * (0.32 + 2.2 * smoothstep(1.1, 0.2, row)) * smoothstep(0.02, 0.2, ray.y) + uRoom * 0.35;
	return mix(deep, above, clamp(fresnel, 0.0, 0.62));
}
/** Water on its way down: threads, faster and thinner the longer it has fallen, white where it breaks. */
vec4 falling(float across, float up, float wide) {
	float run = up * 0.55 + uClock * 3.4;
	float threads = noise2(vec2(across * 7.0, run * 0.7)) * 0.55 + noise2(vec2(across * 19.0, run * 1.9)) * 0.45;
	if (wide < 0.5) {
		// A jet no thicker than an arm: clear at its rim, and beaded white.
		float beads = noise2(vec2(across * 34.0, up * 9.0 + uClock * 14.0)) * 0.6 + noise2(vec2(across * 11.0, up * 3.0 + uClock * 9.0)) * 0.4;
		return vec4(mix(vec3(0.5, 0.7, 0.74), vec3(0.95, 0.99, 1.0), smoothstep(0.3, 0.62, beads)), step(0.3, beads + 0.35 * smoothstep(0.5 * wide, 0.0, abs(across))));
	}
	float side = smoothstep(0.0, 0.22, 0.5 * wide - abs(across) + 0.35 * (threads - 0.5));
	float foam = smoothstep(0.42, 0.78, threads);
	return vec4(mix(vec3(0.42, 0.62, 0.66), vec3(0.94, 0.98, 1.0), foam), side * smoothstep(0.2, 0.42, threads + 0.12));
}
`;

/** Straight up the lift's shaft, from its mouth in a ceiling to the axis: rings of lamps, four rails, and the cabin on its way. */
const shaft = /* glsl */ `
vec3 shaftUp(vec2 from, vec3 view) {
	vec2 way = view.xz;
	float a = max(dot(way, way), 1e-7);
	float b = dot(from, way);
	float t = (-b + sqrt(max(b * b - a * (dot(from, from) - ${(SHAFT * SHAFT).toFixed(2)}), 0.0))) / a;
	float h = view.y * t;
	const float TOP = ${(RADIUS - 60).toFixed(1)};
	// Four cabins, each up and down along its own rail: floors with a lamp under them.
	for (int i = 0; i < 4; i++) {
		float cabin = 14.0 + (0.5 - 0.5 * cos(uClock * (0.05 + 0.013 * float(i)) + float(i) * 1.9)) * 420.0;
		vec2 there = from + way * (cabin / max(view.y, 1e-3)) - vec2(i < 2 ? -3.9 : 3.9, i == 0 || i == 2 ? -3.9 : 3.9);
		float r = length(there);
		if (h > cabin && r < 1.35) return vec3(0.12, 0.125, 0.135) + vec3(1.2, 1.05, 0.8) * smoothstep(0.35, 0.15, abs(r - 0.75));
	}
	if (h > TOP) return vec3(0.95, 0.93, 0.85);
	vec2 at = from + way * t;
	float px = max((h + 12.0) * 0.0011 / max(length(way), 0.02), 0.01);
	float every = 9.0;
	float off = abs(fract(h / every) - 0.5) * every;
	float fine = 1.0 - smoothstep(1.0, 4.0, px);
	float ring = mix(0.16, smoothstep(4.0, 4.3, off + 0.1) , fine);
	float glow = mix(0.42, exp(-(4.5 - off) * 0.55), fine);
	float round_ = atan(at.y, at.x);
	float rail = smoothstep(0.12, 0.1, abs(fract(round_ / 1.5708) - 0.5));
	float panel = 0.86 + 0.14 * step(0.04, abs(fract(round_ * 3.8197) - 0.5));
	vec3 colour = vec3(0.5, 0.51, 0.52) * panel * (0.12 + 0.95 * glow) * mix(1.0, 0.5, rail);
	colour += vec3(0.98, 0.9, 0.72) * ring * 1.15 + vec3(0.35, 0.62, 0.68) * rail * 0.12;
	return mix(colour, vec3(0.62, 0.6, 0.54), 1.0 - exp(-h / 480.0));
}
`;

/** Everything built of boxes and cylinders in the ring but its boards and shops. */
export const ringFragment = roomLit(/* glsl */ `
${streetLight}
${boxVaryings}
${bendGlsl}
/** How bright the ceilings' lamps burn at that time of day. */
uniform vec3 uHouse;
${spaceGlsl}
${hull}
${waters}
${shaft}
void main() {
	int kind = int(vSize.w + 0.5);
	vec3 n = normalize(vNormal);
	vec3 face = normalize(vFace);
	float seed = floor(vTint.w + 0.5);
	float dist = length(cameraPosition - vWorld);
	vec3 view = (vWorld - cameraPosition) / dist;
	float s = vPath.x;
	float u = vPath.y;
	bool along = abs(n.z) > 0.5;
	float across = along ? vAt.x * sign(n.z) : -vAt.z * sign(n.x);
	vec2 size = vec2(along ? vSize.x : vSize.z, vSize.y);
	bool flatly = abs(n.y) > 0.5;
#ifdef ROUND
	// (Round a pipe one counts along its skin.)
	if (!flatly) {
		across = atan(vAt.z, vAt.x) * 0.5 * vSize.x;
		size.x = 3.14159 * vSize.x;
	}
#endif
	vec2 m = flatly ? vAt.xz + vSize.xz * 0.5 : vec2(across + size.x * 0.5, vAt.y);
	if (flatly) size = vSize.xz;
	vec2 fw = max(fwidth(m), vec2(1e-4));
	float fine = 1.0 - smoothstep(0.03, 0.16, max(fw.x, fw.y));
	float up = vWorld.y - uFloor;
	indoors = 1.0;
	vec3 colour = vTint.rgb;
	vec2 to = min(m, size - m);

	if (${is("glass")} || ${is("screen")}) {
		bool screen = ${is("screen")};
		vec3 ray = normalize(ringBent(vWorld) - cameraPosition);
		vec3 from = WITHIN;
		vec2 turned = vec2(uAround.y, uAround.x + uAround.y);
		if (screen) {
			// The buoy lies off the port, and does not turn.
			from = vec3(-250.0, 250.0, 1330.0);
			vec3 fwd = normalize(vec3(-10.0, -25.0, 120.0) - from);
			vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
			vec2 q = (m - size * 0.5) / size.y * 1.32;
			ray = normalize(fwd + right * q.x + cross(right, fwd) * q.y);
			finest = max(length(fwidth(q)) * 0.7, 2e-4);
			turned = vec2(-uAround.x, 0.0);
		}
		vec3 seen = spaceFrom(from, ray, turned.x, turned.y);
		if (screen) {
			// Its elements show close by; its frame is dark, and shines a little.
			vec2 cell = abs(fract(m * 40.0) - 0.5);
			seen = seen * 1.35 * (1.0 - 0.25 * smoothstep(0.36, 0.48, max(cell.x, cell.y)) * fine) + vec3(0.012, 0.02, 0.026);
			float rim = min(to.x, to.y);
			seen = mix(vec3(0.05, 0.055, 0.06), seen, smoothstep(0.09, 0.09 + fw.x, rim));
			seen += vec3(0.3, 0.6, 0.65) * (1.0 - smoothstep(0.012, 0.02 + fw.x, abs(rim - 0.13))) * 0.5;
			gl_FragColor = vec4(hazed(seen, dist * 0.4), 1.0);
			return;
		}
		// A little of the room lies on it, and dust.
		float grazing = pow(max(1.0 - abs(dot(view, face)), 0.0), 4.0);
		seen += uRoom * (0.012 + 0.16 * grazing) * (0.7 + 0.6 * noise2(m * 0.7));
		vec2 bar = 1.0 - smoothstep(vec2(0.07), vec2(0.08) + fw, to);
		vec3 frame = vec3(0.24, 0.245, 0.255) * lightAt(s, u, up, face);
		gl_FragColor = vec4(mix(seen, frame, max(bar.x, bar.y)), 1.0);
		return;
	}
	if (${is("shaft")}) {
		float r = length(vAt.xz);
		vec3 ray = normalize(ringBent(vWorld) - cameraPosition);
		ray.y = max(ray.y, 0.02);
		// (Round it the ceiling goes on, below.)
		if (r < ${SHAFT.toFixed(1)}) {
			float lip = smoothstep(${(SHAFT - 0.24).toFixed(2)}, ${(SHAFT - 0.18).toFixed(2)}, r);
			gl_FragColor = vec4(mix(shaftUp(vAt.xz, ray), vec3(1.15, 1.0, 0.78), lip), 1.0);
			return;
		}
	}
	vec3 light = lightAt(s, u, up, face);
	if (${is("water")}) {
		float edge = min(to.x + 50.0 * step(size.x, 60.0), to.y);
		gl_FragColor = vec4(hazed(flatly ? waterFace(vPath, view, light, edge, dist) : colour * light, dist), 1.0);
		return;
	}
	if (${is("fall")}) {
		vec4 water = falling(along ? vAt.x : vAt.z, up, size.x);
		if (water.a < 0.35) discard;
		gl_FragColor = vec4(hazed(water.rgb * (0.35 + 0.75 * light), dist), 1.0);
		return;
	}
	if (${is("algae")}) {
		// Thickest in its middle; bubbles rise in it.
		float facing = abs(dot(face, view));
		float round_ = atan(vAt.z, vAt.x);
		vec2 q = vec2(round_ * 5.0, vAt.y * 2.2 - uClock * 0.9);
		vec2 id = floor(q);
		vec2 off = fract(q) - 0.5 - 0.3 * (vec2(hash(vec3(id, seed)), hash(vec3(id, seed + 1.0))) - 0.5);
		float bubble = step(0.6, hash(vec3(id, seed + 2.0))) * smoothstep(0.16, 0.09, length(off * vec2(0.6, 1.0))) * fine;
		float cloud = noise2(vec2(round_ * 2.0 + seed, vAt.y * 0.8 - uClock * 0.12));
		vec3 green = colour * (0.5 + 0.7 * facing) * (0.75 + 0.5 * cloud);
		green += vec3(0.5, 0.8, 0.55) * bubble * 0.4 + vec3(0.7, 0.85, 0.75) * pow(max(1.0 - facing, 0.0), 3.0) * 0.35;
		gl_FragColor = vec4(hazed(green * 1.05, dist * 0.6), 1.0);
		return;
	}
	if (${is("lamp")}) {
		bool house = vBend.y > ${(HOUSE - 0.5).toFixed(1)};
		bool lengthways = vSize.x > vSize.z;
		float off = min(2.0 * (flatly ? abs(lengthways ? vAt.z / vSize.z : vAt.x / vSize.x) : abs(m.y / size.y - 0.5)), 1.0);
		colour *= (1.0 + 0.3 * (0.35 - off * off) * fine) * (house ? uHouse : vec3(1.7));
		gl_FragColor = vec4(hazed(colour, dist * 0.5), 1.0);
		return;
	}
	if (${is("pane")}) {
		// A lit room behind a blind or a curtain.
		vec2 at = m / size;
		float on = step(0.3, hash(vec3(seed, 3.0, 1.0)));
		float drawn = step(1.0 - 0.75 * hash(vec3(seed, 5.0, 2.0)), at.y);
		// (Unlit, a pale blind is drawn.)
		vec3 room = mix(vec3(0.27, 0.29, 0.31) * (0.12 + 0.75 * uRoom) * (0.92 + 0.08 * step(0.5, fract(at.y * 16.0)) * fine), colour * (0.75 + 0.6 * at.y) * mix(1.0, 0.7 + 0.15 * step(0.5, fract(at.y * 16.0)) * fine, drawn), on);
		float bar = max(step(abs(at.x - 0.5) * size.x, 0.03), 1.0 - smoothstep(0.05, 0.06 + fw.x, min(to.x, to.y)));
		room = mix(room, vec3(0.3) * light, bar);
		float grazing = pow(max(1.0 - abs(dot(view, face)), 0.0), 4.0);
		gl_FragColor = vec4(hazed(room + uRoom * 0.25 * grazing, dist * 0.8), 1.0);
		return;
	}
	if (${is("leaf")} || ${is("crop")}) {
		// Leaf upon leaf in heaps; the outline is ragged.
		vec3 p = vAt + seed * vec3(0.37, 0.0, 0.71);
		bool bed = ${is("crop")};
		float lies = bed ? 27.0 : 19.0;
		// (Three ways at once, or on a round heap it would run in stripes.)
		vec3 a = noise2(p.xy * lies + 3.0) * vec3(1.0, 0.0, 0.0) + noise2(p.zy * lies) * vec3(0.0, 1.0, 0.0) + noise2(p.xz * lies + 9.0) * vec3(0.0, 0.0, 1.0);
		vec3 b = noise2(p.xy * lies * 2.3) * vec3(1.0, 0.0, 0.0) + noise2(p.zy * lies * 2.3 + 5.0) * vec3(0.0, 1.0, 0.0) + noise2(p.xz * lies * 2.3) * vec3(0.0, 0.0, 1.0);
		vec3 by = pow(abs(n), vec3(3.0)) + 1e-3;
		by = by.zxy / (by.x + by.y + by.z);
		// (Leaves no wider than a picture element would come and go at every step.)
		vec2 seen = 1.0 - smoothstep(0.25, 0.6, max(fw.x, fw.y) * lies * vec2(1.0, 2.3));
		float leafy = 0.5 * mix(0.5, dot(a, by), seen.x) + 0.5 * mix(0.5, dot(b, by), seen.y);
		leafy = clamp((leafy - 0.5) * 1.35 + 0.5, 0.0, 1.0);
		float clump = noise2(vec2(p.x + p.z * 0.6, p.y - p.z * 0.4) * 3.7 + 3.0);
		float whole = bed
			? flatly ? 1.0 : smoothstep(0.0, 0.5, (size.y - vAt.y) / size.y + 0.35 * (clump - 0.35))
			: smoothstep(0.08, 0.6, abs(dot(face, view)));
		if (leafy < 0.62 - 0.62 * whole) discard;
		float under = bed ? 0.45 + 0.6 * vAt.y / vSize.y : 0.55 + 0.45 * smoothstep(-0.7, 0.8, face.y);
		vec3 tone = mix(colour, uLeaf, bed ? 0.0 : 0.35) * (0.35 + 0.95 * leafy) * (0.62 + 0.7 * clump) * under;
		// (Light comes through the leaves.)
		vec3 sheen = vec3(0.75, 0.9, 0.55) * smoothstep(0.62, 0.9, leafy) * 0.12;
		gl_FragColor = vec4(hazed((tone + sheen) * (light + 0.12), dist), 1.0);
		return;
	}
	vec4 dirt = texture2D(uGrime, (flatly ? vPath : m) / 3.7 + seed * 0.137);
	float edge = min(to.x, to.y);
	vec3 shine = vec3(0.0);
	if (${is("wall")} || ${is("shaft")}) colour = hullWall(colour, m, fw, fine, seed, dirt);
	else {
		colour *= 0.92 + 0.14 * dirt.r + 0.1 * (dirt.a - 0.5) * fine;
		if (${is("pipe")}) {
			float at = max(vAt.y * step(vSize.x, vSize.y), abs(vAt.x));
			float ring = smoothstep(0.07, 0.05, abs(fract(at / 2.6) - 0.5) * 2.6);
			colour *= 1.0 + 0.25 * ring - 0.3 * smoothstep(0.02, 0.0, abs(abs(fract(at / 2.6) - 0.5) * 2.6 - 0.08)) * fine;
			light *= 0.6 + 0.75 * max(n.y * 0.4 + 0.5 + 0.3 * n.x, 0.0);
		} else if (${is("crate")}) {
			// A case for goods: ribs, a band in its colour, two latches.
			float rib = smoothstep(0.3, 0.42, abs(fract(m.x / 0.32) - 0.5));
			float band = step(abs(m.y - size.y * 0.62), size.y * 0.09);
			if (!flatly) colour *= (1.0 - 0.22 * rib * (1.0 - band) * fine) * (1.0 - 0.5 * step(abs(m.y - size.y * 0.86), 0.02) * fine);
			colour = mix(colour, vec3(0.7, 0.7, 0.68) * 0.9, flatly ? 0.0 : band * 0.8);
		}
		// Worn bright along its edges.
		colour *= 1.0 + 0.22 * (1.0 - smoothstep(0.0, 0.025, edge)) * fine;
		// Painted metal gives the lamps back a little.
		vec3 ray = reflect(view, face);
		shine = uRoom * 0.1 * smoothstep(0.2, 0.9, ray.y);
	}
	gl_FragColor = vec4(hazed(colour * light + shine, dist), 1.0);
}
`);
