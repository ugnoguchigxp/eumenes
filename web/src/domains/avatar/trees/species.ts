import { bamboo } from "./bamboo";
import {
	birch,
	birchClump,
	cherry,
	forest,
	ginkgo,
	kaede,
	keyaki,
	maple,
	oak,
} from "./broadleaves";
import { cedar, hinoki, larch, pine, redPine } from "./conifers";
import { Kind, type Species } from "./kinds";

export { Kind } from "./kinds";

/** The same kind grown again from another seed, a little sooner or later through its year. */
function again(
	species: Species,
	seed: number,
	later: number,
	height = 1,
): Species {
	const moved = (span?: readonly [number, number]) =>
		span && ([span[0] + later, span[1] + later] as const);
	const { year, habit } = species;
	return {
		...species,
		seed,
		habit: { ...habit, height: habit.height * height },
		year: { ...year, turn: moved(year.turn), fall: moved(year.fall) },
	};
}

/** Every model grown, in the order the forest keeps them. */
export const species: readonly Species[] = [
	oak,
	keyaki,
	forest,
	again(oak, 29, -0.12, 0.92),
	again(keyaki, 17, 0.1),
	cedar,
	hinoki,
	again(cedar, 59, 0, 1.08),
	cherry,
	again(cherry, 47, 0.1, 1.1),
	pine,
	redPine,
	bamboo,
	again(bamboo, 101, 0, 0.9),
	maple,
	kaede,
	again(maple, 113, 0.12, 1.08),
	birch,
	birchClump,
	ginkgo,
	again(ginkgo, 179, -0.08, 0.9),
	larch,
	again(larch, 197, 0.08, 1.06),
];

const placesOf = new Map<Kind, number[]>();
species.forEach(({ kind }, place) => {
	placesOf.set(kind, [...(placesOf.get(kind) ?? []), place]);
});
/** Which model a tree of `kind` and `seed` is. */
export function modelOf(kind: number, seed: number) {
	const places = placesOf.get(kind as Kind) ?? placesOf.get(Kind.broad)!;
	return places[seed % places.length]!;
}
