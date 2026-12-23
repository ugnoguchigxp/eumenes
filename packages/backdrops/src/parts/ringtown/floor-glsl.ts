import { floorFragmentOf, floorVertex } from "../megacity/floor-glsl";
import { bentVertex, roomLit, swapped } from "./bend";
import {
	accents,
	ceilings,
	districts,
	SORT_STEP,
	type District,
} from "./kinds";

/** What each district is laid with: its sheets' width and depth, its lightness, how far from the middle its lines run, and how smooth it is. */
const laid: Readonly<
	Record<District, readonly [number, number, number, number, number]>
> = {
	lift: [1.6, 1.6, 0.62, 6, 0.62],
	view: [2.4, 1.2, 0.42, 3.4, 0.72],
	homes: [0.9, 0.45, 0.56, 3.2, 0.25],
	shops: [1.2, 1.2, 0.56, 2.9, 0.55],
	clinic: [4, 8.8, 0.7, 1.5, 0.5],
	works: [2.4, 2.4, 0.25, 3.1, 0.35],
	engine: [1.2, 1.2, 0.2, 3.1, 0.3],
	farm: [2.4, 1.2, 0.36, 2.2, 0.4],
	water: [1.2, 0.6, 0.32, 2.4, 0.5],
};
const list = (of: (district: District) => string) =>
	districts.map(of).join(", ");

/** The ring's floors, as ../megacity/floor-glsl.ts wants a paving. */
const paving = /* glsl */ `
const vec2 SHEET[${districts.length}] = vec2[](${list((d) => `vec2(${laid[d][0].toFixed(2)}, ${laid[d][1].toFixed(2)})`)});
const vec3 LAID[${districts.length}] = vec3[](${list((d) => `vec3(${laid[d][2].toFixed(2)}, ${laid[d][3].toFixed(2)}, ${laid[d][4].toFixed(2)})`)});
const vec3 ACCENT[${districts.length}] = vec3[](${list((d) => `vec3(${accents[d].map((c) => c.toFixed(2)).join(", ")})`)});
float line_(float off, float half_, float fw) {
	return 1.0 - smoothstep(half_, half_ + 0.008 + fw, abs(off));
}
Ground pavingAt(vec2 p, vec2 fw, float fine, float inward, float shut, float wall, float sort, bool road, float wet) {
	int k = clamp(int((sort - 8.0) / ${SORT_STEP.toFixed(2)} + 0.5), 0, ${districts.length - 1});
	vec4 dirt = texture2D(uGrime, p / 3.3);
	vec4 broad = texture2D(uGrime, p / 17.0 + 0.31);
	vec3 how = LAID[k];
	vec2 size = SHEET[k];
	vec2 q = p / size;
	// (Small ones lie half a one on, row by row.)
	if (size.x < 1.0) q.x += 0.5 * mod(floor(q.y), 2.0);
	vec2 id = floor(q);
	vec2 at = fract(q) * size;
	vec2 to = min(at, size - at);
	float whole = 1.0 - smoothstep(0.25, 0.8, max(fw.x / size.x, fw.y / size.y));
	vec2 cut = 1.0 - smoothstep(vec2(0.003), vec2(0.009) + fw, to);
	float seam = max(cut.x, cut.y) * whole;
	float tone = hash(vec3(id, 3.0));
	vec3 colour = how.x * vec3(0.98, 1.0, 1.02) * (0.96 + 0.08 * tone * whole);
	float off = abs(p.y);
	vec3 own = ACCENT[k];
	float rough = 0.05 + 0.05 * dirt.g;
	float film = how.z;
	if (k == ${districts.indexOf("shops")}) {
		// Chips of stone in it, and wide bands across.
		float chip = noise2(p * 61.0) * 0.6 + noise2(p * 97.0 + 5.0) * 0.4;
		colour *= 1.0 + (0.2 * smoothstep(0.62, 0.7, chip) - 0.16 * smoothstep(0.36, 0.28, chip)) * (1.0 - smoothstep(0.004, 0.018, max(fw.x, fw.y)));
		float run = fract((p.x + off * 0.7) / 9.6);
		colour = mix(colour, own * 0.5, 0.55 * step(run, 0.2) * step(off, how.y));
	} else if (k == ${districts.indexOf("works")} || k == ${districts.indexOf("engine")}) {
		// Sheets of metal with a grip pressed into them.
		vec2 g = p * 7.0;
		vec2 c = floor(g);
		vec2 e = fract(g) - 0.5;
		e = mod(c.x + c.y, 2.0) < 0.5 ? vec2(e.x + e.y, e.x - e.y) * 0.707 : vec2(e.x - e.y, e.x + e.y) * 0.707;
		float grip = smoothstep(1.0, 0.7, length(e / vec2(0.36, 0.12)));
		colour *= 1.0 + 0.35 * grip * (1.0 - smoothstep(0.01, 0.05, max(fw.x, fw.y)));
		// Beyond the line one does not go.
		float hatch = smoothstep(0.42, 0.5, abs(fract((p.x + p.y) / 0.8) - 0.5) * 2.0);
		float edge = smoothstep(0.02 + fw.y, 0.0, abs(off - how.y - 0.32) - 0.17);
		colour = mix(colour, mix(vec3(0.1), own, mix(0.5, hatch, fine)) * 0.72, edge * smoothstep(0.2, 0.45, dirt.a + 0.12));
	} else if (k == ${districts.indexOf("homes")}) colour *= 0.94 + 0.12 * tone * whole + 0.08 * step(mod(p.x, 12.0), 0.9);
	else if (k == ${districts.indexOf("lift")}) {
		// Rings round the middle of the place, below the shaft.
		vec2 c = vec2(mod(p.x, 96.0) - 48.0, p.y);
		float r = length(c);
		colour *= mix(1.0, 0.6, line_(r - 8.4, 0.5, fw.x));
		colour = mix(colour, own, 0.7 * max(line_(r - 7.8, 0.06, fw.x), line_(r - 9.0, 0.06, fw.x)));
	}
	// The way's own two lines, broader and fainter to its right: one knows by them which way the ring turns.
	float lines = max(line_(p.y - how.y, 0.05, fw.y), line_(p.y + how.y, 0.025, fw.y));
	if (k != ${districts.indexOf("lift")}) colour = mix(colour, own * 0.85, lines * 0.85);
	// Arrows with the turn, every 24 m.
	vec2 a = vec2(mod(p.x, 24.0) - 12.0, p.y);
	float head = step(abs(abs(a.y) * 1.3 + a.x), 0.13) * step(abs(a.y), 0.42);
	colour = mix(colour, own * 0.85, head * 0.55 * fine);
	colour *= (0.9 + 0.16 * dirt.r + 0.08 * (dirt.g - 0.5) * fine) * (0.92 + 0.16 * broad.r);
	colour *= 1.0 - 0.4 * seam;
	// Where it meets the wall it is darker.
	colour *= 0.72 + 0.28 * smoothstep(0.0, 0.9, wall);
	vec3 n = normalize(vec3((dirt.g - 0.5) * 0.018 * fine + (tone - 0.5) * 0.006, 1.0, (dirt.r - 0.5) * 0.018 * fine));
	return Ground(colour * 0.74, n, film * (0.9 + 0.2 * dirt.r) * (1.0 - 0.5 * seam), rough);
}
`;
export const ringFloorVertex = bentVertex(floorVertex);
/** The two rows of lamps on each ceiling (`ceiling`, ./frame.ts), for the floor to mirror: metres from the middle between them, and that from the road's towards the open side. */
const rows: Readonly<Partial<Record<District, readonly [number, number]>>> = {
	homes: [6.95, 0],
	view: [5.05, 0],
	shops: [1.35, 0],
	water: [0.45, 11],
};
const lamps = /* glsl */ `
uniform vec3 uHouse;
const vec3 LAMPS[${districts.length}] = vec3[](${list((d) => {
	const [off, middle] = rows[d] ?? [0.45, 0];
	return `vec3(${ceilings[d].toFixed(2)}, ${off.toFixed(2)}, ${middle.toFixed(2)})`;
})});
`;
/** The city's floor mirrors the lamps of the city's own halls: these take their place. */
const mirrorsOwn = (fragment: string) =>
	[
		[
			"t = (station ? 9.8 : 11.2) / max(ray.y, 0.02);",
			`vec3 over = LAMPS[clamp(int((abs(section.w) - 8.0) / ${SORT_STEP.toFixed(2)} + 0.5), 0, ${districts.length - 1})];
	t = over.x / max(ray.y, 0.02);`,
		],
		[
			"float off = station ? min(abs(at + 3.7), abs(at - 2.6)) : abs(abs(at) - 2.6);",
			"float off = abs(abs(at - over.z) - over.y);",
		],
		[
			"return light + vec3(1.5, 1.28, 0.98) * exp(",
			"return light + uHouse * exp(",
		],
	].reduce((text, [part, by]) => swapped(text, part!, by!), fragment);
export const ringFloorFragment = `${lamps}${mirrorsOwn(roomLit(floorFragmentOf(paving, 5.2)))}`;
