import type { AvatarShaderId } from "../avatar-shader-core/contracts";
import { GLB_ZOOM_MAX } from "./framing";

/** Keep the full turn within reach of the neck and head when facing the viewer. */
export const GLB_YAW_MAX = 60;

/** Position offsets are fractions of the viewport; positive values move right/down. */
export type AvatarView = Readonly<{
	zoom: number;
	x: number;
	y: number;
	/** Degrees toward screen right. Older views face forward. */
	yaw?: number;
	/** Keep the face and gaze toward the camera unless explicitly disabled. */
	focusCamera?: boolean;
	/** On the walk, on foot, the figure walks ahead and turns back now and then. Off by default. */
	walk?: boolean;
	/** The figure is taken off the stage, with all it stands in or on. Shown by default. */
	hidden?: boolean;
}>;
/** The framing with the shading the figure is drawn in: that one is kept in the settings. */
export type FigureView = AvatarView & Readonly<{ shading?: AvatarShaderId }>;
export const defaultAvatarView: AvatarView = { zoom: 1, x: 0, y: 0 };

const storageKey = (kind: string) => `eumenes.avatar.${kind}.view.v1`;

/** Invalid optional settings must not invalidate saved framing or each other. */
export function readAvatarView(kind: "glb-maid" | "glb-batler"): AvatarView {
	try {
		const saved = JSON.parse(
			window.localStorage.getItem(storageKey(kind)) ??
				(kind === "glb-batler"
					? window.localStorage.getItem(storageKey("glb-midnight"))
					: null) ??
				"null",
		) as Partial<AvatarView> | null;
		if (
			!saved ||
			typeof saved.zoom !== "number" ||
			!Number.isFinite(saved.zoom) ||
			saved.zoom < 0.5 ||
			saved.zoom > GLB_ZOOM_MAX ||
			typeof saved.x !== "number" ||
			!Number.isFinite(saved.x) ||
			Math.abs(saved.x) > 0.5 ||
			typeof saved.y !== "number" ||
			!Number.isFinite(saved.y) ||
			Math.abs(saved.y) > 0.5
		)
			return defaultAvatarView;
		const { zoom, x, y, yaw, focusCamera, walk, hidden } = saved;
		return {
			zoom,
			x,
			y,
			...(typeof yaw === "number" &&
				Number.isInteger(yaw) &&
				Math.abs(yaw) <= GLB_YAW_MAX && { yaw }),
			...(typeof focusCamera === "boolean" && { focusCamera }),
			...(typeof walk === "boolean" && { walk }),
			...(typeof hidden === "boolean" && { hidden }),
		};
	} catch {
		return defaultAvatarView;
	}
}

export function saveAvatarView(
	view: AvatarView,
	kind: "glb-maid" | "glb-batler",
): void {
	try {
		window.localStorage.setItem(storageKey(kind), JSON.stringify(view));
	} catch {
		// Blocked or full browser storage must not interrupt framing or conversation.
	}
}
