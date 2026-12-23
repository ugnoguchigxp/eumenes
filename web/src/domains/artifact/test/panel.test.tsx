import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import { ArtifactPanel } from "../../../components/domains/artifact/ArtifactPanel";
import type { ArtifactTab } from "..";
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});
test("opted-in editors keep their DOM on tab switches and can protect a close", () => {
	vi.stubGlobal("matchMedia", () => ({ matches: false }));
	const tabs: ArtifactTab[] = [
		{
			id: "editor",
			title: "編集",
			kind: "openui",
			definition: "editor",
			keepMounted: true,
		},
		{ id: "other", title: "その他", kind: "openui", definition: "other" },
	];
	const onClose = vi.fn();
	const props = {
		tabs,
		onSelect: () => {},
		onClose,
		renderOpenUI: (value: string) => (
			<input aria-label={value} defaultValue="" />
		),
	};
	const view = render(<ArtifactPanel {...props} activeTabId="editor" />);
	const editor = screen.getByLabelText("editor") as HTMLInputElement;
	fireEvent.change(editor, { target: { value: "編集中" } });
	view.rerender(<ArtifactPanel {...props} activeTabId="other" />);
	expect(screen.getByLabelText("editor")).toBe(editor);
	view.rerender(<ArtifactPanel {...props} activeTabId="editor" />);
	expect(editor.value).toBe("編集中");
	expect(screen.queryByLabelText("other")).toBeNull();
	const tab = editor.closest("[data-artifact-tab]")!;
	const protect = (event: Event) => event.preventDefault();
	tab.addEventListener("eumenes:artifact-close", protect);
	fireEvent.click(screen.getByRole("button", { name: "編集を閉じる" }));
	expect(onClose).not.toHaveBeenCalled();
	tab.removeEventListener("eumenes:artifact-close", protect);
	fireEvent.click(screen.getByRole("button", { name: "編集を閉じる" }));
	expect(onClose).toHaveBeenCalledWith("editor");
});

test("Markdown opens a resource inside the workspace and leaves external links alone", () => {
	vi.stubGlobal("matchMedia", () => ({ matches: false }));
	const openResource = vi.fn();
	render(
		<ArtifactPanel
			tabs={[
				{
					id: "report",
					kind: "markdown",
					title: "レポート",
					content:
						"[**成果物**](eumenes://image/i1) と [出典](https://example.com)",
				},
			]}
			activeTabId="report"
			onSelect={() => {}}
			onClose={() => {}}
			onOpenResource={openResource}
		/>,
	);
	expect(fireEvent.click(screen.getByText("成果物"))).toBe(false);
	expect(
		fireEvent.click(screen.getByRole("link", { name: "出典(example.com)" })),
	).toBe(true);
	expect(openResource).toHaveBeenCalledExactlyOnceWith("eumenes://image/i1");
});
