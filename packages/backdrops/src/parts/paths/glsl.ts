import { common, groundNoise, landLight } from "../climate/glsl";
import { shadowGlsl, type ShadowMap } from "../sun-shadows";
import { pavings, type Paving, type PathShape, type RoadShape } from "./kinds";
import { edgeOf, LIP } from "./section";
import { pavingGlsl, surfaceGlsl } from "./surfaces";

export const pathVertex = /* glsl */ `
attribute vec4 aRoad;
attribute vec4 aEdge;
#ifdef STREWN
attribute vec4 aOwn;
varying vec4 vOwn;
#endif
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vRoad;
varying vec4 vEdge;
/** One paving ends and the next begins: none lies between. */
flat varying float vPaving;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vNormal = normal;
	vRoad = aRoad;
	vEdge = aEdge;
	vPaving = aRoad.w;
	#ifdef STREWN
	vOwn = aOwn;
	#endif
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const n = (metres: number) => metres.toFixed(2);

/**
 * The road's asphalt: stones of the aggregate in their black binder, near by each its own grey and some
 * catching the sun; further off the surface's mottling, older stretches faded pale and newer ones
 * dark; cracks and the black seals over them, mended patches; the tyres' two tracks in each lane,
 * darker and smoother, with the oil drips between them; the white edge lines and the centre line
 * (broken white, whole yellow where overtaking is not allowed, now and then whole white), worn as
 * old paint is. Beyond it the concrete aprons of the gutters with a grate now and then, and the
 * ditch open or under lids.
 */
const roadGlsl = ({
	half,
	lane,
	line,
	apron,
	ditch,
	left,
	right,
}: RoadShape) => {
	const grated = [
		left === "pavement" ? "step(u, 0.0)" : "",
		right === "pavement" ? "step(0.0, u)" : "",
	].filter(Boolean);
	return /* glsl */ `
/** \`solid\` and \`yellow\`: the centre line, whole or broken, and yellow or white (two numbers that each switch cleanly). */
Surface carriageway(vec2 p, float solid, float yellow) {
	float s = p.x;
	float u = p.y;
	float gloss = 0.0;
	// Stretches laid at different times: faded pale with age, or still dark.
	float age = smoothstep(0.25, 0.75, noise2(vec2(s / 380.0, 1.7)));
	vec3 binder = mix(vec3(0.21, 0.21, 0.22), vec3(0.3, 0.3, 0.3), age);
	mat2 rotB = mat2(0.45, 0.89, -0.89, 0.45);
	vec2 big = stones(aslant * p, 68.0, pixel);
	vec2 small = stones(rotB * (p + 0.37), 145.0, pixel);
	float ageTint = mix(0.75, 1.0, age);
	vec3 stoneAvg = vec3(0.47, 0.46, 0.445) * ageTint;
	vec3 stone = mix(vec3(0.34, 0.33, 0.32), vec3(0.6, 0.59, 0.57), big.x) * ageTint;
	vec3 grains = mix(binder, stone, big.y * 0.85);
	grains = mix(grains, mix(binder, stoneAvg * 0.9, 0.6), small.y * 0.5);
	// Mean stone colour stays strictly free of cellular grid hash so distant asphalt never moirés.
	vec3 even = mix(binder, stoneAvg, 0.38);
	float midGrain = (noise2(p * 11.0) - 0.5) * 0.09 * (1.0 - smoothstep(0.018, 0.055, pixel));
	vec3 colour = mix(even, grains, fine) * (0.9 + 0.1 * fbm2(p / 2.2) + 0.08 * (noise2(p * 3.1) - 0.5) * middling + midGrain);
	// Mended patches: newer, darker asphalt with sealed edges, here and there.
	vec2 lot = floor(vec2(s / 7.0, (u + 6.0) / 2.6));
	float patchy = step(0.88, hash(vec3(lot, 5.0)));
	vec2 within = vec2(fract(s / 7.0), fract((u + 6.0) / 2.6));
	float inPatch = patchy * band(within.x, 0.12, 0.82, ds / 7.0) * band(within.y, 0.15, 0.85, du / 2.6);
	colour = mix(colour, even * 0.7, inPatch * 0.9);
	// Cracks: wandering lines along the road and across it, most sealed with black tar.
	float warp = noise2(p * 0.9) * 1.6;
	float along = abs(fract(u * 0.37 + warp * 0.3) - 0.5);
	float acrossCrack = abs(fract(s / 13.0 + warp * 0.08) - 0.5) * 13.0;
	float crackLine = (1.0 - smoothstep(0.0, 0.012 + du, along / 0.37)) * step(0.55, noise2(vec2(s / 23.0, u)));
	crackLine = max(crackLine, (1.0 - smoothstep(0.0, 0.02 + ds, acrossCrack)) * step(0.7, hash(vec3(floor(s / 13.0), 3.0, 1.0))));
	float sealed = (1.0 - smoothstep(0.0, 0.035 + du, along / 0.37)) * step(0.55, noise2(vec2(s / 23.0, u + 9.0))) * step(0.45, age);
	colour = mix(colour, vec3(0.08, 0.08, 0.09), sealed * 0.85 * middling);
	colour = mix(colour, colour * 0.45, crackLine * fine * age);
	gloss += sealed * 0.4;
	// The tyres' tracks in each lane: darker and polished, the oil drips between them.
	float lane = abs(u);
	float tracks = band(abs(lane - ${n(lane)}), 0.48, 1.02, du);
	float oil = band(abs(lane - ${n(lane)}), 0.0, 0.22, du);
	colour *= 1.0 - 0.12 * tracks - 0.1 * oil * (0.6 + 0.4 * noise2(vec2(s * 0.8, u)));
	colour = mix(colour, even * 0.85, tracks * 0.3);
	gloss += tracks * 0.35;
	// Paint: the edge lines; the centre line as the road's rules have it.
	float white = band(lane, ${n(line)}, ${n(line + 0.15)}, du);
	float dash = band(fract(s / 10.0), 0.0, 0.5, ds / 10.0);
	float centre = band(u, -0.075, 0.075, du) * mix(dash, 1.0, solid);
	float worn = 0.62 + 0.38 * noise2(vec2(s * 0.7, u * 3.0));
	worn *= 1.0 - 0.6 * tracks * white;
	vec3 paint = yellow > 0.5 && lane < 0.3 ? vec3(0.76, 0.66, 0.42) : vec3(0.82, 0.82, 0.8);
	float painted = max(white, centre) * worn * (1.0 - 0.45 * crackLine);
	colour = mix(colour, paint * (0.92 + 0.08 * big.y * fine), painted);
	// Glass beads in the paint and stone faces: now and then a glint of the sun.
	gloss += painted * 0.3;
	return Surface(colour, vec2(0.0), gloss, 1.0 + 0.4 * tracks, 1.0);
}
/** The gutters' concrete aprons, sand gathered against the kerb, joints every 2 m; on a pavement's side a grate every 20 m. */
Surface gutter(vec2 p) {
	float s = p.x;
	float u = p.y;
	vec3 colour = vec3(0.55, 0.54, 0.51) * (0.88 + 0.12 * fbm2(p * 2.0) + 0.06 * (noise2(p * 20.0) - 0.5) * fine);
	float gutterJoint = joints(s, 2.0, 0.006, ds);
	float gutterVis = 1.0 - smoothstep(0.16, 0.4, ds / 2.0);
	colour *= 1.0 - 0.25 * gutterJoint;
	float sand = smoothstep(${n(half)} + 0.12, ${n(half)} + 0.3, abs(u));
	colour = mix(colour, vec3(0.5, 0.47, 0.41), sand * 0.45 * noise2(p * 3.0));
	float grate = ${grated.length ? `min(1.0, ${grated.join(" + ")})` : "0.0"} * band(fract(s / 20.0) * 20.0, 0.0, 0.6, ds) * band(abs(u), ${n(half + 0.03)}, ${n(half + 0.27)}, du);
	float slots = joints(s, 0.04, 0.01, ds);
	colour = mix(colour, mix(vec3(0.22, 0.22, 0.23), vec3(0.04), slots), grate);
	return Surface(colour, vec2(-0.006 * groove(s, 2.0, 0.006, ds) * gutterVis, 0.0), grate * 0.3, 0.7, 0.3);
}
/** The open ditch: concrete walls darker going down, damp and leaf-strewn along its floor. */
Surface openDitch(vec2 p, float depth, float up) {
	vec3 concrete = vec3(0.55, 0.54, 0.51) * (0.88 + 0.12 * fbm2(p * 2.5));
	float floorOf = smoothstep(0.85, 1.0, depth) * step(0.9, up);
	vec3 litter = mix(vec3(0.24, 0.22, 0.18), uLeaf * 0.55, 0.4) * (0.7 + 0.5 * noise2(p * 6.0));
	return Surface(mix(concrete * (1.0 - 0.55 * depth), litter, floorOf * 0.7), vec2(0.0), floorOf * (0.2 + 0.8 * uWet), 0.7, 0.3);
}
/** The ditch's lids: concrete slabs of 60 cm with their lifting notches; every eighth a steel grate. */
Surface ditchLids(vec2 p) {
	float s = p.x;
	float slab = floor(s / 0.6);
	float f = fract(s / 0.6) * 0.6;
	float slabVis = 1.0 - smoothstep(0.16, 0.4, ds / 0.6);
	float slabJoint = joints(s, 0.6, 0.006, ds);
	vec3 colour = vec3(0.57, 0.56, 0.52) * (0.86 + 0.1 * fbm2(p * 2.5) + mix(0.04, 0.08 * hash(vec3(slab, 2.0, 3.0)), slabVis));
	colour *= 1.0 - 0.45 * slabJoint;
	float notch = band(f, 0.27, 0.33, ds) * band(abs(abs(p.y) - ${n(half + apron + ditch / 2)}), 0.13, 0.17, du);
	colour *= 1.0 - 0.6 * notch * middling;
	float grate = step(7.5, mod(slab, 8.0));
	float slots = joints(s, 0.0333, 0.0075, ds);
	colour = mix(colour, mix(vec3(0.24, 0.24, 0.25), vec3(0.05), slots), grate);
	return Surface(colour, vec2(-0.006 * groove(s, 0.6, 0.006, ds) * slabVis, 0.0), grate * 0.3, 0.7, 0.3);
}
/** Wheel ruts, organic and patchy, warped by multi-scale noise: how far they are clear of snow, and how much lies. */
vec2 snowOn(vec2 p) {
	float s = p.x;
	float u = p.y;
	float rutDist = abs(abs(abs(u) - ${n(lane)}) - 0.75);
	float snowNoise = fbm2(vec2(s * 0.22, u * 0.95));
	float snowPatch = fbm2(vec2(s * 0.08 + 4.3, u * 0.35 + 1.7));
	float snowFine = noise2(vec2(s * 2.1, u * 3.2));
	float rutWarp = rutDist + (snowNoise - 0.5) * 0.28;
	float rutSoft = exp(-pow(max(rutWarp, 0.0) / 0.36, 2.0));
	float cleared = smoothstep(0.28, 0.78, rutSoft * (0.45 + 0.95 * snowNoise) + (snowPatch - 0.48) * 0.42 + (snowFine - 0.5) * 0.18);
	return vec2(cleared, (1.0 - cleared * 0.88) * (0.88 + 0.12 * snowNoise));
}
`;
};

/** Where feet have trodden the snow of a path of their own: down its middle, by no straight line. */
const footpathGlsl = (half: number) => /* glsl */ `
vec2 snowOn(vec2 p) {
	float strays = 0.5 * ${n(half)} * (noise2(vec2(p.x * 0.35, 3.0)) - 0.5);
	float stray = (p.y + strays) / ${n(half)};
	float soft = 0.25 + 9.0 * fwidth(p.y);
	// Print by print, left and right in turn, of a few who have gone there; some are half filled again.
	float prints = 0.0;
	for (int walker = 0; walker < 4; walker++) {
		float own = float(walker);
		float steps = p.x / 0.72 + 0.31 * own;
		float each = floor(steps);
		vec3 key = vec3(each, own, 17.0);
		vec2 at = vec2((steps - each - 0.5) * 0.72, p.y + strays - 0.3 * (own - 1.5) * ${n(half)} - (mod(each, 2.0) - 0.5) * 0.2);
		at += 0.12 * (vec2(hash(key), hash(key + 3.0)) - 0.5);
		at.y += 0.16 * at.x * (hash(key + 5.0) - 0.5);
		prints = max(prints, (1.0 - smoothstep(1.0 - soft, 1.0 + soft, length(at / vec2(0.165, 0.062 + 0.012 * sin(9.0 * at.x))))) * (0.55 + 0.45 * hash(key + 7.0)));
	}
	// Down the middle it is trodden through to the ground here and there.
	float worn = smoothstep(0.6, 0.72, exp(-3.4 * stray * stray) * (0.32 + 0.5 * fbm2(p * vec2(0.9, 4.2)) + 0.4 * fbm2(p * vec2(9.0, 13.0))));
	float cleared = clamp(0.8 * prints * exp(-0.8 * stray * stray) + 0.55 * worn, 0.0, 1.0);
	return vec2(cleared, 1.0 - 0.72 * cleared);
}
`;

/** Kerbstones and edging, a metre each; dirt along their foot. */
const kerbGlsl = /* glsl */ `
Surface kerb(vec2 p, vec3 n) {
	vec3 colour = vec3(0.6, 0.59, 0.56) * (0.88 + 0.12 * fbm2(p * 3.0) + 0.05 * (noise2(p * 30.0) - 0.5) * fine);
	colour *= 1.0 - 0.3 * joints(p.x, 1.0, 0.004, ds);
	colour *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.3, n.y)) * smoothstep(0.4, 0.0, fract(vWorld.y * 7.0));
	return Surface(colour, vec2(0.0), 0.0, 0.7, 0.3);
}
`;

/**
 * A path as ./section.ts has it across, band by band, in the land's light (../climate): rain darkens
 * all of it and makes asphalt a mirror; snow lies but where wheels and feet have gone. Only the
 * pavings of `pavings` are in it.
 *
 * `beside` is the theme's own GLSL, with all it needs, that has `vec3 pathside(vec2 p, float pixel)`: the
 * colour of the ground beside the path, that creeps in over its edges (p: metres along and across; vWorld: where
 * that is in the scene).
 * With `strewn` it also has `vec3 strewn(vec3 colour, vec2 p, float pixel)`: what lies on the path itself,
 * leaves and the like; and both may read `vOwn`, four numbers of the theme's own for each place along it.
 */
export function pathFragment({
	shape,
	pavings: laid,
	beside,
	shadow,
	strewn = false,
}: {
	shape: PathShape;
	pavings: readonly Paving[];
	beside: string;
	shadow: ShadowMap;
	strewn?: boolean;
}) {
	const road = shape.kind === "road";
	/** Whether it runs out into the ground beside it, with nothing to hold its edge. */
	const open = shape.kind === "footpath" && !pavings[shape.paving].edged;
	// (A road with no pavement has none laid; the shader still needs one to name.)
	const names = (laid.length ? [...laid] : (["asphalt"] as const)).toSorted(
		(a, b) => pavings[a].id - pavings[b].id,
	);
	const choose = names.map(
		(name, i) =>
			`${i + 1 < names.length ? `if (vPaving < ${pavings[name].id}.5) ` : ""}here = ${name}Paving(p, v, out1);`,
	);
	const paved = road
		? `rising = u < 0.0 ? -1.0 : 1.0;
		float v = abs(u) - ${n(shape.half + shape.apron)};
		float out1 = clamp(abs(v - ${n(shape.pavement / 2)}) / ${n(shape.pavement / 2)}, 0.0, 1.0);`
		: `float v = u + ${n(shape.half)};
		float out1 = abs(u) / ${n(shape.half)};`;
	const paving = `{
		${paved}
		${choose.join("\n\t\telse ")}
	}`;
	/** How far past its hard edge a place is, a lip's width on being 1. */
	const past = `(abs(u) - (u > 0.0 ? ${n(edgeOf(shape, 1))} : ${n(edgeOf(shape, -1))})) / ${n(LIP)}`;
	const trod = strewn ? "strewn(here.colour, p, pixel)" : "here.colour";
	// What grows beside creeps in over its edge, by no straight line; there the path is one with the
	// ground, not a bank of its own.
	const creeping = `float grown = smoothstep(0.25, 0.6, ${past}${open ? " + 0.45" : ""} + 0.9 * (fbm2(p * 5.0) - 0.5));
		here.colour = mix(${open ? trod : "here.colour"}, pathside(p, pixel), grown);
		here.tilt *= 1.0 - grown;
		n = normalize(mix(n, vec3(0.0, 1.0, 0.0), grown));`;
	const bands = open
		? `${paving}
	${creeping}`
		: `if (part > 4.5) {
		// The lip: gravel and grit down to the verge.
		vec2 grit = stones(aslant * p, 45.0, pixel);
		here = Surface(mix(vec3(0.42, 0.4, 0.36), vec3(0.58, 0.56, 0.52), mix(0.3, grit.x, grit.y)) * (0.85 + 0.25 * noise2(p * 4.0)), vec2(0.0), 0.0, 0.7, 0.3);
		${creeping}
	}${
		road
			? `
	else if (part > 3.5) {
		if (vEdge.y < 0.5 || vEdge.z < 0.5) here = openDitch(p, vEdge.z, n.y);
		else here = ditchLids(p);
	}
	else if (part < 0.5) here = carriageway(p, step(0.5, vRoad.z), step(0.5, vEdge.w));
	else if (part < 1.5) here = gutter(p);`
			: ""
	}
	else if (part < 2.5) ${road ? "here = kerb(p, n);" : "{\n\t\there = kerb(p, n);\n\t\t// Low, and years in the grass.\n\t\there.colour *= 0.78;\n\t}"}
	else ${paving}`;
	return /* glsl */ `
${common}
${groundNoise}
${shadowGlsl(shadow)}
${landLight}
${strewn ? "varying vec4 vOwn;" : ""}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vRoad;
varying vec4 vEdge;
flat varying float vPaving;
${beside}
${surfaceGlsl}
${names.map((name) => pavingGlsl[name]).join("")}
${kerbGlsl}
${road ? roadGlsl(shape) : footpathGlsl(shape.half)}
void main() {
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	if (!gl_FrontFacing) n = -n;
	float u = vRoad.x;
	float part = floor(vEdge.x + 0.5);
	// The path's own patterns lie along it and across: small numbers however far one has gone.
	vec2 p = vec2(vRoad.y, u);
	lookFrom(p);
	Surface here;
	${bands}
	vec3 colour = ${open ? "here.colour" : trod};
	// Snow, but where wheels or feet have gone; slush along the edges of that.
	bool trodden = ${road ? "part < 0.5" : "abs(part - 3.0) < 0.5"};
	vec2 snow = snowOn(p);
	float slush = ${road ? "1.0" : "0.4"} * smoothstep(0.16, 0.52, snow.x) * (1.0 - smoothstep(0.52, 0.9, snow.x)) * uCover * (trodden ? 1.0 : 0.0);
	float snowy = uCover * (trodden ? snow.y : 1.0) * smoothstep(0.3, 0.8, n.y);
	colour = mix(colour, vec3(0.86, 0.87, 0.9), clamp(snowy, 0.0, 1.0));
	colour *= 1.0 - 0.28 * slush;
	colour *= 1.0 - 0.32 * uWet * (1.0 - snowy);
	float bumpFade = 1.0 - smoothstep(8.0, 48.0, distance);
	vec3 shadeN = reliefNormal(n, dFdx(vWorld), dFdy(vWorld), dot(here.tilt, dFdx(p)), dot(here.tilt, dFdy(p)), bumpFade * (1.0 - snowy * 0.7));
	float occ = shadowAt(vWorld, shadeN);
	float sunVis = 1.0 - occ * uShadowStrength * 0.92;
	colour *= litWith(shadeN, occ);
	// The sun caught by a stone, a bead of paint, a polished track (occluded in shadow).
	vec3 halfway = normalize(uSunDir + view);
	float sparkVis = 1.0 - smoothstep(0.14, 0.32, pixel * 68.0);
	float spark = step(0.985, hash(vec3(floor((aslant * p) * 68.0), 9.0))) * sparkVis * here.glints;
	float shine = pow(max(dot(shadeN, halfway), 0.0), 60.0) * (here.gloss * 0.4 + spark * 3.0);
	colour += uSunColour * uSunStrength * shine * sunVis * (1.0 - uCloud * 0.8) * (1.0 - snowy);
	// Wet ground is a dark mirror for the sky, strongest looking along it, and in slush edges.
	float wetBase = max(uWet, slush * 0.55);
	float wetMirror = wetBase * (0.25 + 0.75 * pow(1.0 - max(dot(view, shadeN), 0.0), 4.0)) * (1.0 - snowy * 0.85) * step(0.5, n.y);
	${road ? "" : "// Under lying snow the ground is damp, and does not shine.\n	wetMirror *= 1.0 - uCover;"}
	wetMirror *= (0.65 + 0.35 * smoothstep(0.4, 0.7, noise2(p / 2.0))) * here.mirror * mix(0.55, 1.0, sunVis);
	colour = mix(colour, skyAt(reflect(-view, shadeN)) * 0.7, clamp(wetMirror * 0.55, 0.0, 0.8));
	gl_FragColor = vec4(fogged(colour, distance, view), 1.0);
}
`;
}
