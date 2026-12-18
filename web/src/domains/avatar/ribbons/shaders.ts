import { RIBBON_COUNT } from "./flight";

/** Where the viewer stands, looking at the middle of the flight. */
export const EYE_DISTANCE = 300;

const precision = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif`;

const eye = `const vec3 eye = vec3(0.0, 0.0, ${EYE_DISTANCE.toFixed(1)});`;

/** Places a point of the flight in front of the viewer: turned, scaled and moved. */
const carry = `
${eye}
uniform mat3 tilt;
// Scale, lift, depth.
uniform vec3 pose;
uniform float shift;
uniform mat4 lens;
vec3 carry(vec3 point) {
	return tilt * (point * pose.x) + vec3(shift, pose.y, -pose.z);
}`;

/** A ribbon is a strip: every point of its spine twice, pushed apart by half its width. */
export const ribbonVertex = `
attribute vec3 centre;
attribute vec3 side;
attribute vec3 normal;
// How far along the ribbon (0 at the head), and which edge (-1 or 1).
attribute vec2 place;
// Colour at the head and thickness; colour at the tail and brightness.
uniform vec4 from;
uniform vec4 to;
varying vec3 at;
varying vec3 facing;
varying vec4 paint;
${carry}
void main() {
	float taper = 1.0 - smoothstep(0.9, 1.0, place.x);
	// A ribbon passing right in front of the viewer narrows instead of covering the whole view.
	float room = smoothstep(40.0, 300.0, length(eye - carry(centre)));
	at = carry(centre + side * (place.y * from.a * taper * room));
	facing = tilt * normal;
	paint = vec4(mix(from.rgb, to.rgb, place.x), to.a);
	gl_Position = lens * vec4(at, 1.0);
}`;

/** Confetti are squares that tumble and drift upwards, in the ribbons' own colours. */
export const confettiVertex = `
attribute vec3 home;
attribute vec3 spin;
// The corner's place in the square, and which ribbon's colour it takes.
attribute vec3 corner;
uniform float clock;
uniform float bright;
uniform vec4 palette[${RIBBON_COUNT}];
varying vec3 at;
varying vec3 facing;
varying vec4 paint;
${carry}
void main() {
	vec3 point = home;
	point.y = mod(home.y + clock * 42.0 + 1000.0, 2000.0) - 1000.0;
	vec3 angle = spin + clock * vec3(1.2, 0.6, 0.6);
	vec3 c = cos(angle);
	vec3 s = sin(angle);
	mat3 turn = mat3(
		c.y * c.z, c.x * s.z + s.x * c.z * s.y, s.x * s.z - c.x * c.z * s.y,
		-c.y * s.z, c.x * c.z - s.x * s.z * s.y, s.x * c.z + c.x * s.z * s.y,
		s.y, -s.x * c.y, c.x * c.y
	);
	at = carry(point + turn * vec3(corner.xy, 0.0));
	facing = tilt * turn[2];
	paint = vec4(palette[int(corner.z + 0.5)].rgb, bright);
	gl_Position = lens * vec4(at, 1.0);
}`;

/**
 * A glossy surface under four lights: one in the middle of the flight, one at the viewer, one from
 * the front and one from above. Both faces are lit. Colour is multiplied by its own opacity.
 */
export const litFragment = `${precision}
varying vec3 at;
varying vec3 facing;
varying vec4 paint;
uniform vec3 heart;
uniform float opacity;
${eye}
const vec3 gloss = vec3(0.31, 0.28, 0.23);
void lamp(vec3 toward, float power, vec3 normal, vec3 view, inout float lit, inout float shine) {
	lit += power * max(dot(normal, toward), 0.0);
	shine += power * pow(max(dot(normal, normalize(toward + view)), 0.0), 30.0);
}
void main() {
	vec3 view = normalize(eye - at);
	vec3 normal = normalize(facing);
	if (dot(normal, view) < 0.0) normal = -normal;
	float lit = 0.25;
	float shine = 0.0;
	vec3 toward = heart - at;
	float far = length(toward);
	lamp(toward / max(far, 0.001), 0.9 * max(0.0, 1.0 - far / 700.0), normal, view, lit, shine);
	toward = eye - at;
	far = length(toward);
	lamp(toward / max(far, 0.001), 0.55 * max(0.0, 1.0 - far / 1000.0), normal, view, lit, shine);
	lamp(vec3(0.0, 0.0, 1.0), 0.45, normal, view, lit, shine);
	lamp(vec3(0.0, 1.0, 0.0), 0.45, normal, view, lit, shine);
	// The light is capped, so a ribbon close to a lamp keeps its calm colour and does not glare.
	vec3 colour = min((paint.rgb * min(lit, 1.4) + gloss * min(shine, 1.0)) * paint.a, vec3(1.0));
	gl_FragColor = vec4(colour * opacity, opacity);
}`;

/** Stars are soft dots, larger when nearer. */
export const starVertex = `
// Place and size.
attribute vec4 star;
attribute float glint;
uniform float pixels;
varying float shine;
${carry}
void main() {
	vec3 at = carry(star.xyz);
	shine = glint;
	float far = max(length(eye - at), 1.0);
	gl_PointSize = min(star.w * pixels * 300.0 / far, 48.0 * pixels);
	gl_Position = lens * vec4(at, 1.0);
}`;

export const starFragment = `${precision}
varying float shine;
uniform float amount;
void main() {
	float soft = 1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5));
	gl_FragColor = vec4(shine * amount * soft);
}`;

export const screenVertex = `
attribute vec2 corner;
varying vec2 uv;
void main() {
	uv = corner * 0.5 + 0.5;
	gl_Position = vec4(corner, 0.0, 1.0);
}`;

/** One direction of a soft blur; twice, across and down, it spreads the ribbons' light. */
export const blurFragment = `${precision}
varying vec2 uv;
uniform sampler2D source;
uniform vec2 stride;
uniform float amount;
void main() {
	vec4 sum = texture2D(source, uv) * 0.1633;
	sum += (texture2D(source, uv - stride) + texture2D(source, uv + stride)) * 0.1531;
	sum += (texture2D(source, uv - 2.0 * stride) + texture2D(source, uv + 2.0 * stride)) * 0.12245;
	sum += (texture2D(source, uv - 3.0 * stride) + texture2D(source, uv + 3.0 * stride)) * 0.0918;
	sum += (texture2D(source, uv - 4.0 * stride) + texture2D(source, uv + 4.0 * stride)) * 0.051;
	gl_FragColor = sum * amount;
}`;
