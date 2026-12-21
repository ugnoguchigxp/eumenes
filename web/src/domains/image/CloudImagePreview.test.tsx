import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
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
