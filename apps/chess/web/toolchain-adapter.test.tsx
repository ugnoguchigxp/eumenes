import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import type { PropsWithChildren } from "react";
import type { AdapterHostContext } from "../../../web/src/domains/toolchain-artifacts/registry";
import { chessWebAdapter } from "./toolchain-adapter";

afterEach(cleanup);

test("the screen reports the game revision it draws, and stops vouching for it after a failed reload", async () => {
	const artifactRevisionId = "artifact:chess.board@1";
	const game = { kind: "chess-board", revision: 3, board: [] };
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
	const hook = renderHook(() => chessWebAdapter.useArtifact(context), {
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
				eventAction: "chess-move",
				source: "chess",
				operationId: "chess.move",
				inputSchemaRef: "schema:chess-move@1",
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
			{ expectedRevision: "3", move: "e2e4" },
		);
	});
	// The last board stays on screen, but its revision is no longer reported as current.
	await waitFor(() => expect(hook.result.current.screenState).toEqual({}));
	expect(hook.result.current.phase.kind).toBe("ready");
	expect(hook.result.current.snapshot.chess).toMatchObject({
		revision: 3,
		agentName: "Eumenes",
	});
	cache.clear();
});

test("uses the configured agentName in snapshot and rejection messages, falling back to Eumenes", async () => {
	const artifactRevisionId = "artifact:chess.board@1";
	const game = { kind: "chess-board", revision: 1, board: [] };
	let agentName = "光";
	const client = {
		identity: crypto.randomUUID(),
		toolchainArtifactSource: vi.fn(async () => ({ data: game })),
		settings: vi.fn(async () => ({ general: { agentName } })),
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
	const hook = renderHook(() => chessWebAdapter.useArtifact(context), {
		wrapper,
	});
	await waitFor(() =>
		expect(hook.result.current.snapshot.chess).toMatchObject({
			agentName: "光",
		}),
	);
	expect(
		hook.result.current.describeRejection?.("chess_not_opponent_turn", []),
	).toBe(
		"光の番ではないため、考え直しを頼めません。最新の盤面を読み込みました。",
	);
	expect(
		hook.result.current.describeRejection?.("chess_opponent_unavailable", []),
	).toBe(
		"今は光を相手にした対局を始められません。相手をAIにして始めてください。",
	);
	cache.clear();

	agentName = "   ";
	const client2 = {
		identity: crypto.randomUUID(),
		toolchainArtifactSource: vi.fn(async () => ({ data: game })),
		settings: vi.fn(async () => ({ general: { agentName } })),
	};
	const cache2 = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const hook2 = renderHook(
		() =>
			chessWebAdapter.useArtifact({
				...context,
				client: client2,
			} as unknown as AdapterHostContext),
		{
			wrapper: ({ children }: PropsWithChildren) => (
				<QueryClientProvider client={cache2}>{children}</QueryClientProvider>
			),
		},
	);
	await waitFor(() => expect(client2.settings).toHaveBeenCalledOnce());
	await waitFor(() =>
		expect(hook2.result.current.snapshot.chess).toMatchObject({
			agentName: "Eumenes",
		}),
	);
	expect(
		hook2.result.current.describeRejection?.("chess_not_opponent_turn", []),
	).toBe(
		"Eumenesの番ではないため、考え直しを頼めません。最新の盤面を読み込みました。",
	);
	cache2.clear();
});
