/** What one walks on: plates, worn and shining, and the passages' ribbed ones. A hall's own floor is a slab (./wall-glsl.ts). */
import { streetLight } from "../megacity/light-glsl";
import { CORRIDOR, DECK_HALF, POSTS } from "./kinds";
import { hangarLit, isAt } from "./light-glsl";

const f = (n: number) => n.toFixed(3);
/** Metres that the plates are long and wide on the gantry, in the corridor, and in the command room and its tunnel. */
const PLATES = {
	gantry: [3, DECK_HALF - 0.55],
	guns: [1.5, 1.3],
	room: [2.4, 1.86],
} as const;
const plate = ([long, wide]: readonly [number, number]) =>
	`vec2(${f(long)}, ${f(wide)})`;

/** The town lays its ground a little beyond the walls: the gantry's ends at its edge. */
export const hangarFloorVertex = /* glsl */ `
attribute vec2 aPath;
varying vec3 vWorld;
varying vec2 vPath;
void main() {
	vPath = aPath;
	vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;
export const hangarFloorFragment = hangarLit(/* glsl */ `
${streetLight}
varying vec2 vPath;
void main() {
	indoors = 1.0;
	float s = vPath.x;
	float u = vPath.y;
	int where = districtAt(s);
	bool gantry = ${isAt("gantry")};
	bool guns = ${isAt("guns")};
	bool room = ${isAt("command")} || ${isAt("descent")};
	if (${isAt("floor")} || ${isAt("scrap")} || (gantry && abs(u) > ${f(DECK_HALF)}) || (room && abs(u) > ${f(POSTS.aside + 0.2)}) || (guns && u * sectionAt(s).w > 0.0 && abs(u) > ${f(CORRIDOR.sill + 0.15)})) discard;
	vec3 view = vWorld - cameraPosition;
	float dist = length(view);
	view /= dist;
	vec2 fw = max(fwidth(vPath), vec2(1e-4));
	float px = max(fw.x, fw.y);
	float fine = 1.0 - smoothstep(0.02, 0.12, px);
	vec4 dirt = texture2D(uGrime, vPath / 2.9);
	vec4 broad = texture2D(uGrime, vPath / 11.0 + 0.31);
	vec4 small = texture2D(uGrime, vPath.yx / 0.63);
	vec2 cell = gantry ? ${plate(PLATES.gantry)} : guns ? ${plate(PLATES.guns)} : room ? ${plate(PLATES.room)} : vec2(1.2, 1.0);
	// (Where three lie side by side the middle one lies on the middle.)
	vec2 q = vec2(s, u) / cell + vec2(0.0, guns || room ? 0.5 : 0.0);
	vec2 id = floor(q);
	vec2 at = fract(q) * cell;
	vec2 to = min(at, cell - at);
	float whole = 1.0 - smoothstep(0.25, 0.8, max(fw.x / cell.x, fw.y / cell.y));
	vec2 cut = 1.0 - smoothstep(vec2(0.005), vec2(0.011) + fw, to);
	float seam = max(cut.x, cut.y) * min(1.0, 0.03 / max(px, 0.03) + 0.2) * whole;
	vec3 colour = vec3(0.3, 0.297, 0.292) * (gantry ? 1.0 : guns || room ? 0.86 : 1.0) * (0.95 + 0.1 * hash(vec3(id, 3.0)) * whole);
	// Bolts along the plates' ends, two and two.
	vec2 bolt = vec2(to.x - 0.075, abs(to.y - 0.3) - 0.035);
	float head = length(bolt);
	colour *= 1.0 + (0.3 * smoothstep(0.02, 0.012, length(bolt - vec2(0.004))) - 0.55 * smoothstep(0.024, 0.016, head) * step(0.012, head)) * fine;
	if (${isAt("passage")}) {
		// Sheets with a grip pressed into them.
		vec2 g = vPath * 9.0;
		vec2 c = floor(g);
		vec2 e = fract(g) - 0.5;
		e = mod(c.x + c.y, 2.0) < 0.5 ? vec2(e.x + e.y, e.x - e.y) * 0.707 : vec2(e.x - e.y, e.x + e.y) * 0.707;
		colour *= 0.86 + 0.4 * smoothstep(1.0, 0.7, length(e / vec2(0.38, 0.12))) * (1.0 - smoothstep(0.01, 0.05, px));
		colour *= mix(0.55, 1.0, smoothstep(0.0, 0.5, 1.9 - abs(u)));
	}
	// Trodden bright along the middle, dark where nobody goes; stains, and drops of oil.
	float trodden = smoothstep(1.9, 0.5, abs(u) + 0.9 * (broad.r - 0.5));
	colour *= mix(0.74, 1.04, trodden) * (0.76 + 0.36 * dirt.r + 0.14 * (small.g - 0.5) * fine);
	colour = mix(colour, vec3(0.24, 0.19, 0.15), smoothstep(0.62, 0.8, broad.b) * 0.3 * (1.0 - trodden));
	colour *= 1.0 - 0.3 * smoothstep(0.55, 0.8, texture2D(uGrime, vPath / 5.7 + 0.7).r);
	colour *= 1.0 - 0.6 * seam;
	float uneven = guns || room ? 0.018 : 0.05;
	vec3 n = normalize(vec3((dirt.g - 0.5) * uneven * fine + (hash(vec3(id, 5.0)) - 0.5) * 0.008, 1.0, (dirt.r - 0.5) * uneven * fine));
	float rough = guns || room ? mix(0.25, 0.17, trodden) + 0.12 * dirt.r : mix(0.3, 0.16, trodden) + 0.2 * dirt.r;
	vec3 light = lightAt(s, u, 0.0, vec3(0.0, 1.0, 0.0));
	vec3 lit = colour * light * 0.9;
	vec2 way = wayAt(s);
	vec3 ray = reflect(view, normalize(vec3(way.x * n.x - way.y * n.z, n.y, way.y * n.x + way.x * n.z)));
	ray.y = max(ray.y, 0.01);
	float share = (guns || room ? 0.24 : 0.13) + 0.6 * pow(1.0 - max(-view.y, 0.0), 4.0);
	lit += hallIn(ray, way, s, u, 0.0, rough) * share * (1.0 - 0.7 * seam) * (0.8 + 0.4 * smoothstep(0.3, 0.7, small.r) * fine + 0.2 * (1.0 - fine));
	gl_FragColor = vec4(hazed(lit, dist), 1.0);
}
`);
