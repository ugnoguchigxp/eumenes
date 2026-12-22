import type { Octave } from "./ground";

/**
 * The glaciers of the fjord country: bodies of ice of their own lying in the valleys, not a shape
 * of the mountains. Rivers' erosion only takes away, while a glacier fills, flows and breaks off
 * where it meets the sea. How deep a place lies in the ice is one smooth field; the ice flows down
 * it to the front, so its slope gives the way of the flow, and the lines of one value run across
 * the flow, as crevasses do.
 */
export const ice = {
	/** The field: broad, then the front's bays and corners (noise units). */
	flow: [
		{ m: 2, a: 1 },
		{ m: 5, a: 0.22 },
	] as readonly Octave[],
	jags: [{ m: 31, a: 0.05 }] as readonly Octave[],
	/** Where the ice ends; its front stands `cliff` metres high, its top `rise` more far `inland`. */
	from: 0.12,
	cliff: 72,
	rise: 170,
	inland: 0.6,
	/** Its top broken into towers toward the front, gone by `calm` into the ice. */
	seracs: { m: 149, a: 50, calm: 0.35 },
};

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** How far into the ice a place lies (noise units, below 0 outside), the place being `noise`'s. */
export function iceDepth(noise: (m: number) => number) {
	const sum = (octaves: readonly Octave[]) =>
		octaves.reduce((s, o) => s + o.a * noise(o.m), 0);
	return sum(ice.flow) + sum(ice.jags) - ice.from;
}

const plainTop = (into: number) =>
	ice.cliff + ice.rise * smooth(0, ice.inland, into);

/** The height above the water that clears the ice and most of its towers, 0 where there is none. */
export function iceAt(noise: (m: number) => number) {
	const into = iceDepth(noise);
	return into <= 0 ? 0 : plainTop(into) + 0.3 * ice.seracs.a;
}

/** The top of the ice, towers and all, `into` deep in it. */
export const iceTop = (into: number, noise: (m: number) => number) =>
	plainTop(into) +
	ice.seracs.a *
		noise(ice.seracs.m) *
		(1 - 0.8 * smooth(0, ice.seracs.calm, into));

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const summed = (octaves: readonly Octave[], part: string) =>
	octaves.map((o) => `${f(o.a)} * noised(q, ${o.m})${part}`).join(" + ");

/** The same in GLSL: `vec2 iceAt(vec2 q)`, how far into the ice q lies and its height, towers left out. */
export const iceShapeGlsl = /* glsl */ `
vec2 iceAt(vec2 q) {
	float into = ${summed(ice.flow, ".x")} + ${summed(ice.jags, ".x")} - ${f(ice.from)};
	return vec2(into, into > 0.0 ? ${f(ice.cliff)} + ${f(ice.rise)} * smoothstep(0.0, ${f(ice.inland)}, into) : 0.0);
}
`;

/**
 * The ice lit, the glaciers' and the bergs': its top white, torn across the flow into crevasses
 * and blocks, the more so toward the front; blue down in them; its front a cliff of blue ice,
 * fluted from top to bottom where slabs have fallen. Needs the noise, `shows`, `bent3` and the air.
 */
export const iceSurfaceGlsl = /* glsl */ `
/** Crevasses along the lines of one value of the field, \`apart\` of it from one to the next: 0 to 1. */
float crevasses(float field, float apart, float width, float w) {
	float u = field / apart;
	float open = abs(fract(u) - 0.5) * 2.0;
	float blur = w / apart * 2.0;
	return (1.0 - smoothstep(width, width + 0.12 + blur, open)) * (1.0 - smoothstep(0.5, 1.4, blur));
}
vec3 glacierIce(vec2 q, float into, vec3 facet, vec3 view, float footprint, float sun) {
	float cliff = 1.0 - smoothstep(0.5, 0.82, facet.y);
	vec3 flow = ${summed(ice.flow, "")};
	vec3 a = noised(q, 61);
	vec3 b = noised(q, 173);
	vec3 c = noised(q, 431);
	float near = shows(9.5, footprint);
	// How much of the field a metre crosses here: the crevasses keep about their distance (metres)
	// where it is steep and where it is flat, by passing from one spacing to the next, twice as wide.
	float slope = max(length(flow.yz), 1e-5);
	float octave = log2(slope * 46.0);
	float step0 = exp2(floor(octave));
	float bend = flow.x + slope * (70.0 * a.x + 24.0 * b.x + 9.0 * c.x);
	float w = slope * footprint;
	float torn = 1.0 - smoothstep(0.03, 0.4, into);
	// Inland the snow has filled them; none runs on for long.
	float field = smoothstep(-0.2, 0.2, noised(q, 17).x + 0.75 * torn - 0.25) * smoothstep(-0.3, 0.1, noised(q * vec2(1.0, 0.8), 113).x + 0.2 * torn);
	float width = 0.1 + 0.2 * torn;
	float gap = mix(crevasses(bend, step0, width, w), crevasses(bend, step0 * 2.0, width * 0.5, w), fract(octave)) * field;
	// Cracks the other way cut the ribs between them into blocks.
	float across = 1.0 - smoothstep(0.0, 0.07 + footprint * 0.02, abs(b.x + 0.4 * a.x));
	gap = max(gap, across * 0.6 * torn);
	gap = max(gap, (1.0 - smoothstep(0.0, 0.12, abs(c.x))) * 0.3 * near * field);
	vec3 top = mix(vec3(0.8, 0.84, 0.87), vec3(0.66, 0.74, 0.79), smoothstep(-0.35, 0.4, a.x) * (0.4 + 0.6 * field));
	top = mix(top, vec3(0.2, 0.36, 0.46), gap * 0.8);
	// Rubble carried along with the flow from the mountains between two streams of ice.
	float band = noised(q, 5).x + 0.05 * a.x;
	top = mix(top, vec3(0.24, 0.23, 0.22), (1.0 - smoothstep(0.004, 0.03, abs(band))) * 0.55 * smoothstep(0.08, 0.25, into) * (0.6 + 0.8 * abs(b.x)));
	// The front, drawn out from top to bottom.
	vec3 tall = vec3(vPos.x, vPos.y * 0.16, vPos.z);
	vec4 f1 = sided(tall, facet, 151);
	vec4 f2 = sided(tall, facet, 487);
	float flute = f1.x * shows(27.0, footprint) + 0.6 * f2.x * shows(8.4, footprint);
	vec3 wall = mix(vec3(0.36, 0.54, 0.64), vec3(0.74, 0.82, 0.87), smoothstep(-0.5, 0.35, flute));
	wall = mix(wall, vec3(0.13, 0.28, 0.37), (1.0 - smoothstep(0.0, 0.08, abs(f1.x + 0.12))) * 0.7 * shows(27.0, footprint));
	// Fresh snow over its upper rim.
	wall = mix(wall, vec3(0.74, 0.8, 0.84), 0.6 * smoothstep(40.0, 85.0, vPos.y - uWater + 30.0 * a.x));
	vec3 albedo = mix(top, wall, cliff);
	vec2 along = flow.yz / slope;
	vec3 rough = mix(vec3(a.y, 0.0, a.z) * 7.0 + vec3(b.y, 0.0, b.z) * 5.0 + vec3(c.y, 0.0, c.z) * 2.0 * near,
		f1.yzw * 9.0 + f2.yzw * 3.0 * shows(8.4, footprint), cliff);
	rough += vec3(along.x, 0.0, along.y) * gap * 0.5 * (1.0 - cliff);
	vec3 n = bent3(facet, rough);
	// Light goes some way into ice and comes out round its edges, bluer the farther it went. The
	// sky's own blue is paled by the light the white ice throws about.
	float lit = clamp((dot(n, uSunDir) + 0.2) / 1.2, 0.0, 1.0);
	vec3 sky = ambientOn(n);
	sky = mix(sky, vec3(dot(sky, vec3(0.3, 0.45, 0.25))), 0.65);
	vec3 colour = albedo * (sunLight() * lit * sun + sky * (1.0 - 0.5 * gap));
	colour += albedo * vec3(0.02, 0.05, 0.07) * sunLight() * sun * (cliff + gap);
	vec3 r = reflect(-view, n);
	return colour + sunLight() * sun * 0.06 * pow(max(dot(r, uSunDir), 0.0), 30.0);
}
`;
