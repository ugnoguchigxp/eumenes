/**
 * The light in the hangar, in place of a street's (../megacity/light-glsl.ts): two rows of lamps below
 * a hall's ceiling, what comes back from its floor and its walls, small lamps low down that burn all
 * night; in the passages, the corridor and the tunnel a row of lamps right overhead; in the command
 * room four rows; and out on the hull nothing but the sun.
 */
import { Stuff } from "../megacity/load";
import { BLOCK } from "../megacity/kinds";
import { swapped } from "../megacity/swapped";
import {
	CORRIDOR,
	DECK_HALF,
	DEEP,
	FEW,
	HULL,
	LAMPS,
	LIGHTS,
	PANELS,
	PASSAGE,
	POSTS,
	ROOM,
	SCRAP,
	SORT_STEP,
	SUN,
	TUNNEL,
	WALL,
	districts,
	type District,
} from "./kinds";
import { spaceGlsl } from "./space-glsl";
import { yardLightGlsl, yardRustGlsl } from "./yard-glsl";

const f = (n: number) => n.toFixed(3);
/** Metres off its middle and up to the marks on a machine's shoulders. */
const SHOULDER = [2.75, 16.15] as const;
/** Whether `where` is that district. */
export const isAt = (district: District) =>
	`where == ${districts.indexOf(district)}`;
/** How a gun lies in the sun: its shadow goes so far for each metre of height, along the way and out. */
const CAST = [-SUN[0] / SUN[2], -SUN[1] / SUN[2]] as const;
const AIM = [Math.sin(HULL.aim), Math.cos(HULL.aim)] as const;
/** Where the shadow of its barrels begins and ends, from its middle. */
const barrel = (long: number, high: number) =>
	[0, 1].map((i) => f(AIM[i]! * long + CAST[i]! * high)).join();
const [NEAR_ROW, FAR_ROW] = PANELS.rows;

const own = /* glsl */ `
/** A plain shape in a square one wide, 'which' of them: a ring, a half disc, a slope, a wedge, a pair of dots. */
float markOf(vec2 at, float which, float px) {
	float soft = 0.01 + px;
	vec2 to = abs(at);
	float far = length(at);
	float square = 1.0 - smoothstep(0.34, 0.34 + soft, max(to.x, to.y));
	if (which < 0.24) return 1.0 - smoothstep(0.075, 0.075 + soft, abs(far - 0.26));
	if (which < 0.46) return (1.0 - smoothstep(0.34, 0.34 + soft, far)) * smoothstep(0.0, soft, at.x + 0.06);
	if (which < 0.66) return square * (1.0 - smoothstep(0.1, 0.1 + soft, abs(at.x + at.y)));
	if (which < 0.86) return square * smoothstep(0.0, soft, 0.3 - at.y - 2.0 * to.x);
	return 1.0 - smoothstep(0.11, 0.11 + soft, length(vec2(at.x, to.y - 0.2)));
}
/** What the ceilings' lamps give, those low down, and how far all but one in ${FEW} of the first are out. */
uniform vec3 uRoom;
uniform vec3 uLow;
uniform float uFew;
/** How much of the ceiling's lamps a place is known to see, whatever stands in the way. */
float lamped = 1.0;
int districtAt(float s) {
	return int((abs(sectionAt(s).w) - 8.0) / ${f(SORT_STEP)} + 0.5);
}
bool isHall(int where) {
	return ${isAt("gantry")} || ${isAt("floor")};
}
/** How high a place is; in a hall that is walked on its floor, as from where its gantry would be. */
float levelAt(float s, float u) {
	int where = districtAt(s);
	return vWorld.y - groundAt(s, u) - (${isAt("floor")} ? ${f(DEEP)} : 0.0);
}
/** Whether what is being drawn lies out on the hull: known once its light is. */
bool outside = false;
float burning(float lamp) {
	return 1.0 - uFew * step(0.5, mod(lamp, ${FEW}.0));
}
/** The hall's lamps on a face there, n being its way along s, along u and up. */
float ceilingOn(float s, float u, float h, vec3 n) {
	float first = floor(s / ${f(LAMPS.every)});
	float up = ${f(LAMPS.high)} - h;
	float light = 0.0;
	int where = districtAt(s);
	bool gantry = ${isAt("gantry")};
	for (int side = -1; side < 2; side += 2) {
		float aside = ${f(LAMPS.aside)} * float(side) - u;
		// (The gantry's deck throws its shadow on what lies below.)
		float under = h < -0.4 && gantry ? smoothstep(${f(DECK_HALF - 0.5)}, ${f(DECK_HALF + 0.5)}, abs(u + aside * (-h / up))) : 1.0;
		for (int k = -1; k < 2; k++) {
			float lamp = first + float(k);
			vec3 to = vec3((lamp + 0.5) * ${f(LAMPS.every)} - s, aside, up);
			float far = dot(to, to);
			float slope = inversesqrt(far);
			light += burning(lamp) * under * max(dot(n, to) * slope * 0.9 + 0.1, 0.0) * max(to.z * slope, 0.0) / (0.2 + far / 230.0);
		}
	}
	return light;
}
/** One lamp, 'to' the way there: what it gives a face that looks along n. */
float lampOn(vec3 to, vec3 n, float near, float fall) {
	float far = dot(to, to);
	return max(dot(n, to) * inversesqrt(far + 1e-4) * 0.82 + 0.18, 0.0) / (near + fall * far);
}
${yardLightGlsl}
/** A row of them without end, 'to' the way there across and up. */
float rowOn(vec2 to, vec3 n) {
	float far = dot(to, to);
	float slope = inversesqrt(far + 1e-4);
	return max(dot(n.yz, to) * slope * 0.85 + 0.15, 0.0) * max(to.y * slope, 0.0) / (1.0 + 0.12 * far);
}
/** Metres from p to the line from a to b. */
float lineTo(vec2 p, vec2 a, vec2 b) {
	vec2 d = b - a;
	return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0));
}
/** The sun on the hull, 'out_' metres out: each gun's shadow lies beside it. */
vec3 hullLight(float s, float out_, float h, vec3 n) {
	float sun = max(dot(n, vec3(${SUN.map(f).join()})), 0.0);
	vec2 p = vec2(s - ${BLOCK}.0 * floor(s / ${BLOCK}.0) - ${f(HULL.at)}, out_ - ${f(HULL.gun)});
	if (h < ${f(HULL.high + 0.5)} && n.z > 0.5) {
		vec2 aside = vec2(${f(AIM[1])}, ${f(-AIM[0])}) * 0.62;
		float far = lineTo(p, vec2(0.0), vec2(${f(CAST[0] * 2.3)}, ${f(CAST[1] * 2.3)})) - 2.0;
		far = min(far, lineTo(p - aside, vec2(${barrel(1, 1.95)}), vec2(${barrel(5.6, 4)})) - 0.22);
		far = min(far, lineTo(p + aside, vec2(${barrel(1, 1.95)}), vec2(${barrel(5.6, 4)})) - 0.22);
		sun *= smoothstep(-0.03, 0.05, far);
	}
	return vec3(1.0, 0.965, 0.91) * 1.4 * sun * mix(0.25, 1.0, lamped) + vec3(0.036, 0.04, 0.046) + uRoom * 0.16 * exp(-max(out_ - 3.0, 0.0) * 0.6) * (0.5 + 0.5 * n.z);
}
/** The command room's rows of lamps, and those at the feet of its rails, which go on down the tunnel. */
vec3 roomLight(float s, float u, float h, vec3 n) {
	float up = ${f(PANELS.high)} - h;
	float rows = rowOn(vec2(${f(NEAR_ROW)} - u, up), n) + rowOn(vec2(-${f(NEAR_ROW)} - u, up), n) + rowOn(vec2(${f(FAR_ROW)} - u, up), n) + rowOn(vec2(-${f(FAR_ROW)} - u, up), n);
	return uRoom * (0.5 + 0.08 * n.z + 3.2 * rows * mix(0.4, 1.0, lamped)) * (1.0 - 0.45 * uFew);
}
vec3 postLight(float s, float u, float h, vec3 n) {
	float off = s - ${f(POSTS.every)} * floor(s / ${f(POSTS.every)}) - ${f(POSTS.every / 2)};
	vec3 to = vec3(-off, sign(u) * ${f(POSTS.aside)} - u, 0.2 - h);
	return vec3(1.0, 0.84, 0.62) * 0.4 * lampOn(to, n, 0.1, 2.4);
}
/** All the light on a face turned to 'face' (in the world). */
vec3 lightAt(float s, float u, float h, vec3 face) {
	int where = districtAt(s);
	vec2 way = wayAt(s);
	vec3 n = vec3(dot(face.xz, way), dot(face.xz, vec2(-way.y, way.x)), face.y);
	outside = false;
	if (${isAt("scrap")}) return yardLight(s, u, h, n, lamped);
	if (${isAt("passage")}) {
		float off = s - ${f(LIGHTS)} * floor(s / ${f(LIGHTS)}) - ${f(LIGHTS / 2)};
		vec3 to = vec3(-0.8 * off, -u, ${f(PASSAGE.high)} - h + 0.1);
		float far = length(to);
		float above = max(dot(n, to) / far * 0.8 + 0.2, 0.0) / (0.45 + 0.16 * far * far);
		return mix(uRoom, vec3(1.0), 0.2) * (0.52 + 0.05 * n.z + 1.15 * above) * mix(1.0, 0.8, uFew);
	}
	if (${isAt("guns")}) {
		float open = sign(sectionAt(s).w);
		float out_ = u * open;
		if (out_ > 3.72 || (out_ > ${f(CORRIDOR.sill + 0.4)} && h < 0.3)) {
			outside = true;
			return hullLight(s, out_, h, vec3(n.x, n.y * open, n.z));
		}
		float off = s - ${f(CORRIDOR.lights)} * floor(s / ${f(CORRIDOR.lights)}) - ${f(CORRIDOR.lights / 2)};
		vec3 to = vec3(-off, -u, ${f(CORRIDOR.high - 0.05)} - h);
		float light = lampOn(to, n, 0.6, 0.17) + lampOn(to + vec3(${f(CORRIDOR.lights)} * sign(off), 0.0, 0.0), n, 0.6, 0.17);
		// Those low down in the wall below the windows.
		float low = s - 4.0 * floor(s / 4.0) - 2.0;
		light += 0.16 * lampOn(vec3(-low, open * ${f(CORRIDOR.sill - 0.08)} - u, 0.31 - h), n, 0.2, 1.3);
		return mix(uRoom, vec3(1.0), 0.15) * (0.42 + 0.05 * n.z + 1.6 * light) * mix(1.0, 0.78, uFew);
	}
	if (${isAt("descent")} && abs(u) < ${f(TUNNEL.half + 0.45)} && h < ${f(TUNNEL.high + 0.35)}) {
		float off = s - ${f(TUNNEL.every)} * floor(s / ${f(TUNNEL.every)}) - ${f(TUNNEL.every / 2)};
		float light = lampOn(vec3(-off - 0.2, -u, ${f(TUNNEL.high - 0.1)} - h), n, 0.5, 0.3);
		return mix(uRoom, vec3(1.0, 0.95, 0.88), 0.4) * (0.3 + 1.7 * light) * mix(1.0, 0.85, uFew) + postLight(s, u, h, n);
	}
	if (${isAt("command")} || ${isAt("descent")}) return roomLight(s, u, h, n) + (abs(u) < 5.0 ? postLight(s, u, h, n) : vec3(0.0));
	float dark = 1.0 - 0.28 * uFew;
	// From the ceiling and the walls comes a little from all over; the lower, the less.
	float deep = smoothstep(${f(-DEEP)}, 2.0, h);
	vec3 light = uRoom * (0.24 - 0.03 * n.z + 0.13 * deep) * dark * mix(0.55, 1.0, lamped);
	light += uRoom * ceilingOn(s, u, h, n) * 0.62 * lamped;
	// The lamps in the walls' storeys, and those by the machines' feet.
	light += uRoom * 0.22 * dark * abs(n.y) * smoothstep(3.0, 14.0, abs(u));
	light += uLow * exp(-(h + ${f(DEEP)}) / 4.2) * (0.55 - 0.45 * n.z + 0.35 * abs(n.y));
	return light;
}
/** In a tunnel beyond a gate, 'in_' metres from the hall: a frame of lamps every eight. */
vec3 beyondLight(float in_, float h, vec3 n) {
	float off = abs(in_ - 8.0 * floor(in_ / 8.0 + 0.5));
	return mix(uRoom, vec3(1.0), 0.3) * (0.2 + 0.04 * n.z + 0.62 * exp(-off * off * 0.16)) * (1.0 - 0.25 * uFew);
}
/** How bright one soft-edged lamp looks: how far off its middle one looks, half its size, and how blurred. */
float lampSeen(vec2 off, vec2 half_, vec2 soft) {
	vec2 wide = half_ + soft;
	vec2 there = smoothstep(wide, max(half_ - soft, vec2(0.0)), abs(off));
	return there.x * there.y * min(1.0, half_.x * half_.y * 2.2 / (wide.x * wide.y));
}
/** What a shining face there mirrors, looked at along 'ray'. */
vec3 hallIn(vec3 ray, vec2 way, float s, float u, float h, float rough) {
	if (outside) return vec3(0.012);
	int where = districtAt(s);
	float along = dot(ray.xz, way);
	float across = dot(ray.xz, vec2(-way.y, way.x));
	bool lofty = isHall(where);
	bool room = ${isAt("command")} || (${isAt("descent")} && abs(u) > ${f(TUNNEL.half + 0.45)});
	bool yard = ${isAt("scrap")};
	// Half its width, up to its lamps, from one to the next, and half the size of one.
	vec3 wide = yard ? vec3(${f(SCRAP.half)}, ${f(SCRAP.lamps.high)}, ${f(SCRAP.lamps.every)}) : lofty ? vec3(${f(WALL)}, ${f(LAMPS.high)}, ${f(LAMPS.every)}) : room ? vec3(${f(ROOM.half)}, ${f(PANELS.high)}, ${f(PANELS.every)}) : ${isAt("guns")} ? vec3(2.6, ${f(CORRIDOR.high - 0.1)}, ${f(CORRIDOR.lights)}) : ${isAt("descent")} ? vec3(${f(TUNNEL.half)}, ${f(TUNNEL.high - 0.1)}, ${f(TUNNEL.every)}) : vec3(${f(PASSAGE.half)}, ${f(PASSAGE.high)}, ${f(LIGHTS)});
	vec2 lampHalf = yard ? vec2(1.1, 0.35) : lofty ? vec2(0.6, 1.2) : room ? vec2(0.7, 0.62) : ${isAt("guns")} ? vec2(0.28, 0.62) : ${isAt("descent")} ? vec2(0.06, 0.5) : vec2(0.75, 0.17);
	float dark = 1.0 - 0.28 * uFew;
	vec3 seen = uRoom * mix(0.05, 0.1, smoothstep(-0.4 - rough, 0.5 + rough, ray.y)) * dark;
	float t = (across > 0.0 ? wide.x - u : wide.x + u) / max(abs(across), 0.02);
	float at = h + ray.y * t;
	if (lofty && t < 90.0) {
		// The storeys in the walls show as rows of faint lamps.
		float row = abs(fract((at + ${f(DEEP + 0.6)}) / 6.0) - 0.5) * 6.0;
		seen += uRoom * 0.42 * dark * smoothstep(0.35 + 2.0 * rough, 0.0, 3.0 - row) * smoothstep(0.35, 0.5, noise2(vec2((s + along * t) * 0.31, floor(at / 6.0))) + rough * 0.3) * step(-${f(DEEP)}, at) / (1.0 + 4.0 * rough);
	}
	// Through the corridor's windows there is only the dark.
	if (${isAt("guns")} && across * sectionAt(s).w > 0.0) seen *= mix(1.0, 0.25, smoothstep(0.4, 1.0, at) * smoothstep(3.9, 3.2, at));
	if (ray.y > 0.02 && h < wide.y - 0.1) {
		t = (wide.y - h) / ray.y;
		float on = (s + along * t) / wide.z;
		float over = abs(u + across * t);
		float lamp = floor(on);
		// (The flatter one looks, the longer it is drawn out.)
		vec2 soft = 0.05 + t * rough * rough * (0.9 + 0.75 * abs(vec2(along, across)) / max(ray.y, 0.06));
		if (lofty) over -= ${f(LAMPS.aside)};
		else if (room) over -= over < ${f((NEAR_ROW + FAR_ROW) / 2)} ? ${f(NEAR_ROW)} : ${f(FAR_ROW)};
		seen += uRoom * 6.5 * lampSeen(vec2((on - lamp - 0.5) * wide.z, over), lampHalf, soft) * (lofty ? burning(lamp) : yard ? yardLamp(lamp) : 1.0) * smoothstep(140.0, 50.0, t);
	}
	return seen;
}
vec3 streetIn(vec3 ray, vec2 way, float s, float u, float h, float rough) {
	return hallIn(ray, way, s, u, h, rough);
}
/** A colour seen through dist metres of the hall's air: pale at first, then lost in the dark at its end. */
vec3 shipAir(vec3 colour, float dist) {
	float thick = min(1.0 - exp(-pow(dist / uHazeDistance, 1.5)), 0.94);
	vec3 air = mix(vec3(0.2, 0.213, 0.23), vec3(0.092, 0.101, 0.114), smoothstep(40.0, 170.0, dist)) * (0.25 + 0.75 * uRoom) * (1.0 - 0.3 * uFew);
	return mix(colour, air * (0.9 + 0.35 * smoothstep(-6.0, 16.0, vWorld.y - uFloor)), thick);
}
/** Through a door one looks through the air on either side of it, and through that at hand last. */
vec3 hazed(vec3 colour, float dist) {
	if (outside) return colour;
	vec2 parts = yardAlong(dist);
	if (parts.y <= 0.0) return shipAir(colour, dist);
	return yardHasEye() ? yardAir(shipAir(colour, dist - parts.y), 0.0, parts.y) : shipAir(yardAir(colour, parts.x, parts.y), dist - parts.y);
}
${spaceGlsl}
`;

/** Those of the city's own that ours stand in for keep their names' second halves. */
const replaced = [
	[
		"vec3 lightAt(float s, float u, float h, vec3 face) {",
		"vec3 streetLightAt(float s, float u, float h, vec3 face) {",
	],
	[
		"vec3 hazed(vec3 colour, float dist) {",
		"vec3 streetHazed(vec3 colour, float dist) {",
	],
] as const;
const mirror =
	"vec3 streetIn(vec3 ray, vec2 way, float s, float u, float h, float rough) {";
/** One of the city's fragment shaders, under the hangar's lamps. */
export const hangarLit = (fragment: string) => {
	const renamed = replaced.reduce(
		(text, [part, by]) => swapped(text, part, by),
		fragment,
	);
	const lit = swapped(
		renamed,
		"/** Snow lying on what faces up. */",
		`${own}/** Snow lying on what faces up. */`,
	);
	return lit.includes(
		`${mirror}\n	float along = dot(ray.xz, way);\n	float across = dot(ray.xz, vec2(-way.y, way.x));\n	vec4 here`,
	)
		? swapped(
				lit,
				`${mirror}\n	float along = dot(ray.xz, way);\n	float across = dot(ray.xz, vec2(-way.y, way.x));\n	vec4 here`,
				`vec3 cityIn(vec3 ray, vec2 way, float s, float u, float h, float rough) {\n	float along = dot(ray.xz, way);\n	float across = dot(ray.xz, vec2(-way.y, way.x));\n	vec4 here`,
			)
		: lit;
};
/**
 * The city's modelled things as they are in here: what a corner knows of its own lamps' coolness is
 * how much of the ceiling's lamps it sees, and dirt splashes up from the hall's floor.
 */
export const machineLit = (props: string) =>
	[
		[
			"	bool flatly = abs(plain.y) > 0.6;",
			`	// On either shoulder two marks, which nobody can read: hardly two machines have the same.
	if (vStuff == ${Stuff.paint} && vPaint.r > 0.5 && plain.z > 0.1 && vOwn.y > 15.4) {
		vec2 q = vec2(abs(vOwn.x) - ${f(SHOULDER[0])}, vOwn.y - ${f(SHOULDER[1])}) / 0.44;
		float place = floor(q.x);
		if (abs(place + 0.5) < 1.0 && abs(q.y) < 0.5) {
			float mark = markOf(vec2(q.x - place - 0.5, q.y), hash(vec3(floor(vMiddle + 0.5), place)), length(fwidth(q)));
			own = mix(own, vec3(0.17, 0.2, 0.19), mark * (0.55 + 0.4 * texture2D(uGrime, vOwn.xy).r));
		}
	}
	bool flatly = abs(plain.y) > 0.6;`,
		],
		[
			"vec3 light = lightAt(s, u, h, face);",
			"lamped = vLook.w;\n	vec3 light = lightAt(s, u, h, face);",
		],
		[
			"vec3 lampOwn = mix(vec3(0.94, 0.75, 0.52), vec3(0.7, 0.8, 0.84), vLook.w)",
			"vec3 lampOwn = vec3(0.8, 0.86, 0.88)",
		],
		[
			"smoothstep(0.0, 0.35 + 0.3 * dirt.r, h))",
			`smoothstep(0.0, 0.6 + 0.9 * dirt.r, h + (isHall(districtAt(s)) ? ${f(DEEP)} : districtAt(s) == ${districts.indexOf("scrap")} ? 0.0 : 0.6)))`,
		],
		["float h = vWorld.y - groundAt(s, u);", "float h = levelAt(s, u);"],
		// In the scrapyard one thing is further gone than the next.
		["void main() {", `${yardRustGlsl}void main() {`],
		[
			"	if (fine > 0.0) face = bumped(face, high * fine);",
			`	if (fine > 0.0) face = bumped(face, high * fine);
	vec3 acrossOwn = dFdx(vOwn);
	vec3 downOwn = dFdy(vOwn);
	vec3 acrossWorld = dFdx(vWorld);
	vec3 downWorld = dFdy(vWorld);
	float openly = 1.0;
	int where = districtAt(vMiddle.x);
	// (Brick, slag and what has just been cast do not rust.)
	if (${isAt("scrap")} && vStuff != ${Stuff.stone} && vStuff != ${Stuff.plastic}) {
		vec2 number = floor(vMiddle + 0.5);
		vec3 whose = vec3(hash(vec3(number, 81.0)), hash(vec3(number, 82.0)), hash(vec3(number, 83.0)));
		Corroded gone = rusted(vOwn + whose * 40.0, plain, h, 1.0 - vLook.y, 0.42 + 0.5 * whose.x, acrossOwn, downOwn, own, metal, rough);
		own = gone.colour;
		metal = gone.metal;
		rough = gone.rough;
		openly = gone.open;
		shiny *= 0.6;
		face = risen(face, gone.slope, acrossOwn, downOwn, acrossWorld, downWorld);
	}`,
		],
		[
			"float shade = mix(0.16, 1.0, open);",
			"float shade = mix(0.16, 1.0, open) * openly;",
		],
		// (No picture is on them, and only what throws nothing away saves the working out of what it hides.)
		["		if (picture.a < 0.5) discard;\n", ""],
		[
			"vec3 seen = streetIn(ray, way, s, u, h, rough) * smoothstep(0.05, 0.75, open);",
			"vec3 seen = streetIn(ray, way, s, u, h, rough) * smoothstep(0.05, 0.75, open) * mix(0.25, 1.0, lamped);",
		],
	].reduce((text, [part, by]) => swapped(text, part!, by!), hangarLit(props));
