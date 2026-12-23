import type { RingProp } from "../../src/parts/ringtown/props";
import type { Spec } from "../props";

/** No file of the station's may be larger, in bytes. */
export const MOST = 16_000;
/** What each of the station's props has to be like: ./make.ts makes them so, and the tests hold the files to it. */
export const specs: Readonly<Record<RingProp, Spec>> = {
	lettuce: { size: [1.11, 0.25, 0.67], share: 0.3, loose: 0.08 },
	chard: { size: [1.23, 0.38, 0.81], share: 0.3, loose: 0.08 },
	tomato: { size: [1.28, 1.11, 1.0], share: 0.26, loose: 0.08 },
	bean: { size: [1.32, 1.0, 0.89], share: 0.28, loose: 0.08 },
	trail: { size: [1.09, 0.92, 0.2], share: 0.34, loose: 0.1 },
	reactor: { size: [1.4, 7.65, 1.93], loose: 0.25 },
	cart: { size: [1.47, 0.97, 0.71] },
	lantern: { size: [0.24, 0.88, 0.24], share: 0.38 },
	scanner: { size: [0.9, 2.6, 2] },
	stretcher: { size: [1.97, 1.83, 0.72] },
	circulator: { size: [1.53, 1.1, 1.09], loose: 0.27 },
	terminal: { size: [0.68, 1.31, 0.36] },
	workpiece: { size: [0.72, 0.8, 0.72] },
	shrub: { size: [1.12, 0.62, 1.0], share: 0.3, loose: 0.1 },
	blossom: { size: [1.08, 0.58, 0.96], share: 0.3, loose: 0.1 },
	rockery: { size: [2.6, 1.7, 1.55], loose: 0.35 },
	ringmodel: { size: [1.57, 0.85, 1.45], share: 0.36, loose: 0.1 },
	shipmodel: { size: [0.62, 1.49, 0.62], loose: 0.1 },
	buoymodel: { size: [2.04, 0.96, 0.6], share: 0.36, loose: 0.15 },
	extinguisher: { size: [0.46, 0.92, 0.19], wall: true },
};
