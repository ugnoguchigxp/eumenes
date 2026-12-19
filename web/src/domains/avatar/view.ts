import type { AvatarShaderId } from "../avatar-shader-core/contracts";
import { GLB_ZOOM_MAX } from "./framing";

/** Position offsets are fractions of the viewport; positive values move right/down. */
export type AvatarView = Readonly<{
	zoom: number;
	x: number;
	y: number;
	/** Older views use the studio lights. */
	shading?: AvatarShaderId;
}>;
export const defaultAvatarView: AvatarView = { zoom: 1, x: 0, y: 0 };

const storageKey = (kind: string) => `eumenes.avatar.${kind}.view.v1`;

/** A missing or unknown shader must not invalidate saved framing. */
export function readAvatarView(
	kind: "glb-maid" | "glb-batler",
	allowedShadingIds?: readonly AvatarShaderId[],
): AvatarView {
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
		const framing = { zoom: saved.zoom, x: saved.x, y: saved.y };
		if (
			typeof saved.shading === "string" &&
			allowedShadingIds?.includes(saved.shading)
		)
			return { ...framing, shading: saved.shading };
		return framing;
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
