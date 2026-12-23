import { ShaderMaterial, type IUniform, type Mesh } from "three";
import { common, groundNoise } from "../climate/glsl";
import type { Company, Seen } from "../megacity/town";
import type { Finned } from "../shoal/kinds";
import { createSceneShoals } from "../shoal/three";
import { netGlsl, tankGlsl } from "./aqua-glsl";
import { fishBent } from "./bend";
import { emptyShoals, room, swim } from "./fishes";
import { TANK, type District, type RingRoad } from "./kinds";

/** The tanks' lamps on the fish, and the water one sees them through (./aqua-glsl.ts). */
const light = {
	vertex: /* glsl */ `
varying vec3 vFishAt;
void fishLight(vec3 world, vec3 fromEye) {
	vFishAt = world;
}
`,
	fragment: /* glsl */ `
${common}
${groundNoise}
${netGlsl}
${tankGlsl}
uniform vec3 uRing;
varying vec3 vFishAt;
vec4 fishLit(Fish fish, vec3 fromEye) {
	float up = vFishAt.y - uRing.y;
	vec3 lamps = tankLight(up);
	vec3 n = fish.normal;
	float over = 0.5 + 0.5 * n.y;
	vec3 colour = fish.colour * lamps * (0.6 + 0.9 * over * over + 0.5 * netOf(vFishAt.xz * 1.6 + vFishAt.y, 1.0) * over);
	// The silver of its side is the water it is turned to, and flashes where it leans.
	vec3 back = reflect(normalize(fromEye), n);
	colour = mix(colour, lamps * (vec3(0.62, 0.74, 0.73) + vec3(0.9, 0.95, 0.92) * pow(max(back.y, 0.0), 3.0)), fish.silver * 0.8);
	return vec4(through(colour, fromEye, abs(vFishAt.z) - ${TANK.glass.toFixed(1)}, up), 1.0);
}
`,
};

/** The fish in the ring's tanks: the sea's own (../shoal), drawn only while one is near them. */
export function createFishes(
	uniforms: Record<string, IUniform>,
	first: RingRoad,
): Company<District> & {
	/** Kept once their files are read: only then can the card be made ready to draw them. */
	loaded: Promise<void>;
	swim(here: number, clock: number): void;
} {
	let road = first;
	const shoals = createSceneShoals({ uniforms, light, room });
	const places = emptyShoals();
	const bent = new Set<unknown>();
	let base: readonly [number, number] = [0, 0];
	const loaded = shoals.load().then(() =>
		shoals.group.traverse((node) => {
			const { material } = node as Mesh;
			if (!(material instanceof ShaderMaterial) || bent.has(material)) return;
			bent.add(material);
			material.vertexShader = fishBent(material.vertexShader);
			material.needsUpdate = true;
		}),
	);
	return {
		objects: [shoals.group],
		loaded,
		along: (next) => {
			road = next as RingRoad;
		},
		put(_, seen: Seen) {
			base = seen.base;
		},
		/** Before each picture, `here` metres along the way. */
		swim(here, clock) {
			swim(road, here, clock, base, places);
			for (const [fish, { data, many }] of Object.entries(places))
				shoals.put(fish as Finned, data, many);
		},
		dispose: () => shoals.dispose(),
	};
}
