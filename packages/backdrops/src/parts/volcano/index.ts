/**
 * What makes a mountain a volcano: its crater and what fills it, the lava that runs down its sides,
 * its fire, its fountains and its smoke, each by how far along in its life it is. The mountains
 * themselves are ../mountains'; this part takes their heights and their layout. It knows nothing of
 * the themes that use it, and needs no three.js.
 */
export { cinderAt, cinderGlsl } from "./cinders";
export { craterOf, type Crater } from "./crater";
export { createCraterFire } from "./crater-fire";
export { createFountains } from "./fountain";
export { craterGlsl, lavaGlsl } from "./glsl";
export { createPlumes } from "./plume";
export { molten, stages } from "./stages";
export { createLavaTextures, lavaUniforms } from "./textures";
export { ventsNear, type Vent } from "./vents";
