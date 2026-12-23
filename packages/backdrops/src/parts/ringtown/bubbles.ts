/** Air going up through the fishes' tanks: every bubble by itself, turned to the eye. */
import {
	BufferAttribute,
	BufferGeometry,
	ShaderMaterial,
	type IUniform,
} from "three";
import { randomOf } from "../megacity/writer";
import { tankGlsl } from "./aqua-glsl";
import { bendGlsl } from "./bend";
import { TANK } from "./kinds";

/** So many are on their way up from one stone at a time. */
const MANY = 130;

/** All of one stone's: a card to each, its corners' z the bubble's number, and what is by chance of it in place of a normal. */
export function bubbleCards() {
	const random = randomOf(17, MANY);
	const [corners, chances, index] = [[], [], []] as number[][] as [
		number[],
		number[],
		number[],
	];
	for (let k = 0; k < MANY; k++) {
		// (Each in its own share of the way up, or there would be gaps in the column.)
		const chance = [random(), (k + random()) / MANY, random()];
		for (const [x, y] of [
			[-1, -1],
			[1, -1],
			[1, 1],
			[-1, 1],
		] as const) {
			corners.push(x, y, k);
			chances.push(...chance);
		}
		index.push(...[0, 1, 2, 0, 2, 3].map((i) => k * 4 + i));
	}
	const cards = new BufferGeometry();
	cards.setAttribute(
		"position",
		new BufferAttribute(Float32Array.from(corners), 3),
	);
	cards.setAttribute(
		"normal",
		new BufferAttribute(Float32Array.from(chances), 3),
	);
	cards.setIndex(index);
	return cards;
}

const vertexShader = /* glsl */ `
attribute vec4 aPlace;
attribute vec4 aSize;
attribute vec4 aTint;
uniform float uClock;
varying vec3 vWorld;
varying vec2 vCorner;
/** How much of it there is: a far one is drawn no smaller than a picture element, but fainter. */
varying float vThere;
${bendGlsl}
void main() {
	vec3 chance = normal;
	// They go up at half a metre a second or more, the larger the faster, and grow as the water over them gets less.
	float large = chance.z * chance.z;
	float up = fract(chance.y + aTint.w * 0.37 + uClock * (0.5 + 0.12 * floor(chance.x * 3.0)) / aSize.y);
	float r = mix(0.013, 0.046, large) * (0.7 + 0.6 * up);
	// The column widens, and each goes from side to side in it.
	float turn = position.z * 2.39996 + aTint.w;
	float out_ = (0.04 + 0.5 * aSize.x * sqrt(up)) * sqrt(chance.x);
	float sway = 0.035 * min(up * 5.0, 1.0);
	vec3 at = aPlace.xyz + vec3(cos(turn) * out_, up * aSize.y, sin(turn) * out_);
	at.xz += sway * vec2(sin(uClock * 3.1 + turn * 5.0), cos(uClock * 2.6 + turn * 7.0));
	vWorld = (modelMatrix * vec4(at, 1.0)).xyz;
	vec3 to = cameraPosition - vWorld;
	float dist = length(to);
	to /= dist;
	float least = dist / (projectionMatrix[1][1] * 520.0);
	float drawn = max(r, least);
	vThere = (r / drawn) * (r / drawn) * smoothstep(0.0, 0.02, up) * (1.0 - smoothstep(0.985, 1.0, up));
	vCorner = position.xy;
	vec3 aside = normalize(vec3(to.z, 0.0, -to.x));
	// (The large ones are flattened by the water they push up.)
	vWorld += (aside * position.x * (1.0 + 0.25 * large) + cross(to, aside) * position.y * (1.0 - 0.15 * large)) * drawn;
	gl_Position = projectionMatrix * viewMatrix * vec4(ringBent(vWorld), 1.0);
}
`;
const fragmentShader = /* glsl */ `
${tankGlsl}
uniform vec3 uRing;
varying vec3 vWorld;
varying vec2 vCorner;
varying float vThere;
void main() {
	float r = length(vCorner);
	float px = fwidth(r);
	float cover = clamp((1.0 - r) / max(px, 1e-4) + 0.5, 0.0, 1.0) * vThere;
	if (cover < 0.01) discard;
	// Clear in its middle; its skin mirrors the lamps above, and a little of the sand below. Too small for that, it is a spark.
	float skin = smoothstep(0.5, 0.95, r);
	float spark = smoothstep(0.36, 0.14, length(vCorner - vec2(-0.32, 0.42)));
	float under = smoothstep(0.45, 0.8, r) * smoothstep(-0.2, -0.8, vCorner.y);
	float small = smoothstep(0.35, 0.9, px);
	vec3 colour = mix(vec3(0.55, 0.8, 0.82) + 0.35 * smoothstep(-0.4, 0.9, vCorner.y), vec3(1.25, 1.35, 1.35), max(spark, 0.55 * under));
	float solid = mix(max(max(0.2, 0.85 * skin), max(spark, 0.7 * under)), 0.75, small);
	float up = vWorld.y - uRing.y;
	gl_FragColor = vec4(through(colour * tankLight(up), vWorld - cameraPosition, abs(vWorld.z) - ${TANK.glass.toFixed(1)}, up), solid * cover);
}
`;
/** For `createGathered` (./gathered.ts): a row's width is the column's at its top, its height how far they go up. */
export const bubbleLook = (uniforms: Record<string, IUniform>) =>
	new ShaderMaterial({
		uniforms,
		vertexShader,
		fragmentShader,
		transparent: true,
		depthWrite: false,
	});
