import { serve } from "@eumenes/backdrops/parts/making";
import { cubesOf, type Cubes, type Surface } from "./cubes";

export type CubesOrder = { surfaces: Surface[]; cube: number };

serve<CubesOrder, Cubes>(({ surfaces, cube }) => {
	const made = cubesOf(surfaces, cube);
	const { places, bones, weights, colours, kinds, middles, index, shifts } =
		made;
	return {
		made,
		memory: [
			places,
			bones,
			weights,
			colours,
			kinds,
			middles,
			index,
			...shifts.values(),
		].map(({ buffer }) => buffer),
	};
});
