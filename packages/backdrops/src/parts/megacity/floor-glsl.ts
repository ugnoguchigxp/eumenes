import { LAMP_ARM, LAMPS } from "./kinds";
import { GLOW_HIGH, streetLight } from "./light-glsl";

export const floorVertex = /* glsl */ `
attribute vec2 aPath;
varying vec3 vWorld;
varying vec2 vPath;
void main() {
	vPath = aPath;
	vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

/** Slabs, tactile paving, gutters, grates, lanes and stains. */
const paving = /* glsl */ `
struct Ground {
	vec3 colour;
	vec3 n;
	float wet;
	float rough;
};
/** The canal: small waves, always shining. */
Ground waterAt(vec2 p) {
	float t = uClock * 0.5;
	vec2 slope = vec2(noise2(p * 0.9 + t) - noise2(p * 0.9 + 9.0 - t), noise2(p * 1.1 + 20.0 + t) - noise2(p * 1.1 + 31.0 - t));
	return Ground(vec3(0.045, 0.075, 0.09), normalize(vec3(slope.x * 0.11, 1.0, slope.y * 0.11)), 1.0, 0.08);
}
/** p: s and u; inward: metres from the middle towards the open side; wall: metres to the nearer houses' line; wet: how wet it is there. */
Ground pavingAt(vec2 p, vec2 fw, float fine, float inward, float shut, float wall, bool road, float wet) {
	vec4 dirt = texture2D(uGrime, p / 3.3);
	vec4 broad = texture2D(uGrime, p / 17.0 + 0.31);
	vec3 colour = vec3(0.14, 0.13, 0.142);
	float tone = 0.5;
	float seam = 0.0;
	vec2 id = vec2(0.0);
	if (!road) {
		vec2 slab = vec2(1.2, 0.8);
		vec2 q = p / slab;
		q.x += 0.5 * mod(floor(q.y), 2.0);
		id = floor(q);
		vec2 at = fract(q);
		vec2 e = fw / slab;
		tone = hash(vec3(id, 3.0));
		seam = max(1.0 - smoothstep(0.003, 0.007 + e.x, min(at.x, 1.0 - at.x)), 1.0 - smoothstep(0.004, 0.01 + e.y, min(at.y, 1.0 - at.y))) * fine;
		// Here and there a slab is cracked across, or was laid anew.
		colour = vec3(0.3, 0.27, 0.285) * (0.8 + 0.3 * tone);
		colour *= tone > 0.93 ? 1.25 : 1.0;
	}
	colour *= 0.62 + 0.5 * dirt.r + 0.3 * (dirt.g - 0.5) * fine + 0.35 * (dirt.a - 0.5) * fine;
	colour *= 0.7 + 0.6 * broad.r;
	// Chewed gum and oil.
	colour *= 1.0 - 0.3 * smoothstep(0.62, 0.7, texture2D(uGrime, p / 6.1 + 0.7).r);
	float pool = smoothstep(0.44, 0.6, fbm2(p * vec2(0.32, 0.55) + 4.0) * 0.8 + 0.2 * broad.b);
	pool *= smoothstep(0.15, 0.75, wet);
	float film = min(mix(0.5 + 0.3 * tone, 1.0, pool) * smoothstep(0.0, 0.55, wet), 1.0);
	float rough = mix(mix(0.5, 0.05 + 0.06 * tone + 0.05 * dirt.g, smoothstep(0.0, 0.6, wet)), 0.012, pool);
	// Each slab lies a little askew, and its face is rough: the lights in it break up.
	vec2 lean = (vec2(tone, hash(vec3(id, 8.0))) - 0.5) * vec2(0.028, 0.034) * (road ? 0.0 : 1.0);
	vec2 coarse = (dirt.gr - 0.5) * vec2(0.075, 0.045) + (texture2D(uGrime, p.yx / 1.9 + 0.43).gr - 0.5) * vec2(0.05, 0.06);
	vec3 n = normalize(vec3(lean.x + coarse.x * (1.0 - pool) * fine, 1.0, lean.y + coarse.y * (1.0 - pool) * fine));
	film *= 1.0 - 0.5 * seam;
	colour *= 1.0 - 0.45 * seam;
	if (road) {
		float lane = (inward - 3.7) / 5.6;
		float dash = step(abs(fract(lane + 0.5) - 0.5) * 5.6, 0.08) * step(fract(p.x / 9.0), 0.55);
		colour = mix(colour, vec3(0.5) * (0.6 + 0.5 * dirt.r), dash * 0.8);
	} else {
		float tactile = step(abs(inward - 1.55), 0.3) * (1.0 - step(abs(fract((inward - 1.25) / 0.3 + 0.5) - 0.5) * 0.3, 0.012) * fine);
		vec2 dome = fract(p * vec2(6.6, 6.6)) - 0.5;
		vec3 yellow = vec3(0.46, 0.36, 0.15) * (0.55 + 0.6 * dirt.r + 0.3 * (dirt.a - 0.5)) * (1.0 + 0.45 * smoothstep(0.34, 0.2, length(dome)) * fine);
		colour = mix(colour, yellow, tactile);
		film *= 1.0 - 0.35 * tactile;
		// The gutter's grates along the closed side, and a wide one in the middle now and then.
		float gutter = step(abs(inward + shut - 0.75), 0.17) * step(0.25, fract(p.x / 9.0));
		vec2 wide = vec2(mod(p.x, 37.0) - 18.0, inward + 0.9);
		float grate = max(gutter, step(abs(wide.x), 0.9) * step(abs(wide.y), 0.55));
		float bars = step(0.45, fract(p.x * 13.0));
		colour = mix(colour, vec3(0.035) + 0.15 * mix(0.55, bars, fine), grate);
		film *= 1.0 - 0.7 * grate;
	}
	colour *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.8, wall));
	return Ground(colour, n, film, rough);
}
`;

/**
 * What a ray thrown up from the wet ground meets: it runs in the road's own coordinates to one of
 * the walls, and takes that wall's light there, spread upwards as wet ground spreads it. Where the
 * houses stand back or come nearer on its way, it is followed to those.
 */
const mirrored = /* glsl */ `
vec3 mirrored(vec3 ray, vec2 way, float s, float u, float y, float rough) {
	float along = dot(ray.xz, way);
	float across = dot(ray.xz, vec2(-way.y, way.x));
	vec3 far = uHaze * 0.62;
	vec4 here = sectionAt(s);
	float heading = atan(way.y, way.x);
	// The ray runs straight while the road bends away under it: stretch by stretch, until it is beyond a wall.
	float t = 0.0;
	float drift = 0.0;
	float left = u + here.x;
	float right = here.y - u;
	float side = -1.0;
	float shut = 0.0;
	vec4 last = here;
	for (int i = 0; i < 8; i++) {
		float next = t * 1.55 + 3.0;
		float s1 = s + along * next;
		drift += along * (next - t) * sin(roadRow(s + along * 0.5 * (t + next), 2).x - heading);
		vec4 there = sectionAt(s1);
		float at = u + across * next - drift;
		float l = at + there.x;
		float r = there.y - at;
		if (min(l, r) < 0.0) {
			side = step(r, l);
			float before = max(side > 0.5 ? right : left, 0.0);
			float past = side > 0.5 ? r : l;
			t = mix(t, next, before / max(before - past, 1e-4));
			// The houses beyond a narrowing begin with a front that faces back: the ray ends there.
			shut = smoothstep(1.0, 5.0, side > 0.5 ? last.y - there.y : last.x - there.x);
			break;
		}
		t = next;
		left = l;
		right = r;
		last = there;
	}
	if (side < 0.0) return far;
	float s1 = s + along * t;
	float h = y + max(ray.y, 0.002) * t - (sectionAt(s1).z - here.z);
	if (h < 0.0) return vec3(0.1);
	float lod = clamp(log2(max(t * rough, 0.12) * 4.0), 0.0, 6.0);
	// Boards show more in it than the rooms below them.
	float up = 1.0 + 0.9 * smoothstep(2.2, 4.0, h);
	vec3 light = wallLight(side, s1, h, lod) * 0.32 + wallLight(side, s1, h * 0.68, lod) * 0.24 + wallLight(side, s1, h * 1.4, lod) * 0.14
		+ wallLight(side, s1, h * 0.42, lod) * 0.18 + wallLight(side, s1, h * 0.25, lod + 0.7) * 0.12;
	vec3 body = mix(vec3(0.14, 0.125, 0.14), far, 1.0 - exp(-t / 90.0));
	// (Lights in it keep their colour better than what they light.)
	light = max(mix(vec3(dot(light, vec3(0.33))), light, 1.3), 0.0);
	light = light * exp(-t / 120.0) * 1.9 * up * (1.0 - 0.8 * shut) + body;
	vec3 sky = skyAt(ray) + uHaze * 0.3 * uLamps;
	light = mix(light, sky, smoothstep(${GLOW_HIGH + 2}.0, ${GLOW_HIGH + 20}.0, h));
	return mix(light, far, smoothstep(uMade - 24.0, uMade, aheadOf(s1)));
}
/** The street lamps in the wet ground: a soft spot, drawn out along the ray. */
vec3 lampsIn(vec3 ray, vec2 way, float s, float u, vec4 section) {
	if (ray.y < 0.01) return vec3(0.0);
	float t = 5.2 / ray.y;
	float s1 = s + dot(ray.xz, way) * t;
	float ds = s1 - ${LAMPS}.0 * floor(s1 / ${LAMPS}.0 + 0.5);
	float du = u + dot(ray.xz, vec2(-way.y, way.x)) * t - sign(section.w) * (lampRow(section) - ${LAMP_ARM.toFixed(2)});
	return lampColour * 1.5 * uLamps * exp(-(du * du) / 0.5 - ds * ds / (4.0 + t * 0.8)) * step(t, 60.0);
}
`;

export const floorFragment = /* glsl */ `
${streetLight}
varying vec2 vPath;
${paving}
${mirrored}
void main() {
	float s = vPath.x;
	float u = vPath.y;
	vec3 view = vWorld - cameraPosition;
	float dist = length(view);
	view /= dist;
	vec2 fw = max(fwidth(vPath), vec2(1e-4));
	float fine = 1.0 - smoothstep(0.03, 0.25, max(fw.x, fw.y));
	vec4 section = sectionAt(s);
	float beyond = abs(section.w);
	float inward = u * sign(section.w);
	bool road = beyond < 1.5 && inward > 3.7;
	bool water = beyond > 1.5 && beyond < 2.5 && inward > 3.0;
	vec2 over = coverAt(s);
	vec2 way = wayAt(s);
	float shut = min(section.x, section.y);
	float wall = min(u + section.x, section.y - u);
	float roofed = max(smoothstep(0.0, 1.0, over.x + 0.5 * (noise2(vPath * 1.3) - 0.5) * step(0.01, over.x)), 1.0 - smoothstep(0.7, 1.3, wall));
	float wet = uWet * (1.0 - 0.85 * roofed);
	Ground ground;
	if (water) ground = waterAt(vPath);
	else ground = pavingAt(vPath, fw, fine, inward, shut, wall, road, wet);

	float dry = 1.0 - 0.75 * smoothstep(0.0, 0.8, wet);
	vec3 light = uFill * 0.95 * openness(s, u, water ? -2.0 : 0.0) * (1.0 - 0.45 * over.x);
	light += wallsOn(s, u, 0.0, vec3(0.0, 0.0, 1.0)) * mix(0.3, 1.0, uLamps);
	light += lampColour * lampPool(s, u) * 0.9 * uLamps;
	float hidden = shadowAt(vWorld, vec3(0.0, 1.0, 0.0));
	if (uSunlight.r > 0.0) light += uSunlight * max(uSunDir.y, 0.0) * overRoofs(s, u, 0.0, way) * (1.0 - hidden);
	if (!water) {
		// Right before the shops and under the boards their light lies on the dry ground.
		float l = u + section.x;
		float r = max(section.y - u, 0.0);
		vec3 low = wallLight(0.0, s, 1.6, 3.2) * exp(-l * 0.42) + wallLight(1.0, s, 1.6, 3.2) * exp(-r * 0.42);
		vec3 high = wallLight(0.0, s, 6.0, 4.6) * exp(-l * 0.12) + wallLight(1.0, s, 6.0, 4.6) * exp(-r * 0.12);
		light += (low + high * 0.5) * 2.1 * dry * mix(0.15, 1.0, uLamps);
	}
	// Snow: trodden away where people go, left along the edges.
	float broad = beyond > 2.5 ? shut * 0.55 : 1.6;
	float ragged = 2.2 * (fbm2(vPath * 0.8) - 0.5) + 0.7 * (noise2(vPath * 3.7) - 0.5);
	float trodden = 1.0 - smoothstep(broad * 0.5, broad * 1.2, abs(u + 0.2) + ragged);
	float lies = water ? 0.0 : (1.0 - roofed) * uCover;
	light = min(light, vec3(mix(9.0, 1.12, uCover)));
	float snow = lies * (1.0 - 0.85 * trodden) * smoothstep(0.05, 0.3, uCover - 0.25 * noise2(vPath * 1.7));
	vec3 base = mix(ground.colour, vec3(0.3, 0.3, 0.32), lies * 2.4 * trodden * (1.0 - trodden));
	base = mix(base, vec3(0.74, 0.755, 0.79) * (0.88 + 0.16 * noise2(vPath * 6.0)), snow);
	float film = mix(max(ground.wet, water ? 1.0 : uCover * trodden * 0.7), 0.0, snow);

	vec3 colour = base * light * mix(1.0, 0.62, film);
	// The ground's own slope, then the roughness of its face.
	vec3 right = vec3(-way.y, 0.0, way.x);
	vec3 up = normalize(cross(right, normalize(vec3(way.x, water ? 0.0 : over.y, way.y))));
	vec3 n = normalize(up + right * ground.n.z + vec3(way.x, 0.0, way.y) * ground.n.x);
	vec3 ray = reflect(view, n);
	ray.y = max(ray.y, 0.002);
	float fresnel = 0.035 + 0.965 * pow(1.0 - max(-view.y, 0.0), 5.0);
	float shine = min(max(fresnel, 0.42 * film) * mix(0.55, 1.0, film), 0.82) * mix(0.35, 1.0, smoothstep(0.0, 0.5, film)) * (1.0 - 0.9 * snow);
	// Rough stone gives the lights back in crumbs.
	float crumb = texture2D(uGrime, vPath.yx * vec2(0.9, 0.62)).g;
	float broken = water ? 1.0 : mix(1.0, 0.62 + 1.0 * smoothstep(0.3, 0.8, crumb), fine * smoothstep(0.015, 0.06, ground.rough));
	vec3 seen = broken * mirrored(ray, way, s, u, water ? -1.7 : 0.0, ground.rough) + lampsIn(ray, way, s, u, section);
	colour += seen * shine * mix(0.45, 1.0, max(uLamps, water ? 1.0 : 0.0));
	gl_FragColor = vec4(hazed(colour, dist), 1.0);
}
`;
