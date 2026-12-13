import { useEffect, useLayoutEffect, useRef } from "react";
import type { EumenesClient } from "../../../client";
import type { ScreenReport } from "../../../api/domains/dialogue/contracts";
import type { useArtifactWorkspace } from "../domains/artifact";
import {
	onScreenObservation,
	readScreenState,
	confirmViewport,
	viewportKey,
} from "../domains/toolchain-artifacts/screen-observation";

type ActiveTab = ReturnType<typeof useArtifactWorkspace>["active"];

/** Changes of a screen within this window are told once. */
export const SCREEN_REPORT_DEBOUNCE_MS = 200;
/** A shown screen is told again this often, so the backend knows it is still in front of the user. */
export const SCREEN_REPORT_HEARTBEAT_MS = 30_000;

/**
 * Tells the backend the registered screen the user sees now (its public state only: phase, shown revision,
 * selection), whenever it changes and every 30 seconds while shown, and that it closed when none is shown. The
 * conversation then knows the screen in notices and its own turns too, not only in what the user sends.
 */
export function useScreenReporter(
	client: Pick<EumenesClient, "reportScreen">,
	conversationId: string,
	active: ActiveTab,
) {
	const tab = useRef(active);
	const schedule = useRef<() => void>(() => {});
	useLayoutEffect(() => {
		tab.current = active;
		schedule.current();
	}, [active]);
	useEffect(() => {
		let sessionId = crypto.randomUUID();
		let sequence = 0;
		let last = "";
		let shownTab: string | undefined;
		let lastViewport: string | undefined;
		let disposed = false;
		let lastPhase:
			NonNullable<ReturnType<typeof readScreenState>>["phase"] | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const observe = () => {
			const current = tab.current;
			if (current?.kind !== "toolchain") return undefined;
			const state = readScreenState(current.id, current.artifactRevisionId);
			if (!state) return undefined;
			const { adapterRef: _adapterRef, ...publicState } = state;
			return publicState;
		};
		const send = (again: boolean) => {
			const state = observe();
			const currentTab = state ? tab.current?.id : undefined;
			if (shownTab && shownTab !== currentTab) {
				void client
					.reportScreen(conversationId, {
						closed: { sessionId, sequence: sequence + 1 },
					})
					.catch(() => {});
				sessionId = crypto.randomUUID();
				sequence = 0;
				last = "";
			}
			shownTab = currentTab;
			lastPhase = state?.phase;
			const viewport = viewportKey(state?.viewport, state?.contentRevision);
			if (viewport !== lastViewport || !state) confirmViewport(undefined);
			lastViewport = viewport;
			if (!state) return;
			const key = JSON.stringify(state);
			if (!again && key === last) return;
			last = key;
			sequence += 1;
			const report: ScreenReport = {
				screen: {
					...state,
					sessionId,
					sequence,
					observedAt: new Date().toISOString(),
				},
			};
			// Best effort: a lost report is replaced by the next change or heartbeat.
			const sent = sequence;
			const session = sessionId;
			void client
				.reportScreen(conversationId, report)
				.then(({ accepted }) => {
					if (
						!disposed &&
						session === sessionId &&
						sent === sequence &&
						accepted
					)
						confirmViewport(viewport);
				})
				.catch(() => {});
		};
		schedule.current = () => {
			clearTimeout(timer);
			const state = observe();
			const changed =
				(state ? tab.current?.id : undefined) !== shownTab ||
				viewportKey(state?.viewport, state?.contentRevision) !== lastViewport ||
				state?.phase !== lastPhase;
			timer = setTimeout(
				() => send(false),
				changed ? 0 : SCREEN_REPORT_DEBOUNCE_MS,
			);
		};
		const stop = onScreenObservation(() => schedule.current());
		schedule.current();
		const heartbeat = setInterval(() => {
			if (shownTab) send(true);
		}, SCREEN_REPORT_HEARTBEAT_MS);
		return () => {
			disposed = true;
			confirmViewport(undefined);
			stop();
			clearTimeout(timer);
			clearInterval(heartbeat);
			schedule.current = () => {};
			if (shownTab)
				void client
					.reportScreen(conversationId, {
						closed: { sessionId, sequence: sequence + 1 },
					})
					.catch(() => {});
		};
	}, [client, conversationId]);
}
