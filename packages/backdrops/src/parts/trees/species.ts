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
	roadsideCherry,
} from "./broadleaves";
import { cedar, hinoki, hinokiForest, larch, pine, redPine } from "./conifers";
import { Kind, type Species } from "./kinds";

export { Kind } from "./kinds";

/** Every base model grown (16 Japanese tree models across 9 kinds: as many as uSpeciesData and the far pictures have room for). */
export const species: readonly Species[] = [
	oak,
	keyaki,
	forest,
	cedar,
	hinoki,
	hinokiForest,
	cherry,
	pine,
	redPine,
	maple,
	kaede,
	birch,
	birchClump,
	ginkgo,
	larch,
	roadsideCherry,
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
