import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "bun:test";
import type { EumenesClient } from "../../../../client";
import type {
	ProjectView,
	ProjectScreenInput,
	ProjectScreenReceipt,
} from "../../../../api/domains/projects/contracts";
import { useProjectScreen } from "./screen";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

it("ignores a late edition and releases the previous selection through loading, failure and reopening", async () => {
	vi.useFakeTimers();
	const pending: ReturnType<
		typeof Promise.withResolvers<ProjectScreenReceipt>
	>[] = [];
	const screen = vi.fn((_input: ProjectScreenInput, _signal?: AbortSignal) => {
		const promise = Promise.withResolvers<ProjectScreenReceipt>();
		pending.push(promise);
		return promise.promise;
	});
	const client = { projects: { screen } } as unknown as EumenesClient;
	const report = vi.fn();
	const document = (target: string): ProjectView => ({
		kind: "document",
		target,
		state: "current",
	});
	const mount = () =>
		renderHook(
			(view: ProjectView | undefined | null) =>
				useProjectScreen(
					client,
					"main",
					report,
					view,
					view?.kind === "document" ? view.target : "",
				),
			{ initialProps: document("plan-a") as ProjectView | undefined | null },
		);
	const hook = mount();
	const sessionId = screen.mock.calls[0]![0].sessionId;
	const first = report.mock.lastCall![0].localSelection;
	expect(report).toHaveBeenLastCalledWith({
		sessionId,
		localSelection: expect.any(Symbol),
		selection: "loading",
	});
	hook.rerender(document("plan-b"));
	const second = report.mock.lastCall![0].localSelection;
	expect(second).not.toBe(first);
	expect(screen.mock.calls[0]![1]?.aborted).toBe(true);
	expect(screen.mock.calls[1]![0]).toEqual({
		conversationId: "main",
		sessionId,
		generation: 2,
		view: document("plan-b"),
	});
	await act(async () =>
		pending[1]!.resolve({ focus: "b", contentRevision: 2 }),
	);
	await act(async () =>
		pending[0]!.resolve({ focus: "a", contentRevision: 1 }),
	);
	expect(report).toHaveBeenLastCalledWith({
		sessionId,
		localSelection: second,
		selection: "selected",
		focus: "b",
		contentRevision: 2,
	});
	hook.rerender(document("plan-b"));
	expect(screen).toHaveBeenCalledTimes(2);
	await act(() => vi.advanceTimersByTimeAsync(30_000));
	expect(screen.mock.calls[2]![0]).toEqual(screen.mock.calls[1]![0]);
	await act(async () => pending[2]!.reject(new Error("lost")));
	expect(report).toHaveBeenLastCalledWith({
		sessionId,
		localSelection: second,
		selection: "error",
	});
	hook.rerender(undefined);
	expect(report).toHaveBeenLastCalledWith({
		sessionId,
		localSelection: expect.any(Symbol),
		selection: "loading",
	});
	hook.rerender(document("plan-a"));
	expect(screen.mock.calls[3]![0].generation).toBe(4);
	hook.unmount();
	expect(screen.mock.calls[3]![1]?.aborted).toBe(true);
	mount();
	expect(screen.mock.calls[4]![0].sessionId).not.toBe(sessionId);
});
