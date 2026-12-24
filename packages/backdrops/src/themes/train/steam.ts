import {
	DoubleSide,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	PlaneGeometry,
	ShaderMaterial,
	Vector3,
	type IUniform,
} from "three";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import { common, groundNoise } from "../../parts/climate/glsl";
import { heading, wavesAt, windGlsl } from "../../parts/climate/wind";

/** A plume is so many puffs, one let go after another, each seen for this many seconds. */
const PUFFS = 20;
const LIFE = 15;
/** The wind blows harder over the chimneys than on the ground, and never quite falls asleep there. */
const ALOFT = 1.7;
const CALM = 0.9;

const vertex = /* glsl */ `
${windGlsl}
uniform float uClock;
uniform float uBreeze;
uniform vec3 uGusts;
attribute vec4 aVent;
/** Its turn among the plume's puffs, 0 to 1, and a number of its own. */
attribute vec2 aPuff;
varying vec3 vWorld;
varying vec3 vPuff;
varying float vAge;
void main() {
	float age = mod(uClock + aPuff.x * ${LIFE.toFixed(1)}, ${LIFE.toFixed(1)});
	float r = aVent.w;
	// It is thrown up warm, slows, and goes off with the wind.
	float risen = 11.0 * (1.0 - exp(-age * 0.42)) + 0.55 * age;
	float gone = uBreeze * goneSince(uGusts, age) * smoothstep(0.0, 4.0, age);
	vec3 middle = aVent.xyz + vec3(${heading[0]} * gone, risen, ${heading[1]} * gone);
	middle.xy += (0.12 * age + 0.1 * r) * sin(aPuff.y * vec2(1.0, 2.3) + age * 0.4);
	float wide = r * 1.25 + (0.62 + 0.035 * r) * age;
	// (The window looks along -z, ever level.)
	vec3 world = (modelMatrix * vec4(middle, 1.0)).xyz + vec3(position.xy * 2.0 * wide, 0.0);
	vWorld = world;
	vPuff = vec3(position.xy * 2.0, aPuff.y);
	vAge = age / ${LIFE.toFixed(1)};
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;
const fragment = /* glsl */ `
${common}
${groundNoise}
varying vec3 vWorld;
varying vec3 vPuff;
varying float vAge;
void main() {
	float r2 = dot(vPuff.xy, vPuff.xy);
	if (r2 > 1.0) discard;
	float curl = fbm2(vPuff.xy * 1.9 + vPuff.z * 7.0 + vec2(0.0, -vAge * 1.4));
	float thick = 1.0 - smoothstep(0.1, 1.0, sqrt(r2) + (curl - 0.5) * 1.1);
	thick *= smoothstep(0.0, 0.05, vAge) * pow(1.0 - vAge, 1.3) * 0.62;
	if (thick < 0.004) discard;
	// Lit as a ball would be, softly: the light goes a way into it.
	vec3 n = normalize(vec3(vPuff.xy + (curl - 0.5) * 0.7, sqrt(max(0.0, 1.0 - r2)) + 0.15));
	float sun = (0.42 + 0.58 * smoothstep(-0.5, 0.9, dot(n, uSunDir))) * uSunStrength;
	vec3 light = mix(uGroundAmbient, uSkyAmbient, n.y * 0.35 + 0.65) + uSunColour * sun * 0.62;
	vec3 colour = vec3(0.92, 0.92, 0.91) * light;
	// By night the works below shine up into it.
	colour += vec3(0.16, 0.11, 0.07) * uNight * (0.6 - 0.4 * n.y) * (1.0 - vAge);
	vec3 toEye = cameraPosition - vWorld;
	float far = length(toEye);
	gl_FragColor = vec4(fogged(colour, far, toEye / far), thick);
}
`;

/** White steam over chimneys and cooling towers, drifting off with the weather's wind. */
export function createSteam(shared: Record<string, IUniform>) {
	const own = { uGusts: { value: new Vector3() }, uBreeze: { value: CALM } };
	const card = new PlaneGeometry(1, 1);
	const material = new ShaderMaterial({
		uniforms: { ...shared, ...own },
		vertexShader: vertex,
		fragmentShader: fragment,
		transparent: true,
		depthWrite: false,
		side: DoubleSide,
	});
	return {
		/** The plumes over these mouths, four numbers each (Chunk.vents): one draw, or none. */
		place(vents: Float32Array) {
			if (!vents.length) return null;
			const count = (vents.length / 4) * PUFFS;
			const at = new Float32Array(count * 4);
			const puff = new Float32Array(count * 2);
			for (let i = 0; i < count; i++) {
				const vent = Math.floor(i / PUFFS) * 4;
				at.set(vents.subarray(vent, vent + 4), i * 4);
				const turn = i % PUFFS;
				puff.set([turn / PUFFS, turn * 2.4 + (vents[vent]! % 7)], i * 2);
			}
			const geometry = new InstancedBufferGeometry();
			geometry.setIndex(card.index!.clone());
			geometry.setAttribute("position", card.getAttribute("position").clone());
			geometry.setAttribute("aVent", new InstancedBufferAttribute(at, 4));
			geometry.setAttribute("aPuff", new InstancedBufferAttribute(puff, 2));
			geometry.instanceCount = count;
			const mesh = new Mesh(geometry, material);
			mesh.frustumCulled = false;
			mesh.renderOrder = 3;
			return mesh;
		},
		update(clock: number, { wind }: Atmosphere) {
			own.uGusts.value.fromArray(wavesAt(clock));
			own.uBreeze.value = Math.max(CALM, wind * ALOFT);
		},
		dispose() {
			card.dispose();
			material.dispose();
		},
	};
}
