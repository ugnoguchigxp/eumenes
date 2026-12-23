import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import type { ScreenReport } from "../../../api/domains/dialogue/contracts";
import {
	useScreenObservation,
	useViewportConfirmed,
	type PublicScreenState,
} from "../domains/toolchain-artifacts/screen-observation";
import {
	SCREEN_REPORT_DEBOUNCE_MS,
	SCREEN_REPORT_HEARTBEAT_MS,
	confirmedViewing,
	useScreenReporter,
} from "./useScreenReporter";

const revisionId = "artifact:othello.board@2";
const tab = {
	kind: "toolchain",
	id: "tab-othello",
	artifactRevisionId: revisionId,
} as never;

function Screen({ revision, shown }: { revision: number; shown: boolean }) {
	useScreenObservation("tab-othello", shown, {
		artifactRevisionId: revisionId,
		adapterRef: "adapter:othello@1",
		phase: "ready",
		contentRevision: revision,
	});
	return null;
}

function Host(props: {
	client: {
		reportScreen: (id: string, report: ScreenReport) => Promise<unknown>;
	};
	revision: number;
	shown: boolean;
}) {
	useScreenReporter(props.client as never, "main", props.shown ? tab : null);
	return <Screen revision={props.revision} shown={props.shown} />;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

it("flushes the exact visible selection on send, waiting for acceptance and discarding failed or displaced references", async () => {
	const sessionId = crypto.randomUUID();
	const reports: ScreenReport[] = [];
	const pending: ReturnType<
		typeof Promise.withResolvers<{ accepted: boolean }>
	>[] = [];
	const client = {
		reportScreen: async (_id: string, report: ScreenReport) => {
			reports.push(report);
			const p = Promise.withResolvers<{ accepted: boolean }>();
			pending.push(p);
			return p.promise;
		},
	};
	const hook = renderHook(
		(focus: string) => {
			const read = useScreenReporter(client, "main", tab);
			useScreenObservation("tab-othello", true, {
				artifactRevisionId: revisionId,
				phase: "ready",
				selection: "selected",
				sessionId,
				focus,
				contentRevision: 1,
			});
			return read;
		},
		{ initialProps: "a" },
	);
	const first = hook.result.current()!;
	expect(first).toMatchObject({ sessionId, sequence: 1, focus: "a" });
	expect(reports).toEqual([{ screen: first }]);
	const received = vi.fn();
	const waiting = confirmedViewing({ screen: first }).then(received);
	await act(() => vi.advanceTimersByTimeAsync(0));
	expect(received).not.toHaveBeenCalled();
	expect(hook.result.current()).toBe(first);
	pending[0]!.resolve({ accepted: true });
	await waiting;
	expect(received).toHaveBeenCalledWith({ screen: first });
	hook.rerender("b");
	const second = hook.result.current()!;
	expect(second).toMatchObject({ sessionId, sequence: 2, focus: "b" });
	const displaced = confirmedViewing({ screen: second });
	hook.rerender("c");
	pending[1]!.resolve({ accepted: true });
	expect((await displaced)?.screen?.focus).toBeUndefined();
	const third = hook.result.current()!;
	const failed = confirmedViewing({ screen: third });
	pending[2]!.resolve({ accepted: false });
	const unsafe = (await failed)?.screen;
	expect(unsafe?.selection).toBe("error");
	expect(unsafe).not.toHaveProperty("focus");
	expect(unsafe).not.toHaveProperty("contentRevision");
	const retry = hook.result.current()!;
	expect(retry).toMatchObject({ sessionId, sequence: 4, focus: "c" });
	pending[3]!.resolve({ accepted: true });
	await act(() => vi.advanceTimersByTimeAsync(SCREEN_REPORT_HEARTBEAT_MS));
	expect(hook.result.current()).toMatchObject({
		sessionId,
		sequence: 5,
		focus: "c",
	});
	expect(await confirmedViewing({ screen: retry })).toEqual({ screen: retry });
});

it("waits for a loading selection to be reported and cannot transfer a pending send to another click", async () => {
	const sessionId = crypto.randomUUID();
	const reports: ScreenReport[] = [];
	const client = {
		reportScreen: async (_id: string, report: ScreenReport) => {
			reports.push(report);
			return { accepted: true };
		},
	};
	const choice = Symbol();
	const view = renderHook(
		({ localSelection, ready }: { localSelection: symbol; ready: boolean }) => {
			useScreenObservation("tab-othello", true, {
				artifactRevisionId: revisionId,
				phase: "ready",
				sessionId,
				localSelection,
				...(ready
					? {
							selection: "selected" as const,
							focus: "ready_ref",
							contentRevision: 2,
						}
					: { selection: "loading" as const }),
			});
			return useScreenReporter(client, "main", tab);
		},
		{ initialProps: { localSelection: choice, ready: false } },
	);
	const done = vi.fn();
	const first = confirmedViewing({ screen: view.result.current()! }).then(done);
	await act(() => vi.advanceTimersByTimeAsync(0));
	expect(done).not.toHaveBeenCalled();
	view.rerender({ localSelection: choice, ready: true });
	await act(() => vi.advanceTimersByTimeAsync(0));
	await first;
	expect(done).toHaveBeenCalledWith(reports.at(-1));
	expect(reports.at(-1)).toMatchObject({
		screen: { sessionId, sequence: 2, focus: "ready_ref" },
	});
	for (const report of reports)
		expect(report).not.toHaveProperty("screen.localSelection");
	view.rerender({ localSelection: Symbol(), ready: false });
	const changed = confirmedViewing({ screen: view.result.current()! });
	view.rerender({ localSelection: Symbol(), ready: true });
	await act(() => vi.advanceTimersByTimeAsync(0));
	expect((await changed)?.screen?.selection).toBe("error");
	view.rerender({ localSelection: Symbol(), ready: false });
	const expired = confirmedViewing({ screen: view.result.current()! });
	await act(() => vi.advanceTimersByTimeAsync(SCREEN_REPORT_HEARTBEAT_MS));
	expect((await expired)?.screen?.selection).toBe("error");
});

it("only confirms the latest visible viewport after the server accepts its report", async () => {
	const reports: ReturnType<
		typeof Promise.withResolvers<{ accepted: boolean }>
	>[] = [];
	const client = {
		reportScreen: () => {
			const pending = Promise.withResolvers<{ accepted: boolean }>();
			reports.push(pending);
			return pending.promise;
		},
	};
	const viewId = crypto.randomUUID();
	function Studio({
		comparing,
		revision = 1,
	}: {
		comparing: boolean;
		revision?: number;
	}) {
		useScreenReporter(client, "main", tab);
		const viewport: PublicScreenState["viewport"] = {
			sceneId: "a".repeat(32),
			viewId,
			archived: false,
			comparing,
			position: [0, -1, 0],
			target: [0, 0, 0],
			right: [1, 0, 0],
		};
		useScreenObservation("tab-othello", true, {
			artifactRevisionId: revisionId,
			phase: "ready",
			contentRevision: revision,
			viewport,
		});
		return (
			<button
				type="button"
				disabled={!useViewportConfirmed(viewport, revision)}
			>
				write
			</button>
		);
	}
	const screen = render(<Studio comparing={false} />);
	await act(() => vi.advanceTimersByTimeAsync(0));
	screen.rerender(<Studio comparing />);
	await act(() => vi.advanceTimersByTimeAsync(0));
	expect(reports).toHaveLength(2);
	const write = screen.getByRole("button") as HTMLButtonElement;
	expect(write.disabled).toBe(true);
	await act(async () => reports[1]!.resolve({ accepted: true }));
	expect(write.disabled).toBe(false);
	await act(async () => reports[0]!.resolve({ accepted: true }));
	expect(write.disabled).toBe(false);
	screen.rerender(<Studio comparing revision={2} />);
	expect(write.disabled).toBe(true);
	await act(() => vi.advanceTimersByTimeAsync(0));
	await act(async () => reports[2]!.resolve({ accepted: true }));
	expect(write.disabled).toBe(false);
	screen.rerender(<Studio comparing={false} />);
	expect(write.disabled).toBe(true);
});

it("tells the backend the shown screen once per change, again while shown, and that it closed", async () => {
	const reports: ScreenReport[] = [];
	const client = {
		reportScreen: vi.fn(async (_id: string, report: ScreenReport) => {
			reports.push(report);
			return { accepted: true };
		}),
	};
	const view = render(<Host client={client} revision={1} shown />);
	await act(() => vi.advanceTimersByTimeAsync(SCREEN_REPORT_DEBOUNCE_MS));
	expect(reports).toHaveLength(1);
	const first = reports[0]!;
	expect(first).toMatchObject({
		screen: {
			artifactRevisionId: revisionId,
			phase: "ready",
			contentRevision: 1,
			sequence: 1,
		},
	});
	// The private adapter ref stays in the browser.
	expect(JSON.stringify(first)).not.toContain("adapter:othello@1");
	expect(client.reportScreen).toHaveBeenCalledWith("main", first);
	// A render that changes nothing tells nothing; a new revision is told once.
	view.rerender(<Host client={client} revision={1} shown />);
	await act(() => vi.advanceTimersByTimeAsync(SCREEN_REPORT_DEBOUNCE_MS));
	expect(reports).toHaveLength(1);
	view.rerender(<Host client={client} revision={2} shown />);
	await act(() => vi.advanceTimersByTimeAsync(SCREEN_REPORT_DEBOUNCE_MS));
	expect(reports).toHaveLength(2);
	expect(reports[1]).toMatchObject({
		screen: { contentRevision: 2, sequence: 2 },
	});
	await act(() => vi.advanceTimersByTimeAsync(SCREEN_REPORT_HEARTBEAT_MS));
	expect(reports).toHaveLength(3);
	expect(reports[2]).toMatchObject({
		screen: { contentRevision: 2, sequence: 3 },
	});
	view.rerender(<Host client={client} revision={2} shown={false} />);
	await act(() => vi.advanceTimersByTimeAsync(SCREEN_REPORT_DEBOUNCE_MS));
	const sessionId = (first as { screen: { sessionId: string } }).screen
		.sessionId;
	expect(reports.at(-1)).toEqual({ closed: { sessionId, sequence: 4 } });
	// Nothing shown: no heartbeat.
	await act(() => vi.advanceTimersByTimeAsync(SCREEN_REPORT_HEARTBEAT_MS));
	expect(reports).toHaveLength(4);
	view.rerender(<Host client={client} revision={2} shown />);
	await act(() => vi.advanceTimersByTimeAsync(0));
	const reopened = reports.at(-1);
	expect(reopened).toMatchObject({ screen: { sequence: 1 } });
	expect(
		reopened && "screen" in reopened && reopened.screen.sessionId,
	).not.toBe(sessionId);
});
