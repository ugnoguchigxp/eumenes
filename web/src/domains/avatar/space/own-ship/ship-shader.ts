import { BOW } from "../../bridge";
import { grainChunk, precision } from "../passes";
import { shapeChunk } from "./hull";

/** The width of the deck follows the hologram: the corners are laid out when they are drawn. */
export const shipVertex = `${precision}
in vec4 corner;
in vec3 facing;
in float kind;
in vec2 bow;
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;
uniform vec2 deck;
uniform float eye;
out vec3 at;
out vec3 normal;
out vec3 edge;
flat out float part;
void main() {
	float wide = corner.x < 0.0 ? deck.x : deck.y;
	at = vec3(corner.x * wide + corner.y, corner.z, corner.w);
	normal = facing;
	if (kind == 1.0) {
		// The rim follows the edge round the bow: out is where the edge faces.
		vec2 way = normalize(vec2(sign(corner.x) * bow.x / wide, bow.y / ${(BOW.end - BOW.start).toFixed(1)}));
		at = vec3(corner.x * wide + way.x * corner.y, corner.z, corner.w + way.y * corner.y);
		normal = vec3(way.x * facing.x, facing.y, way.y * facing.x);
	}
	edge = vec3(corner.x, wide, corner.y);
	part = kind;
	gl_Position = projectionMatrix * viewMatrix * vec4(at.x, at.y - eye, -at.z, 1.0);
}`;

/**
 * The viewer's own ship, seen from its cockpit: navy plating with a walkway to the bow. The star
 * lights it from where it stands and the cockpit, the projector and the rim throw their shadows;
 * the plating mirrors the sky and the near world, more the flatter it is looked at. In the tunnel
 * the light of its walls runs over it from the bow.
 */
export const shipFragment = `${precision}
in vec3 at;
in vec3 normal;
in vec3 edge;
flat in float part;
out vec4 result;
uniform vec2 deck;
uniform float eye;
uniform vec3 sunWay;
uniform vec3 sunlight;
uniform vec4 world;
uniform vec3 worldlight;
uniform vec3 gloom;
uniform float tunnel;
uniform float clock;
uniform vec4 seat;
uniform vec4 pad;
uniform samplerCube sky;
${grainChunk}
// The colour of the ship's own lamps.
const vec3 lowLight = vec3(0.4, 0.71, 0.75);
float hash(vec2 p) {
	vec3 q = fract(p.xyx * 0.1031);
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}
${shapeChunk}
// A line of this half width, seen with a pixel this large: where it is finer it only fades.
float line(float off, float width, float pixel) {
	float soft = max(pixel, 0.002);
	return (1.0 - smoothstep(width - soft * 0.5, width + soft, abs(off))) * min(1.0, 2.0 * width / soft);
}
// How much of the open sky is left beside the cockpit and under the rim.
float open_() {
	float c = cos(seat.z);
	float s = sin(seat.z);
	vec2 from = at.xz - seat.xy;
	vec2 to = abs(vec2(c * from.x - s * from.y, s * from.x + c * from.y)) - vec2(0.62, 0.68);
	float off = length(max(to, 0.0)) + min(max(to.x, to.y), 0.0);
	float left = 1.0 - 0.72 * exp(-max(off + 0.12, 0.0) * 2.6);
	if (pad.w > 0.0) {
		float ring = length(at.xz - pad.xy) - pad.z;
		left *= 1.0 - 0.6 * exp(-max(ring, 0.0) * 5.0 / pad.z);
	}
	return left;
}
// How much of the star's light gets past the cockpit, the projector and the rim.
float reached() {
	vec3 l = sunWay;
	if (l.y <= 0.005) return 0.0;
	float left = 1.0;
	// The cockpit: a box, turned as it stands.
	float c = cos(seat.z);
	float s = sin(seat.z);
	vec3 from = at - vec3(seat.x, 0.55, seat.y);
	vec3 o = vec3(c * from.x - s * from.z, from.y, s * from.x + c * from.z);
	vec3 d = vec3(c * l.x - s * l.z, l.y, s * l.x + c * l.z);
	vec3 a = (vec3(0.78, 0.55, 0.78) * -sign(d) - o) / (sign(d) * max(abs(d), vec3(0.0001)));
	a *= sign(d) * sign(d);
	vec3 b = (vec3(0.78, 0.55, 0.78) * sign(d) - o) / (sign(d) * max(abs(d), vec3(0.0001)));
	float near = max(max(a.x, a.y), a.z);
	float far = min(min(b.x, b.y), b.z);
	if (far > 0.0) left *= 1.0 - 0.92 * smoothstep(0.0, 0.12 + 0.05 * max(near, 0.0), far - max(near, 0.0));
	// The projector: a low drum.
	if (pad.w > 0.0) {
		vec2 to = pad.xy - at.xz;
		float level = length(l.xz);
		vec2 way = l.xz / max(level, 0.0001);
		float ahead_ = dot(to, way);
		float aside = length(to - way * ahead_);
		float reach = sqrt(max(0.0, pad.z * pad.z - aside * aside));
		float height = at.y + (ahead_ - reach) / max(level, 0.0001) * l.y;
		left *= 1.0 - 0.9 * step(0.0, ahead_ + reach) * smoothstep(0.0, 0.12 * pad.z, reach)
			* (1.0 - smoothstep(0.4 * pad.z, 0.48 * pad.z, height));
	}
	// The rim on the star's side, round the bow too.
	if (part < 0.5) {
		float away = toEdge(at.xz, l.xz, deck);
		float high = rim(at.z + l.z * away);
		left *= smoothstep(high - 0.03, high + 0.03, at.y + l.y * away);
	}
	return left;
}
// Bays of 2.4 by 4.8 metres between deep grooves; each bay is cut into plates of its own.
struct Plate { vec2 inBay; vec2 off; vec2 in_; vec2 lot; };
Plate plateAt(vec2 p) {
	Plate plate;
	vec2 bay = floor(vec2((p.x + 1.2) / 2.4, p.y / 4.8));
	plate.inBay = vec2(mod(p.x + 1.2, 2.4), mod(p.y, 4.8));
	vec2 cuts = vec2(1.0 + floor(hash(bay + 3.0) * 2.99), 1.0 + floor(hash(bay + 11.0) * 3.99));
	vec2 size = vec2(2.4, 4.8) / cuts;
	plate.lot = bay * 7.0 + floor(plate.inBay / size);
	plate.in_ = mod(plate.inBay, size);
	plate.off = min(plate.in_, size - plate.in_);
	return plate;
}
// What a plate is painted with: how light, how dull and how much cream there is at this place, and
// how much light comes up through it.
vec4 painted(vec2 p, vec2 px, float close, float fine) {
	Plate plate = plateAt(p);
	float lot = hash(plate.lot + 17.0);
	vec4 paint = vec4(1.0 + (0.5 * lot - 0.25) * close, 0.45 + 0.22 * (hash(plate.lot + 31.0) - 0.5) * close, 0.0, 0.0);
	vec2 off = plate.off;
	// Some plates are gratings, some hatches with a frame and a painted corner.
	if (lot > 0.8) {
		float bars = 0.5 + 0.5 * sin(plate.in_.y * 78.0);
		float field = step(0.1, off.x) * step(0.1, off.y);
		paint.x *= 1.0 - field * mix(0.42, 0.75 * bars, fine);
		paint.y = mix(paint.y, 0.8, field);
		paint.w = field * mix(0.4, 1.0 - bars, fine);
	} else if (lot < 0.24) {
		float frame = min(off.x, off.y) - 0.14;
		paint.x *= 1.0 - 0.6 * line(frame, 0.014, max(px.x, px.y));
		paint.x *= 1.0 + 0.2 * step(0.0, frame) * close;
		paint.z = step(0.0, frame) * (1.0 - smoothstep(0.13, 0.13 + px.x, abs(plate.in_.x - 0.32))) * line(plate.in_.y - 0.3, 0.025, px.y);
	}
	return paint;
}
void main() {
	vec3 look = at - vec3(0.0, eye, 0.0);
	float far = length(look);
	vec3 v = look / far;
	vec3 n = normalize(normal);
	vec2 px = max(fwidth(at.xz), vec2(0.0005));
	float half_ = abs(edge.y) * shape(at.z);

	// Colours of the cockpit: navy plating, cream and teal, calmed with grey.
	vec3 navy = vec3(0.128, 0.145, 0.182);
	vec3 cream = vec3(0.46, 0.44, 0.395);
	vec3 paint = navy;
	float dull = 0.45;
	float through = 0.0;
	if (part < 0.5) {
		float close = 1.0 - smoothstep(0.3, 1.3, px.y);
		float fine = 1.0 - smoothstep(0.012, 0.03, px.y);
		float broad = 1.0 - smoothstep(0.03, 0.12, px.y);
		// Plates meet on hard edges: four places within the pixel are looked up, or they show as steps.
		vec2 right = dFdx(at.xz);
		vec2 up = dFdy(at.xz);
		vec4 plating = 0.25 * (
			painted(at.xz - 0.125 * right - 0.375 * up, px, close, fine)
			+ painted(at.xz + 0.375 * right - 0.125 * up, px, close, fine)
			+ painted(at.xz + 0.125 * right + 0.375 * up, px, close, fine)
			+ painted(at.xz - 0.375 * right + 0.125 * up, px, close, fine));
		Plate plate = plateAt(at.xz);
		vec2 inBay = plate.inBay;
		vec2 off = plate.off;
		// Wear, drawn out the way feet and cables went. It hardly touches the gloss: patches of it
		// would lie on the star's glint like the shadows of leaves.
		float wear = fbm(vec3(at.x * 1.3, at.z * 0.4, 3.0));
		float scuffs = noise(vec3(at.x * 9.0, at.z * 0.9, 8.0));
		through = plating.w;
		dull = plating.y + 0.07 * (scuffs - 0.5) + 0.05 * (wear - 0.5);
		n = normalize(n + vec3(hash(plate.lot + 3.0) - 0.5, 0.0, hash(plate.lot + 5.0) - 0.5) * 0.012 * close);
		paint = mix(paint * plating.x, cream, plating.z * 0.7);
		paint *= 0.8 + 0.42 * wear;
		float seam = max(line(off.x, 0.009, px.x), line(off.y, 0.009, px.y)) * 0.55;
		// Studs along the seams, near by only.
		vec2 stud = vec2(off.x - 0.06, mod(at.z, 0.24) - 0.12);
		paint *= 1.0 + 0.7 * (1.0 - smoothstep(0.009, 0.014 + px.x, length(stud))) * (1.0 - smoothstep(0.012, 0.045, px.y));
		vec2 groove = min(inBay, vec2(2.4, 4.8) - inBay);
		seam = max(seam, max(line(groove.x, 0.028, px.x), line(groove.y, 0.028, px.y)) * 0.8);
		paint *= 1.0 - seam;
		// Down the middle, rough mats to walk on, one to a bay.
		float mat_ = min(0.55, 0.3 * half_);
		vec2 to = abs(vec2(at.x, inBay.y - 2.4)) - vec2(mat_, 2.02) + 0.12;
		float rounded = length(max(to, 0.0)) + min(max(to.x, to.y), 0.0) - 0.12;
		float mat = 1.0 - smoothstep(-max(px.x, px.y * 0.5), max(px.x, px.y * 0.5), rounded);
		float tread = mix(0.5, 0.5 + 0.5 * sin(at.z * 46.0) * sin(at.x * 46.0), 1.0 - smoothstep(0.02, 0.05, px.y));
		paint = mix(paint, vec3(0.078, 0.085, 0.102) * (0.8 + 0.4 * tread) * (0.8 + 0.4 * wear), mat);
		through *= 1.0 - mat;
		dull = mix(dull, 0.72, mat);
		// Beside them two channels for cables run to the bow, clamped every 60 centimetres.
		float channel = line(abs(at.x) - 1.28 * mat_ - 0.12, 0.05, px.x);
		float clamps = line(mod(at.z, 0.6) - 0.3, 0.035, px.y) * broad;
		paint = mix(paint, mix(vec3(0.05, 0.055, 0.068), navy * 1.5, clamps), channel * 0.85);
		// A collar round the projector joins it to the plating.
		if (pad.w > 0.0) {
			float ring = length(at.xz - pad.xy) - pad.z;
			float wide = 0.07 * pad.z;
			paint = mix(paint, vec3(0.07, 0.077, 0.095), 1.0 - smoothstep(1.7 * wide, 1.7 * wide + px.y, abs(ring - 1.6 * wide)));
			paint = mix(paint, cream, line(ring - 3.4 * wide, 0.16 * wide, px.y) * 0.7);
		}
	} else if (part < 1.5) {
		float plank = floor(at.z / 3.6);
		float top = smoothstep(0.6, 0.9, n.y);
		paint = navy * mix(1.25, 1.7, top) * (0.88 + 0.24 * hash(vec2(plank, edge.x > 0.0 ? 1.0 : 2.0)));
		paint *= 0.85 + 0.3 * noise(vec3(at.z * 1.4, at.y * 9.0, edge.x));
		paint *= 1.0 - 0.6 * line(mod(at.z, 3.6) - 1.8, 0.016, px.y);
		// A thin cream line along its top edge.
		paint = mix(paint, cream, top * line(edge.z - 0.1, 0.022, fwidth(edge.z)) * 0.8);
	} else {
		float lot = hash(vec2(floor(at.z / 1.7), edge.x > 0.0 ? 4.0 : 9.0));
		paint = navy * (1.15 + 0.75 * lot);
		paint = mix(paint, vec3(0.15, 0.255, 0.275), step(0.86, lot));
		paint *= 0.85 + 0.3 * noise(at * 4.0);
		// Doors, and slits for air.
		float flank = 1.0 - smoothstep(0.6, 0.9, n.y);
		paint *= 1.0 - 0.45 * flank * line(mod(at.z, 0.85) - 0.42, 0.012, px.y);
		paint *= 1.0 - 0.4 * (1.0 - flank) * step(0.55, fract(lot * 9.0)) * (0.5 + 0.5 * sin(at.z * 40.0))
			* (1.0 - smoothstep(0.02, 0.055, px.y));
	}

	float outside = 1.0 - tunnel;
	float reach = reached() * outside;
	float facing = max(dot(n, sunWay), 0.0);
	vec3 light = sunlight * facing * reach * 1.15;
	// What the whole sky sheds, and the lit side of the near world.
	light += gloom * (0.8 + 0.6 * n.y) * outside;
	light += worldlight * max(0.0, 0.25 + 0.75 * dot(n, world.xyz)) * 0.5 * outside;

	// The star's own glint on the plating.
	vec3 h = normalize(sunWay - v);
	float rough = max(0.16, dull * dull * 1.3);
	float nh = max(dot(n, h), 0.0);
	float spread = nh * nh * (rough * rough - 1.0) + 1.0;
	float glint = rough * rough / (3.1416 * spread * spread);
	float graze = pow(1.0 - clamp(dot(n, -v), 0.0, 1.0), 5.0);
	float mirror = (0.045 + 0.62 * graze) * (1.0 - 0.75 * dull);
	vec3 shine = sunlight * min(glint, 9.0) * facing * reach * (0.06 + 0.5 * graze);

	// The sky, mirrored: drawn out upwards, as rough metal does.
	vec3 r = reflect(v, n);
	r.y = max(r.y, 0.01);
	vec3 seen = vec3(0.0);
	for (int i = 0; i < 4; i++)
		seen += texture(sky, normalize(r + vec3(0.0, 0.05 + 0.13 * float(i), 0.0))).rgb;
	seen *= 0.25;
	// The near world in the plating: a soft patch where its lit face stands.
	float apart = acos(clamp(dot(normalize(r + vec3(0.0, 0.08, 0.0)), world.xyz), -1.0, 1.0));
	seen += worldlight * 0.75 * (1.0 - smoothstep(world.w * 0.7, world.w * 1.25 + 0.1, apart));
	shine += seen * mirror * outside * 1.3;

	// In the tunnel its walls' light runs aft over everything.
	if (tunnel > 0.0) {
		float run = at.z * 0.11 + clock * 2.6;
		float flow = noise(vec3(at.x * 0.35, run, 3.0)) * 0.6 + noise(vec3(at.x * 1.1 + 5.0, run * 1.9, 9.0)) * 0.4;
		vec3 pale = vec3(0.56, 0.68, 0.84);
		light += pale * tunnel * (0.22 + 1.25 * smoothstep(0.42, 0.78, flow)) * (0.55 + 0.45 * n.y);
		float streak = noise(vec3(r.x * 9.0 / max(r.z, 0.1), run * 0.7, 1.0));
		shine += pale * tunnel * mirror * (0.35 + 1.3 * smoothstep(0.5, 0.8, streak)) * 1.1;
	}

	// The ship's own lamps lie low: a strip along the foot of the rim, and under the gratings of the
	// floor. What they light is lit from below and fades upwards.
	float aside = fromEdge(at.xz, deck);
	float strip = exp(-aside / 0.8);
	float rising = exp(-max(at.y, 0.0) / 0.17);
	vec3 low = vec3(0.0);
	// Their light greys the navy it falls on, or it would shine blue.
	vec3 shown = mix(paint, vec3(dot(paint, vec3(0.3, 0.5, 0.2))), 0.7);
	if (part < 0.5) {
		low += (shown * 3.8 + 0.03) * strip;
		low += 0.75 * (1.0 - smoothstep(0.02, 0.02 + px.x, aside));
		low += 0.16 * through * (0.4 + 0.6 * hash(plateAt(at.xz).lot + 41.0));
	} else if (part < 1.5) {
		low += shown * 4.2 * rising * step(edge.z, 0.06);
	} else {
		low += shown * 2.4 * rising * (1.0 - smoothstep(0.6, 0.9, n.y)) * exp(-aside / 0.8);
	}
	vec3 lamp_ = lowLight * low;
	// The projector's own light lies round it, always the same.
	if (pad.w > 0.0) {
		vec3 to = vec3(pad.x, 0.45 * pad.z, pad.y) - at;
		float off = length(to);
		float reach_ = (1.0 - smoothstep(3.0, 7.0, off)) / (1.0 + pow(off / (1.3 * pad.z), 2.0));
		float mirrored = pow(max(0.0, dot(r, to / off)), 24.0);
		lamp_ += vec3(0.16, 0.5, 0.54) * reach_ * (paint * max(0.2, dot(n, to / off)) * 5.0 + 0.16 * mirrored * (1.0 - dull));
	}
	float left = part < 0.5 ? open_() : 1.0;
	vec3 colour = paint * light * (0.25 + 0.75 * left) * 1.35 + shine * left + lamp_;

	result = vec4(min(colour, vec3(1.6)), 1.0);
}`;
