/**
 * The ring's floor, drawn as it is: rising before one and behind. Everything is put up along a
 * straight way and lit as it stands there; only at the very end are its corners moved onto the inner
 * side of a cylinder, whose lowest line runs right below the eye.
 */

import { netGlsl, tankGlsl } from "./aqua-glsl";
import { SORT_STEP, TANK, dims, districts } from "./kinds";
import { sunlightGlsl } from "./sunlight-glsl";

/** `text` with the one `part` in it replaced; what the city's shaders say may change under us. */
export function swapped(text: string, part: string, by: string) {
	const at = text.indexOf(part);
	if (at < 0 || text.indexOf(part, at + 1) >= 0)
		throw new Error(`Not once in the shader: ${part}`);
	return text.slice(0, at) + by + text.slice(at + part.length);
}

export const bendGlsl = /* glsl */ `
/** The eye's x in the scene, the floor's height, the ring's radius. */
uniform vec3 uRing;
/** Where a place on the straight way lies in the ring. */
vec3 ringBent(vec3 p) {
	float a = (p.x - uRing.x) / uRing.z;
	float r = uRing.z - (p.y - uRing.y);
	return vec3(uRing.x + r * sin(a), uRing.y + uRing.z - r * cos(a), p.z);
}
`;
/** The grass's vertex shader (../grass), and that of the fish (../shoal), likewise. */
export const grassBent = (vertex: string) =>
	swapped(
		swapped(vertex, "void main() {", `${bendGlsl}void main() {`),
		"projectionMatrix * viewMatrix * vec4(world, 1.0);",
		"projectionMatrix * viewMatrix * vec4(ringBent(world), 1.0);",
	);
export const fishBent = (vertex: string) =>
	swapped(
		swapped(vertex, "void main() {", `${bendGlsl}void main() {`),
		"projectionMatrix * vec4(mat3(viewMatrix) * vFromEye, 1.0);",
		"projectionMatrix * viewMatrix * vec4(ringBent(cameraPosition + vFromEye), 1.0);",
	);
const straight = "projectionMatrix * viewMatrix * vec4(vWorld, 1.0)";
/** One of the city's vertex shaders, its corners moved into the ring. */
export const bentVertex = (vertex: string) =>
	swapped(
		swapped(vertex, "void main() {", `${bendGlsl}void main() {`),
		straight,
		"projectionMatrix * viewMatrix * vec4(ringBent(vWorld), 1.0)",
	);
/** One of the trees' vertex shaders (../trees), likewise. */
export const treeVertex = (vertex: string) =>
	swapped(
		swapped(vertex, "void main() {", `${bendGlsl}void main() {`),
		"projectionMatrix * viewMatrix * world;",
		"projectionMatrix * viewMatrix * vec4(ringBent(world.xyz), 1.0);",
	);

/** The props' shader without the threads in its cloth: in the ring that is what leaves are made of (scripts/ringtown/crops.py). */
export const unwoven = (props: string) =>
	swapped(
		props,
		"own *= 1.0 + 0.12 * sin(thread.x) * sin(thread.y) * close;",
		"",
	);
/** And with what stands in a tank of fish under that tank's lamps, seen through its water (./aqua-glsl.ts). */
export const drowned = (props: string) =>
	swapped(
		swapped(
			props,
			"void main() {",
			`${netGlsl}${tankGlsl}
vec3 inTank(vec3 own, vec3 n, vec3 view, float s, float u, float h, float open) {
	float over = 0.5 + 0.5 * n.y;
	vec3 lamps = tankLight(h) * (0.35 + 0.95 * over * over + 0.7 * netOf(vec2(s, u) * 1.6 + h, 1.0) * over) * mix(0.35, 1.0, open);
	return through(own * lamps, -view, abs(u) - ${TANK.glass.toFixed(1)}, h);
}
void main() {`,
		),
		"gl_FragColor = vec4(hazed(colour, dist), 1.0);",
		`if (abs(u) > ${(TANK.glass + 0.06).toFixed(2)} && h < ${TANK.high.toFixed(1)} && districtOf(sectionAt(s).w) == ${districts.indexOf("aquaria")})
		gl_FragColor = vec4(hazed(inTank(own, face, view, s, u, h, open), dist * 0.5), 1.0);
	else gl_FragColor = vec4(hazed(colour, dist), 1.0);`,
	);

const cityRoom =
	"vec3 tint = abs(sectionAt(s).w) < 8.5 ? vec3(0.5, 0.41, 0.33) : vec3(0.84, 0.77, 0.66);";
/**
 * The city's boards. One no wider than it is high shows its pictogram alone: the slashes at its end
 * would lie across it. One of two colours changes them between two of its marks, never through one,
 * or half of that would be as dark as what it stands on.
 */
export const boarded = (fragment: string) =>
	swapped(
		swapped(fragment, "bool striped = ", "bool striped = w > h * 1.5 && "),
		"make > 0.76 && q.y < h * 0.36)",
		"make > 0.76 && q.y < top - pitch * max(n - 1.0, 1.0))",
	);
/** The city's shops, whose panes mirror the ring's air in place of a sky. */
export const glazed = (fragment: string) =>
	swapped(
		fragment,
		"street = mix(street, skyAt(r), ",
		"street = mix(street, airThere(), ",
	);
/** Which of `districts` a street is by what the city's light knows it by, and how much of the lamps' light there is in each. */
const shares = /* glsl */ `
int districtOf(float sort) {
	return clamp(int((abs(sort) - 8.0) / ${SORT_STEP.toFixed(2)} + 0.5), 0, ${districts.length - 1});
}
const float SHARE[${districts.length}] = float[](${districts.map((d) => (dims[d] ?? 1).toFixed(2)).join(", ")});
`;
/** What the city's shaders say of its own halls and its own sun, and what is so in the ring. */
const own = [
	[cityRoom, "vec3 tint = uRoom * SHARE[districtOf(sectionAt(s).w)];"],
	["uHaze * 0.22 + vec3(0.15, 0.125, 0.115)", "uHaze * 0.22 + uRoom * 0.13"],
	[
		"vec3 lightAt(float s, float u, float h, vec3 face) {",
		`${sunlightGlsl}vec3 lightAt(float s, float u, float h, vec3 face) {`,
	],
	[
		`if (facing > 0.0 && uSunlight.r > 0.0)
		light += uSunlight * facing * (n.z > 0.5 ? 0.5 : 1.0) * overRoofs(s, at, h, way) * (1.0 - hidden) * (1.0 - indoors);`,
		"light += sunThrough(s, u, h, face);",
	],
] as const;
/** One of the city's fragment shaders, under the ring's own ceiling lamps (`uRoom`) in place of its halls', in air that is as bright as they are, and with the sun coming in by the ceilings' glass. */
export const roomLit = (fragment: string) =>
	`uniform vec3 uRoom;\n${shares}${own.reduce((text, [part, by]) => swapped(text, part, by), fragment)}`;
/** What ties a thing to the ground (../megacity/feet-glsl.ts): in there light comes from all over, and the dark goes a little beyond its foot, by the metre. */
export const footed = {
	vertex: (vertex: string) =>
		swapped(
			swapped(
				vertex,
				"varying vec2 vRoad;",
				"varying vec2 vRoad;\nvarying vec2 vWide;",
			),
			"vec2 p = position.xy * (aSize.xy + 0.5);",
			"vWide = aSize.xy + 1.6;\n\t\tvec2 p = position.xy * vWide;",
		),
	fragment: (fragment: string) =>
		swapped(
			swapped(
				fragment,
				"varying vec2 vRoad;",
				"varying vec2 vRoad;\nvarying vec2 vWide;",
			),
			"float there = smoothstep(0.0, 0.32, edge.x) * smoothstep(0.0, 0.32, edge.y);",
			"float there = pow(max(1.0 - length(max(0.8 - edge * vWide, 0.0)) / 0.75, 0.0), 2.4);",
		),
};
