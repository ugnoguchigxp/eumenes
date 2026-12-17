/** Position offsets are fractions of the viewport; positive values move right/down. */
export type AvatarView = Readonly<{ zoom: number; x: number; y: number }>;
export const defaultAvatarView: AvatarView = { zoom: 1, x: 0, y: 0 };

const storageKey = (kind: string) => `eumenes.avatar.${kind}.view.v1`;

/** Restore only the three finite, in-range viewport values from this browser. */
export function readAvatarView(kind = "live2d-hiyori"): AvatarView {
	try {
		const saved = JSON.parse(
			window.localStorage.getItem(storageKey(kind)) ?? "null",
		) as Partial<AvatarView> | null;
		if (
			!saved ||
			typeof saved.zoom !== "number" ||
			!Number.isFinite(saved.zoom) ||
			saved.zoom < 0.5 ||
			saved.zoom > 3 ||
			typeof saved.x !== "number" ||
			!Number.isFinite(saved.x) ||
			Math.abs(saved.x) > 0.5 ||
			typeof saved.y !== "number" ||
			!Number.isFinite(saved.y) ||
			Math.abs(saved.y) > 0.5
		)
			return defaultAvatarView;
		return { zoom: saved.zoom, x: saved.x, y: saved.y };
	} catch {
		return defaultAvatarView;
	}
}

export function saveAvatarView(view: AvatarView, kind = "live2d-hiyori"): void {
	try {
		window.localStorage.setItem(storageKey(kind), JSON.stringify(view));
	} catch {
		// Blocked or full browser storage must not interrupt framing or conversation.
	}
}
