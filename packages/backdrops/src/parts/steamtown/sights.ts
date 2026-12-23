/** What a run of the road is dressed with: the forms of its gates, its bridges and of the great thing on its square or its canal. */
import type { District, TownStretch } from "./kinds";

/** A round tower with clocks; a hall behind a great dial; or an iron arch with glass in it. */
export type GateForm = "tower" | "dial" | "iron";
/** Open, of iron; or with walls, a roof and a row of windows. */
export type BridgeForm = "truss" | "covered";
/** A tower with engines in it and an airship tied to it, or a gas holder. */
export type SquareHead = "engine" | "holder";
/** A viaduct of stone across the water, or a rail of iron hung over the length of it. */
export type CanalHead = "viaduct" | "hanging";
export type Dress = {
	gate: GateForm;
	bridge: BridgeForm;
	square: SquareHead;
	canal: CanalHead;
};

/** A district's ways to be dressed, one after another. */
const wardrobe: Record<District, readonly Partial<Dress>[]> = {
	galerie: [
		{ gate: "tower", bridge: "truss" },
		{ gate: "dial", bridge: "covered" },
		{ gate: "iron", bridge: "truss" },
	],
	portes: [{ gate: "tower" }, { gate: "dial" }, { gate: "iron" }],
	ruelle: [{ bridge: "truss" }, { bridge: "covered" }],
	place: [{ square: "engine" }, { square: "holder" }],
	quai: [{ canal: "viaduct" }, { canal: "hanging" }],
};
const plainly: Dress = {
	gate: "tower",
	bridge: "truss",
	square: "engine",
	canal: "viaduct",
};
/** Those it can have after the street `before`: gates of one form do not go on from street to street. */
export const setsOf = (
	district: District,
	before?: Pick<TownStretch, "district" | "set">,
) => {
	const gate = before && wardrobe[before.district][before.set ?? 0]?.gate;
	return wardrobe[district].flatMap((dress, set) =>
		gate && dress.gate === gate ? [] : [set],
	);
};
export const dressOf = ({
	district,
	set = 0,
}: Pick<TownStretch, "district" | "set">): Dress => ({
	...plainly,
	...wardrobe[district][set],
});
