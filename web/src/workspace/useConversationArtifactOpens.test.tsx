import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, test, vi } from "bun:test";
import type { EumenesClient } from "../../../client";
import { useArtifactWorkspace } from "../domains/artifact";
import { useToolchainArtifacts } from "../domains/toolchain-artifacts/launcher";
import { useConversationArtifactOpens } from "./useConversationArtifactOpens";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

test("the workspace opens each new completion once and checks the current publication", async () => {
	const loadedAt = Date.parse("2026-12-06T00:00:00.000Z");
	const now = vi.spyOn(Date, "now").mockReturnValue(loadedAt);
	const revisionId = "artifact:othello.board@1";
	let listedRevisionId = revisionId;
	const client = {
		identity: "artifact-open-test",
		toolchainArtifacts: async () => [
			{ artifactRevisionId: listedRevisionId, title: "オセロ" },
		],
	} as unknown as EumenesClient;
	const cache = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const notify = vi.fn();
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={cache}>{children}</QueryClientProvider>
	);
	const run = (
		id: string,
		updatedAt: number,
		status: "completed" | "running" = "completed",
	) => ({
		id,
		status,
		artifactOpenRevisionId: revisionId,
		updatedAt: new Date(updatedAt).toISOString(),
	});
	const useWorkspace = (runs: ReturnType<typeof run>[]) => {
		const workspace = useArtifactWorkspace();
		const launcher = useToolchainArtifacts(client, workspace.open);
		useConversationArtifactOpens(runs, launcher.openById, notify);
		return { workspace, launcher };
	};
	const past = run("past", loadedAt - 1000);
	const finished = run("current", loadedAt + 1000);
	const view = renderHook(useWorkspace, {
		wrapper,
		initialProps: [past, { ...finished, status: "running" }],
	});
	await waitFor(() =>
		expect(view.result.current.launcher.entries).toHaveLength(1),
	);
	expect(view.result.current.workspace.tabs).toHaveLength(0);
	view.rerender([past, finished]);
	await waitFor(() =>
		expect(view.result.current.workspace.active).toMatchObject({
			kind: "toolchain",
			artifactRevisionId: revisionId,
		}),
	);
	act(() =>
		view.result.current.workspace.close(
			view.result.current.workspace.active!.id,
		),
	);
	view.rerender([past, { ...finished }]);
	expect(view.result.current.workspace.tabs).toHaveLength(0);
	listedRevisionId = "artifact:othello.board@2";
	view.rerender([past, finished, run("retired", loadedAt + 2000)]);
	await waitFor(() =>
		expect(notify).toHaveBeenCalledWith("指定された画面を開けませんでした。"),
	);
	expect(view.result.current.workspace.tabs).toHaveLength(0);
	view.unmount();
	now.mockReturnValue(loadedAt + 3000);
	const reloaded = renderHook(useWorkspace, {
		wrapper,
		initialProps: [past, finished],
	});
	expect(reloaded.result.current.workspace.tabs).toHaveLength(0);
	expect(notify).toHaveBeenCalledTimes(1);
});
