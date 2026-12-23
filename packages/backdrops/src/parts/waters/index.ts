/**
 * Water: one part for every backdrop's seas and ponds, told apart by numbers (./kinds.ts). It knows
 * nothing of the themes that use it: a theme moves the water on, gives its program the waves,
 * and says in GLSL what the water mirrors and what its bottom looks like.
 */
export { waterKinds, type Water } from "./kinds";
export { waterGlsl } from "./light";
export { createWaters, waterUniforms } from "./textures";
export { waveGlsl } from "./waves";
