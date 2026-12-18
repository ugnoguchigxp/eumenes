/** How far each avatar family can be magnified; 3D models stay sharp up to a face close-up. */
export const LIVE2D_ZOOM_MAX = 3;
export const GLB_ZOOM_MAX = 8;
/** The 3D "胸上" preset: head to chest with room above the hair. */
export const GLB_CHEST_UP_ZOOM = 2.6;

/** Share of the view height left free above the hair in the chest-up framing. */
const CHEST_UP_HEADROOM = 0.15;
/** Margin around the whole figure at 100%. */
const FULL_MARGIN = 1.08;

/** A standing 3D figure in its neutral pose, in metres. */
export type GlbFigure = Readonly<{
	/** Sole to the top of the hair. */
	bottom: number;
	top: number;
	/** Horizontal middle and width of the whole figure. */
	centerX: number;
	width: number;
	/** Middle of the face, where the closest zoom ends up. */
	faceX: number;
	faceY: number;
}>;

/** The visible rectangle of an orthographic camera. */
export type GlbFrame = Readonly<{
	x: number;
	y: number;
	width: number;
	height: number;
}>;

/**
 * Frames a figure for a zoom and an offset.
 * Up to 100% the whole figure is centred. Zooming in keeps the head in view: the room above
 * the hair grows to the chest-up framing, and past it the view closes in on the face instead
 * of on the top of the hair.
 */
export function frameGlbFigure(
	view: Readonly<{ zoom: number; x: number; y: number }>,
	aspect: number,
	figure: GlbFigure,
): GlbFrame {
	const tall = figure.top - figure.bottom;
	const full = FULL_MARGIN * Math.max(tall, figure.width / aspect);
	const height = full / view.zoom;
	const width = height * aspect;
	// 0 at the whole figure, 1 from the chest-up preset on.
	const closeness = Math.min(
		1,
		Math.max(0, Math.log(view.zoom) / Math.log(GLB_CHEST_UP_ZOOM)),
	);
	const centredHeadroom = (full - tall) / (2 * full);
	const headroom =
		centredHeadroom + (CHEST_UP_HEADROOM - centredHeadroom) * closeness;
	const y =
		view.zoom <= 1
			? figure.bottom + tall / 2
			: Math.min(figure.top + (headroom - 0.5) * height, figure.faceY);
	const x = figure.centerX + (figure.faceX - figure.centerX) * closeness;
	return {
		x: x - view.x * width,
		y: y + view.y * height,
		width,
		height,
	};
}
