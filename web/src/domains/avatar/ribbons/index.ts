import { createRibbonLayer } from "./layer";
import { createRibbonMotion, type RibbonInput } from "./motion";
import type { RibbonStrength } from "./look";

export { ribbonStrengths, type RibbonStrength } from "./look";
export type { RibbonInput } from "./motion";

/**
 * Ribbons of light behind the figure. The caller's one drawing loop drives them; null where
 * WebGL is not available.
 */
export function createRibbons(host: HTMLElement, onLost?: () => void) {
	const layer = createRibbonLayer(host, onLost);
	if (!layer) return null;
	const motion = createRibbonMotion();
	let previous: number | undefined;
	const light = new Float32Array(4);
	layer.resize();
	return {
		resize: layer.resize,
		get lost() {
			return layer.lost;
		},
		/** The colour and amount of the last frame's light, for a 3D figure to pick up. */
		light,
		/** `seconds`: a running clock. Returns whether the ribbons are still changing. */
		render(seconds: number, input: RibbonInput, strength: RibbonStrength) {
			const frame = motion.step(
				previous === undefined ? 0 : seconds - previous,
				input,
				strength,
			);
			previous = seconds;
			light.set(frame.light);
			layer.draw(frame);
			return frame.moving;
		},
		dispose: layer.dispose,
	};
}
export type Ribbons = NonNullable<ReturnType<typeof createRibbons>>;
