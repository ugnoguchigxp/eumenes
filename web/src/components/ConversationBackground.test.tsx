import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import { createClient } from "../../../client";
import { ConversationBackground } from "./ConversationBackground";

const client = createClient("http://localhost");
const lifecycle = vi.hoisted(() => ({
	spatial: vi.fn(),
	monitor: vi.fn(),
	glb: vi.fn(),
}));
vi.mock("../domains/monitoring", () => ({
	useMonitoringItems: lifecycle.monitor,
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
vi.mock("./domains/conversation/GlbAvatarBackground", async () => {
	const { useEffect } = await import("react");
	return {
		default: () => {
			useEffect(() => lifecycle.glb(), []);
			return <div>3D背景</div>;
		},
	};
});
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});
test("waiting for saved settings does not start the default model before selecting Spatial", async () => {
	const view = render(
		<ConversationBackground kind="glb-maid" active={false} />,
	);
	view.rerender(
		<ConversationBackground kind="spatial" client={client} active />,
	);
	await screen.findByText("Spatial背景");
	expect(lifecycle.glb).not.toHaveBeenCalled();
});

test("switching between 3D and Spatial releases each previous display", async () => {
	const disposeSpatial = vi.fn();
	const disposeGlb = vi.fn();
	lifecycle.spatial.mockReturnValue(disposeSpatial);
	lifecycle.glb.mockReturnValue(disposeGlb);
	const view = render(<ConversationBackground kind="glb-maid" active />);
	await screen.findByText("3D背景");
	expect(lifecycle.spatial).not.toHaveBeenCalled();
	expect(lifecycle.monitor).not.toHaveBeenCalled();
	view.rerender(
		<ConversationBackground kind="spatial" client={client} active />,
	);
	await screen.findByText("Spatial背景");
	expect(disposeGlb).toHaveBeenCalledOnce();
	expect(lifecycle.monitor).toHaveBeenCalledWith(client, true);
	expect(screen.queryByText("3D背景")).toBeNull();
	view.rerender(<ConversationBackground kind="glb-maid" active />);
	await screen.findByText("3D背景");
	expect(disposeSpatial).toHaveBeenCalledOnce();
});
