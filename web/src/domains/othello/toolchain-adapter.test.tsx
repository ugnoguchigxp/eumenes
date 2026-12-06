import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { PropsWithChildren } from "react";
import type { AdapterHostContext } from "../toolchain-artifacts/registry";
import { othelloWebAdapter } from "./toolchain-adapter";

afterEach(cleanup);

test("the screen reports the game revision it draws, and stops vouching for it after a failed reload", async () => {
	const artifactRevisionId = "artifact:othello.board@1";
	const game = { kind: "othello-board", revision: 3, board: [] };
	const client = {
		identity: crypto.randomUUID(),
		toolchainArtifactSource: vi.fn(async () => ({ data: game })),
	};
	const cache = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const context = {
		client,
		artifactRevisionId,
		visible: true,
	} as unknown as AdapterHostContext;
	const wrapper = ({ children }: PropsWithChildren) => (
		<QueryClientProvider client={cache}>{children}</QueryClientProvider>
	);
	const hook = renderHook(() => othelloWebAdapter.useArtifact(context), {
		wrapper,
	});
	expect(hook.result.current.screenState).toEqual({});
	await waitFor(() => expect(hook.result.current.phase.kind).toBe("ready"));
	expect(hook.result.current.screenState).toEqual({ contentRevision: 3 });
	client.toolchainArtifactSource.mockRejectedValue(new Error("offline"));
	await act(async () => {
		await hook.result.current.settled(
			{
				actionId: "move",
				eventAction: "othello-move",
				source: "othello",
				operationId: "othello.move",
				inputSchemaRef: "schema:othello-move@1",
				effect: "write",
			},
			{
				version: 1,
				executionId: crypto.randomUUID(),
				artifactRevisionId,
				outcome: "completed",
				resultRefs: [],
				artifactRefs: [],
			},
			{ sent: 0, sentAt: 0 },
			{ expectedRevision: "3", cell: "d3" },
		);
	});
	// The last board stays on screen, but its revision is no longer reported as current.
	await waitFor(() => expect(hook.result.current.screenState).toEqual({}));
	expect(hook.result.current.phase.kind).toBe("ready");
	expect(hook.result.current.snapshot.othello).toMatchObject({ revision: 3 });
	cache.clear();
});
