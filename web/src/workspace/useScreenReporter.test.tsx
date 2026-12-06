import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ScreenReport } from "../../../api/domains/dialogue/contracts";
import { useScreenObservation } from "../domains/toolchain-artifacts/screen-observation";
import {
	SCREEN_REPORT_DEBOUNCE_MS,
	SCREEN_REPORT_HEARTBEAT_MS,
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
