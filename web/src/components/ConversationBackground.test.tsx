import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ConversationBackground } from "./ConversationBackground";

const lifecycle = vi.hoisted(() => ({
	spatial: vi.fn(),
	hiyori: vi.fn(),
	prepareHiyori: vi.fn(async () => vi.fn()),
}));
vi.mock("../domains/avatar", async (original) => ({
	...(await original<typeof import("../domains/avatar")>()),
	prepareHiyori: lifecycle.prepareHiyori,
}));
vi.mock("../domains/background", async () => {
	const { useEffect } = await import("react");
	return {
		SpatialBackground: () => {
			useEffect(() => lifecycle.spatial(), []);
			return <div>Spatial背景</div>;
		},
	};
});
vi.mock("./domains/conversation/HiyoriAvatarBackground", async () => {
	const { useEffect } = await import("react");
	return {
		HiyoriAvatarBackground: () => {
			useEffect(() => lifecycle.hiyori(), []);
			return <div>ひより背景</div>;
		},
	};
});
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});
test("waiting for saved settings does not start the default model before selecting Spatial", async () => {
	const view = render(
		<ConversationBackground kind="live2d-hiyori" active={false} />,
	);
	view.rerender(<ConversationBackground kind="spatial" active />);
	await screen.findByText("Spatial背景");
	expect(lifecycle.prepareHiyori).not.toHaveBeenCalled();
	expect(lifecycle.hiyori).not.toHaveBeenCalled();
});

test("switching between Live2D and Spatial releases each previous display", async () => {
	const disposeSpatial = vi.fn();
	const disposeHiyori = vi.fn();
	lifecycle.spatial.mockReturnValue(disposeSpatial);
	lifecycle.hiyori.mockReturnValue(disposeHiyori);
	const view = render(<ConversationBackground kind="live2d-hiyori" active />);
	await screen.findByText("ひより背景");
	expect(lifecycle.spatial).not.toHaveBeenCalled();
	view.rerender(<ConversationBackground kind="spatial" active />);
	await screen.findByText("Spatial背景");
	expect(disposeHiyori).toHaveBeenCalledOnce();
	expect(screen.queryByText("ひより背景")).toBeNull();
	view.rerender(<ConversationBackground kind="live2d-hiyori" active />);
	await screen.findByText("ひより背景");
	expect(disposeSpatial).toHaveBeenCalledOnce();
});
