import { useLayoutEffect, useSyncExternalStore } from "react";
import type { ScreenObservation } from "../../../../api/domains/dialogue/contracts";

type Opening = {
	/** A screen issuing short-lived target references binds them to this opening. */
	sessionId?: string;
	/** Local only. Distinguishes two consecutive selections while their details are still loading. */
	localSelection?: symbol;
};
export type PublicScreenState = Pick<
	ScreenObservation,
	"selection" | "activity" | "contentRevision" | "dirty" | "focus" | "viewport"
> &
	Opening;
type MountedState = Omit<
	ScreenObservation,
	"sessionId" | "sequence" | "observedAt"
> &
	Opening & { adapterRef?: string };
const visibleScreens = new Map<string, MountedState>();
// The backend binds UI writes to a visible viewport. A rendered frame alone
// does not establish that the matching screen report has reached the host.
export function viewportKey(
	view: PublicScreenState["viewport"],
	revision?: number,
) {
	return (
		view &&
		[view.viewId, view.sceneId, view.archived, view.comparing, revision].join(
			"/",
		)
	);
}
let confirmed: string | undefined;
const confirmations = new Set<() => void>();
function subscribeConfirmation(listener: () => void) {
	confirmations.add(listener);
	return () => {
		confirmations.delete(listener);
	};
}
export function confirmViewport(key: string | undefined) {
	if (confirmed === key) return;
	confirmed = key;
	for (const listener of confirmations) listener();
}
export function useViewportConfirmed(
	view: PublicScreenState["viewport"],
	revision?: number,
) {
	const current = useSyncExternalStore(subscribeConfirmation, () => confirmed);
	return !!view && current === viewportKey(view, revision);
}
const listeners = new Set<() => void>();
const changed = () => {
	for (const listener of listeners) listener();
};

/** Calls `listener` after any visible screen recorded or dropped its state (often: debounce it). */
export function onScreenObservation(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** Record only the public projection of the committed, visible render. */
export function useScreenObservation(
	tabId: string,
	visible: boolean,
	state: MountedState,
) {
	useLayoutEffect(() => {
		if (!visible) return;
		visibleScreens.set(tabId, state);
		changed();
		return () => {
			if (visibleScreens.get(tabId) !== state) return;
			visibleScreens.delete(tabId);
			changed();
		};
	});
}

export function readScreenState(tabId: string, artifactRevisionId: string) {
	const state = visibleScreens.get(tabId);
	return state?.artifactRevisionId === artifactRevisionId ? state : undefined;
}
