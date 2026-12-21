import { OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { frameGlbFigure, type GlbFigure } from "../framing";
import type { AvatarView } from "../view";

/** Leave room for the physical emitter under the feet in the full shot.
 * Close-ups retain the usual camera, including saved framing offsets. */
export function projectionFrame(
	view: AvatarView,
	aspect: number,
	figure: GlbFigure,
) {
	const frame = frameGlbFigure(view, aspect, figure);
	const full = Math.max(0, Math.min(1, (1.6 - view.zoom) / 0.6));
	const narrow = Math.max(0, Math.min(1, (1.35 - aspect) / 0.55));
	const scale = 1 + (0.25 + narrow * 0.12) * full;
	const height = frame.height * scale;
	const width = height * aspect;
	const room = 0.109 * full * (1 - narrow * 0.46);
	const shift = room * Math.max(0, 1 - Math.abs(view.x) / 0.25);
	return {
		width,
		height,
		x: frame.x - view.x * (width - frame.width) - shift * width,
		y:
			frame.y +
			view.y * (height - frame.height) -
			narrow * 0.125 * full * height,
	};
}

export function projectorScale(aspect: number) {
	return Math.min(0.86, 1.22 * aspect);
}

export function flightCameras() {
	const pilot = new PerspectiveCamera(35, 1, 0.04, 20);
	const target = new Vector3(0, 1.062, 0.125);
	const theta = Math.PI / 6;
	const phi = Math.PI / 30;
	const projector = new OrthographicCamera(-1, 1, 1, -1, 0.03, 20);
	return {
		pilot,
		projector,
		place(
			width: number,
			height: number,
			horizontal: number,
			feet: number,
			span: number,
			origin: Vector3,
		) {
			const aspect = width / height;
			// Ignore the small shift to centre the eyes on a zoom. Reserve the
			// projector's half-width, or shoulder room when the base is offscreen.
			const side = horizontal < 0.49 ? -1 : 1;
			const distance = (side > 0 ? horizontal : 1 - horizontal) * aspect;
			const margin =
				feet > 1.05 ? 0.18 * aspect : (0.51 * projectorScale(aspect)) / span;
			// At zoom 1 the open console extends 0.88 screen heights from the edge.
			const scale = Math.min(
				1,
				Math.max(0.34, Math.min(aspect / 1.7, (distance - margin) / 0.88)),
			);

			const edge = Math.min(0.222, (0.207 * (16 / 9) * scale) / aspect);
			pilot.position
				.set(
					-side * Math.sin(theta) * Math.cos(phi),
					Math.sin(phi),
					-Math.cos(theta) * Math.cos(phi),
				)
				.multiplyScalar(3.24)
				.add(target);
			pilot.lookAt(target);
			pilot.zoom = scale;
			pilot.setViewOffset(
				width,
				height,
				side * (0.5 - edge) * width,
				(0.174 * scale - 0.5) * height,
				width,
				height,
			);
			projector.left = (-span * aspect) / 2;
			projector.right = -projector.left;
			projector.top = span / 2;
			projector.bottom = -projector.top;
			projector.position.set(0, 0.81, 5).add(origin);
			projector.lookAt(origin);
			projector.setViewOffset(
				width,
				height,
				(0.5 - horizontal) * width,
				(0.5 - Math.min(1.32, feet)) * height,
				width,
				height,
			);
		},
	};
}
