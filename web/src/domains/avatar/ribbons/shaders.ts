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
varying vec3 along;
varying vec2 uvPlace;
varying vec4 paint;
${carry}
void main() {
	float taper = 1.0 - smoothstep(0.9, 1.0, place.x);
	// A ribbon passing right in front of the viewer narrows instead of covering the whole view.
	float room = smoothstep(40.0, 300.0, length(eye - carry(centre)));
	at = carry(centre + side * (place.y * from.a * taper * room));
	facing = tilt * normal;
	along = tilt * normalize(cross(normal, side));
	uvPlace = place;
	paint = vec4(mix(from.rgb, to.rgb, place.x), to.a);
	gl_Position = lens * vec4(at, 1.0);
}`;

/** Confetti are soft diamond/hex sparkles that tumble and drift upwards, in the ribbons' own colours. */
export const confettiVertex = `
attribute vec3 home;
attribute vec3 spin;
// The corner's place in the square, and which ribbon's colour it takes.
attribute vec3 corner;
// Normalized quad coordinates (-1..1) for smooth bevel shaping.
attribute vec2 local;
uniform float clock;
uniform float bright;
uniform vec4 palette[${RIBBON_COUNT}];
varying vec3 at;
varying vec3 facing;
varying vec2 uvPlace;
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
	uvPlace = local;
	paint = vec4(palette[int(corner.z + 0.5)].rgb, bright);
	gl_Position = lens * vec4(at, 1.0);
}`;

/**
 * Silky translucent ribbon shading: edge Fresnel glow, soft feathered borders, and subtle
 * anisotropic sheen along the ribbon spine. Output is premultiplied alpha.
 */
export const ribbonFragment = `${precision}
varying vec3 at;
varying vec3 facing;
varying vec3 along;
varying vec2 uvPlace;
varying vec4 paint;
uniform vec3 heart;
uniform float opacity;
${eye}
const vec3 silkTint = vec3(0.32, 0.29, 0.26);
void lampSilk(vec3 toward, float power, vec3 normal, vec3 tangent, vec3 view, inout float lit, inout float shine) {
	lit += power * (max(dot(normal, toward), 0.0) * 0.78 + 0.22);
	vec3 h = normalize(toward + view);
	float ndh = max(dot(normal, h), 0.0);
	float tdh = dot(tangent, h);
	float aniso = sqrt(max(0.0, 1.0 - tdh * tdh));
	shine += power * (pow(aniso, 18.0) * 0.55 + pow(ndh, 28.0) * 0.45);
}
void main() {
	vec3 view = normalize(eye - at);
	vec3 normal = normalize(facing);
	vec3 tangent = normalize(along);
	if (dot(normal, view) < 0.0) normal = -normal;
	float lit = 0.24;
	float shine = 0.0;
	vec3 toward = heart - at;
	float far = length(toward);
	lampSilk(toward / max(far, 0.001), 0.9 * max(0.0, 1.0 - far / 700.0), normal, tangent, view, lit, shine);
	toward = eye - at;
	far = length(toward);
	lampSilk(toward / max(far, 0.001), 0.55 * max(0.0, 1.0 - far / 1000.0), normal, tangent, view, lit, shine);
	lampSilk(vec3(0.0, 0.0, 1.0), 0.45, normal, tangent, view, lit, shine);
	lampSilk(vec3(0.0, 1.0, 0.0), 0.45, normal, tangent, view, lit, shine);
	float fresnel = pow(1.0 - abs(dot(normal, view)), 2.2);
	float feather = 1.0 - smoothstep(0.84, 1.0, abs(uvPlace.y));
	float core = mix(0.86, 1.12, 1.0 - abs(uvPlace.y));
	float farEye = length(eye - at);
	float depthAtt = mix(0.72, 1.08, 1.0 - smoothstep(180.0, 950.0, farEye));
	vec3 rimGlow = mix(paint.rgb, vec3(0.92, 0.92, 0.96), 0.35) * fresnel * 0.34;
	vec3 colour = min((paint.rgb * min(lit, 1.38) * core + silkTint * min(shine, 1.0) + rimGlow) * paint.a * depthAtt, vec3(0.94));
	float a = opacity * feather * (0.86 + 0.14 * fresnel);
	gl_FragColor = vec4(colour * a, a);
}`;

/**
 * Beveled diamond/hex sparkle confetti with view-angle metallic glint and depth bokeh fade.
 */
export const confettiFragment = `${precision}
varying vec3 at;
varying vec3 facing;
varying vec2 uvPlace;
varying vec4 paint;
uniform vec3 heart;
uniform float opacity;
${eye}
void main() {
	vec2 q = abs(uvPlace);
	// Rounded diamond / soft hexagon silhouette instead of a sharp rectangle.
	float shape = max(q.x * 0.866 + q.y * 0.5, q.y);
	float edge = 1.0 - smoothstep(0.68, 0.98, shape);
	if (edge <= 0.01) discard;
	vec3 toEye = eye - at;
	float far = length(toEye);
	vec3 view = toEye / max(far, 0.001);
	vec3 normal = normalize(facing);
	if (dot(normal, view) < 0.0) normal = -normal;
	vec3 h = normalize(normalize(heart - at) + view);
	float glint = pow(max(dot(normal, h), 0.0), 16.0);
	float lit = 0.45 + 0.7 * max(dot(normal, view), 0.0);
	float bokeh = smoothstep(55.0, 190.0, far) * (1.0 - smoothstep(900.0, 1900.0, far));
	float soft = mix(edge, smoothstep(1.0, 0.2, shape), 0.35 * (1.0 - bokeh));
	vec3 colour = min((paint.rgb * lit + vec3(0.85, 0.82, 0.76) * glint * 0.65) * paint.a, vec3(0.94));
	float a = opacity * soft * (0.45 + 0.55 * bokeh);
	gl_FragColor = vec4(colour * a, a);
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
