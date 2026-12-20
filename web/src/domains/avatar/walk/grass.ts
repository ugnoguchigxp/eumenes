import {
	DataTexture,
	FloatType,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	BufferAttribute,
	Mesh,
	NearestFilter,
	RGBAFormat,
	type Scene,
	ShaderMaterial,
	Vector2,
} from "three";
import { common } from "../train/shaders";
import { edgeOf } from "./road";
import type { Tile } from "./terrain";

/**
 * Grass round the walker: blades standing in clumps on the verges, the slopes and the open
 * ground, as tall and as green as the season has them: short and fresh in spring, grown full in
 * summer, tall and turning to straw in autumn, all but gone in winter but for dead stubble. They
 * sway in the wind. Further off the ground's own colour (see groundFragment) carries on for them.
 * Among the grass the season's plants come and go (see grassVertex): dandelions in spring,
 * foxtails from summer into autumn, and silver grass in patches all year, in plume from late summer.
 * The road's cracks and its gravel have weeds of their own (`weeds`, placed by weedsOf).
 *
 * One field of clumps, `FIELD` metres square, goes along with the walker: each clump keeps its
 * place on the ground, and one that falls behind comes in again ahead. The ground's height and
 * what grows there are read from the near tiles into a small table (`map`) under the field.
 */
const FIELD = 32;
const SPACING = 0.36;
/** The table: this many cells a side, each this many metres. */
const CELLS = 96;
const CELL = 0.5;
/** Blades to a clump, points up each blade, and stalks for the plants that flower. */
const BLADES = 7;
const LEVELS = 3;
const STALKS = 2;

/** How the season grows the grass: its height, how much of it stands, how dry it is. */
type Growth = {
	at: number;
	height: number;
	density: number;
	dry: number;
	young: number;
};
const growth: Growth[] = [
	{ at: 0, height: 0.05, density: 0.35, dry: 0.85, young: 0 },
	{ at: 0.45, height: 0.13, density: 0.85, dry: 0.15, young: 1 },
	{ at: 1, height: 0.32, density: 1, dry: 0, young: 0.5 },
	{ at: 1.6, height: 0.55, density: 1, dry: 0.05, young: 0 },
	{ at: 2.2, height: 0.5, density: 1, dry: 0.35, young: 0 },
	{ at: 2.7, height: 0.42, density: 0.9, dry: 0.8, young: 0 },
	{ at: 3.2, height: 0.12, density: 0.45, dry: 1, young: 0 },
	{ at: 3.7, height: 0.05, density: 0.3, dry: 1, young: 0 },
];

/** The grass at `season` (0 to 4 from the start of March), turning smoothly round the year. */
export function grassOf(season: number): Omit<Growth, "at"> {
	const s = ((season % 4) + 4) % 4;
	let i = growth.length - 1;
	while (i > 0 && growth[i]!.at > s) i--;
	const a = growth[i]!;
	const b = growth[(i + 1) % growth.length]!;
	const span = (b.at - a.at + 4) % 4 || 4;
	const t = (((s - a.at + 4) % 4) / span) as number;
	const e = t * t * (3 - 2 * t);
	const mix = (x: number, y: number) => x + (y - x) * e;
	return {
		height: mix(a.height, b.height),
		density: mix(a.density, b.density),
		dry: mix(a.dry, b.dry),
		young: mix(a.young, b.young),
	};
}

/**
 * The grass's colour for the season, shared with the ground's (groundFragment): fresh in spring,
 * deep in summer, turning to straw from the tips down in autumn, dead through winter.
 */
export const grassColour = /* glsl */ `
uniform float uGrassDry;
uniform float uGrassYoung;
vec3 grassColour(float up) {
	vec3 summer = vec3(0.34, 0.45, 0.25);
	vec3 young = vec3(0.47, 0.57, 0.32);
	vec3 straw = vec3(0.64, 0.58, 0.42);
	vec3 dead = vec3(0.52, 0.47, 0.39);
	vec3 green = mix(summer, young, uGrassYoung);
	float dry = clamp(uGrassDry * (0.75 + 0.5 * up), 0.0, 1.0);
	return mix(green, mix(straw, dead, smoothstep(0.7, 1.0, uGrassDry)), dry);
}
`;

/**
 * One clump's vertex. A clump is grass, or by the season one of the roadside's plants:
 *
 * | kind | when | what |
 * | --- | --- | --- |
 * | 0 grass | all year | blades (see grassOf) |
 * | 1 dandelion | spring | a rosette of broad leaves, one or two stalks with a yellow head, later a white clock |
 * | 2 foxtail | summer to autumn | grass with nodding fuzzy spikes, green, then gold, then grey |
 * | 3 silver grass | all year, in patches | tall arching leaves; plumes from late summer, reddish, then silver, dry through winter; cut back by spring |
 *
 * In the field (FIELD) a clump finds its place and ground in the table; in the road's cracks
 * (PLACED) each comes with its place, and only grass, dandelions and foxtails grow there.
 */
const grassVertex = /* glsl */ `
${common}
${grassColour}
uniform vec2 uBase;
/** The eye relative to uBase, as the scene draws. */
uniform vec2 uEye;
uniform float uGrassHeight;
uniform float uGrassDensity;
uniform float uRain;
uniform float uSeason;
#ifdef PLACED
attribute vec4 aPlace;
attribute float aWhere;
#else
/** The eye's true place folded into one field; the table's corner, relative to uBase. */
uniform vec2 uEyeFold;
uniform vec2 uMapOrigin;
uniform sampler2D uMap;
attribute vec2 aOffset;
attribute float aSeed;
#endif
attribute vec4 aBlade;
attribute vec2 aPart;
varying vec3 vWorld;
varying vec3 vColour;
/** Across the strip or the head (−1 to 1), along it (0 to 1), and how its edge is cut (see grassFragment). */
varying vec3 vShape;
varying float vUp;
float window(float s, float a, float b, float c, float d) {
	return smoothstep(a, b, s) * (1.0 - smoothstep(c, d, s));
}
float patches(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(hash(vec3(i, 11.0)), hash(vec3(i + vec2(1.0, 0.0), 11.0)), f.x),
		mix(hash(vec3(i + vec2(0.0, 1.0), 11.0)), hash(vec3(i + vec2(1.0, 1.0), 11.0)), f.x),
		f.y
	);
}
#ifndef PLACED
vec4 cell(vec2 c) {
	return texture2D(uMap, (clamp(c, 0.0, ${CELLS - 1}.0) + 0.5) / ${CELLS}.0);
}
/** The table read between its cells: the ground's height, the road's distance, woods, and whether grass grows. */
vec4 mapAt(vec2 p) {
	vec2 c = (p - uMapOrigin) / ${CELL.toFixed(2)} - 0.5;
	vec2 i = floor(c);
	vec2 f = c - i;
	vec4 a = cell(i);
	vec4 b = cell(i + vec2(1.0, 0.0));
	vec4 d = cell(i + vec2(0.0, 1.0));
	vec4 e = cell(i + vec2(1.0, 1.0));
	return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}
#endif
void cull() {
	gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
	vWorld = vec3(0.0);
	vColour = vec3(0.0);
	vShape = vec3(0.0);
	vUp = 0.0;
}
/** The silver grass's height through the year: cut back in early spring, grown tall by late summer. */
float reedHeight(float s) {
	return 0.25 + 0.95 * smoothstep(0.3, 1.9, s) - 0.2 * smoothstep(3.0, 3.5, s) - 0.75 * smoothstep(3.6, 3.98, s);
}
void main() {
	float seed;
	vec2 at;
	float ground;
	float wooded = 0.0;
	// 1 in the field and on gravel, smaller in the cracks.
	float open = 1.0;
	float keep;
#ifdef PLACED
	vec3 stand = (modelMatrix * vec4(aPlace.xyz, 1.0)).xyz;
	at = stand.xz;
	ground = stand.y;
	seed = aPlace.w;
	open = aWhere;
	keep = (1.0 - smoothstep(30.0, 44.0, length(at - uEye))) * (1.0 - uCover) * (0.5 + 0.5 * uGrassDensity);
	if (fract(seed * 97.3) > keep) {
		cull();
		return;
	}
#else
	// The clump's place: kept on the ground, brought round to the walker's side of the field. All
	// of it relative to uBase, so the numbers stay small however far one walks.
	at = uEye + mod(aOffset - uEyeFold + ${(FIELD / 2).toFixed(1)}, ${FIELD.toFixed(1)}) - ${(FIELD / 2).toFixed(1)};
	vec2 jitter = vec2(fract(aSeed * 13.7), fract(aSeed * 7.31)) - 0.5;
	at += jitter * ${(SPACING * 0.9).toFixed(2)};
	seed = aSeed;
	// Thinner going out, and none at the field's edge, so it never ends in a line. The clumps the
	// season or the distance leaves out go before the ground is read for them.
	keep = (1.0 - smoothstep(${(FIELD * 0.28).toFixed(1)}, ${(FIELD * 0.48).toFixed(1)}, length(at - uEye))) * (1.0 - uCover);
	float pick = fract(aSeed * 97.3);
	if (pick > keep) {
		cull();
		return;
	}
	vec4 m = mapAt(at);
	if (pick > keep * m.w) {
		cull();
		return;
	}
	ground = m.x;
	wooded = m.z;
#endif
	vec2 place = at + uBase;
	float s = uSeason;
	// Which plant: silver grass in its patches of the open field; else by the season.
	float r = fract(seed * 53.1);
	float kind = 0.0;
#ifndef PLACED
	if (step(0.57, patches(place / 19.0)) * step(r, 0.7) * (1.0 - step(0.4, wooded)) > 0.5) kind = 3.0;
	else
#endif
	if (r < 0.18 * window(s, 0.05, 0.3, 1.05, 1.35)) kind = 1.0;
	else if (r < 0.26 * window(s, 1.15, 1.45, 3.05, 3.35)) kind = 2.0;
	// The grass's own thinning by the season leaves the other plants be.
	if (kind < 0.5 && fract(seed * 41.7) > uGrassDensity) {
		cull();
		return;
	}
	float part = aPart.x;
	float y = aBlade.x;
	float across = aBlade.y;
	float vary = 0.6 + 0.8 * fract(seed * 31.1);
	float turn = aBlade.w + seed * 6.283;
	vec2 facing = vec2(cos(turn), sin(turn));
	vec2 side = vec2(-facing.y, facing.x);
	float wind = sin(uClock * 1.7 + place.x * 0.35 + place.y * 0.21) * 0.6 + sin(uClock * 2.9 + place.x * 0.9) * 0.25;
	vec2 sway = vec2(0.7, 0.3) * wind * (0.25 + 0.4 * uRain);
	float size = mix(0.6, 1.0, open);
	float tall = 0.0;
	float width = 0.0;
	float spread = 0.0;
	float nod = 0.0;
	float edge = 0.0;
	vec3 colour = vec3(0.0);
	// The stalks and the heads face the eye, so they never go thin as a line.
	vec2 toEye = cameraPosition.xz - at;
	vec2 facingEye = normalize(vec2(toEye.y, -toEye.x) + 1e-4);
	if (part < 0.5) {
		// Leaves and blades, each its own way round the clump.
		if (kind > 2.5) {
			tall = reedHeight(s) * vary * aBlade.z;
			width = 0.018 * (1.0 - 0.85 * y);
			spread = 0.5;
			float dry = max(smoothstep(2.2, 2.9, s), 1.0 - smoothstep(0.3, 0.6, s));
			float dead = max(smoothstep(3.0, 3.4, s), 1.0 - smoothstep(0.3, 0.6, s));
			colour = mix(vec3(0.38, 0.47, 0.31), mix(vec3(0.63, 0.57, 0.43), vec3(0.56, 0.51, 0.43), dead), dry * (0.7 + 0.3 * y));
		} else if (kind > 0.5 && kind < 1.5) {
			tall = 0.09 * vary * aBlade.z;
			width = 0.028 * sin(3.1416 * (0.12 + 0.86 * y));
			spread = 1.1;
			colour = vec3(0.32, 0.44, 0.26);
		} else {
			tall = uGrassHeight * vary * aBlade.z * (1.0 - 0.45 * wooded);
			width = 0.022 * (1.0 - y * 0.8) * (0.8 + 0.6 * fract(seed * 5.3));
			spread = 0.12 + 0.18 * fract(seed * 3.1);
			colour = grassColour(y);
		}
	} else {
		// Stalks: a dandelion's, a foxtail's, silver grass's.
		float second = aPart.y;
		float has = second < 0.5 ? 1.0 : step(0.45, fract(seed * 9.1));
		side = facingEye;
		if (kind > 0.5 && kind < 1.5) {
			tall = (0.14 + 0.12 * fract(seed * 7.7 + second * 0.37)) * has;
			width = 0.004;
			spread = 0.15;
			colour = vec3(0.47, 0.53, 0.37);
		} else if (kind > 1.5 && kind < 2.5) {
			// Above the summer's grass, as foxtails stand.
			tall = (0.55 + 0.25 * fract(seed * 6.1 + second * 0.41)) * smoothstep(1.15, 1.6, s) * has;
			float spike = smoothstep(0.6, 0.7, y);
			width = mix(0.003, 0.024 * (1.0 - 0.55 * smoothstep(0.85, 1.0, y)), spike);
			spread = 0.2;
			nod = 0.45;
			edge = spike;
			vec3 gold = mix(mix(vec3(0.46, 0.53, 0.33), vec3(0.6, 0.63, 0.4), spike), vec3(0.7, 0.62, 0.42), smoothstep(1.9, 2.7, s));
			colour = mix(gold, vec3(0.56, 0.51, 0.43), smoothstep(2.9, 3.3, s));
		} else if (kind > 2.5) {
			float plume = window(s, 1.85, 2.1, 3.55, 3.75);
			tall = reedHeight(s) * 1.35 * vary * plume * has;
			float head = smoothstep(0.62, 0.72, y);
			width = mix(0.004, 0.05 * (1.0 - 0.6 * smoothstep(0.88, 1.0, y)), head);
			spread = 0.25;
			nod = 0.3;
			edge = head;
			vec3 tint = mix(vec3(0.68, 0.59, 0.56), vec3(0.8, 0.78, 0.73), smoothstep(2.15, 2.5, s));
			tint = mix(tint, vec3(0.66, 0.61, 0.53), smoothstep(2.95, 3.3, s));
			colour = mix(vec3(0.55, 0.55, 0.42), tint, head);
		}
		if (part > 1.5) {
			// A dandelion's head on top of its stalk: a yellow flower, then a white clock.
			float clock = smoothstep(0.7, 0.8, s + (fract(seed * 2.3) - 0.5) * 0.3);
			float radius = mix(0.022, 0.03, clock);
			tall *= size;
			// Where its stalk ends (as the strip below has it at its top).
			vec2 lean = facing * spread + sway;
			vec2 top = at + facing * 0.05 * fract(aBlade.w * 3.7 + seed) + lean * tall * 1.4;
			vec3 centre = vec3(top.x, ground + tall * (1.0 - 0.2 * length(lean)), top.y);
			vec3 world = centre + vec3(facingEye.x, 0.0, facingEye.y) * across * radius + vec3(0.0, (y * 2.0 - 1.0) * radius, 0.0);
			if (kind < 0.5 || kind > 1.5 || tall < 0.01) {
				cull();
				return;
			}
			vWorld = world;
			vColour = mix(vec3(0.82, 0.71, 0.33), vec3(0.86, 0.86, 0.82), clock);
			vShape = vec3(across, y * 2.0 - 1.0, 2.0 + clock);
			vUp = 1.0;
			gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
			return;
		}
	}
	tall *= size;
	if (tall < 0.015) {
		cull();
		return;
	}
	// A strip: narrowing as it goes, leaning out from the clump, bending with the wind, a heavy
	// head nodding over.
	vec2 lean = facing * spread + sway;
	vec2 root = facing * 0.05 * fract(aBlade.w * 3.7 + seed);
	vec2 xz = at + root + side * width * across + lean * y * y * tall * 1.4 + facing * nod * y * y * y * tall * 0.6;
	float rise = y * tall * (1.0 - 0.2 * y * length(lean)) - nod * pow(y, 4.0) * tall * 0.3;
	vec3 world = vec3(xz.x, ground + rise, xz.y);
	vWorld = world;
	vColour = colour * (0.85 + 0.3 * fract(seed * 17.9)) * (1.0 - 0.35 * wooded);
	vShape = vec3(across, y, edge);
	vUp = y;
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const grassFragment = /* glsl */ `
${common}
varying vec3 vWorld;
varying vec3 vColour;
varying vec3 vShape;
varying float vUp;
void main() {
	float cut = vShape.z;
	if (cut > 1.5) {
		// A head: the flower round, the clock's seeds ragged at its edge.
		float r = length(vShape.xy);
		float a = atan(vShape.y, vShape.x);
		float reach = cut > 2.5 ? 0.72 + 0.28 * hash(vec3(floor(a * 7.0), 1.0, 2.0)) : 1.0 - 0.12 * step(0.5, fract(a * 2.2));
		if (r > reach) discard;
	} else if (cut > 0.5 && abs(vShape.x) > 0.4 + 0.6 * hash(vec3(floor(vShape.y * 70.0), floor(vShape.x * 3.0), 5.0))) {
		// A spike's or a plume's edge: fuzzy.
		discard;
	}
	vec3 colour = vColour;
	// Darker low down in the grass's own shade; a head's centre darker than its rim.
	colour *= cut > 1.5 ? 0.8 + 0.2 * length(vShape.xy) : 0.6 + 0.4 * vUp;
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	float sun = uSunStrength * (0.55 + 0.45 * max(uSunDir.y, 0.0));
	// Lit from the sky above and the sun; the sun shining through blades and plumes seen against it.
	float through = pow(max(dot(-view, uSunDir), 0.0), 3.0) * 0.5 * vUp * (1.0 + 1.5 * step(0.5, cut));
	vec3 light = mix(uGroundAmbient, uSkyAmbient, 0.6 + 0.4 * vUp) + uSunColour * sun * (0.55 + through);
	colour *= light;
	colour *= 1.0 - 0.25 * uWet;
	gl_FragColor = vec4(fogged(colour, distance), 1.0);
}
`;

/** Along a stalk: fine where its head is, so the head's shape shows. */
const STALK = [0, 0.35, 0.6, 0.68, 0.76, 0.84, 0.92, 1];

/**
 * One clump: BLADES blades (each a strip of LEVELS pairs of points and a tip), STALKS stalks (a
 * strip each) and a head for each stalk (a square facing the eye). `aBlade`: how far up, which
 * edge, the blade's height, its turn round the clump; `aPart`: blade 0, stalk 1, head 2, and which
 * stalk.
 */
function clump() {
	const blade: number[] = [];
	const part: number[] = [];
	const index: number[] = [];
	const vertex = (
		y: number,
		edge: number,
		height: number,
		turn: number,
		kind: number,
		which: number,
	) => {
		blade.push(y, edge, height, turn);
		part.push(kind, which);
		return part.length / 2 - 1;
	};
	for (let b = 0; b < BLADES; b++) {
		const turn = (b / BLADES) * Math.PI * 2 + b * 0.7;
		const height = 0.75 + 0.25 * ((b * 0.618) % 1);
		let first = 0;
		for (let l = 0; l < LEVELS; l++) {
			const a = vertex(l / LEVELS, -1, height, turn, 0, 0);
			vertex(l / LEVELS, 1, height, turn, 0, 0);
			if (l === 0) first = a;
			else index.push(a - 2, a - 1, a, a - 1, a + 1, a);
		}
		const tip = vertex(1, 0, height, turn, 0, 0);
		index.push(first + (LEVELS - 1) * 2, first + (LEVELS - 1) * 2 + 1, tip);
	}
	for (let k = 0; k < STALKS; k++) {
		const turn = k * 2.4 + 0.5;
		STALK.forEach((y, l) => {
			const a = vertex(y, -1, 1, turn, 1, k);
			vertex(y, 1, 1, turn, 1, k);
			if (l > 0) index.push(a - 2, a - 1, a, a - 1, a + 1, a);
		});
		const a = vertex(0, -1, 1, turn, 2, k);
		vertex(0, 1, 1, turn, 2, k);
		vertex(1, 1, 1, turn, 2, k);
		vertex(1, -1, 1, turn, 2, k);
		index.push(a, a + 1, a + 2, a, a + 2, a + 3);
	}
	return {
		blade: new Float32Array(blade),
		part: new Float32Array(part),
		index: new Uint32Array(index),
	};
}

export function createGrass(
	scene: Scene,
	shared: Record<string, { value: unknown }>,
) {
	const side = Math.round(FIELD / SPACING);
	// The clumps' grid spans the field exactly, so it comes round seamlessly.
	const spacing = FIELD / side;
	const count = side * side;
	const offsets = new Float32Array(count * 2);
	const seeds = new Float32Array(count);
	for (let j = 0; j < side; j++)
		for (let i = 0; i < side; i++) {
			const k = j * side + i;
			offsets.set([i * spacing, j * spacing], k * 2);
			// A seed of its own for each place: the clump looks the same each time it comes round.
			seeds[k] =
				(((Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1) + 1) % 1;
		}
	const shape = clump();
	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute(
		"position",
		new BufferAttribute(new Float32Array((shape.blade.length / 4) * 3), 3),
	);
	geometry.setAttribute("aBlade", new BufferAttribute(shape.blade, 4));
	geometry.setAttribute("aPart", new BufferAttribute(shape.part, 2));
	geometry.setIndex(new BufferAttribute(shape.index, 1));
	geometry.setAttribute("aOffset", new InstancedBufferAttribute(offsets, 2));
	geometry.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 1));
	geometry.instanceCount = count;

	const table = new Float32Array(CELLS * CELLS * 4);
	const map = new DataTexture(table, CELLS, CELLS, RGBAFormat, FloatType);
	map.magFilter = NearestFilter;
	map.minFilter = NearestFilter;
	map.needsUpdate = true;
	// What the field and the cracks' weeds share: the season and where the eye is.
	const growing = {
		...shared,
		uEye: { value: new Vector2() },
		uGrassHeight: { value: 0.3 },
		uGrassDensity: { value: 1 },
		uSeason: { value: 1 },
	};
	const uniforms = {
		...growing,
		uEyeFold: { value: new Vector2() },
		uMapOrigin: { value: new Vector2(-1e6, -1e6) },
		uMap: { value: map },
	};
	const material = new ShaderMaterial({
		uniforms,
		vertexShader: grassVertex,
		fragmentShader: grassFragment,
	});
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	scene.add(mesh);
	const weedMaterial = new ShaderMaterial({
		uniforms: growing,
		vertexShader: grassVertex,
		fragmentShader: grassFragment,
		defines: { PLACED: "1" },
	});

	let filled: [number, number] | undefined;
	/** The table's corner in true metres. */
	let origin: [number, number] = [-1e6, -1e6];
	let missing = 0;
	/** Frames since the table was filled while some of its tiles were still missing. */
	let waited = 0;
	// Grass grows clear of what is paved: beyond the pavement on the road's right, beyond the
	// ditch's gravel lip on its left (the weeds in the cracks and on the lip are weedsOf's).
	const clearRight = edgeOf(1) + 0.3;
	const clearLeft = edgeOf(-1) + 0.45;

	/** Fills the table round (x, z) from the near tiles; returns how many cells had no tile yet. */
	function fill(
		x: number,
		z: number,
		tileAt: (i: number, j: number) => Tile | undefined,
		size: number,
	) {
		const ox = Math.round(x / 4) * 4 - (CELLS * CELL) / 2;
		const oz = Math.round(z / 4) * 4 - (CELLS * CELL) / 2;
		let lacking = 0;
		for (let b = 0; b < CELLS; b++)
			for (let a = 0; a < CELLS; a++) {
				const wx = ox + (a + 0.5) * CELL;
				const wz = oz + (b + 0.5) * CELL;
				const i = Math.floor(wx / size);
				const j = Math.floor(wz / size);
				const tile = tileAt(i, j);
				const k = (b * CELLS + a) * 4;
				if (!tile) {
					table.fill(0, k, k + 4);
					lacking++;
					continue;
				}
				const cells = Math.round(Math.sqrt(tile.position.length / 3)) - 1;
				const step = size / cells;
				const fa = (wx - i * size) / step;
				const fb = (wz - j * size) / step;
				const ca = Math.min(cells - 1, Math.floor(fa));
				const cb = Math.min(cells - 1, Math.floor(fb));
				const ta = fa - ca;
				const tb = fb - cb;
				const v = cb * (cells + 1) + ca;
				const w00 = (1 - ta) * (1 - tb);
				const w10 = ta * (1 - tb);
				const w01 = (1 - ta) * tb;
				const w11 = ta * tb;
				const v10 = v + 1;
				const v01 = v + cells + 1;
				const v11 = v + cells + 2;
				const { position, normal, info } = tile;
				const h =
					position[v * 3 + 1]! * w00 +
					position[v10 * 3 + 1]! * w10 +
					position[v01 * 3 + 1]! * w01 +
					position[v11 * 3 + 1]! * w11;
				const up =
					normal[v * 3 + 1]! * w00 +
					normal[v10 * 3 + 1]! * w10 +
					normal[v01 * 3 + 1]! * w01 +
					normal[v11 * 3 + 1]! * w11;
				const mean = (o: number) =>
					info[v * 4 + o]! * w00 +
					info[v10 * 4 + o]! * w10 +
					info[v01 * 4 + o]! * w01 +
					info[v11 * 4 + o]! * w11;
				const road = mean(0);
				const woods = mean(1);
				const cut = mean(2);
				const sea = mean(3);
				const right =
					tile.side[v]! * w00 +
						tile.side[v10]! * w10 +
						tile.side[v01]! * w01 +
						tile.side[v11]! * w11 >=
					0;
				const clear = right ? clearRight : clearLeft;
				// None on the road, on steep rock or the cuttings' faces (mown or sprayed), on the beach or in the water.
				const grows =
					road > clear &&
					up > 0.8 &&
					!(Math.abs(cut) > 0.6 && up < 0.9 && road < 26) &&
					h > 1.6 &&
					sea < 0.5
						? 1
						: 0;
				table[k] = h;
				table[k + 1] = road;
				table[k + 2] = Math.min(1, woods);
				table[k + 3] = grows;
			}
		origin = [ox, oz];
		map.needsUpdate = true;
		return lacking;
	}

	return {
		/**
		 * Brings the field to the eye at (x, z) (true metres), in the season's growth; reads the ground
		 * again when the walker has gone a few metres, or when tiles that were missing may have come.
		 */
		update(
			x: number,
			z: number,
			baseX: number,
			baseZ: number,
			season: number,
			tileAt: (i: number, j: number) => Tile | undefined,
			size: number,
		) {
			const fold = (v: number) => ((v % FIELD) + FIELD) % FIELD;
			growing.uEye.value.set(x - baseX, z - baseZ);
			uniforms.uEyeFold.value.set(fold(x), fold(z));
			const grown = grassOf(season);
			growing.uGrassHeight.value = grown.height;
			growing.uGrassDensity.value = grown.density;
			growing.uSeason.value = ((season % 4) + 4) % 4;
			shared.uGrassDry!.value = grown.dry;
			shared.uGrassYoung!.value = grown.young;
			// While tiles are still coming, look again every half second or so, not every frame.
			if (missing > 0) waited++;
			if (
				!filled ||
				Math.hypot(x - filled[0], z - filled[1]) > 6 ||
				(missing > 0 && waited >= 15)
			) {
				missing = fill(x, z, tileAt, size);
				filled = [x, z];
				waited = 0;
			}
			uniforms.uMapOrigin.value.set(origin[0] - baseX, origin[1] - baseZ);
		},
		/** Forgets the ground read: the walk goes on elsewhere. */
		reset() {
			filled = undefined;
			missing = 0;
			waited = 0;
		},
		/**
		 * The weeds of a road stretch, at `place` (x, y, z from the stretch's corner, and a seed,
		 * each) growing as `where` says (Grows); none if it has none. Its geometry is its own.
		 */
		weeds(place: Float32Array, where: Float32Array) {
			if (!where.length) return undefined;
			const weeds = new InstancedBufferGeometry();
			weeds.setAttribute("position", geometry.getAttribute("position").clone());
			weeds.setAttribute("aBlade", geometry.getAttribute("aBlade").clone());
			weeds.setAttribute("aPart", geometry.getAttribute("aPart").clone());
			weeds.setIndex(geometry.getIndex()!.clone());
			weeds.setAttribute("aPlace", new InstancedBufferAttribute(place, 4));
			weeds.setAttribute("aWhere", new InstancedBufferAttribute(where, 1));
			weeds.instanceCount = where.length;
			const mesh = new Mesh(weeds, weedMaterial);
			mesh.frustumCulled = false;
			return mesh;
		},
		dispose() {
			scene.remove(mesh);
			geometry.dispose();
			material.dispose();
			weedMaterial.dispose();
			map.dispose();
		},
	};
}
export type Grass = ReturnType<typeof createGrass>;
