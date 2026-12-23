import { ShaderMaterial, Vector3, type IUniform, type Mesh } from "three";
import type { Atmosphere } from "../climate/atmosphere";
import { createClimateUniforms } from "../climate/three";
import { createGrass, type GroundUnder } from "../grass/three";
import { createMeadowUniforms } from "../grass/uniforms";
import { streetShadowMap } from "../megacity/light-glsl";
import type { Company, Seen } from "../megacity/town";
import type { SceneSky } from "../sky/three";
import { grassBent } from "./bend";
import { indoors } from "./hours";
import { AREA, sections, type District, type RingRoad } from "./kinds";
import { growing } from "./planting";

/** Metres from the middle of the path to where its grass begins, and to where the wood ends. */
const [NEAR, FAR] = [1.55, sections.woods.closed - 0.4];
type Colour = Atmosphere["skyAmbient"];
/** One sees none of it from further off than this. */
const REACH = 46;

/** The grass and the flowers of the land (../grass) on the wood's floor. `uniforms`: the town's. */
export function createTurf(
	uniforms: Record<string, IUniform>,
	heaven: SceneSky,
	first: RingRoad,
	/** 0 to 1: how much of the sun comes in there. */
	sunny: { readonly value: number },
): Company<District> & {
	/** What the floor between the clumps is green with (./floor-glsl.ts). */
	green: IUniform<Vector3>;
	look(here: number, place: Vector3, forward: Vector3): void;
} {
	let road = first;
	let base: readonly [number, number] = [0, 0];
	const climate = createClimateUniforms();
	const meadow = createMeadowUniforms();
	const grass = createGrass({
		uniforms: {
			...uniforms,
			...heaven.map,
			...climate.uniforms,
			...meadow.uniforms,
			// (Under the ceilings' broad lamps nothing throws a shadow.)
			uShadowStrength: { value: 0 },
		},
		verge: 2.4,
		shadow: streetShadowMap,
	});
	const bent = new Set<unknown>();
	for (const mesh of grass.meshes) {
		const material = mesh.material as ShaderMaterial;
		if (bent.has(material)) continue;
		bent.add(material);
		material.vertexShader = grassBent(material.vertexShader);
	}
	const wooded = (s: number) => road.at(Math.max(s, 0)).district === "woods";
	/** Under the trees it is thin, and the path is trodden bare. */
	const ground: GroundUnder = (x, z, into) => {
		const off = Math.abs(z);
		const within = ((x % AREA) + AREA) % AREA;
		const grows =
			off > NEAR &&
			off < FAR &&
			within > 0.9 &&
			within < AREA - 0.9 &&
			wooded(x);
		into[0] = 0;
		into[1] = off;
		into[2] = 0.3 + 0.25 * Math.sin(x * 0.31) * Math.sin(z * 0.47 + 1);
		into[3] = grows ? 1 : 0;
		return true;
	};
	const show = (meshes: readonly Mesh[], on: boolean) => {
		for (const mesh of meshes) mesh.visible = on;
	};
	return {
		objects: grass.meshes,
		green: meadow.uniforms.uGrassGreen,
		along(next) {
			road = next as RingRoad;
			grass.reset();
		},
		put(_, seen: Seen) {
			base = seen.base;
		},
		light(light: Atmosphere, clock: number) {
			const grove = indoors.grove(light, 0.6 * sunny.value);
			const inside = {
				...grove,
				// (More of its light comes from all round than the trees': bright blades on dark ones flicker close by.)
				sunStrength: 0.34,
				skyAmbient: grove.skyAmbient.map((c) => c * 1.3) as Colour,
				groundAmbient: grove.groundAmbient.map((c) => c * 1.3) as Colour,
				season: growing(light.season),
				snowLine: 9000,
			};
			climate.set(inside, clock);
			meadow.set(inside);
		},
		/** Before each picture: `here` metres along the way, from where in the scene, and which way. */
		look(here, place, forward) {
			const near = [-4, 0, REACH].some((off) => wooded(here + off));
			show(grass.meshes, near);
			if (!near) return;
			grass.update({
				eye: [place.x + base[0], place.z + base[1]],
				forward: [forward.x, forward.z],
				base,
				ground,
			});
		},
		dispose() {
			grass.dispose();
			meadow.dispose();
		},
	};
}
