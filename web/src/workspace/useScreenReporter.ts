import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { EumenesClient } from "../../../client";
import type {
	RunViewing,
	ScreenObservation,
	ScreenReport,
} from "../../../api/domains/dialogue/contracts";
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

// The send and report use one observation. Pending selections and receipts stay in the browser.
const receipts = new WeakMap<
	ScreenObservation,
	() => Promise<ScreenObservation | undefined>
>();
export async function confirmedViewing(
	viewing: RunViewing | undefined,
): Promise<RunViewing | undefined> {
	const screen = viewing?.screen;
	if (!screen) return viewing;
	const receipt = receipts.get(screen);
	if (!receipt) return viewing;
	const accepted = await receipt();
	if (accepted)
		return accepted === screen ? viewing : { ...viewing, screen: accepted };
	const { focus: _focus, contentRevision: _revision, ...rest } = screen;
	return { ...viewing, screen: { ...rest, selection: "error" } };
}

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
	const atSend = useRef<() => ScreenObservation | undefined>(() => undefined);
	const schedule = useRef<() => void>(() => {});
	useLayoutEffect(() => {
		tab.current = active;
		schedule.current();
	}, [active]);
	useEffect(() => {
		let sessionId: string = crypto.randomUUID();
		let sequence = 0;
		let last = "";
		let reported: ScreenObservation | undefined;
		let shownTab: string | undefined;
		let lastViewport: string | undefined;
		let disposed = false;
		let lastPhase:
			NonNullable<ReturnType<typeof readScreenState>>["phase"] | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const mounted = () => {
			const current = tab.current;
			if (current?.kind !== "toolchain") return undefined;
			return readScreenState(current.id, current.artifactRevisionId);
		};
		const observe = () => {
			const state = mounted();
			if (!state) return undefined;
			const {
				adapterRef: _adapterRef,
				localSelection: _local,
				...publicState
			} = state;
			return publicState;
		};
		const send = (again: boolean): ScreenObservation | undefined => {
			const state = observe();
			const currentTab = state
				? (tab.current?.openingId ?? tab.current?.id)
				: undefined;
			if (
				shownTab &&
				(shownTab !== currentTab ||
					(state?.sessionId && state.sessionId !== sessionId))
			) {
				void client
					.reportScreen(conversationId, {
						closed: { sessionId, sequence: sequence + 1 },
					})
					.catch(() => {});
				sessionId = crypto.randomUUID();
				sequence = 0;
				last = "";
				reported = undefined;
			}
			if (state?.sessionId) sessionId = state.sessionId;
			shownTab = currentTab;
			lastPhase = state?.phase;
			const viewport = viewportKey(state?.viewport, state?.contentRevision);
			if (viewport !== lastViewport || !state) confirmViewport(undefined);
			lastViewport = viewport;
			if (!state) return;
			const key = JSON.stringify(state);
			if (!again && key === last) return reported;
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
			reported = report.screen;
			const accepted = client
				.reportScreen(conversationId, report)
				.then(({ accepted }) => {
					if (
						!disposed &&
						session === sessionId &&
						sent === sequence &&
						accepted
					)
						confirmViewport(viewport);
					return accepted;
				})
				.catch(() => false);
			if (state.sessionId && state.focus)
				receipts.set(report.screen, async () => {
					if (!(await accepted) || disposed || sessionId !== session)
						return undefined;
					const visible = observe();
					return visible?.sessionId === session &&
						visible.focus === state.focus &&
						visible.contentRevision === state.contentRevision
						? report.screen
						: undefined;
				});
			void accepted.then((ok) => {
				if (!ok && session === sessionId && sent === sequence) last = "";
			});
			return reported;
		};
		atSend.current = () => {
			const screen = send(false);
			const choice = mounted()?.localSelection;
			if (!choice || screen?.selection !== "loading") return screen;
			// A send during a fetch belongs to this exact click, even across A → B → A.
			const waiting = { ...screen };
			receipts.set(waiting, async () => {
				const ready = await waitForSelection(() => {
					const current = mounted();
					if (disposed || current?.localSelection !== choice) return false;
					if (current.selection === "loading") return undefined;
					return !!current.focus;
				});
				if (!ready || disposed || mounted()?.localSelection !== choice) return;
				const shown = send(false);
				return shown && receipts.get(shown)?.();
			});
			return waiting;
		};
		schedule.current = () => {
			clearTimeout(timer);
			const state = observe();
			const changed =
				(state ? (tab.current?.openingId ?? tab.current?.id) : undefined) !==
					shownTab ||
				(!!state?.sessionId &&
					(state.sessionId !== sessionId || state.focus !== reported?.focus)) ||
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
			atSend.current = () => undefined;
			if (shownTab)
				void client
					.reportScreen(conversationId, {
						closed: { sessionId, sequence: sequence + 1 },
					})
					.catch(() => {});
		};
	}, [client, conversationId]);
	return useCallback(() => atSend.current(), []);
}

/** Check after the whole render commits. The cleanup of a layout effect briefly removes its state. */
function waitForSelection(check: () => boolean | undefined): Promise<boolean> {
	return new Promise((resolve) => {
		const finish = (value: boolean) => {
			stop();
			clearTimeout(timeout);
			resolve(value);
		};
		const read = () => {
			const ready = check();
			if (ready !== undefined) finish(ready);
		};
		const stop = onScreenObservation(() => queueMicrotask(read));
		const timeout = setTimeout(() => finish(false), SCREEN_REPORT_HEARTBEAT_MS);
		read();
	});
}
