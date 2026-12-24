import {
	birch,
	birchClump,
	cherry,
	forest,
	kaede,
	keyaki,
	maple,
	oak,
	roadsideCherry,
} from "../../../parts/trees/broadleaves";
import {
	cedar,
	hinoki,
	hinokiForest,
	larch,
	pine,
	redPine,
} from "../../../parts/trees/conifers";
import type { Species } from "../../../parts/trees/kinds";
import { species } from "../../../parts/trees/species";
import type { DressName, SceneName, ViewName } from "./kinds";

/** Trees of one kind, so many metres tall as a rule: one model, and here and there and in the open the other. */
const grove = (tall: number, ...models: Species[]) => ({
	tall,
	models: models.map((model) => species.indexOf(model)),
	evergreen: !models[0]!.year.fall,
});
/** What grows together. A grove is all of one kind: no other stands in it. */
export const groves = {
	beeches: grove(13, forest, oak),
	zelkovas: grove(14, keyaki),
	birches: grove(13, birch, birchClump),
	maples: grove(9.5, maple),
	hillMaples: grove(11, kaede),
	cherries: grove(9, cherry),
	roadsideCherries: grove(9, roadsideCherry),
	larches: grove(16, larch),
	cedars: grove(19, cedar),
	cypresses: grove(17, hinokiForest, hinoki),
	blackPines: grove(10, pine),
	redPines: grove(11, redPine),
} as const;
export type GroveName = keyof typeof groves;

/** The two kinds of wood that a stretch of land has, a kilometre or two of it: one all about, the other in patches. */
export type Country = { main: GroveName; other: GroveName };
export const countries: Record<ViewName, readonly [Country, Country]> = {
	// (By the sea the other one stands along the shore.)
	seaside: [
		{ main: "beeches", other: "blackPines" },
		{ main: "zelkovas", other: "blackPines" },
	],
	valley: [
		{ main: "beeches", other: "cedars" },
		{ main: "zelkovas", other: "cherries" },
	],
	highland: [
		{ main: "birches", other: "larches" },
		{ main: "birches", other: "redPines" },
	],
	mountain: [
		{ main: "cypresses", other: "hillMaples" },
		{ main: "beeches", other: "larches" },
	],
};

/** Which dress of the woods (./kinds.ts) goes with which trees. */
const dressed: Partial<Record<GroveName, DressName>> = {
	beeches: "broadleaf",
	zelkovas: "broadleaf",
	cedars: "cedars",
	cypresses: "cedars",
	birches: "birches",
};
/** The dresses that the woods may wear in a country: those of the trees that grow there. */
export const dressesOf = ({ main, other }: Country) =>
	[main, other].flatMap((name) => dressed[name] ?? []);

/**
 * The grove that the way goes through in a scene, and how far it reaches to either side; past that, and where a
 * scene has none of its own, the country's two stand.
 */
export function groveOf({
	scene,
	dress,
	view,
	country,
}: {
	scene: SceneName;
	dress: DressName;
	view: ViewName;
	country: Country;
}): { name: GroveName; reach: number } {
	const { main, other } = country;
	const own = (name: GroveName, reach: number) => ({ name, reach });
	if (scene === "woods")
		return own(dressed[other] === dress ? other : main, 110);
	if (scene === "cliff" || scene === "shore") return own("blackPines", 60);
	if (scene === "rockPath" || dress === "pines") return own("redPines", 60);
	if (scene === "stream" && dress === "maples") return own("maples", 24);
	if (scene === "pond" && view === "valley") return own("maples", 45);
	return own(main, 0);
}
