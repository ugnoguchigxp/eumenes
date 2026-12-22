import { cellHash } from "../../mountains/erosion";
import { greatDunes, smallDunes, type GreatDune } from "./kinds";

/**
 * A sea of sand without end from a few squares of dunes: the land is cut into wide fields, and in
 * each lie the great dunes of one kind, begun at another place and some mirrored, with the small
 * dunes over them. One wind blows over all of it, so every slip face lies on the same side. Where
 * two fields meet, one runs into the other over some distance.
 */

/** Where the wind blows to: radians as a flight's yaw, 0 along -z, more to the right (+x). */
export const WIND = (-130 * Math.PI) / 180;
const WIND_X = Math.sin(WIND);
const WIND_Z = -Math.cos(WIND);

/** Metres a side of a field, and over which two run into each other. */
export const FIELD = 12288;
export const MEET = 2400;

/** The kinds in the order of their pictures, and the share of the fields each has. */
export const greatNames = Object.keys(greatDunes) as GreatDune[];
const often: Record<GreatDune, number> = {
	waves: 0.4,
	backs: 0.3,
	crescents: 0.3,
};

/** One field: mirrored across the wind or not, where in the square it begins, which kind. */
export type Field = { flip: 1 | -1; u: number; v: number; which: number };

const SEED = 71;
export function fieldAt(i: number, j: number): Field {
	const roll = (use: number) => cellHash(i, j, SEED * 131 + use);
	let pick = roll(1);
	let which = 0;
	while (which < greatNames.length - 1 && pick >= often[greatNames[which]!])
		pick -= often[greatNames[which++]!];
	return {
		flip: roll(3) < 0.5 ? 1 : -1,
		u: roll(4),
		v: roll(5),
		which,
	};
}
const kept = new Map<string, Field>();
function fieldCached(i: number, j: number) {
	const key = `${i},${j}`;
	let field = kept.get(key);
	if (!field) {
		if (kept.size > 256) kept.clear();
		field = fieldAt(i, j);
		kept.set(key, field);
	}
	return field;
}

/** A square's height at a place counted in squares, straight between its cells. */
function read(grid: Float32Array, u: number, v: number) {
	const n = Math.sqrt(grid.length);
	const x = (u - Math.floor(u)) * n - 0.5;
	const y = (v - Math.floor(v)) * n - 0.5;
	const i = Math.floor(x);
	const j = Math.floor(y);
	const f = x - i;
	const g = y - j;
	const a = (i + n) % n;
	const b = (a + 1) % n;
	const p = ((j + n) % n) * n;
	const q = ((j + 1 + n) % n) * n;
	return (
		(grid[p + a]! * (1 - f) + grid[p + b]! * f) * (1 - g) +
		(grid[q + a]! * (1 - f) + grid[q + b]! * f) * g
	);
}

/**
 * The heights the page reads: each kind of great dunes in the order of `greatNames`, the share of
 * the small dunes that lies on them, and the small dunes.
 */
export type SandHeights = {
	great: readonly Float32Array[];
	room: readonly Float32Array[];
	small: Float32Array;
};

const share = (f: number) => {
	const t = Math.min(1, Math.max(0, 0.5 + ((f - 0.5) * FIELD) / MEET));
	return t * t * (3 - 2 * t);
};

/**
 * The dunes' height at `x`, `z` (absolute metres), the fields told by the place `bx`, `bz`:
 * the same place shifted a little, so that they do not meet along straight lines.
 */
export function sandHeight(
	heights: SandHeights,
	x: number,
	z: number,
	bx: number,
	bz: number,
) {
	const gx = bx / FIELD - 0.5;
	const gz = bz / FIELD - 0.5;
	const i0 = Math.floor(gx);
	const j0 = Math.floor(gz);
	const wx = share(gx - i0);
	const wz = share(gz - j0);
	let h = 0;
	for (let j = 0; j < 2; j++)
		for (let i = 0; i < 2; i++) {
			const w = (i ? wx : 1 - wx) * (j ? wz : 1 - wz);
			if (w <= 0) continue;
			const field = fieldCached(i0 + i, j0 + j);
			const dx = x - (i0 + i + 0.5) * FIELD;
			const dz = z - (j0 + j + 0.5) * FIELD;
			const { size } = greatDunes[greatNames[field.which]!];
			const qx = dx * WIND_X + dz * WIND_Z;
			const qz = field.flip * (dz * WIND_X - dx * WIND_Z);
			const u = qx / size + field.u;
			const v = qz / size + field.v;
			const room = read(heights.room[field.which]!, u, v);
			h += w * read(heights.great[field.which]!, u, v);
			if (room > 0)
				h +=
					w *
					room *
					read(heights.small, qx / smallDunes.size, qz / smallDunes.size);
		}
	return h;
}

/** Fields a side of the square of them round the eye handed to the shaders. */
export const FIELDS = 6;

/**
 * The fields round `x`, `z` (absolute metres) for the shaders, two vectors each, their middles
 * counted from `fromX`, `fromZ` so they stay small; and the first one's middle.
 */
export function fieldsAround(
	x: number,
	z: number,
	fromX: number,
	fromZ: number,
) {
	const i0 = Math.floor(x / FIELD - 0.5) - 2;
	const j0 = Math.floor(z / FIELD - 0.5) - 2;
	const data = new Float32Array(FIELDS * FIELDS * 8);
	for (let j = 0; j < FIELDS; j++)
		for (let i = 0; i < FIELDS; i++) {
			const { flip, u, v, which } = fieldCached(i0 + i, j0 + j);
			data.set(
				[
					(i0 + i + 0.5) * FIELD - fromX,
					(j0 + j + 0.5) * FIELD - fromZ,
					u,
					v,
					flip,
					which,
					0,
					0,
				],
				(j * FIELDS + i) * 8,
			);
		}
	return {
		data,
		first: [(i0 + 0.5) * FIELD - fromX, (j0 + 0.5) * FIELD - fromZ] as const,
	};
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/**
 * The same sand for the shaders. `sandAt(p, b, dx, dy)` reads it at p, its fields told by b, as
 * finely as a step of dx and dy asks for: the height, small dunes and all, its slope in x and z,
 * and how much of the small dunes lies there. (The slope leaves out how the shares themselves
 * change from place to place: that is far too gentle to see in the light.)
 */
export const sandGlsl = /* glsl */ `
uniform highp sampler2DArray uDunes;
uniform highp sampler2DArray uSmallDunes;
const vec2 WIND = vec2(${WIND_X.toFixed(6)}, ${WIND_Z.toFixed(6)});
uniform vec4 uFields[${FIELDS * FIELDS * 2}];
/** The first field's middle. */
uniform vec2 uFirstField;
/**
 * Where the place last read lies in the field that has most of it (metres), how a slope there
 * turns into the world's, and how much of the place that field has: for what lies on the sand.
 */
vec2 inField;
mat2 fieldTurn;
float ofField;
/**
 * For a grid laid over the sand: set, the way to the nearest crest is kept in \`crest\` (metres; its
 * last part 0 where there is none about), and slopes are those of the side a place lies on.
 */
bool followCrests = false;
vec3 crest;
/**
 * The lower of the two sides of a crest (./edges.ts): the ground. Its slope goes over from one to
 * the other within a picture element, or a hand's breadth close by. b.w tells where a crest is.
 */
vec3 lower(vec3 a, vec4 b, vec2 dx, vec2 dy) {
	float d = b.x - a.x;
	vec2 g = b.yz - a.yz;
	if (followCrests) {
		float steep = dot(g, g);
		// (The nearer of two crests, of a great dune and of a small one on it.)
		if (b.w > 0.5 && steep > 0.06 && d * d / steep < dot(crest.xy, crest.xy)) crest = vec3(-d * g / steep, 1.0);
		return d < 0.0 ? b.xyz : a;
	}
	float wide = abs(dot(g, dx)) + abs(dot(g, dy)) + 0.25 * length(g);
	return vec3(min(a.x, b.x), mix(a.yz, b.yz, clamp(0.5 - d / max(wide, 1e-4), 0.0, 1.0)));
}
vec4 sandAt(vec2 p, vec2 b, vec2 dx, vec2 dy) {
	vec2 g = (b - uFirstField) / ${f(FIELD)};
	vec2 k = floor(g);
	vec2 w = smoothstep(0.0, 1.0, 0.5 + (g - k - 0.5) * ${f(FIELD / MEET)});
	vec4 r = vec4(0.0);
	ofField = 0.0;
	vec3 way = vec3(1e3, 1e3, 0.0);
	for (int n = 0; n < 4; n++) {
		ivec2 o = ivec2(n & 1, n >> 1);
		float share = (o.x == 1 ? w.x : 1.0 - w.x) * (o.y == 1 ? w.y : 1.0 - w.y);
		if (share <= 0.0) continue;
		ivec2 at = clamp(ivec2(k) + o, ivec2(0), ivec2(${FIELDS - 1}));
		vec4 a = uFields[(at.y * ${FIELDS} + at.x) * 2];
		vec4 c = uFields[(at.y * ${FIELDS} + at.x) * 2 + 1];
		// Into the field's own frame: x along the wind, y across it, mirrored or not.
		mat2 turn = mat2(WIND.x, -WIND.y * c.x, WIND.y, WIND.x * c.x);
		vec2 q = turn * (p - a.xy);
		vec2 qx = turn * dx;
		vec2 qy = turn * dy;
		vec2 u = q / ${f(greatDunes.waves.size)} + a.zw;
		vec2 ux = qx / ${f(greatDunes.waves.size)};
		vec2 uy = qy / ${f(greatDunes.waves.size)};
		crest = vec3(1e3, 1e3, 0.0);
		vec4 open = textureGrad(uDunes, vec3(u, c.y * 2.0), ux, uy);
		vec3 m = lower(open.xyz, textureGrad(uDunes, vec3(u, c.y * 2.0 + 1.0), ux, uy), qx, qy);
		if (open.w > 0.0) {
			u = q / ${f(smallDunes.size)};
			ux = qx / ${f(smallDunes.size)};
			uy = qy / ${f(smallDunes.size)};
			m += open.w * lower(textureGrad(uSmallDunes, vec3(u, 0.0), ux, uy).xyz, textureGrad(uSmallDunes, vec3(u, 1.0), ux, uy), qx, qy);
		}
		r += share * vec4(m.x, m.yz * turn, open.w);
		if (share > ofField) {
			ofField = share;
			inField = q;
			fieldTurn = turn;
		}
		// (The nearest crest, where two fields run into each other: of any that shows.)
		if (share > 0.1 && crest.z > 0.0 && dot(crest.xy, crest.xy) < dot(way.xy, way.xy))
			way = vec3(crest.xy * turn, 1.0);
	}
	crest = way;
	return r;
}
`;
