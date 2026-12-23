import { useLayoutEffect } from "react";
import type { ScreenObservation } from "../../../../api/domains/dialogue/contracts";

type Opening = {
	/** A screen issuing short-lived target references binds them to this opening. */
	sessionId?: string;
	/** Local only. Distinguishes two consecutive selections while their details are still loading. */
	localSelection?: symbol;
};
export type PublicScreenState = Pick<
	ScreenObservation,
	"selection" | "activity" | "contentRevision" | "dirty" | "focus"
> &
	Opening;
type MountedState = Omit<
	ScreenObservation,
	"sessionId" | "sequence" | "observedAt"
> &
	Opening & { adapterRef?: string };
const visibleScreens = new Map<string, MountedState>();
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
