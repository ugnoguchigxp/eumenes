import { STAR_DEPTH } from "./voyage";
import { WORLD_COUNT } from "./systems";

const precision = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif`;

const noise = `
float hash(vec3 p) {
	p = fract(p * 0.3183099 + 0.1);
	p *= 17.0;
	return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
	vec3 i = floor(x);
	vec3 f = fract(x);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
			mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
			mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
		f.z);
}
float fbm(vec3 p) {
	float sum = 0.0;
	float share = 0.5;
	for (int i = 0; i < 4; i++) {
		sum += share * noise(p);
		p = p * 2.03 + vec3(1.7);
		share *= 0.5;
	}
	return sum;
}`;

/**
 * A star is a point while coasting and a streak at speed: `tail` is 0 at its head and 1 at the
 * end of the streak, which lies farther from the viewer.
 */
export const starVertex = `
attribute vec4 star;
attribute float tail;
uniform float travel;
uniform float streak;
uniform float warp;
uniform float pixels;
uniform vec2 lens;
varying vec4 shade;
void main() {
	float depth = mod(star.z - travel, ${STAR_DEPTH}.0);
	float part = depth / ${STAR_DEPTH}.0;
	vec2 place = star.xy / (depth + 1.0 + tail * streak) * lens;
	gl_Position = vec4(place, 0.0, 1.0);
	float near = 1.0 - part;
	// A star comes out of the dark far away and is gone before it reaches the viewer.
	float show = (1.0 - smoothstep(0.9, 1.0, part)) * smoothstep(0.0, 0.03, part);
	float bright = (0.3 + 0.7 * star.w * star.w) * (0.5 + 0.5 * near);
	vec3 warm = mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.9, 0.78), fract(star.w * 7.3));
	// At speed every star is the same pale blue.
	vec3 colour = mix(warm, vec3(0.72, 0.82, 1.0), warp);
	shade = vec4(colour, 1.0) * bright * show * (1.0 - 0.85 * tail) * (1.0 + 0.6 * warp);
	// Never white, not even the head of a near star's streak.
	shade = min(shade, vec4(0.85));
	gl_PointSize = min(pixels * (1.3 + 2.4 * near * star.w), 12.0 * pixels);
}`;

export const starFragment = `${precision}
uniform float dotted;
varying vec4 shade;
void main() {
	float soft = dotted > 0.5 ? 1.0 - smoothstep(0.15, 0.5, length(gl_PointCoord - 0.5)) : 1.0;
	gl_FragColor = shade * soft;
}`;

export const screenVertex = `
attribute vec2 corner;
uniform float aspect;
varying vec2 at;
void main() {
	// Across and up in half heights, from the middle of the area.
	at = corner * vec2(aspect, 1.0);
	gl_Position = vec4(corner, 0.0, 1.0);
}`;

/**
 * The clouds of gas, the sun and the worlds, drawn over the stars: the clouds and the sun add
 * their light, a world covers what is behind it.
 */
export const systemFragment = `${precision}
varying vec2 at;
uniform vec2 frame;
uniform float clock;
uniform float present;
uniform vec3 hazeNear;
uniform vec3 hazeFar;
uniform vec4 hazeSeed;
uniform vec3 sun;
uniform vec4 sunColour;
uniform vec4 globe[${WORLD_COUNT}];
uniform vec4 form[${WORLD_COUNT}];
uniform vec4 ring[${WORLD_COUNT}];
uniform vec3 paintA[${WORLD_COUNT}];
uniform vec3 paintB[${WORLD_COUNT}];
uniform vec3 paintC[${WORLD_COUNT}];
uniform vec3 air[${WORLD_COUNT}];
${noise}
vec3 turn(vec3 n, float lean, float spin) {
	float c = cos(lean);
	float s = sin(lean);
	n = vec3(c * n.x + s * n.y, c * n.y - s * n.x, n.z);
	c = cos(spin);
	s = sin(spin);
	return vec3(c * n.x + s * n.z, n.y, c * n.z - s * n.x);
}
vec3 surface(vec3 p, float kind, float seed, vec3 a, vec3 b, vec3 c) {
	vec3 q = p + seed;
	if (kind < 0.5) {
		// A gas giant: bands along its turning, pulled about by the weather, and pale storms.
		float weather = fbm(q * vec3(2.0, 7.0, 2.0));
		float band = sin((p.y * 5.0 + weather * 1.7 + seed) * 3.14159);
		vec3 colour = mix(a, b, smoothstep(-0.5, 0.5, band));
		float storm = smoothstep(0.66, 0.8, fbm(q * vec3(3.0, 6.0, 3.0) + 9.0));
		return mix(colour, c, storm * 0.7);
	}
	if (kind < 1.5) {
		// A rocky world: seas and land, ice at the poles, and cloud drifting over both.
		float height = fbm(q * 2.3);
		vec3 colour = mix(a, b, smoothstep(0.49, 0.55, height));
		colour = mix(colour, b * 0.7, smoothstep(0.6, 0.75, height));
		colour = mix(colour, c, smoothstep(0.74, 0.9, abs(p.y) + 0.12 * height));
		float cloud = smoothstep(0.52, 0.72, fbm(q * 3.6 + vec3(clock * 0.004, 7.0, 0.0)));
		return mix(colour, vec3(0.86), cloud * 0.55);
	}
	// An ice world: pale plains crossed by long darker cracks, two sets that cut each other.
	float plain = fbm(q * 2.6);
	vec3 colour = mix(a, b, smoothstep(0.3, 0.7, plain));
	float along = abs(noise(q * vec3(1.3, 11.0, 1.3)) - 0.5);
	float across = abs(noise(q.zxy * vec3(1.6, 9.0, 1.6) + 5.0) - 0.5);
	float crack = 1.0 - smoothstep(0.0, 0.035, min(along, across));
	return mix(colour, c, crack * (0.25 + 0.5 * plain));
}
void main() {
	// The gas between the stars: two layers of cloud in the system's two colours.
	vec3 where = vec3(at * 0.9, 0.0) + hazeSeed.xyz + vec3(clock * 0.002, 0.0, clock * 0.001);
	float thick = smoothstep(0.36, 0.8, fbm(where));
	float thin = smoothstep(0.4, 0.9, fbm(where * 2.3 + 11.0));
	vec3 colour = (hazeNear * thick * 0.3 + hazeFar * thin * (0.12 + 0.3 * thick)) * hazeSeed.w * present;
	float cover = 0.0;
	float away = length(at - sun.xy);
	// The sun is a soft light: its middle stays under white.
	colour += sunColour.rgb * sunColour.a * present * min(1.1,
		0.9 * (1.0 - smoothstep(0.03, 0.06, away)) + 0.1 / (away * 5.0 + 0.22) * exp(-away * 1.1));
	for (int i = 0; i < ${WORLD_COUNT}; i++) {
		vec4 g = globe[i];
		if (g.w <= 0.0) continue;
		vec2 d = (at - g.xy) / g.z;
		float span = dot(d, d);
		float reach = sqrt(span);
		vec3 light = normalize(vec3(sun.xy - g.xy, sun.z));
		// About a pixel and a half, in this world's own radius.
		float edge = 1.5 / (g.z * frame.y);
		if (reach < 1.0 + edge) {
			vec3 n = vec3(d, sqrt(max(0.0, 1.0 - span)));
			vec3 ground = surface(
				turn(n, form[i].w, form[i].z), form[i].x, form[i].y, paintA[i], paintB[i], paintC[i]);
			float day = smoothstep(-0.1, 0.4, dot(n, light));
			vec3 body = ground * (0.025 + 0.975 * day);
			// The air shows along the edge, on the lit side.
			body += air[i] * pow(1.0 - n.z, 2.5) * (0.1 + 0.9 * day) * 0.55;
			float solid = (1.0 - smoothstep(1.0 - edge, 1.0 + edge, reach)) * g.w;
			colour = mix(colour, min(body, vec3(0.92)), solid);
			cover = mix(cover, 1.0, solid);
		} else {
			float lit = smoothstep(-0.4, 0.5, dot(d / reach, light.xy));
			colour += air[i] * exp((1.0 - reach) * 16.0) * 0.3 * lit * g.w;
		}
		vec4 r = ring[i];
		if (r.w > 0.0 && reach < r.y) {
			// The ring lies in a plane through the world's middle; find where this pixel meets it.
			// It turns with the world: the ring's own axis is the world's, leaned towards the viewer.
			vec3 up = vec3(-sin(form[i].w) * cos(r.z), cos(form[i].w) * cos(r.z), sin(r.z));
			float depth = -(up.x * d.x + up.y * d.y) / up.z;
			vec3 q = vec3(d, depth);
			float far = length(q);
			// Behind the world the ring is hidden.
			if (far > r.x && far < r.y && (span > 1.0 || depth > 0.0)) {
				float part = (far - r.x) / (r.y - r.x);
				float lanes = 0.45 + 0.55 * noise(vec3(far * 34.0, form[i].y, 0.0));
				float gap = 0.2 + 0.8 * smoothstep(0.0, 0.04, abs(part - 0.62));
				float solid = r.w * lanes * gap * smoothstep(0.0, 0.06, part)
					* (1.0 - smoothstep(0.94, 1.0, part)) * g.w;
				// The world's shadow falls across the far side of the ring.
				float along = dot(q, light);
				vec3 off = q - along * light;
				float shadow = along < 0.0 ? smoothstep(0.9, 1.05, length(off)) : 1.0;
				vec3 dust = mix(paintA[i], vec3(0.7), 0.45) * (0.08 + 0.72 * shadow);
				colour = mix(colour, dust, solid);
				cover = mix(cover, 1.0, solid);
			}
		}
	}
	gl_FragColor = vec4(colour, cover);
}`;

/** The tunnel between two systems: pale blue streaks and cloud rushing out of the middle. */
export const tunnelFragment = `${precision}
varying vec2 at;
uniform float clock;
uniform float tunnel;
${noise}
void main() {
	float reach = length(at) + 0.0001;
	vec2 around = at / reach;
	float depth = 0.45 / reach + clock * 2.6;
	float streaks = noise(vec3(around * 9.0, depth * 0.22));
	streaks *= streaks;
	float cloud = fbm(vec3(around * 2.2, depth * 0.7));
	float body = 0.55 * cloud + 0.75 * streaks;
	vec3 colour = mix(vec3(0.04, 0.09, 0.22), vec3(0.6, 0.72, 0.88), smoothstep(0.15, 0.95, body));
	// The far end is a soft light, never white.
	colour += vec3(0.42, 0.52, 0.68) * exp(-reach * 3.2) * 0.6;
	colour *= 0.55 + 0.45 * smoothstep(0.0, 0.5, reach);
	// Where the streaks meet they would pinch into a knot: the light at the far end covers it.
	colour = mix(colour, vec3(0.5, 0.6, 0.76), 1.0 - smoothstep(0.0, 0.16, reach));
	gl_FragColor = vec4(min(colour, vec3(0.85)) * tunnel, tunnel);
}`;
