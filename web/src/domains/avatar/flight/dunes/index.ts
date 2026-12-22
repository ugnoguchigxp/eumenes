/**
 * The sand sea: dunes laid across the wind, and rock standing out of them. This part knows nothing
 * of the flight that uses it: it gives heights for the page and pictures and GLSL for drawing.
 */
export {
	ROCK_CELL,
	outcropGlsl,
	rocksOver,
	withRock,
	type HeightAt,
} from "./outcrops";
export { RIPPLES } from "./ripples";
export { sandGlsl, sandHeight, WIND, type SandHeights } from "./sea";
export {
	createDesertTextures,
	desertUniforms,
	type DesertHeights,
	type DesertTextures,
} from "./textures";
