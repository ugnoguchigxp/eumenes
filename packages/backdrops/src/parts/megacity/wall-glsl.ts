import { boxVaryings } from "./box-glsl";
import { Kind } from "./kinds";
import { streetLight } from "./light-glsl";

const is = (kind: keyof typeof Kind) => `kind == ${Kind[kind]}`;

/** Windows of the far towers, 3 m by 3.6 m, and one large board on some of them. */
const tower = /* glsl */ `
vec3 towerWall(vec3 colour, vec3 light, vec2 m, vec2 fw, vec2 size, float seed) {
	vec2 cell = vec2(3.0, 3.6);
	vec2 q = m / cell;
	vec2 id = floor(q);
	vec2 at = fract(q);
	vec2 e = fw / cell;
	float fine = 1.0 - smoothstep(0.25, 0.7, max(e.x, e.y));
	float pick = hash(vec3(id, seed));
	float window = step(0.74, pick);
	vec2 in2 = smoothstep(vec2(0.18, 0.34) - e, vec2(0.18, 0.34) + e, at) * (1.0 - smoothstep(vec2(0.82, 0.76) - e, vec2(0.82, 0.76) + e, at));
	vec3 lamp = roomLamp(id, seed);
	colour = mix(colour * light, lamp, mix(0.27 * window, in2.x * in2.y * window, fine));
	vec2 a = m / size;
	vec2 board = (a - vec2(0.22, 0.52)) / vec2(0.5, 0.24);
	if (hash(vec3(seed, 2.0, vNormal.x + vNormal.z * 3.0)) > 0.45 && all(greaterThan(board, vec2(0.0))) && all(lessThan(board, vec2(1.0)))) {
		vec3 tone = hash(vec3(seed, 3.0, 3.0)) < 0.5 ? vec3(0.49, 0.29, 0.74) : vec3(0.76, 0.31, 0.66);
		float block = hash(vec3(floor(board * vec2(7.0, 3.0)), seed));
		colour = mix(tone * 0.45, tone * 1.3, block * step(0.45, block)) * mix(0.8, 1.0, uLamps);
	}
	float beacon = step(0.96, a.y) * step(0.9, fract(a.x * 5.0)) * uLamps;
	return colour + vec3(0.8, 0.22, 0.2) * beacon;
}
`;

/** Slabs with seams, recessed panels and louvres, pilasters and ledges, a few small windows, and long streaks of dirt. */
const wall = /* glsl */ `
vec3 roomLamp(vec2 id, float seed) {
	float on = step(0.32 + 0.4 * (1.0 - uLit), hash(vec3(id, seed + 3.0))) * uLamps;
	vec3 lamp = mix(vec3(0.95, 0.74, 0.44), vec3(0.62, 0.74, 0.82), step(0.78, hash(vec3(id, seed + 5.0))));
	// A dark pane shows the sky's haze.
	return mix(vec3(0.05, 0.055, 0.07) + uHaze * 0.32, lamp * (0.5 + 0.6 * hash(vec3(id.yx, seed + 7.0))), on);
}
vec3 houseWall(vec3 colour, vec3 light, vec2 m, vec2 fw, float fine, float seed) {
	vec2 cell = vec2(1.6, 3.4);
	vec2 q = m / cell;
	vec2 id = floor(q);
	vec2 at = fract(q);
	vec2 e = fw / cell;
	float whole = 1.0 - smoothstep(0.25, 0.7, max(e.x, e.y));
	float pick = hash(vec3(id, seed));
	float seam = max(1.0 - smoothstep(0.0, 0.03 + e.x, min(at.x, 1.0 - at.x)), 1.0 - smoothstep(0.0, 0.018 + e.y, min(at.y, 1.0 - at.y)));
	float pilaster = step(fract(m.x / 4.8), 0.09);
	float ledge = step(fract(m.y / 6.8), 0.06);
	colour *= 1.0 - 0.45 * seam * whole;
	// Each panel catches the light along its upper edge, and is dark under the one above.
	vec2 rim = at * cell;
	colour *= 1.0 + (0.4 * smoothstep(0.05, 0.0, abs(rim.y - cell.y + 0.09)) - 0.3 * smoothstep(0.3, 0.0, cell.y - rim.y) + 0.25 * smoothstep(0.03, 0.0, abs(rim.x - 0.07))) * fine;
	colour *= mix(1.0, 0.62, step(0.55, pick) * step(pick, 0.75) * whole * step(0.12, at.y));
	// Bolts along the seams.
	vec2 bolt = abs(fract(vec2(rim.x, rim.y / 0.42)) - vec2(0.14, 0.5)) * vec2(1.0, 0.42);
	colour *= 1.0 + 0.55 * (smoothstep(0.035, 0.02, length(bolt)) - smoothstep(0.035, 0.02, length(bolt + vec2(0.0, 0.018)))) * fine * step(rim.x, 1.0);
	colour *= mix(1.0, 0.6 + 0.4 * step(0.5, fract(m.y * 6.0)), step(0.75, pick) * step(pick, 0.84) * whole * fine);
	colour *= 1.0 + 0.3 * max(pilaster, ledge);
	colour *= 0.7 + 0.3 * smoothstep(0.0, 0.22, fract(m.y / 6.8 + 0.94));
	// Rust running down from the ledges.
	float run = texture2D(uGrime, vec2(m.x / 3.1 + seed * 0.37, m.y / 11.0)).b;
	colour = mix(colour, colour * vec3(1.05, 0.72, 0.55), smoothstep(0.55, 0.8, run) * 0.6 * smoothstep(0.0, 0.9, fract(m.y / 6.8 + 0.06)));
	float window = step(0.86, pick);
	vec2 in2 = smoothstep(vec2(0.18, 0.34) - e, vec2(0.18, 0.34) + e, at) * (1.0 - smoothstep(vec2(0.82, 0.76) - e, vec2(0.82, 0.76) + e, at));
	vec3 lamp = roomLamp(id, seed);
	// Panes in a frame, with a blind drawn down some way, and brighter towards the top.
	vec2 pane = (at - vec2(0.18, 0.34)) / vec2(0.64, 0.42);
	float blind = step(1.0 - 0.7 * hash(vec3(id, seed + 9.0)), pane.y);
	lamp *= mix(1.0, 0.72 + 0.2 * step(0.4, fract(pane.y * 14.0)), blind * fine) * (0.72 + 0.4 * pane.y);
	float bars = max(step(abs(pane.x - 0.5), 0.035), step(abs(pane.y - 0.62), 0.025));
	lamp = mix(lamp, colour * light * 0.45, bars * fine);
	vec2 frame = smoothstep(vec2(0.13, 0.31) - e, vec2(0.13, 0.31) + e, at) * (1.0 - smoothstep(vec2(0.87, 0.79) - e, vec2(0.87, 0.79) + e, at));
	colour *= 1.0 + (0.5 * step(at.y, 0.34) - 0.3) * frame.x * frame.y * window * fine;
	return mix(colour * light, lamp, mix(0.27 * window, in2.x * in2.y * window, whole));
}
/** The front of a room built out from the wall, as it looks from afar. */
vec3 podWall(vec3 colour, vec3 light, vec2 m, vec2 fw, vec2 size, float seed) {
	vec2 lo = vec2(0.32, 0.75);
	vec2 hi = vec2(size.x - 0.32, 1.85);
	vec2 in2 = smoothstep(lo - fw, lo + fw, m) * (1.0 - smoothstep(hi - fw, hi + fw, m));
	float on = step(0.22, hash(vec3(seed, 2.0, 5.0))) * uLamps;
	vec3 lamp = mix(vec3(0.08, 0.085, 0.11), vec3(0.88, 0.7, 0.42), on);
	return mix(colour * light, lamp, in2.x * in2.y * step(1.0, size.x));
}
`;

/** The parapet of a road overhead: hazard stripes now and then, and the lights of the cars going by over its edge. */
const parapet = /* glsl */ `
vec3 parapetEdge(vec3 colour, vec2 m) {
	float stripe = step(0.5, fract((m.x + m.y) * 0.7));
	return mix(colour, mix(vec3(0.62, 0.46, 0.14), vec3(0.12), stripe), step(mod(m.x, 22.0), 5.0));
}
vec3 carsOver(vec2 path, vec2 m, float high) {
	float way = sign(path.y);
	float run = fract((abs(path.y) * 0.013 + path.x) / 37.0 - uClock * 0.27 * way);
	float beam = smoothstep(0.93, 0.97, run) * (1.0 - smoothstep(0.985, 1.0, run)) * smoothstep(0.45, 0.8, m.y / high);
	return (way > 0.0 ? vec3(0.95, 0.85, 0.65) : vec3(0.8, 0.24, 0.2)) * beam * 2.0 * uLamps;
}
`;

/** Everything built of boxes and cylinders but the boards and the shops. */
export const wallFragment = /* glsl */ `
${streetLight}
${boxVaryings}
${wall}
${tower}
${parapet}
void main() {
	int kind = int(vSize.w + 0.5);
	vec3 n = normalize(vNormal);
	vec3 face = normalize(vFace);
	float seed = floor(vTint.w + 0.5);
	float dist = length(cameraPosition - vWorld);
	float s = vPath.x;
	float u = vPath.y;
	// On the face, in metres: to the right as one looks at it, and up.
	bool along = abs(n.z) > 0.5;
	float across = along ? vAt.x * sign(n.z) : -vAt.z * sign(n.x);
	vec2 size = vec2(along ? vSize.x : vSize.z, vSize.y);
	vec2 m = vec2(across + size.x * 0.5, vAt.y);
	vec2 fw = max(fwidth(m), vec2(1e-4));
	float fine = 1.0 - smoothstep(0.04, 0.22, max(fw.x, fw.y));
	bool flatly = abs(n.y) > 0.5;
	vec4 dirt = texture2D(uGrime, (flatly ? vPath : m) / 3.7 + seed * 0.137);
	vec3 colour = vTint.rgb;
	if (${is("tower")}) {
		float high = clamp(vWorld.y - uFloor, 0.0, 60.0);
		vec3 light = uFill * (0.5 + 0.4 * n.y) * (0.6 + 0.4 * high / 60.0) + uHaze * 0.25 + uSunlight * max(dot(face, uSunDir), 0.0) * 0.8;
		colour *= 0.8 + 0.4 * dirt.r;
		gl_FragColor = vec4(hazed(flatly ? colour * light : towerWall(colour, light, m, fw, size, seed), dist), 1.0);
		return;
	}
	vec3 light = lightAt(s, u, vWorld.y - groundAt(s), face);
	if (${is("lamp")}) {
		gl_FragColor = vec4(hazed(mix(vec3(0.45, 0.44, 0.42) * light, colour * 1.9, uLamps), dist * 0.6), 1.0);
		return;
	}
	if (${is("leaf")}) {
		// Leaf upon leaf, thinning out towards the edges of the clump.
		vec2 q = (flatly ? vAt.xz : m) * 7.0 + seed;
		float leafy = noise2(q) * 0.55 + noise2(q * 2.3 + 7.0) * 0.45;
		float inmost = min(min(m.x, size.x - m.x) / size.x, (size.y - m.y) / size.y);
		if (!flatly && leafy < 0.56 - 1.5 * max(inmost, 0.0)) discard;
		colour = mix(colour, uEvergreen, 0.5) * (0.45 + 1.1 * leafy) * (0.6 + 0.6 * vAt.y / size.y) * light;
		gl_FragColor = vec4(hazed(snowed(colour, light, vec3(0.0, step(0.55, leafy) * 0.75, 0.0), s), dist), 1.0);
		return;
	}
	// Dirt: broad stains, streaks downwards on what stands, grit, scratches; rain darkens it all.
	float worn = 0.62 + 0.86 * dirt.r + (flatly ? 0.0 : 0.36 * (dirt.b - 0.5)) + (0.14 * (dirt.g - 0.5) + 0.3 * (dirt.a - 0.5)) * fine;
	colour *= worn * (1.0 - 0.14 * uWet);
	float edge = min(min(m.x, size.x - m.x), min(m.y, size.y - m.y));
	if (${is("wall")} && !flatly) {
		colour = houseWall(colour, light, m, fw, fine, seed);
		gl_FragColor = vec4(hazed(colour, dist), 1.0);
		return;
	}
	if (${is("pod")} && !flatly) {
		gl_FragColor = vec4(hazed(podWall(colour, light, m, fw, size, seed), dist), 1.0);
		return;
	}
	// Paint and rust in the open lose their strength.
	colour = mix(vec3(dot(colour, vec3(0.3, 0.5, 0.2))), colour, 0.74);
	vec3 shine = vec3(0.0);
	if (${is("awning")}) colour = mix(colour, vec3(0.5, 0.48, 0.44) * worn, step(0.5, fract(m.x / 0.7)) * step(abs(n.x), 0.5));
	else if (${is("crate")}) {
		// A box for bottles and greens: slats between posts, a hand's hole at either end, and its load dark inside the rim.
		if (flatly) {
			float rim = min(vSize.x * 0.5 - abs(vAt.x), vSize.z * 0.5 - abs(vAt.z));
			float load = noise2(vPath * 11.0) * 0.5 + noise2(vPath * 23.0) * 0.5;
			vec3 inside = mix(vec3(0.07, 0.065, 0.07), mix(vec3(0.2, 0.25, 0.14), vec3(0.3, 0.2, 0.13), step(0.5, fract(seed * 0.37))), smoothstep(0.42, 0.7, load));
			colour = mix(colour, inside * worn, smoothstep(0.045, 0.055, rim));
		} else {
			float slat = fract(m.y / 0.135);
			float gap = 1.0 - smoothstep(0.1, 0.1 + fw.y / 0.135 + 0.02, slat) * (1.0 - smoothstep(0.96, 1.0, slat));
			float post = 1.0 - smoothstep(0.07, 0.08, min(m.x, size.x - m.x));
			vec2 hole = abs(m - vec2(size.x * 0.5, size.y * 0.68)) - vec2(0.09, 0.02);
			colour *= mix(1.0, mix(1.0 - 0.72 * gap, 1.12, post), fine);
			colour *= 1.0 - 0.75 * step(max(hole.x, hole.y), 0.0) * fine;
			colour *= 0.62 + 0.38 * smoothstep(0.0, 0.3, m.y);
		}
	}
	else if (${is("pipe")}) {
		float ring = step(0.93, fract(max(vAt.y, abs(vAt.x)) / 1.7));
		colour *= 1.0 + 0.5 * ring;
		light *= 0.65 + 0.75 * max(n.y * 0.4 + 0.5 + 0.3 * n.x, 0.0);
	} else if (${is("parapet")}) {
		colour = parapetEdge(colour, m) * worn;
		if (!flatly) shine = carsOver(vPath, m, size.y);
	}
	// Worn bright along its edges.
	if (${is("metal")} || ${is("crate")}) colour *= 1.0 + 0.35 * (1.0 - smoothstep(0.0, 0.03, edge)) * fine;
	gl_FragColor = vec4(hazed(snowed(colour * light, light, face, s) + shine, dist), 1.0);
}
`;
