import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "bun:test";
import { CloudImagePreview } from "./CloudImagePreview";

test("a saved cloud image opens and downloads from the same authenticated content route", () => {
	const close = vi.fn();
	render(<CloudImagePreview id="cloud-fixture" close={close} />);
	const content = "/api/images/cloud-fixture/content";
	expect(
		screen.getByRole("img", { name: "生成した画像" }).getAttribute("src"),
	).toBe(content);
	const download = screen.getByRole("link", { name: "ダウンロード" });
	expect(download.getAttribute("href")).toBe(content);
	expect(download.hasAttribute("download")).toBe(true);
	fireEvent.keyDown(document, { key: "Escape" });
	expect(close).toHaveBeenCalledOnce();
});

test("a failed cloud image shows a warning and the next image can be opened", () => {
	const close = vi.fn();
	const preview = render(
		<CloudImagePreview id="cloud-missing" close={close} />,
	);
	fireEvent.error(screen.getByRole("img", { name: "生成した画像" }));
	expect(screen.getByRole("alert").textContent).toBe(
		"画像を読み込めませんでした。",
	);
	expect(screen.queryByRole("link", { name: "ダウンロード" })).toBeNull();
	preview.rerender(<CloudImagePreview id="cloud-next" close={close} />);
	expect(screen.queryByRole("alert")).toBeNull();
	expect(
		screen.getByRole("link", { name: "ダウンロード" }).getAttribute("href"),
	).toBe("/api/images/cloud-next/content");
});
