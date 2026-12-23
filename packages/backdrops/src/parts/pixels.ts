/**
 * The most pixels a 3D layer or the model draws: 2560×1440. A larger area is drawn at that size and
 * scaled up, so a 5K or 6K screen costs no more than a 2.5K one.
 */
const pixelBudget = 2560 * 1440;

/** Device pixels per CSS pixel for an area of `width` × `height` CSS pixels, at most `max`. */
export function drawingRatio(width: number, height: number, max: number) {
	const fit = Math.sqrt(pixelBudget / Math.max(1, width * height));
	return Math.min(globalThis.devicePixelRatio || 1, max, fit);
}
