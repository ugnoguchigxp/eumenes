import { createSpaceLayer } from "./layer";
import { createVoyage } from "./voyage";

/** While coasting little changes from frame to frame; a jump is drawn as often as the ribbons. */
const coastFrameSeconds = 1 / 40;
const jumpFrameSeconds = 1 / 90;

/**
 * A voyage through space behind the figure: stars, clouds of gas and the worlds of a star system,
 * and now and then a jump to the next one. The caller's one drawing loop drives it; null where
 * WebGL is not available.
 */
export function createSpace(
	host: HTMLElement,
	onLost?: () => void,
	/** Which voyage: the same number visits the same systems. A new one each time by default. */
	seed = Math.floor(Math.random() * 100000),
) {
	const layer = createSpaceLayer(host, onLost);
	if (!layer) return null;
	const voyage = createVoyage(seed);
	let previous: number | undefined;
	let moving = false;
	let jumping = false;
	// A resized canvas is empty until it is drawn: the next frame is drawn whatever the pace.
	let emptied = true;
	layer.resize();
	return {
		resize() {
			layer.resize();
			emptied = true;
		},
		get lost() {
			return layer.lost;
		},
		/** `seconds`: a running clock. With `still` one picture stays. Returns whether it is moving. */
		render(seconds: number, still: boolean) {
			if (
				!still &&
				!emptied &&
				previous !== undefined &&
				seconds - previous < (jumping ? jumpFrameSeconds : coastFrameSeconds)
			)
				return moving;
			const frame = voyage.step(
				previous === undefined ? 0 : seconds - previous,
				still,
			);
			previous = seconds;
			emptied = false;
			layer.draw(frame);
			jumping = frame.warp > 0;
			moving = frame.moving;
			return moving;
		},
		/** Jumps to the next system now, without waiting for the voyage's own time. */
		depart: voyage.depart,
		dispose: layer.dispose,
	};
}
export type Space = NonNullable<ReturnType<typeof createSpace>>;
