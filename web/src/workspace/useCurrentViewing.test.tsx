import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, test, vi } from "bun:test";
import {
	createWebAdapterRegistry,
	type WebArtifactAdapter,
} from "../domains/toolchain-artifacts/registry";
import { queryRoots } from "../queryKeys";
import { useCurrentViewing } from "./useCurrentViewing";
import { useScreenObservation } from "../domains/toolchain-artifacts/screen-observation";

afterEach(cleanup);
const client = { reportScreen: vi.fn(async () => ({ accepted: true })) };

const shown = vi.fn<() => string | null>(() => null);
const adapter = {
	adapterRef: "adapter:test@1",
	useArtifact: () => {
		throw new Error("not rendered here");
	},
	viewing: shown,
} as unknown as WebArtifactAdapter;
const adapters = createWebAdapterRegistry([adapter]);
const toolchainTab = (artifactRevisionId: string) =>
	({
		id: "t",
		kind: "toolchain",
		title: "画面",
		artifactRevisionId,
	}) as const;

/** The resource a message sent from this tab would name. */
function mount(active: Parameters<typeof useCurrentViewing>[3]) {
	const cache = new QueryClient();
	cache.setQueryData(
		[queryRoots.toolchainArtifacts, "id", "list"],
		[
			{
				artifactRevisionId: "artifact:test.screen@1",
				adapterRef: adapter.adapterRef,
			},
		],
	);
	// A saved item's own query under the same root is not the catalog.
	cache.setQueryData([queryRoots.toolchainArtifacts, "id", "item"], [{}]);
	const notSpecialist = () => undefined;
	const view = renderHook(
		() => useCurrentViewing(client, "main", notSpecialist, active, adapters),
		{
			wrapper: ({ children }: PropsWithChildren) => (
				<QueryClientProvider client={cache}>{children}</QueryClientProvider>
			),
		},
	);
	return () => {
		const viewing = view.result.current();
		return viewing && "resource" in viewing ? viewing.resource : null;
	};
}

test("the visible registered screen's viewing() names what is shown, read when called", () => {
	shown.mockReturnValue("eumenes://image/i1");
	const view = mount(toolchainTab("artifact:test.screen@1"));
	expect(view()).toBe("eumenes://image/i1");
	shown.mockReturnValue(null);
	expect(view()).toBeNull();
});

test("a tab whose artifact has no adapter in the catalog, or no tab, names nothing", () => {
	shown.mockReturnValue("eumenes://image/i1");
	expect(mount(toolchainTab("artifact:other@1"))()).toBeNull();
	expect(mount(null)()).toBeNull();
	expect(
		mount({
			id: "m",
			kind: "markdown",
			title: "m",
			content: "",
		})(),
	).toBeNull();
});

test("an OpenUI tab that is not a screen of resources names nothing", () => {
	expect(
		mount({
			id: "other",
			kind: "openui",
			title: "x",
			definition: "{}",
		})(),
	).toBeNull();
});

test("the specialist's saved work still wins the message's viewing, then the recognition still", () => {
	const saved = { artifactRevisionId: "artifact:timer@1", targetRef: "t1" };
	const specialist = vi.fn(() => saved);
	const wrapper = ({ children }: PropsWithChildren) => (
		<QueryClientProvider client={new QueryClient()}>
			{children}
		</QueryClientProvider>
	);
	const view = renderHook(
		() =>
			useCurrentViewing(
				client,
				"main",
				specialist,
				toolchainTab("artifact:other@1"),
			),
		{ wrapper },
	);
	expect(view.result.current()).toEqual({ ...saved, screen: null });
	const none = renderHook(
		() =>
			useCurrentViewing(client, "main", () => undefined, {
				...toolchainTab("artifact:object-recognition.workspace@1"),
				targetRef: "still-1",
			}),
		{ wrapper },
	);
	expect(none.result.current()).toEqual({
		artifactRevisionId: "artifact:object-recognition.workspace@1",
		targetRef: "still-1",
		screen: null,
	});
});

test("a document adapter exposes its current target to collaborator handover, while other resources keep their URI", () => {
	const cache = new QueryClient();
	cache.setQueryData(
		[queryRoots.toolchainArtifacts, "id", "list"],
		[
			{
				artifactRevisionId: "artifact:test.screen@1",
				adapterRef: adapter.adapterRef,
			},
		],
	);
	const target = {
		artifactRevisionId: "artifact:test.screen@1",
		targetRef: "document-1",
	};
	adapter.viewingTarget = () => target;
	const view = renderHook(
		() =>
			useCurrentViewing(
				client,
				"main",
				() => undefined,
				toolchainTab("artifact:test.screen@1"),
				adapters,
			),
		{
			wrapper: ({ children }: PropsWithChildren) => (
				<QueryClientProvider client={cache}>{children}</QueryClientProvider>
			),
		},
	);
	expect(view.result.current()).toEqual({ ...target, screen: null });
	delete adapter.viewingTarget;
	shown.mockReturnValue("eumenes://image/image-1");
	expect(view.result.current()).toEqual({
		resource: "eumenes://image/image-1",
		screen: null,
	});
	cache.clear();
});

test("sending reads the visible render once and disabling the screen removes its observation", () => {
	const cache = new QueryClient();
	const tab = toolchainTab("artifact:test.screen@1");
	const wrapper = ({ children }: PropsWithChildren) => (
		<QueryClientProvider client={cache}>{children}</QueryClientProvider>
	);
	const initialProps: { visible: boolean; phase: "loading" | "ready" } = {
		visible: true,
		phase: "loading",
	};
	const view = renderHook(
		({ visible, phase }) => {
			useScreenObservation(tab.id, visible, {
				artifactRevisionId: tab.artifactRevisionId,
				phase,
			});
			return useCurrentViewing(
				client,
				"main",
				() => undefined,
				visible ? tab : null,
				adapters,
			);
		},
		{ wrapper, initialProps },
	);
	const sent = view.result.current();
	expect(sent).toMatchObject({ screen: { phase: "loading", sequence: 1 } });
	view.rerender({ visible: true, phase: "ready" });
	expect(view.result.current()).toMatchObject({
		screen: { phase: "ready", sequence: 2 },
	});
	expect(sent?.screen?.phase).toBe("loading");
	view.rerender({ visible: false, phase: "ready" });
	expect(view.result.current()).toEqual({ screen: null });
});
