/**
 * Mountains of several kinds, shaped by rivers. This part knows nothing of the themes that use
 * it: give it a stock of mountains and a layout of where they stand, and it gives heights for the
 * page and pictures and GLSL for drawing. (For a three.js scene there is ./three.ts, kept apart so
 * that a theme without three.js does not load it.)
 */
export { rangeGlsl } from "./glsl";
export { rangeHeight } from "./height";
export { mountainKinds, type MountainKind, type MountainName } from "./kinds";
export {
	everywhere,
	fitting,
	siteIn,
	type Layout,
	type Site,
	type Stock,
} from "./layout";
export {
	createRangeTextures,
	rangeUniforms,
	type RangeTextures,
} from "./textures";
