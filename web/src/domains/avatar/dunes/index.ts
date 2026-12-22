/**
 * The sand sea: dunes laid across the wind, and rock standing out of them. This part knows nothing
 * of the themes that use it: it gives heights for the page and pictures and GLSL for drawing. (For a
 * three.js scene there is ./three.ts, kept apart so that a theme without three.js does not load it.)
 */
export { createDuneLand, duneLandGlsl, type DuneLand } from "./land";
export { ROCK_CELL, type HeightAt } from "./outcrops";
export { WIND } from "./sea";
export { sandSkinGlsl } from "./skin";
export {
	createDuneTextures,
	duneUniforms,
	type DuneHeights,
	type DuneTextures,
} from "./textures";
