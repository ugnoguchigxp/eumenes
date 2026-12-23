import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "bun:test";
import { ChatImageInput } from "./ChatImageInput";
import { ChatFilePreviews, ChatImagePreviews } from "./ChatAttachmentPreviews";
import type { WorkspaceState } from "./useWorkspace";

beforeEach(() => {
	// The menu re-places itself on resize; jsdom has no layout to observe.
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});
const images = [
	{ id: "a", title: "画像A", thumbnailUrl: "/api/images/a/content" },
	{ id: "b", title: "画像B", thumbnailUrl: "/api/images/b/content" },
	{ id: "c", title: "画像C", thumbnailUrl: "/api/images/c/content" },
];
function state(count = 0) {
	const attachments = {
		items: Array.from({ length: count }, (_, i) =>
			i === 0
				? { id: "0", source: { kind: "library", imageId: "c" } }
				: { id: String(i), source: { kind: "file" } },
		),
		busy: false,
		add: vi.fn(),
		addLibrary: vi.fn(),
		library: { images, loading: false, open: vi.fn(), refresh: vi.fn() },
		files: { items: [], busy: false, add: vi.fn() },
	};
	return {
		attachments,
		value: {
			attachments,
			submit: { isPending: false },
		} as unknown as WorkspaceState,
	};
}

test("cloud drafts keep their preview and remove action without the two static notices", () => {
	const s = state();
	const remove = vi.fn();
	Object.assign(s.attachments, {
		items: [{ id: "image", name: "写真.png", url: "blob:preview" }],
		capability: { primary: { source: "codex-sdk", status: "supported" } },
		remove,
	});
	const view = render(<ChatImagePreviews state={s.value} />);
	expect(screen.getByRole("img", { name: "写真.png" })).toBeTruthy();
	expect(view.container.querySelector("small")).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "写真.pngの添付を外す" }));
	expect(remove).toHaveBeenCalledWith("image");
	s.attachments.busy = true;
	view.rerender(<ChatImagePreviews state={s.value} />);
	expect(screen.getByText("画像を送信準備中")).toBeTruthy();
});

test("the attach button offers device files and the image library", async () => {
	const s = state(1);
	const click = vi.spyOn(HTMLInputElement.prototype, "click");
	render(<ChatImageInput state={s.value} />);
	fireEvent.click(screen.getByRole("button", { name: "ファイルを添付" }));
	expect(click).not.toHaveBeenCalled();
	fireEvent.click(
		await screen.findByRole("menuitem", { name: "端末の画像を選ぶ…" }),
	);
	expect(click).toHaveBeenCalledOnce();
	expect(screen.queryByRole("dialog")).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "ファイルを添付" }));
	fireEvent.click(
		await screen.findByRole("menuitem", { name: "画像一覧から選ぶ…" }),
	);
	expect(s.attachments.library.open).toHaveBeenCalledOnce();
	expect(screen.getByRole("dialog", { name: "画像一覧から添付" })).toBeTruthy();
	// The saved image already in the draft cannot be chosen twice.
	expect(
		(
			await screen.findByRole<HTMLButtonElement>("button", {
				name: "画像Cを選ぶ",
			})
		).disabled,
	).toBe(true);
	expect(screen.getByText("添付済み")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "画像Bを選ぶ" }));
	fireEvent.click(screen.getByRole("button", { name: "画像Aを選ぶ" }));
	fireEvent.click(screen.getByRole("button", { name: "選んだ画像を使う" }));
	expect(s.attachments.addLibrary).toHaveBeenCalledExactlyOnceWith([
		images[1],
		images[0],
	]);
	expect(screen.queryByRole("dialog")).toBeNull();
});

test("a full draft explains the limit instead of offering more images", async () => {
	const s = state(8);
	render(<ChatImageInput state={s.value} />);
	fireEvent.click(screen.getByRole("button", { name: "ファイルを添付" }));
	fireEvent.click(
		await screen.findByRole("menuitem", { name: "画像一覧から選ぶ…" }),
	);
	expect(
		screen.getByText("添付は8枚までです。添付を外してから選んでください。"),
	).toBeTruthy();
	expect(screen.queryByRole("button", { name: "選んだ画像を使う" })).toBeNull();
});

test("the attach menu also picks other files, which the draft lists and can drop", async () => {
	const s = state(0);
	const click = vi.spyOn(HTMLInputElement.prototype, "click");
	render(<ChatImageInput state={s.value} />);
	fireEvent.click(screen.getByRole("button", { name: "ファイルを添付" }));
	fireEvent.click(
		await screen.findByRole("menuitem", {
			name: "ファイルを選ぶ…（Markdown・PDFなど）",
		}),
	);
	expect(click).toHaveBeenCalledOnce();
	const picker = screen.getByLabelText<HTMLInputElement>("添付ファイルを選択");
	expect(picker.accept).toBe(".md,.markdown,.txt,.csv,.json,.pdf,.glb");
	const file = new File(["# 仕様"], "仕様.md");
	fireEvent.change(picker, { target: { files: [file] } });
	expect(s.attachments.files.add).toHaveBeenCalledWith([file]);
	cleanup();
	const remove = vi.fn();
	render(
		<ChatFilePreviews
			state={
				{
					attachments: {
						files: {
							items: [{ id: "f1", name: "仕様.md", size: 2048, file }],
							busy: false,
							remove,
						},
					},
					submit: { isPending: false },
				} as unknown as WorkspaceState
			}
		/>,
	);
	expect(screen.getByText("仕様.md")).toBeTruthy();
	expect(screen.getByText("2KB")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "仕様.mdの添付を外す" }));
	expect(remove).toHaveBeenCalledWith("f1");
});
