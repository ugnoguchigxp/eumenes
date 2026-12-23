import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	act,
	cleanup,
	fireEvent,
	render,
	renderHook,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import { createClient, type EumenesClient } from "../../../../client";
import type { computeJobView } from "../../../../client/compute";
import { ApiError } from "../../../../client/transport";
import {
	createWebAdapterRegistry,
	type AdapterHostContext,
} from "../toolchain-artifacts/registry";
import { ToolchainArtifactHost } from "../toolchain-artifacts/ToolchainArtifactHost";
import { computeWebAdapter } from "./toolchain-adapter";

const revision = "artifact:compute.workspace@2";
const artifact: Awaited<
	ReturnType<EumenesClient["toolchainArtifact"]>
>["artifact"] = {
	kind: "artifact",
	id: "compute.workspace",
	revision: 2,
	title: "計算履歴",
	defaultVariant: "standard",
	variants: [
		{
			id: "standard",
			label: "標準",
			definition: {
				view: "compute-workspace",
				source: "compute",
				title: "計算履歴",
			},
		},
	],
	sourceBindings: [
		{
			source: "compute",
			adapterRef: computeWebAdapter.adapterRef,
			query: "query:compute.workspace@1",
			target: "none",
		},
	],
	actionBindings: [
		{
			actionId: "refresh",
			eventAction: "compute-refresh",
			source: "compute",
			inputSchemaRef: "builtin:emptyInput",
			effect: "local",
		},
		{
			actionId: "download",
			eventAction: "compute-download",
			source: "compute",
			inputSchemaRef: "schema:compute-download@1",
			effect: "local",
		},
	],
};
const adapters = createWebAdapterRegistry([computeWebAdapter]);

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

function savedJob(id: string): ReturnType<typeof computeJobView.parse> {
	return {
		id,
		state: "completed",
		stage: "completed",
		code: "result = 2",
		cancelRequested: false,
		progress: null,
		result: {
			value: 2,
			stdout: "",
			stderr: "",
			stdoutTruncated: false,
			stderrTruncated: false,
			artifacts: [],
		},
		error: null,
		artifactError: null,
		expiresAt: null,
		createdAt: 1,
		updatedAt: 1,
		revision: 1,
		artifacts: [],
	};
}

function historyClient(jobs: ReturnType<typeof savedJob>[]) {
	const client = createClient("http://127.0.0.1");
	return {
		...client,
		toolchainArtifact: async () => ({
			artifact,
			artifactRevisionId: revision,
			digest: "test",
			scopeRef: "scope:main",
		}),
		toolchainArtifactSource: vi.fn(async () => ({
			revision: 1,
			data: { jobs },
		})),
		toolchainMedia: vi.fn(),
		compute: {
			...client.compute,
			artifact: vi.fn(),
			job: vi.fn(async (id: string) => savedJob(id)),
		},
	};
}

function mount(jobs: ReturnType<typeof savedJob>[], targetRef?: string) {
	const client = historyClient(jobs);
	const hook = renderHook(
		({ target }) =>
			computeWebAdapter.useArtifact({
				client,
				visible: true,
				targetRef: target,
				artifactRevisionId: revision,
			} as unknown as AdapterHostContext),
		{ initialProps: { target: targetRef } },
	);
	return { client, hook };
}

function screenFor(client: ReturnType<typeof historyClient>) {
	const cache = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return (visible = true) => (
		<QueryClientProvider client={cache}>
			<ToolchainArtifactHost
				client={client}
				adapters={adapters}
				artifactRevisionId={revision}
				artifactId="compute-history"
				visible={visible}
			/>
		</QueryClientProvider>
	);
}

test("an initial history read can be retried from the same screen", async () => {
	const client = historyClient([savedJob(crypto.randomUUID())]);
	client.toolchainArtifactSource.mockRejectedValueOnce(new Error("offline"));
	render(screenFor(client)());
	await screen.findByRole("alert");
	expect(screen.queryByText("計算の履歴はありません。")).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "更新" }));
	await screen.findByRole("table");
	expect(screen.queryByRole("alert")).toBeNull();
});

test("a failed refresh keeps the selected result and the update button", async () => {
	const job = savedJob(crypto.randomUUID());
	const client = historyClient([job]);
	render(screenFor(client)());
	fireEvent.click(
		await screen.findByRole("button", {
			name: `計算 ${job.id.slice(0, 8)}を開く`,
		}),
	);
	client.toolchainArtifactSource.mockRejectedValueOnce(new Error("offline"));
	fireEvent.click(screen.getByRole("button", { name: "更新" }));
	await screen.findByRole("alert");
	expect(screen.queryByLabelText(`計算ID ${job.id}`)).not.toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "更新" }));
	await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
	expect(screen.queryByLabelText(`計算ID ${job.id}`)).not.toBeNull();
});

test("only the visible result requests its PNG and releases it when hidden", async () => {
	const jobs = ["recent.png", "older.png"].map((name) => ({
		...savedJob(crypto.randomUUID()),
		artifacts: [
			{
				id: crypto.randomUUID(),
				name,
				mime: "image/png" as const,
				bytes: 3,
				ready: true,
			},
		],
	}));
	const client = historyClient(jobs);
	const png = new Blob(["png"], { type: "image/png" });
	client.compute.artifact.mockResolvedValue(png);
	client.toolchainMedia.mockResolvedValue(png);
	vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:older");
	const revoke = vi.spyOn(URL, "revokeObjectURL");
	const view = screenFor(client);
	const { rerender } = render(view());
	await screen.findByRole("table");
	expect(client.compute.artifact).not.toHaveBeenCalled();
	expect(client.toolchainMedia).not.toHaveBeenCalled();
	const older = jobs[1]!;
	fireEvent.click(
		screen.getByRole("button", { name: `計算 ${older.id.slice(0, 8)}を開く` }),
	);
	await screen.findByRole("img", { name: "older.png" });
	expect(client.toolchainMedia).toHaveBeenCalledExactlyOnceWith(
		`/api/compute/jobs/${older.id}/artifacts/${older.artifacts[0]!.id}`,
		expect.any(AbortSignal),
	);
	client.toolchainArtifactSource.mockRejectedValueOnce(new Error("offline"));
	fireEvent.click(screen.getByRole("button", { name: "更新" }));
	await screen.findByRole("alert");
	await screen.findByRole("img", { name: "older.png" });
	expect(client.toolchainMedia).toHaveBeenCalledOnce();
	rerender(view(false));
	expect(revoke).toHaveBeenCalledWith("blob:older");
	expect(screen.queryByRole("img")).toBeNull();
});

test("history loads once and updates only when a read is requested", async () => {
	const { client, hook } = mount([]);
	await waitFor(() => expect(hook.result.current.phase.kind).toBe("ready"));
	expect(hook.result.current.snapshot.compute).toMatchObject({ jobs: [] });
	vi.useFakeTimers();
	await act(async () => vi.advanceTimersByTimeAsync(6000));
	expect(client.toolchainArtifactSource).toHaveBeenCalledTimes(1);
	await act(async () => {
		expect(
			await hook.result.current.local({} as never, {
				id: "refresh",
				source: "compute",
				revision: 1,
				action: "compute-refresh",
				values: {},
			}),
		).toMatchObject({ status: "accepted" });
	});
	expect(client.toolchainArtifactSource).toHaveBeenCalledTimes(2);
});

test("a preview failure leaves its saved result and authenticated download available", async () => {
	const job = savedJob(crypto.randomUUID());
	const png = {
		id: crypto.randomUUID(),
		name: "graph.png",
		mime: "image/png" as const,
		bytes: 8,
		ready: true,
	};
	const svg = {
		id: crypto.randomUUID(),
		name: "graph.svg",
		mime: "image/svg+xml" as const,
		bytes: 9,
		ready: true,
	};
	const client = historyClient([{ ...job, artifacts: [png, svg] }]);
	client.toolchainMedia.mockRejectedValueOnce(new Error("preview_unavailable"));
	const blob = new Blob(["test"], { type: "image/svg+xml" });
	client.compute.artifact.mockResolvedValueOnce(blob);
	const click = vi
		.spyOn(HTMLAnchorElement.prototype, "click")
		.mockImplementation(() => {});
	const createUrl = vi
		.spyOn(URL, "createObjectURL")
		.mockReturnValue("blob:saved-svg");
	render(screenFor(client)());
	fireEvent.click(
		await screen.findByRole("button", {
			name: `計算 ${job.id.slice(0, 8)}を開く`,
		}),
	);
	await waitFor(() => expect(client.toolchainMedia).toHaveBeenCalledOnce());
	expect(screen.queryByRole("img")).toBeNull();
	expect(screen.queryByLabelText(`計算ID ${job.id}`)).not.toBeNull();
	const file = screen.getByText(/graph\.svg/).closest("figure")!;
	fireEvent.click(within(file).getByRole("button", { name: "ダウンロード" }));
	await waitFor(() => expect(click).toHaveBeenCalledOnce());
	expect(client.compute.artifact).toHaveBeenCalledExactlyOnceWith(
		job.id,
		svg.id,
	);
	expect(createUrl).toHaveBeenCalledExactlyOnceWith(blob);
});

test("a saved URI opens and marks the exact result outside the history list", async () => {
	const recent = savedJob(crypto.randomUUID());
	const older = crypto.randomUUID();
	const { client, hook } = mount([recent], older);
	await waitFor(() =>
		expect(hook.result.current.snapshot.compute).toMatchObject({
			selectedJobId: older,
		}),
	);
	expect(client.compute.job).toHaveBeenCalledWith(
		older,
		expect.any(AbortSignal),
	);
	const root = document.createElement("section");
	root.className = "compute-workspace";
	const card = document.createElement("article");
	card.dataset.jobId = older;
	card.scrollIntoView = vi.fn();
	root.append(card);
	document.body.append(root);
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
	const focused = computeWebAdapter.focus?.(older);
	await vi.advanceTimersByTimeAsync(200);
	await expect(focused).resolves.toBe(true);
	expect(card.getAttribute("data-resource-focus")).toBe("true");
	expect(computeWebAdapter.viewing?.()).toBe(
		`eumenes://compute.result/${older}`,
	);
	await vi.advanceTimersByTimeAsync(2010);
	expect(card.hasAttribute("data-resource-focus")).toBe(false);

	vi.useRealTimers();
	client.compute.job.mockRejectedValueOnce(new Error("offline"));
	act(() => hook.result.current.refresh());
	await waitFor(() =>
		expect(hook.result.current.snapshot.compute).toMatchObject({
			loadError: expect.any(String),
			selectedJobId: older,
		}),
	);
});

test("a link only succeeds after its result has been drawn", async () => {
	const job = savedJob(crypto.randomUUID());
	const { hook } = mount([job], job.id);
	await waitFor(() => expect(hook.result.current.phase.kind).toBe("ready"));
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
	const focused = computeWebAdapter.focus?.(job.id);
	await vi.advanceTimersByTimeAsync(2_100);
	await expect(focused).resolves.toBe(false);
});

test("a denied individual read cannot focus a different or stale result", async () => {
	const recent = savedJob(crypto.randomUUID());
	const { client, hook } = mount([recent]);
	await waitFor(() => expect(hook.result.current.phase.kind).toBe("ready"));
	const unknown = crypto.randomUUID();
	client.compute.job.mockRejectedValueOnce(
		new ApiError(404, "compute_not_found"),
	);
	hook.rerender({ target: unknown });
	await waitFor(() => expect(client.compute.job).toHaveBeenCalled());
	await expect(computeWebAdapter.focus?.(unknown)).resolves.toBe(false);
	expect(computeWebAdapter.viewing?.()).toBeNull();
});
