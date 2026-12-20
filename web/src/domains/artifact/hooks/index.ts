import { useCallback, useReducer, useRef } from "react";
import {
	type ArtifactTab,
	emptyArtifactWorkspace,
	reduceArtifactWorkspace,
} from "../store";

export function useArtifactWorkspace() {
	const [state, dispatch] = useReducer(
		reduceArtifactWorkspace,
		undefined,
		emptyArtifactWorkspace,
	);
	return {
		...state,
		panelRef: useRef<HTMLElement>(null),
		active: state.tabs.find((tab) => tab.id === state.activeTabId) ?? null,
		open: useCallback(
			(tab: ArtifactTab) =>
				dispatch({
					type: "open",
					tab: { ...tab, openingId: crypto.randomUUID() },
				}),
			[],
		),
		select: useCallback(
			(tabId: string) => dispatch({ type: "select", tabId }),
			[],
		),
		setTarget: useCallback(
			(tabId: string, targetRef: string | undefined) =>
				dispatch({ type: "set-target", tabId, targetRef }),
			[],
		),
		close: useCallback(
			(tabId: string) => dispatch({ type: "close", tabId }),
			[],
		),
		closeAll: useCallback(() => dispatch({ type: "close-all" }), []),
	};
}
