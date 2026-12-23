/**
 * The ring's floor, drawn as it is: rising before one and behind. Everything is put up along a
 * straight way and lit as it stands there; only at the very end are its corners moved onto the inner
 * side of a cylinder, whose lowest line runs right below the eye.
 */

import { SORT_STEP, dims, districts } from "./kinds";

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

const cityRoom =
	"vec3 tint = abs(sectionAt(s).w) < 8.5 ? vec3(0.5, 0.41, 0.33) : vec3(0.84, 0.77, 0.66);";
/** The city's boards. One no wider than it is high shows its pictogram alone: the slashes at its end would lie across it. */
export const boarded = (fragment: string) =>
	swapped(fragment, "bool striped = ", "bool striped = w > h * 1.5 && ");
/** The city's shops, whose panes mirror the ring's air in place of a sky. */
export const glazed = (fragment: string) =>
	swapped(
		fragment,
		"street = mix(street, skyAt(r), ",
		"street = mix(street, airThere(), ",
	);
const cityAir = "uHaze * 0.22 + vec3(0.15, 0.125, 0.115)";
/** Which of `districts` a street is by what the city's light knows it by, and how much of the lamps' light there is in each. */
const shares = /* glsl */ `
int districtOf(float sort) {
	return clamp(int((abs(sort) - 8.0) / ${SORT_STEP.toFixed(2)} + 0.5), 0, ${districts.length - 1});
}
const float SHARE[${districts.length}] = float[](${districts.map((d) => (dims[d] ?? 1).toFixed(2)).join(", ")});
`;
/** One of the city's fragment shaders, under the ring's own ceiling lamps (`uRoom`) in place of its halls', and in air that is as bright as they are. */
export const roomLit = (fragment: string) =>
	`uniform vec3 uRoom;\n${shares}${swapped(
		swapped(
			fragment,
			cityRoom,
			"vec3 tint = uRoom * SHARE[districtOf(sectionAt(s).w)];",
		),
		cityAir,
		"uHaze * 0.22 + uRoom * 0.13",
	)}`;
