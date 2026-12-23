/**
 * When it rains on Earth the gardens are watered: from pipes under the ceilings of the homes, the
 * farm and the wood it comes down on what grows, and leaves the way itself dry. A drop goes straight
 * on while the ring turns away under it (./falling.ts), so all of it falls aslant, more so lower down.
 */
import {
	DoubleSide,
	Float32BufferAttribute,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	ShaderMaterial,
	Vector2,
	Vector4,
	type IUniform,
} from "three";
import type { Company, Seen } from "../megacity/town";
import { randomOf } from "../megacity/writer";
import { bendGlsl } from "./bend";
import {
	AREA,
	PIPES,
	RADIUS,
	SPIN,
	ceilings,
	watered,
	type District,
	type RingRoad,
} from "./kinds";

/** How hard it comes down, 0 to 1, when so much rain falls on Earth. */
export const sprinkled = (rain: number) =>
	Math.min(Math.max((rain - 0.08) / 0.5, 0), 1);

const DROPS = 7000;
/** Metres along the way that they fall in, `BEHIND` of them behind the eye. (A whole share of the 100 m the scene is moved by.) */
const LONG = 50;
const BEHIND = 8;

const vertex = /* glsl */ `
/** Its place along and across, when it falls, and how large it is, each 0 to 1. */
attribute vec4 aDrop;
uniform float uClock;
uniform float uSprinkled;
/** Of the area one is in and the next: from where to where in the scene it lies, and from where to where across it is watered. */
uniform vec4 uBeds[2];
/** How high their pipes hang; none where that is 0. */
uniform vec2 uPipes;
varying float vShown;
varying vec2 vOn;
${bendGlsl}
/** How far aside it is that has come down from the pipe to h, and how high it is t seconds after. */
vec2 onItsWay(float top, float t) {
	float h = top - ${((SPIN * SPIN * RADIUS) / 2).toFixed(3)} * t * t;
	float from = uRing.z - top;
	float gone = sqrt(max((uRing.z - h) * (uRing.z - h) - from * from, 0.0)) / from;
	return vec2(-uRing.z * (gone - atan(gone)), h);
}
void main() {
	float x = cameraPosition.x - ${BEHIND}.0 + mod(aDrop.x * ${LONG}.0 - cameraPosition.x + ${BEHIND}.0, ${LONG}.0);
	int which = x < uBeds[0].y ? 0 : 1;
	vec4 bed = uBeds[which];
	float top = which == 0 ? uPipes.x : uPipes.y;
	gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
	if (top <= 0.0 || x < bed.x || aDrop.w > uSprinkled) return;
	float lasts = sqrt(top / ${((SPIN * SPIN * RADIUS) / 2).toFixed(3)});
	float t = fract(aDrop.z + uClock / lasts) * lasts;
	// (As long as it comes in a picture's time, from its head up.)
	vec2 head = onItsWay(top, t);
	vec2 tail = onItsWay(top, max(t - 0.03, 0.0));
	float across = (aDrop.y * 2.0 - 1.0);
	float z = sign(across) * mix(bed.z, bed.w, abs(across));
	vec3 a = ringBent(vec3(x + head.x, uRing.y + max(head.y, 0.0), z));
	vec3 b = ringBent(vec3(x + tail.x, uRing.y + max(tail.y, 0.0), z));
	float off = distance(a, cameraPosition);
	vec3 aside = normalize(cross(b - a + vec3(0.0, 1e-4, 0.0), a - cameraPosition));
	float wide = max(0.008, off * 0.0008);
	vShown = 0.62 * min(1.0, 0.008 / wide + 0.3) * smoothstep(0.7, 1.8, off) * (1.0 - smoothstep(26.0, ${LONG - BEHIND}.0, off));
	vOn = vec2(position.x, position.y);
	gl_Position = projectionMatrix * viewMatrix * vec4(mix(a, b, position.y) + aside * position.x * wide, 1.0);
}
`;
const fragment = /* glsl */ `
uniform vec3 uRoom;
varying float vShown;
varying vec2 vOn;
void main() {
	float shown = vShown * (1.0 - abs(vOn.x)) * smoothstep(0.0, 0.3, vOn.y) * (1.0 - 0.7 * vOn.y);
	gl_FragColor = vec4(vec3(0.8, 0.86, 0.88) * (0.3 + 0.8 * uRoom), shown);
}
`;

/** `uniforms`: the town's, for its clock, its ring and its light. */
export function createSprinkler(
	uniforms: Record<string, IUniform>,
	first: RingRoad,
): Company<District> & {
	/** How wet the floor of the watered areas is, 0 to 1 (./floor-glsl.ts). */
	wet: IUniform<number>;
	/** Before each picture: `here` metres along the way, and how much rain falls on Earth. */
	pour(here: number, rain: number): void;
} {
	let road = first;
	let base = 0;
	const random = randomOf(first.seed, 191);
	const strip = new InstancedBufferGeometry();
	strip.setAttribute(
		"position",
		new Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3),
	);
	strip.setIndex([0, 1, 2, 2, 1, 3]);
	strip.setAttribute(
		"aDrop",
		new InstancedBufferAttribute(
			Float32Array.from({ length: DROPS * 4 }, () => random()),
			4,
		),
	);
	strip.instanceCount = DROPS;
	const wet = { value: 0 };
	const beds = [new Vector4(), new Vector4()];
	const pipes = new Vector2();
	const material = new ShaderMaterial({
		uniforms: {
			uClock: uniforms.uClock!,
			uRing: uniforms.uRing!,
			uRoom: uniforms.uRoom!,
			uSprinkled: wet,
			uBeds: { value: beds },
			uPipes: { value: pipes },
		},
		vertexShader: vertex,
		fragmentShader: fragment,
		transparent: true,
		depthWrite: false,
		side: DoubleSide,
	});
	const drops = new Mesh(strip, material);
	drops.frustumCulled = false;
	drops.visible = false;
	return {
		objects: [drops],
		wet,
		along(next) {
			road = next as RingRoad;
		},
		put(_, seen: Seen) {
			base = seen.base[0];
		},
		pour(here, rain) {
			wet.value = sprinkled(rain);
			const from = Math.floor(here / AREA) * AREA;
			const tops = [0, 1].map((i) => {
				const start = from + i * AREA;
				const { district } = road.at(start);
				const across = watered[district];
				beds[i]!.set(
					start + 1 - base,
					start + AREA - 1 - base,
					across?.[0] ?? 0,
					across?.[1] ?? 0,
				);
				return across ? ceilings[district] - PIPES : 0;
			});
			pipes.set(tops[0]!, tops[1]!);
			drops.visible = wet.value > 0 && tops.some((top) => top > 0);
		},
		dispose() {
			strip.dispose();
			material.dispose();
		},
	};
}
