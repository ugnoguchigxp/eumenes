import { grainChunk, precision } from "../passes";

/** The width of the deck follows the hologram: the corners are laid out when they are drawn. */
export const shipVertex = `${precision}
in vec4 corner;
in vec3 facing;
in float kind;
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;
uniform vec2 deck;
uniform float eye;
out vec3 at;
out vec3 normal;
out vec2 edge;
flat out float part;
void main() {
	float wide = corner.x < 0.0 ? deck.x : deck.y;
	at = vec3(corner.x * wide + corner.y, corner.z, corner.w);
	normal = facing;
	edge = vec2(corner.x, wide);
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
in vec2 edge;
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
float hash(vec2 p) {
	vec3 q = fract(p.xyx * 0.1031);
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}
float shape(float z) {
	if (z < 4.0) return 1.0;
	if (z < 15.0) return mix(1.0, 0.97, (z - 4.0) / 11.0);
	if (z < 30.0) return mix(0.97, 0.74, (z - 15.0) / 15.0);
	if (z < 50.0) return mix(0.74, 0.46, (z - 30.0) / 20.0);
	if (z < 75.0) return mix(0.46, 0.17, (z - 50.0) / 25.0);
	return mix(0.17, 0.0, min(1.0, (z - 75.0) / 15.0));
}
float rim(float z) {
	float part_ = clamp((z - 30.0) / 60.0, 0.0, 1.0);
	return 0.25 + 0.4 * part_ * part_;
}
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
	// The rim on the star's side.
	if (part < 0.5) {
		float side = l.x < 0.0 ? -1.0 : 1.0;
		float width = (side < 0.0 ? deck.x : deck.y) * shape(at.z);
		float over = at.y + (width - side * at.x) / max(abs(l.x), 0.001) * l.y;
		left *= smoothstep(rim(at.z) - 0.03, rim(at.z) + 0.03, over);
	}
	return left;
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
	if (part < 0.5) {
		// Bays of 2.4 by 4.8 metres between deep grooves; each bay is cut into plates of its own.
		vec2 bay = floor(vec2((at.x + 1.2) / 2.4, at.z / 4.8));
		vec2 inBay = vec2(mod(at.x + 1.2, 2.4), mod(at.z, 4.8));
		vec2 cuts = vec2(1.0 + floor(hash(bay + 3.0) * 2.99), 1.0 + floor(hash(bay + 11.0) * 3.99));
		vec2 size = vec2(2.4, 4.8) / cuts;
		vec2 plate = bay * 7.0 + floor(inBay / size);
		vec2 in_ = mod(inBay, size);
		vec2 off = min(in_, size - in_);
		float lot = hash(plate + 17.0);
		float close = 1.0 - smoothstep(0.3, 1.3, px.y);
		float fine = 1.0 - smoothstep(0.012, 0.03, px.y);
		float broad = 1.0 - smoothstep(0.03, 0.12, px.y);
		// Wear, drawn out the way feet and cables went.
		float wear = fbm(vec3(at.x * 1.3, at.z * 0.4, 3.0));
		float scuffs = noise(vec3(at.x * 9.0, at.z * 0.9, 8.0));
		paint *= 1.0 + (0.5 * lot - 0.25) * close;
		dull += 0.3 * (hash(plate + 31.0) - 0.5) * close + 0.25 * (scuffs - 0.5) + 0.2 * (wear - 0.5);
		n = normalize(n + vec3(hash(plate + 3.0) - 0.5, 0.0, hash(plate + 5.0) - 0.5) * 0.02 * close);
		// Some plates are gratings, some hatches with a frame and a painted corner.
		if (lot > 0.8) {
			float bars = 0.5 + 0.5 * sin(in_.y * 78.0);
			float field = step(0.1, off.x) * step(0.1, off.y);
			paint *= 1.0 - field * mix(0.42, 0.75 * bars, fine);
			dull = mix(dull, 0.8, field);
		} else if (lot < 0.24) {
			float frame = min(off.x, off.y) - 0.14;
			paint *= 1.0 - 0.6 * line(frame, 0.014, max(px.x, px.y));
			paint *= 1.0 + 0.2 * step(0.0, frame) * close;
			float corner = step(0.0, frame) * (1.0 - smoothstep(0.13, 0.13 + px.x, abs(in_.x - 0.32))) * line(in_.y - 0.3, 0.025, px.y);
			paint = mix(paint, cream, corner * 0.7);
		}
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
		paint = mix(paint, cream, top * line(abs(at.x) - half_ - 0.1, 0.022, px.x) * 0.8);
	} else if (part < 2.5) {
		float lot = hash(vec2(floor(at.z / 1.7), edge.x > 0.0 ? 4.0 : 9.0));
		paint = navy * (1.15 + 0.75 * lot);
		paint = mix(paint, vec3(0.15, 0.255, 0.275), step(0.86, lot));
		paint *= 0.85 + 0.3 * noise(at * 4.0);
		// Doors, and slits for air.
		float flank = 1.0 - smoothstep(0.6, 0.9, n.y);
		paint *= 1.0 - 0.45 * flank * line(mod(at.z, 0.85) - 0.42, 0.012, px.y);
		paint *= 1.0 - 0.4 * (1.0 - flank) * step(0.55, fract(lot * 9.0)) * (0.5 + 0.5 * sin(at.z * 40.0))
			* (1.0 - smoothstep(0.02, 0.055, px.y));
	} else {
		paint = navy * 1.35 * (0.88 + 0.24 * hash(vec2(floor(at.z / 4.0), 3.0)));
		paint *= 1.0 - 0.5 * line(mod(at.z, 4.0) - 2.0, 0.02, px.y);
	}

	float outside = 1.0 - tunnel;
	float reach = reached() * outside;
	float facing = max(dot(n, sunWay), 0.0);
	vec3 light = sunlight * facing * reach * 1.9;
	// What the whole sky sheds, and the lit side of the near world.
	light += gloom * (1.1 + 0.9 * n.y) * outside;
	light += worldlight * max(0.0, 0.25 + 0.75 * dot(n, world.xyz)) * 0.5 * outside;

	// The star's own glint on the plating.
	vec3 h = normalize(sunWay - v);
	float rough = max(0.16, dull * dull * 1.3);
	float nh = max(dot(n, h), 0.0);
	float spread = nh * nh * (rough * rough - 1.0) + 1.0;
	float glint = rough * rough / (3.1416 * spread * spread);
	float graze = pow(1.0 - max(dot(n, -v), 0.0), 5.0);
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

	vec3 lamp_ = vec3(0.0);
	// The projector's own light lies round it, always the same.
	if (pad.w > 0.0) {
		vec3 to = vec3(pad.x, 0.45 * pad.z, pad.y) - at;
		float off = length(to);
		float reach_ = (1.0 - smoothstep(3.0, 7.0, off)) / (1.0 + pow(off / (1.3 * pad.z), 2.0));
		float mirrored = pow(max(0.0, dot(r, to / off)), 24.0);
		lamp_ = vec3(0.16, 0.5, 0.54) * reach_ * (paint * max(0.2, dot(n, to / off)) * 5.0 + 0.16 * mirrored * (1.0 - dull));
	}
	float left = part < 0.5 ? open_() : 1.0;
	vec3 colour = paint * light * (0.25 + 0.75 * left) * 1.35 + shine * left + lamp_;

	result = vec4(min(colour, vec3(1.6)), 1.0);
}`;
