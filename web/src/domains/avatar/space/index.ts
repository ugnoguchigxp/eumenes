import { createSpaceLayer } from "./layer";
import type { createModels } from "./models";
import { systemForView, traffic, type Traffic } from "./traffic";
import { createVoyage, type SpaceFrame } from "./voyage";

/** While coasting little changes from frame to frame; a jump is drawn as often as the ribbons. */
const coastFrameSeconds = 1 / 40;
const jumpFrameSeconds = 1 / 90;
/** How much of the star's light, and of the tunnel's, falls on the figure; and the tunnel's colour. */
const starShare = 0.3;
const tunnelShare = 0.5;
const tunnelLight = [0.56, 0.68, 0.84];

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
	const light = new Float32Array(8);
	let previous: number | undefined;
	let moving = false;
	let jumping = false;
	// A resized canvas is empty until it is drawn: the next frame is drawn whatever the pace.
	let emptied = true;
	layer.resize();
	let disposed = false;
	let lastFrame: SpaceFrame | undefined;
	let plan: Traffic | undefined;
	let models: ReturnType<typeof createModels> | undefined;
	// Load three.js only for this theme. The starfield does not wait for the module or GLBs.
	void import("./models")
		.then(({ createModels }) => {
			if (disposed || layer.lost) return;
			models = createModels(layer.canvas, onLost);
			models.resize();
			if (lastFrame && plan) models.draw(lastFrame, plan);
		})
		.catch(() => {
			// WebGL 1 can still show the sky on devices that cannot create a WebGL 2 renderer.
			models?.dispose();
			models = undefined;
		});
	return {
		resize() {
			layer.resize();
			models?.resize();
			emptied = true;
		},
		get lost() {
			return layer.lost || !!models?.lost;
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
			if (frame.system.index !== plan?.system.index) {
				plan = traffic(seed, frame.system);
				emptied = true;
			}
			if (emptied) {
				const { width, height } = layer.canvas;
				frame.system = systemForView(plan, width / height);
				emptied = false;
			}
			layer.draw(frame);
			// What falls on the figure: the star's light in a system, the tunnel's pale blue in a jump.
			const { colour, x: sunX, y: sunY } = frame.system.sun;
			const star =
				starShare * Math.min(1, frame.arrival * 1.5) * (1 - frame.leaving);
			for (let i = 0; i < 3; i++)
				light[i] = colour[i]! + (tunnelLight[i]! - colour[i]!) * frame.tunnel;
			light[3] = star + (tunnelShare - star) * frame.tunnel;
			light[4] = Math.max(-1, Math.min(1, sunX));
			light[5] = Math.max(-1, Math.min(1, sunY));
			light[6] = 0.68 * (1 - frame.tunnel * 0.35);
			light[7] = 0;
			lastFrame = frame;
			models?.draw(frame, plan);
			jumping = frame.warp > 0;
			moving = frame.moving;
			return moving;
		},
		/** The light the voyage throws on the figure in front of it: r, g, b and an amount (0 to 1). */
		light,
		/** Jumps to the next system now, without waiting for the voyage's own time. */
		depart: voyage.depart,
		dispose() {
			disposed = true;
			models?.dispose();
			layer.dispose();
		},
	};
}
export type Space = NonNullable<ReturnType<typeof createSpace>>;
