import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { createClient } from "../../../../client";
import type { AdapterHostContext } from "../toolchain-artifacts/registry";
import { publishSelection } from "./selection";
import { parametric3dWebAdapter } from "./toolchain-adapter";

afterEach(() => {
	cleanup();
	publishSelection(null);
});

const revision = "artifact:parametric3d.workspace@2";
const part = {
	name: "post_1",
	size: [6, 6, 30],
	bboxMin: [0, 0, 0],
	bboxMax: [6, 6, 30],
	volume: 1080,
	watertight: true,
	tris: 12,
};
const studio = (version: number | undefined) => ({
	kind: "parametric3d",
	available: true,
	work: {
		workRef: "w1",
		title: "スマホ台座",
		revision: 4,
		savedRef: "p1",
		savedRevision: 3,
		dirty: true,
		busy: false,
		script: "post_1 = box(6, 6, 30)",
		inspect: { parts: [part], warnings: [] },
		rejected: null,
	},
	viewing: null,
	versions: {
		projectId: "p1",
		items: [{ version: 1, title: "スマホ台座", createdAt: 1, size: null }],
	},
	version:
		version === undefined
			? null
			: {
					projectId: "p1",
					version,
					title: "スマホ台座",
					createdAt: 1,
					script: "post_1 = box(6, 6, 30)",
					inspect: { parts: [part], warnings: [] },
				},
	history: [],
});

function mount() {
	const base = createClient("http://127.0.0.1");
	const source = vi.fn(
		async (
			_artifact: string,
			_source: string,
			_target?: string,
			_signal?: AbortSignal,
			params?: unknown,
		) => ({
			revision: 1,
			data: studio((params as { version?: number } | undefined)?.version),
		}),
	);
	const client = { ...base, toolchainArtifactSource: source };
	const cache = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={cache}>{children}</QueryClientProvider>
	);
	const hook = renderHook(
		() =>
			parametric3dWebAdapter.useArtifact({
				client,
				conversationId: "c1",
				visible: true,
				targetRef: undefined,
				setTargetRef: () => {},
				artifactRevisionId: revision,
			} as unknown as AdapterHostContext),
		{ wrapper },
	);
	return { hook, source };
}

test("the screen reads the conversation's draft and reports the selected draft part as its focus", async () => {
	const { hook, source } = mount();
	await waitFor(() => expect(hook.result.current.phase.kind).toBe("ready"));
	expect(source.mock.calls[0]?.[4]).toEqual({ conversationId: "c1" });
	expect(hook.result.current.screenState?.focus).toBeUndefined();
	act(() =>
		publishSelection({ targetKind: "works", targetId: "w1", part: "post_1" }),
	);
	expect(hook.result.current.screenState?.focus).toBe("post_1");
	// A part of a saved project is not the draft's.
	act(() =>
		publishSelection({
			targetKind: "projects",
			targetId: "p1",
			part: "post_1",
		}),
	);
	expect(hook.result.current.screenState?.focus).toBeUndefined();
});

test("showing a saved version reads it with the conversation and offers no focus", async () => {
	const { hook, source } = mount();
	await waitFor(() => expect(hook.result.current.phase.kind).toBe("ready"));
	const show = {
		actionId: "show-version",
		eventAction: "parametric3d-version",
		source: "parametric3d-studio",
		inputSchemaRef: "schema:parametric3d-version@1",
		effect: "local",
	} as const;
	const unknown = await hook.result.current.local(show, {
		values: { version: "9" },
	} as never);
	expect(unknown.status).toBe("rejected");
	await act(async () => {
		await hook.result.current.local(show, {
			values: { version: "1" },
		} as never);
	});
	await waitFor(() =>
		expect(source.mock.calls.at(-1)?.[4]).toEqual({
			conversationId: "c1",
			version: 1,
		}),
	);
	await waitFor(() =>
		expect(
			(
				hook.result.current.snapshot["parametric3d-studio"] as {
					shownVersion: { version: number } | null;
				}
			).shownVersion?.version,
		).toBe(1),
	);
	act(() =>
		publishSelection({ targetKind: "works", targetId: "w1", part: "post_1" }),
	);
	expect(hook.result.current.screenState?.focus).toBeUndefined();
	expect(
		hook.result.current.describeRejection?.("generation_in_progress", []),
	).toBe("担当の作業が終わってから戻せます。");
});
