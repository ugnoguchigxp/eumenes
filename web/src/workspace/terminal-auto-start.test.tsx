import { ArtifactRenderer, type TerminalsResource } from "@eumenes/artifact-ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import bundle from "../../../api/domains/capabilities/bundles/terminals-screen.bundle.json";
import { artifactDefinitionV1 } from "../../../api/domains/capabilities/contracts";
import { createClient } from "../../../client";
import { terminalsWebAdapter } from "../domains/terminals/toolchain-adapter";
import { ToolchainArtifactHost } from "../domains/toolchain-artifacts/ToolchainArtifactHost";
import { queryRoots } from "../queryKeys";

// The panes themselves are xterm, which jsdom cannot draw; this test is about when a session starts.
vi.mock("@eumenes/design-system", async (original) => ({
	...(await original<typeof import("@eumenes/design-system")>()),
	TerminalWorkspace: ({
		panes,
		message,
		onRetry,
	}: {
		panes: Array<{ id: string }>;
		message?: string;
		onRetry?: () => void;
	}) => (
		<div>
			{message && (
				<div role="alert">
					<span>{message}</span>
					{onRetry && (
						<button type="button" onClick={onRetry}>
							再試行
						</button>
					)}
				</div>
			)}
			<ul>
				{panes.map((pane) => (
					<li key={pane.id}>{pane.id}</li>
				))}
			</ul>
		</div>
	),
}));

afterEach(cleanup);

const definition = JSON.stringify({
	view: "terminal-workspace",
	source: "terminals",
	title: "Claude Code",
});
const empty: TerminalsResource = {
	kind: "terminal-workspace",
	revision: 1,
	available: true,
	sessions: [],
};

test("an open screen starts a session again when the backend loses its sessions, once per loss", async () => {
	const artifact = artifactDefinitionV1.parse(bundle.artifacts[0]);
	const artifactRevisionId = `artifact:${artifact.id}@${artifact.revision}`;
	const client = createClient("http://127.0.0.1", "fixture-token");
	const cache = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const previous = {
		id: "11111111-1111-4111-8111-111111111111",
		title: "Claude Code 1",
		owner: "direct",
		mode: "work" as const,
		status: "running" as const,
		run: 1,
		startedAt: "2026-12-06T00:00:00.000Z",
	};
	const replacement = {
		...previous,
		id: "22222222-2222-4222-8222-222222222222",
	};
	let workspace = {
		available: true,
		revision: 9,
		limit: 4,
		requests: 0,
		sessions: [previous],
	};
	vi.spyOn(client, "toolchainArtifact").mockResolvedValue({
		artifact,
		artifactRevisionId,
		digest: "test",
		scopeRef: "scope:main",
	});
	vi.spyOn(client, "toolchainArtifactSource").mockImplementation(async () => ({
		revision: workspace.revision,
		data: workspace,
	}));
	const pendingStart = Promise.withResolvers<typeof replacement>();
	const start = vi
		.spyOn(client, "startTerminal")
		.mockImplementation(async () => {
			const session = await pendingStart.promise;
			workspace = {
				...workspace,
				revision: workspace.revision + 1,
				sessions: [session],
			};
			return session;
		});
	const reloadEmptyWorkspace = async (revision: number) => {
		workspace = { ...workspace, revision, sessions: [] };
		await act(async () => {
			await cache.refetchQueries({ queryKey: [queryRoots.terminals] });
		});
	};
	render(
		<QueryClientProvider client={cache}>
			<ToolchainArtifactHost
				client={client}
				adapters={
					new Map([[terminalsWebAdapter.adapterRef, terminalsWebAdapter]])
				}
				artifactId="claude-code"
				artifactRevisionId={artifactRevisionId}
			/>
		</QueryClientProvider>,
	);
	await screen.findByText(`${previous.id}:${previous.run}`);
	expect(start).not.toHaveBeenCalled();

	await reloadEmptyWorkspace(0);
	await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
	await reloadEmptyWorkspace(1);
	expect(start).toHaveBeenCalledTimes(1);

	pendingStart.resolve(replacement);
	await screen.findByText(`${replacement.id}:${replacement.run}`);
	expect(start).toHaveBeenCalledTimes(1);
	expect(screen.queryByRole("alert")).toBeNull();
});

test("a refused start is not retried while the screen stays open", async () => {
	const dispatch = vi.fn(async (_event: { action: string }) => ({
		status: "rejected" as const,
		message: "Claude Code の端末の上限です。",
	}));
	const rendered = render(
		<ArtifactRenderer
			definition={definition}
			runtime={{
				snapshot: { terminals: empty },
				dispatch,
				openTerminal: () => ({
					output: { subscribe: () => () => {} },
					input: () => {},
					resize: () => {},
				}),
			}}
		/>,
	);
	await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));
	rendered.rerender(
		<ArtifactRenderer
			definition={definition}
			runtime={{
				snapshot: { terminals: { ...empty, revision: 2 } },
				dispatch,
				openTerminal: () => ({
					output: { subscribe: () => () => {} },
					input: () => {},
					resize: () => {},
				}),
			}}
		/>,
	);
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(dispatch).toHaveBeenCalledTimes(1);
});

test("a refused start offers retry and clears its alert once a session appears", async () => {
	const dispatch = vi
		.fn()
		.mockResolvedValueOnce({
			status: "rejected" as const,
			message: "Claude Code の作業フォルダーが使用中です。",
		})
		.mockResolvedValueOnce({
			status: "accepted" as const,
			message: "",
		});
	const runtime = (resource: TerminalsResource) => ({
		snapshot: { terminals: resource },
		dispatch,
		openTerminal: () => ({
			output: { subscribe: () => () => {} },
			input: () => {},
			resize: () => {},
		}),
	});
	const rendered = render(
		<ArtifactRenderer definition={definition} runtime={runtime(empty)} />,
	);
	await waitFor(() =>
		expect(screen.getByRole("alert").textContent).toContain(
			"Claude Code の作業フォルダーが使用中です。",
		),
	);
	fireEvent.click(screen.getByRole("button", { name: "再試行" }));
	await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(2));

	rendered.rerender(
		<ArtifactRenderer
			definition={definition}
			runtime={runtime({
				...empty,
				revision: 2,
				sessions: [
					{ id: "t1", title: "Claude Code", status: "running", run: 1 },
				],
			})}
		/>,
	);
	await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
