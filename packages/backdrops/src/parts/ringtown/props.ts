/** The ring's own things modelled by hand (./assets, made by scripts/ringtown), and how what grows on the farm's shelves goes over into what is drawn of it from afar. */
import { LAP, type Block, type PropName as CityProp } from "../megacity/kinds";
import { Plant } from "./kinds";

/** A piece of a shelf's trough with what grows in it: so many metres long. */
export const CLUMP = 6.8 / 7;
/** So many of them stand in a trough `long` metres long, drawn out a little to fill it: the card gives way by the same pieces (./wall-glsl.ts). */
export const clumpsIn = (long: number) => Math.floor(long / CLUMP + 0.01);
/** From so many metres before one, and behind, it is drawn on a card instead (./plants-glsl.ts): so of these props the coarsest shape is never seen. */
export const GROWN = { ahead: 42, behind: 14 };
/** Added to the flag (`Plant`) of a card that gives way to them. */
export const MODELLED = 16;
/** What each plant is modelled as. (Grain stands too thick for that.) */
export const crops: ReadonlyMap<
	number,
	"lettuce" | "chard" | "tomato" | "bean"
> = new Map([
	[Plant.lettuce, "lettuce"],
	[Plant.beet, "chard"],
	[Plant.tomato, "tomato"],
	[Plant.bean, "bean"],
]);
/** What is only near by. */
const growing: ReadonlySet<string> = new Set([
	...crops.values(),
	"shrub",
	"blossom",
]);

export type RingProp =
	| "lettuce"
	| "chard"
	| "tomato"
	| "bean"
	| "trail"
	| "reactor"
	| "cart"
	| "lantern"
	| "scanner"
	| "stretcher"
	| "circulator"
	| "terminal"
	| "extinguisher"
	| "workpiece"
	| "shrub"
	| "blossom"
	| "rockery"
	| "ringmodel"
	| "shipmodel"
	| "buoymodel";
export type PropName = CityProp | RingProp;

/** The block without those of its plants that are on their cards, seen from `here`. */
export function plantsNear<B extends Block>(block: B, here: number): B {
	return {
		...block,
		props: block.props.filter(({ name, s }) => {
			if (!growing.has(name)) return true;
			const off = ((s - (here % LAP) + LAP * 1.5) % LAP) - LAP / 2;
			return off > -GROWN.behind && off < GROWN.ahead;
		}),
	};
}
