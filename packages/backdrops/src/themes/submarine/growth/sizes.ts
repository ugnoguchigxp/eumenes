import type { Rgb } from "../optics/kinds";
import type { GrowthShape, ModelledShape } from "./kinds";
import { stoneProportions } from "./stones";

/**
 * How large things are and how they are coloured. A part's size is that of a box -0.5 to 0.5 across
 * (x and z) and 0 to 1 high, so that it is its true size in metres; its foot is in the middle of the
 * box's floor.
 */

type Size = readonly [wide: number, high: number, deep: number];

/** The box each modelled shape stands in as its file holds it, its foot in the middle. */
export const modelledBoxes: Record<ModelledShape, Size> = {
	"coral-massive-1": [1.005, 0.721, 1.015],
	"coral-massive-2": [1.038, 0.563, 0.974],
	"coral-head": [1.026, 0.718, 0.996],
	"coral-sprig": [1.009, 1, 0.661],
	"coral-branch-1": [0.971, 0.805, 1.152],
	"coral-branch-2": [1.032, 0.501, 0.983],
	"coral-branch-3": [1.076, 0.497, 1.094],
	"coral-table": [0.98, 0.45, 1.003],
	"coral-plate": [0.93, 0.622, 1.179],
	"coral-pillar": [0.686, 1, 0.633],
	"bamboo-coral": [0.703, 1, 0.539],
	"sponge-barrel": [1.046, 0.949, 1.011],
	"sponge-tube": [0.791, 1, 0.824],
	"sponge-glass": [0.716, 1, 0.377],
	anemone: [1.038, 0.844, 1.101],
	"sea-cucumber": [1.003, 0.663, 0.533],
	crab: [0.808, 0.316, 1],
	"tube-worms": [0.79, 0.997, 0.945],
	barnacles: [1.045, 0.305, 0.902],
	mussels: [0.622, 0.829, 1],
	urchin: [0.967, 0.569, 1.026],
	starfish: [1.061, 0.181, 1.028],
	"brittle-star": [0.882, 0.125, 1.042],
	"sea-lily": [0.651, 0.996, 0.763],
	"whale-skull": [1, 0.271, 0.624],
	"whale-vertebra": [0.381, 1, 1.222],
	"whale-rib": [0.104, 1, 0.626],
};

/** Of all shapes that are not modelled: how high and how deep for a width of 1. */
const proportions = {
	...stoneProportions,
	mound: [0.28, 1],
	stack: [0.75, 1],
	lump: [0.75, 1],
	chimney: [2.2, 0.9],
} as const;

/** A shape one metre across, by the wider of its two ways. */
export function sizeAcross(shape: GrowthShape | ModelledShape): Size {
	if (shape in proportions) {
		const [high, deep] = proportions[shape as keyof typeof proportions];
		return [1, high, deep];
	}
	const [wide, high, deep] = modelledBoxes[shape as ModelledShape];
	const across = Math.max(wide, deep);
	return [wide / across, high / across, deep / across];
}

/** The size of a shape `across` metres wide, in its own proportions. */
export const boxOf = (
	shape: GrowthShape | ModelledShape,
	across: number,
): [number, number, number] =>
	sizeAcross(shape).map((v) => v * across) as [number, number, number];

/** The same for one `height` metres high. */
export const tallBox = (shape: GrowthShape | ModelledShape, height: number) =>
	boxOf(shape, height / sizeAcross(shape)[1]);

/** What a part is coloured whose shape has its own colours: a little under them, as nothing down here is clean, each part a shade lighter or darker. */
export const OWN: Rgb = [0.9, 0.9, 0.9];

/**
 * The corals, which take the part's colour and keep of their own only how it changes over them: the
 * mean of that, as amounts of light. The colours of the others are their own (`OWN`).
 */
export const coralMeans: Partial<Record<ModelledShape, Rgb>> = {
	"coral-massive-1": [0.178, 0.147, 0.082],
	"coral-massive-2": [0.124, 0.165, 0.113],
	"coral-head": [0.266, 0.176, 0.121],
	"coral-sprig": [0.269, 0.166, 0.092],
	"coral-branch-1": [0.232, 0.153, 0.086],
	"coral-branch-2": [0.229, 0.132, 0.121],
	"coral-branch-3": [0.184, 0.169, 0.081],
	"coral-table": [0.345, 0.274, 0.153],
	"coral-plate": [0.271, 0.196, 0.197],
	"coral-pillar": [0.25, 0.19, 0.091],
};
/** How much of a coral's colour is seen, its hollows and the film on it taken together. */
export const CORAL_LIGHT = 0.72;
/** What the colours of some others are multiplied by: the lamps of the craft would make them glaring. */
export const muted: Partial<Record<ModelledShape, Rgb>> = {
	mussels: [0.95, 0.78, 0.45],
	"sponge-tube": [0.72, 0.62, 0.55],
	"sponge-barrel": [0.8, 0.8, 0.72],
};
/**
 * The corals whose valleys are a picture drawn over the whole of them: how many times it goes into
 * a metre, so that they are as fine on a large one, and the least and most times on one.
 */
export const patterned: Partial<
	Record<ModelledShape, readonly [often: number, least: number, most: number]>
> = {
	"coral-massive-1": [2.6, 1.4, 4.5],
	"coral-massive-2": [2.6, 1.4, 4.5],
};
