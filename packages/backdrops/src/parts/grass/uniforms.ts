import { Vector3, Vector4 } from "three";
import type { Atmosphere } from "../climate/atmosphere";
import { bedsOf, rota } from "./flowers";
import { createGrassFloor } from "./mat";
import { grassOf, meadowOf } from "./season";

const fours = () => rota.map(() => new Vector4());

/**
 * What the season makes of the meadow (./season.ts, ./flowers.ts), for a three.js scene: its ground
 * (`meadowGround` in ./glsl.ts) and its grass (./three.ts) read the same. `beds`: whether flowers grow in
 * beds along the path.
 */
export function createMeadowUniforms({ beds = true } = {}) {
	const mat = createGrassFloor();
	const uniforms = {
		uSeason: { value: 1 },
		uGrassHeight: { value: 0.3 },
		uGrassDry: { value: 0 },
		uGrassYoung: { value: 0 },
		uStubble: { value: 0 },
		uGrassGreen: { value: new Vector3() },
		uGrassStraw: { value: new Vector3() },
		uDeadBlade: { value: new Vector4() },
		uReedCard: { value: 0.5 },
		uPlume: { value: new Vector4() },
		uBloom: { value: new Vector3() },
		uFarGrass: { value: new Vector3() },
		uFarSilver: { value: new Vector3() },
		/** The picture, the share of the clumps, their height and width. */
		uBedPlant: { value: fours() },
		uBedLeaf: { value: fours() },
		/** The petals' colour, and how far they are out; their other colour, and the flower's share of a full bed. */
		uBedPetal: { value: fours() },
		uBedOther: { value: fours() },
		/** The colour of their eyes; 1 where the heads stay, green, when the flowers are not out. */
		uBedEye: { value: fours() },
		/** The bed's colour from far off, and how much of it there is. */
		uBedFar: { value: fours() },
		uGrassFloor: { value: mat },
		uSnowLine: { value: 9000 },
		uRain: { value: 0 },
	};
	return {
		uniforms,
		/** Before each picture: the season and the weather then. */
		set({ season, snowLine, rain }: Atmosphere) {
			uniforms.uSnowLine.value = snowLine;
			uniforms.uRain.value = rain;
			const grown = grassOf(season);
			const look = meadowOf(season);
			uniforms.uSeason.value = ((season % 4) + 4) % 4;
			uniforms.uGrassHeight.value = grown.height;
			uniforms.uGrassDry.value = grown.dry;
			uniforms.uGrassYoung.value = grown.young;
			uniforms.uStubble.value = grown.stubble;
			uniforms.uGrassGreen.value.set(...look.green);
			uniforms.uGrassStraw.value.set(...look.straw);
			uniforms.uDeadBlade.value.set(...look.dead, look.deadShare);
			uniforms.uReedCard.value = look.reed;
			uniforms.uPlume.value.set(...look.plume, look.plumes);
			uniforms.uBloom.value.set(look.dandelions, look.foxtails, look.fleabane);
			uniforms.uFarGrass.value.set(...look.farGrass);
			uniforms.uFarSilver.value.set(...look.farSilver);
			for (const [i, bed] of bedsOf(season).entries()) {
				if (!bed || !beds) {
					uniforms.uBedPlant.value[i]!.set(0, 0, 1, 1);
					uniforms.uBedFar.value[i]!.set(0, 0, 0, 0);
					continue;
				}
				uniforms.uBedPlant.value[i]!.set(
					bed.picture,
					bed.share,
					bed.tall,
					bed.wide,
				);
				uniforms.uBedLeaf.value[i]!.set(...bed.leaf, 1);
				uniforms.uBedPetal.value[i]!.set(...bed.petals[0], bed.open);
				uniforms.uBedOther.value[i]!.set(...bed.petals[1], bed.thick);
				uniforms.uBedEye.value[i]!.set(...bed.eye, bed.green);
				uniforms.uBedFar.value[i]!.set(
					...bed.far,
					bed.share * (0.4 + 0.6 * bed.thick),
				);
			}
		},
		dispose() {
			mat.dispose();
		},
	};
}
