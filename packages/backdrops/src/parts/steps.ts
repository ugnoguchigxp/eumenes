/**
 * The figure's own steps, as its walk and its run were animated (animations[].extras.gait of its
 * GLB): metres a step, and steps a second. Whatever goes along with it keeps them, or its feet slide.
 */
export const steps = {
	walk: { stride: 0.655, rate: 1.5 },
	jog: { stride: 0.98, rate: 2.4 },
} as const;
