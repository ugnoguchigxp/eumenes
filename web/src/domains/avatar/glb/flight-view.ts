import { frameGlbFigure, type GlbFigure } from "../framing";
import type { AvatarView } from "../view";

/** Leave room for the physical emitter under the feet in the full shot.
 * Close-ups retain the usual camera, including saved framing offsets. */
export function projectionFrame(
	view: AvatarView,
	aspect: number,
	figure: GlbFigure,
	/** Whether the figure makes room for the cockpit as well: beside it, or in a narrow area below. */
	beside = true,
) {
	const frame = frameGlbFigure(view, aspect, figure);
	const full = Math.max(0, Math.min(1, (1.6 - view.zoom) / 0.6));
	const narrow = Math.max(0, Math.min(1, (1.35 - aspect) / 0.55));
	const scale = 1 + (0.25 + narrow * 0.12) * full;
	const height = frame.height * scale;
	const width = height * aspect;
	const room = beside ? 0.109 * full * (1 - narrow * 0.46) : 0;
	const shift = room * Math.max(0, 1 - Math.abs(view.x) / 0.25);
	return {
		width,
		height,
		x: frame.x - view.x * (width - frame.width) - shift * width,
		y:
			frame.y +
			view.y * (height - frame.height) -
			(beside ? narrow * 0.125 : 0.02) * full * height,
	};
}
