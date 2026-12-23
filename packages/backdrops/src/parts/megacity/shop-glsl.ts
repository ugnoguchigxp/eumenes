/**
 * What is within a shop (`Shop`): a room behind its front, found by where the eye's ray leaves a box
 * (interior mapping), with flat layers standing in it — stools and plants, then the counter, bench or
 * seats — and the pictures of its walls from one sheet (./rooms.ts). In front of it glass, or nothing
 * but a counter to the street.
 */
import { boxVaryings } from "./box-glsl";
import { Shop } from "./kinds";
import { streetLight } from "./light-glsl";
import { cell, storesGlsl } from "./store-glsl";
import { BOUTIQUE_BAND, SHEET } from "./store-sheet";

/** The older rooms' share of the sheet, from its foot up. */
const ROOMS = (SHEET.rooms / SHEET.high).toFixed(5);

export const shopFragment = /* glsl */ `
${streetLight}
${boxVaryings}
uniform sampler2D uRooms;
uniform sampler2D uSigns;

const float deep = 3.4;
/** Metres to a pixel on the shop's front: every picture within is taken as fine as that. */
float px;
float kind;
float seed;
float tall;
vec3 lamp;
/** The room's light: by night it outshines all but the boards. */
float lit;

/** The back wall 'at' metres along and up: every 3 m another of its two pictures, some mirrored. */
vec4 wallPicture(vec2 at) {
	float bay = floor(at.x / 3.0);
	float roll = hash(vec3(bay, seed, 5.0));
	float fx = fract(at.x / 3.0);
	if (fract(roll * 13.0) < 0.5) fx = 1.0 - fx;
	vec2 uv = vec2((kind + clamp(fx, 0.004, 0.996)) * 0.25, 0.625 - step(0.5, roll) * 0.375 + clamp(at.y / 3.2, 0.004, 0.996) * 0.375);
	return textureGrad(uRooms, uv * vec2(1.0, ${ROOMS}), vec2(px / 12.0, 0.0), vec2(0.0, px * 0.117 * ${ROOMS}));
}
/** What stands on the floor of one kind's shops, 3 m by 1.5 m and again. */
vec4 standingPicture(float which, vec2 at) {
	// Every other 3 m the other way round, so the same things do not come in step.
	float fx = fract(at.x / 3.0);
	if (mod(floor(at.x / 3.0) + seed, 2.0) >= 1.0) fx = 1.0 - fx;
	vec2 uv = vec2((which + clamp(fx, 0.004, 0.996)) * 0.1875, clamp(at.y / 1.5, 0.004, 0.996) * 0.25);
	return textureGrad(uRooms, uv * vec2(1.0, ${ROOMS}), vec2(px / 16.0, 0.0), vec2(0.0, px / 6.0 * ${ROOMS}));
}
/** A picture's colour in the room's light; its screens and tubes (alpha three quarters) shine alone. */
vec3 roomLit(vec4 picture, float up) {
	float own = smoothstep(0.97, 0.8, picture.a);
	vec3 room = lamp * (0.76 + 0.3 * clamp(up / tall, 0.0, 1.0)) * lit;
	// Screens and tubes are bright enough at night to bleed into the air round them.
	return picture.rgb * mix(room, vec3(mix(0.85, 1.3, lampsOn())), own);
}
/** 1 over lamps 'half' wide round every whole step, softened by the pixel. */
float band(float x, float half_, float soft) {
	return 1.0 - smoothstep(half_ - soft, half_ + soft, abs(fract(x) - 0.5));
}
/** The ceiling's lamps: rows of tubes, a clinic's square panels, a lodging's two fine lines. */
float lampsAt(vec2 at, float soft) {
	if (kind == ${Shop.clinic}.0) return band(at.x / 1.3, 0.2, soft) * band(at.y / 1.1, 0.22, soft);
	if (kind == ${Shop.lodging}.0) return band(at.x / 1.6, 0.025, soft) * 0.9;
	return band(at.x / 1.5, 0.34, soft) * band(at.y / 1.2, 0.07, soft);
}

/** The room as seen from 'o' on its front along 'd' (z inwards). */
vec3 within(vec3 o, vec3 d, float wide) {
	float tx = d.x > 0.0 ? (wide - o.x) / max(d.x, 1e-4) : -o.x / min(d.x, -1e-4);
	float ty = d.y > 0.0 ? (tall - o.y) / max(d.y, 1e-4) : -o.y / min(d.y, -1e-4);
	float tz = deep / d.z;
	float t = min(min(tx, ty), tz);
	vec3 h = o + d * t;
	float soft = min(px * (1.0 + t * 0.25), 0.25);
	vec3 col;
	if (t == tz) col = roomLit(wallPicture(h.xy), h.y);
	else if (t == tx) {
		// The side walls: the same things seen along, in less light.
		col = roomLit(wallPicture(vec2(h.z + (d.x > 0.0 ? 1.3 : 0.4), h.y)), h.y) * (0.5 + 0.2 * h.z / deep);
	} else if (d.y > 0.0) {
		col = mix(lamp * 0.3 * lit, mix(lamp, vec3(1.0), 0.55) * mix(1.1, 2.5, lampsOn()), lampsAt(h.xz, soft));
	} else {
		float tile = 1.0 - 0.16 * band(h.x / 0.6 + 0.5, 0.02, soft) - 0.16 * band(h.z / 0.6 + 0.5, 0.02, soft);
		col = (kind == ${Shop.clinic}.0 ? vec3(0.44, 0.42, 0.38) : kind == ${Shop.lodging}.0 ? vec3(0.19, 0.12, 0.16) : vec3(0.26, 0.21, 0.18)) * lamp * lit * tile;
		col += lamp * 0.2 * lit * lampsAt(vec2(h.x, deep - h.z), 0.12);
	}

	// The counter, the bench, the seats or the desk, with its top as far as it goes back.
	float zc = kind == ${Shop.eatery}.0 ? 1.25 : kind == ${Shop.workshop}.0 ? 1.8 : kind == ${Shop.clinic}.0 ? 1.5 : 1.45;
	float high = kind == ${Shop.eatery}.0 ? 1.02 : kind == ${Shop.workshop}.0 ? 0.92 : kind == ${Shop.clinic}.0 ? 0.46 : 1.08;
	float tc = zc / d.z;
	float covered = 0.0;
	if (tc < t) {
		vec3 p = o + d * tc;
		if (p.x > 0.0 && p.x < wide && p.y > 0.0 && p.y < 1.5) {
			vec4 thing = standingPicture(kind, p.xy);
			covered = smoothstep(0.2, 0.62, thing.a);
			vec3 shade = roomLit(thing, p.y) * (0.82 + 0.28 * smoothstep(0.0, high, p.y));
			col = mix(col, shade, covered);
		}
	}
	if (d.y < 0.0 && o.y > high) {
		float down = (o.y - high) / -d.y;
		float z = d.z * down;
		vec2 at = vec2(o.x + d.x * down, high - 0.04);
		if (down < t && z > zc && z < zc + 0.5 && at.x > 0.0 && at.x < wide && covered < 0.5) {
			vec4 edge = standingPicture(kind, at);
			if (edge.a > 0.7) col = mix(edge.rgb, vec3(0.9, 0.84, 0.74), 0.45) * lamp * lit * (1.05 - 0.5 * (z - zc));
		}
	}

	// In front of it, flat shapes: stools before a counter, a plant.
	float zf = kind == ${Shop.eatery}.0 ? 0.8 : 0.9;
	float tf = zf / d.z;
	vec3 p = o + d * tf;
	float gap = kind == ${Shop.eatery}.0 ? 0.78 : 1.35;
	float place = floor(p.x / gap);
	float roll = hash(vec3(place, seed, 9.0));
	float which = kind == ${Shop.eatery}.0 && roll < 0.85 ? 0.0 : kind != ${Shop.workshop}.0 && roll > 0.86 ? 1.0 : -1.0;
	if (which >= 0.0 && tf < t && p.x > 0.0 && p.x < wide) {
		vec2 at = vec2((p.x - (place + 0.5) * gap) / 0.9 + 0.5, p.y / 1.8);
		if (at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0) {
			vec2 uv = vec2(0.75 + (which + clamp(at.x, 0.02, 0.98)) * 0.0625, clamp(at.y, 0.004, 0.996) * 0.25);
			vec4 shape = textureGrad(uRooms, uv * vec2(1.0, ${ROOMS}), vec2(px / 14.4, 0.0), vec2(0.0, px / 7.2 * ${ROOMS}));
			col = mix(col, shape.rgb * (0.4 + 0.3 * lamp) * lit, shape.a);
		}
	}
	return col;
}

${storesGlsl}
/**
 * The film on a clinic's glass, so that no one waits in the street's eye: frosted at the height of
 * those who sit and stand, fading out upwards in lines, the house's mark and name on it.
 */
vec3 frosted(vec3 col, vec2 q, vec2 inPane, float pane, bool named) {
	float soft = px * 0.7;
	float up = (q.y - 1.5) / 0.4;
	float lines = 1.0 - smoothstep(1.0 - up - soft / 0.025, 1.0 - up + soft / 0.025, abs(fract(q.y / 0.05) - 0.5) * 2.0);
	float film = up < 0.0 ? smoothstep(0.62 - soft, 0.62 + soft, q.y) : up < 1.0 ? mix(lines, 1.0 - up, smoothstep(0.01, 0.03, px)) : 0.0;
	// What stands behind shows as a paler or darker haze.
	vec3 haze = lamp * lit * (0.34 + 0.12 * smoothstep(0.6, 1.8, q.y));
	col = mix(col, mix(haze, col, 0.34), film);
	if (!named) return col;
	vec3 ink = vec3(0.13, 0.32, 0.31) * lamp * lit;
	float a = 0.3;
	col = mix(col, ink, glyph(40.0, (inPane - vec2(pane * 0.5 - a * 0.5, 1.14)) / a, a, 1.0));
	return mix(col, ink, name_(inPane, vec2(pane * 0.5 - 0.17 * 2.12, 0.88), 0.17, 4.0, 76.0, 1.0));
}

/** Window frames, the mirrored street, dirt and stickers: what the glass adds to the room behind. */
vec3 glazed(vec3 col, vec2 q, float wide, vec3 rd, vec3 N, float facing) {
	bool store = kind > 3.5;
	float panes = max(1.0, floor(wide / (store ? 2.2 : 1.45) + 0.5));
	float pane = wide / panes;
	float index = floor(q.x / pane);
	float inPane = q.x - index * pane;
	float door = floor(hash(vec3(seed, 3.0, 3.0)) * panes);
	float soft = px * 0.7;
	vec4 grime = texture(uGrime, q / 4.0 + vec2(seed * 0.173, seed * 0.059));

	if (kind == ${Shop.clinic}.0) col = frosted(col, q, vec2(inPane, q.y), pane, panes < 2.0 || (index != door && mod(index - door, 2.0) != 0.0));
	// The street in the glass: more of it the flatter one looks.
	float mirror = 0.045 + 0.72 * pow(1.0 - facing, 4.0);
	vec3 r = reflect(rd, N);
	vec3 street = lightAt(vPath.x, vPath.y, vWorld.y - groundAt(vPath.x), vFace) * 0.42 + uHaze * 0.18;
	street = mix(street, skyAt(r), smoothstep(0.15, 0.55, r.y));
	col = mix(col, street, mirror);
	float sheen = smoothstep(0.05, 0.0, abs(fract((q.x + q.y * 0.55) / 2.6 + seed * 0.31) - 0.5) - 0.04);
	col += vec3(0.05, 0.055, 0.065) * sheen * (0.4 + 0.6 * lampsOn());
	// Splashed low down, and run down from the frame.
	col = mix(col, vec3(0.16, 0.14, 0.14) * (0.5 + 0.5 * lit), smoothstep(1.0, 0.15, q.y) * smoothstep(0.42, 0.85, grime.r) * 0.6);
	col *= 1.0 - 0.1 * smoothstep(0.62, 0.92, grime.b) * smoothstep(0.3, 1.0, q.y / tall);

	// A notice stuck on some panes, one mark on a slip of paper.
	float roll = hash(vec3(index, seed, 17.0));
	if (kind > 6.5) {
		// A drugstore has its cards on the glass as well, side by side along its head.
		vec2 at = vec2(mod(q.x - 0.1, 0.64), q.y - tall + 1.16);
		float place = floor((q.x - 0.1) / 0.64);
		if (at.x < 0.6 && at.y > 0.0 && at.y < 0.9 && hash(vec3(place, seed, 43.0)) < 0.5) {
			vec4 card = sheet(${cell("cards")}, vec2(at.x + 0.6 * floor(hash(vec3(place, seed, 44.0)) * 3.99), at.y), 0.0, 1.0);
			col = mix(col, card.rgb * (0.5 + 0.28 * lit), card.a);
		}
	} else if (roll < 0.3 && !store && kind != ${Shop.clinic}.0) {
		vec2 lo = vec2(pane * (0.12 + 1.6 * roll), 1.15 + fract(roll * 37.0) * 0.45);
		vec2 at = (vec2(inPane, q.y) - lo) / vec2(0.24, 0.32);
		if (at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0) {
			float i = floor(fract(roll * 91.0) * 39.99);
			float row = floor(i / 8.0);
			vec2 p = clamp((at - vec2(0.5, 0.55)) * vec2(1.2, 1.6) + 0.5, 0.02, 0.98);
			float ink = textureGrad(uSigns, vec2(i - row * 8.0 + p.x, 7.0 - row + p.y) / vec2(16.0, 8.0), vec2(px / 3.2, 0.0), vec2(0.0, px / 1.6)).r;
			vec3 paper = fract(roll * 53.0) < 0.5 ? vec3(0.72, 0.68, 0.6) : fract(roll * 53.0) < 0.75 ? vec3(0.72, 0.52, 0.2) : vec3(0.6, 0.3, 0.36);
			col = mix(col, mix(paper, vec3(0.1, 0.085, 0.1), max(ink, step(at.y, 0.2) * step(0.15, at.x) * step(at.x, 0.8) * 0.7)) * (0.55 + 0.25 * lit), 0.95);
		}
	}

	// Mullions, the head and the sill, and a door's rail and handle.
	float upright = smoothstep(0.035 + soft, 0.035 - soft, min(inPane, pane - inPane));
	float head = smoothstep(tall - 0.1 - soft, tall - 0.1 + soft, q.y);
	float low = store ? 0.07 : 0.2;
	float sill = smoothstep(low + soft, low - soft, q.y);
	float frame = max(max(upright, head), sill);
	if (index == door) {
		frame = max(frame, smoothstep(0.02 + soft, 0.02 - soft, abs(q.y - 2.3)));
		frame = max(frame, smoothstep(0.02 + soft, 0.02 - soft, abs(inPane - pane * 0.86)) * step(0.85, q.y) * step(q.y, 1.35));
		col *= 1.0 - 0.06 * step(q.y, 2.3);
	}
	vec3 metal = vec3(0.13, 0.12, 0.135) * (0.6 + 0.8 * grime.g) + lamp * 0.1 * lit * (sill > 0.5 ? 0.3 : 1.0);
	return mix(col, metal, frame);
}

/** An open front: the eating house's counter to the street, lamps over it, its shutter rolled up. */
vec3 hatch(vec3 col, vec2 q, vec3 o, vec3 d) {
	float soft = px * 0.7;
	float high = 1.02;
	if (q.y < 1.5) {
		vec4 front = standingPicture(${Shop.eatery}.0, vec2(q.x + 0.4, q.y));
		vec3 boards = roomLit(front, q.y) * (0.7 + 0.35 * min(q.y, high));
		boards *= 0.82 + 0.36 * texture(uGrime, q / 2.0 + seed).r;
		col = mix(col, boards, smoothstep(0.2, 0.62, front.a));
	}
	if (q.y > high && d.y < 0.0) {
		float down = (o.y - high) / -d.y;
		if (d.z * down < 0.34) col = vec3(0.7, 0.6, 0.47) * lamp * lit * (1.0 - d.z * down);
	}
	// Small shades on their cords, each with its bulb.
	vec2 bulb = vec2((fract(q.x / 1.25 + 0.5) - 0.5) * 1.25, q.y - (tall - 0.66));
	float cord = smoothstep(0.006 + soft, 0.006 - soft, abs(bulb.x)) * step(0.1, bulb.y);
	float shade = smoothstep(soft, -soft, max(abs(bulb.x) - 0.17 + bulb.y * 0.9, max(-bulb.y, bulb.y - 0.13)));
	col = mix(col, vec3(0.12, 0.09, 0.09), max(cord, shade));
	float glow = smoothstep(0.075 + soft, 0.075 - soft, length(bulb * vec2(1.0, 1.7) + vec2(0.0, 0.035)));
	col = mix(col, mix(lamp, vec3(1.0), 0.35) * mix(0.8, 1.45, lampsOn()), glow);
	// The shutter rolled up.
	float rolled = smoothstep(tall - 0.3 - soft, tall - 0.3 + soft, q.y);
	float slats = 0.8 + 0.3 * band(q.y / 0.075, 0.25, soft * 13.0);
	return mix(col, vec3(0.2, 0.19, 0.2) * slats, rolled);
}

/** A shop too far off to look into: its ceiling's lamps, the dark of its shelves, its darker counter. */
vec3 distant(vec2 q) {
	vec3 light = mix(vTint.rgb, vec3(dot(vTint.rgb, vec3(0.3, 0.55, 0.15))), 0.3) * lit;
	float up = q.y / tall;
	float soft = px / tall;
	float shelves = smoothstep(0.333 - soft, 0.333 + soft, up);
	float ceiling_ = smoothstep(0.833 - soft, 0.833 + soft, up);
	vec3 col = mix(light * vec3(0.3, 0.25, 0.25), light * 0.47, shelves);
	col = mix(col, light * 0.98 + 0.08 * lampsOn(), ceiling_);
	// Every 1.2 m a little brighter or darker, until that is finer than a few pixels.
	float each = hash(vec3(floor(q.x / 1.2), floor(vTint.w + 0.5), 3.0)) - 0.5;
	return col * (1.0 + each * 0.55 * (1.0 - ceiling_ * 0.6) * (1.0 - smoothstep(0.25, 0.6, px)));
}

void main() {
	kind = floor(vSize.w + 0.5);
	seed = floor(vTint.w + 0.5);
	bool stone = kind == ${Shop.boutique}.0;
	tall = vSize.y - (stone ? ${BOUTIQUE_BAND.toFixed(2)} : 0.0);
	lamp = mix(vec3(1.0), vTint.rgb * 1.34, 0.45);
	float dist = length(vWorld - cameraPosition);
	float s = vPath.x;
	float u = vPath.y;
	indoors = indoorsAt(s, vWorld.y - groundAt(s));
	// (A clinic is all pale: in the others' light it would be only white.)
	lit = mix(0.95, kind == ${Shop.clinic}.0 ? 1.05 : 1.8, lampsOn());
	bool front = vRoad.y < 0.0 ? vNormal.z > 0.5 : vNormal.z < -0.5;
	if (!front) {
		gl_FragColor = vec4(hazed((stone ? vec3(0.4, 0.37, 0.33) : vec3(0.17, 0.16, 0.175)) * lightAt(s, u, vWorld.y - groundAt(s), vFace), dist), 1.0);
		return;
	}
	float wide = vSize.x;
	vec2 q = vec2((vNormal.z > 0.0 ? vAt.x : -vAt.x) + wide * 0.5, vAt.y);
	px = max(max(fwidth(q.x), fwidth(q.y)), 1e-4);
	if (vBend.y > 1.5) {
		gl_FragColor = vec4(hazed(bandOf(q, vSize.xy), dist * 0.8), 1.0);
		return;
	}
	grow = 1.0 / max(dist, 1.0);
	// Far off only its broad light and dark are left.
	float far = smoothstep(45.0, 62.0, dist);
	if (stone && q.y > tall) far = 0.0;
	if (far >= 1.0) {
		gl_FragColor = vec4(hazed(distant(q), dist * 0.8), 1.0);
		return;
	}
	vec3 rd = (vWorld - cameraPosition) / dist;
	vec3 N = normalize(vec3(vFace.x, 0.0, vFace.z));
	vec3 T = vec3(N.z, 0.0, -N.x);
	vec3 d = vec3(dot(rd, T), rd.y, max(-dot(rd, N), 0.06));
	vec3 o = vec3(q, 0.0);
	float facing = clamp(-dot(rd, N), 0.0, 1.0);
	vec3 col;
	if (stone) col = boutique(q, d, wide, rd, N, facing, lightAt(s, u, vWorld.y - groundAt(s), vFace));
	else {
		col = kind < 3.5 ? within(o, d, wide) : kind == ${Shop.cafe}.0 ? cafe(o, d, wide) : aisles(o, d, wide);
		col = vBend.y > 0.5 ? hatch(col, q, o, d) : glazed(col, q, wide, rd, N, facing);
		// The reveal round the opening.
		float edge = min(q.x, wide - q.x);
		col = mix(col, vec3(0.1, 0.092, 0.1), smoothstep(0.07 + px, 0.07 - px, edge));
	}
	if (far > 0.0) col = mix(col, distant(q), far);
	gl_FragColor = vec4(hazed(col, dist * 0.8), 1.0);
}
`;
