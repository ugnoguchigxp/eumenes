import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import { useArtifactWorkspace } from "../domains/artifact";
import { useArtifactCapture } from "./useArtifactCapture";
import { useChatAttachments } from "./useChatAttachments";
import type { EumenesClient } from "../../../client";

vi.mock("../domains/settings", () => ({
	useSettings: () => ({ data: { revision: 1 } }),
}));
vi.mock("../media/use-image-library", () => ({
	useImageLibrary: () => ({}),
	libraryPickerItems: () => [],
	imageContentUrl: () => "",
}));
afterEach(cleanup);
type Catalog = Parameters<typeof useArtifactCapture>[2];
const workspace = "artifact:projects.workspace@2";
const document = "artifact:projects.document@1";
const board = "artifact:othello.board@2";
const catalog: Catalog = [
	{ artifactRevisionId: workspace, automaticCapture: false },
	{ artifactRevisionId: document, automaticCapture: false },
	{ artifactRevisionId: board },
];
const tab = (id: string) => ({
	id,
	artifactRevisionId: id,
	kind: "toolchain" as const,
	title: id,
});

test("unresolved, private and withdrawn registrations never offer a first image to typed or voice input", async () => {
	const client = {
		imageInput: vi.fn(async () => ({
			revision: 1,
			primary: { source: "codex-sdk", status: "supported" },
		})),
		uploadAttachment: vi.fn(),
	};
	const { result, rerender } = renderHook(
		({ entries }: { entries: Catalog }) => {
			const tabs = useArtifactWorkspace();
			const capture = useArtifactCapture(tabs, "main", entries);
			const draft = useChatAttachments(
				client as unknown as EumenesClient,
				"main",
				capture,
			);
			return { tabs, capture, draft };
		},
		{ initialProps: { entries: [] as Catalog } },
	);
	const hidden = () => {
		expect(result.current.capture.item).toBeUndefined();
		expect(result.current.capture.pending).toBe(false);
		expect(result.current.draft.voiceDraft.sendImages).toBeUndefined();
		expect(result.current.draft.preparing).toBe(false);
	};
	act(() => result.current.tabs.open(tab(workspace)));
	hidden();
	rerender({ entries: catalog });
	hidden();
	act(() => result.current.tabs.open(tab(document)));
	hidden();
	await act(async () => {
		await new Promise((resolve) => requestAnimationFrame(resolve));
	});
	hidden();
	expect(client.imageInput).not.toHaveBeenCalled();
	expect(client.uploadAttachment).not.toHaveBeenCalled();
	act(() => result.current.tabs.open(tab(board)));
	await waitFor(() => expect(result.current.capture.item?.name).toBe(board));
	const first = result.current.capture.item;
	rerender({ entries: [] });
	hidden();
	rerender({ entries: catalog });
	expect(result.current.capture.item).toBe(first);
	act(() => result.current.tabs.select(workspace));
	hidden();
	act(() => result.current.tabs.select(board));
	expect(result.current.capture.item).toBe(first);
	act(() => result.current.capture.finish());
	hidden();
	act(() => result.current.tabs.close(board));
	act(() => result.current.tabs.open(tab(board)));
	await waitFor(() => expect(result.current.capture.item?.name).toBe(board));
	expect(result.current.capture.item).not.toBe(first);
});
