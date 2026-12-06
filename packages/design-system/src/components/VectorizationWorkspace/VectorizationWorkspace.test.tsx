import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
	VectorizationWorkspace,
	type VectorizationWorkspaceProps,
} from "./VectorizationWorkspace";

afterEach(cleanup);
const source = { ref: "image", name: "図形.png", url: "blob:raster" };
const setup = {
	available: true,
	busy: false,
	attachments: [source],
	savedImages: [],
	history: [],
	onConvert: vi.fn(),
	onCancel: vi.fn(),
	onDownload: vi.fn(),
	onSelectJob: vi.fn(),
	onRefreshImages: vi.fn(),
} satisfies VectorizationWorkspaceProps;

test("passes selected image and edited options then exposes cancellation during conversion", () => {
	const { rerender } = render(<VectorizationWorkspace {...setup} />);
	fireEvent.click(screen.getByText("変換オプション"));
	fireEvent.change(
		screen.getByRole("spinbutton", { name: "最大出力トークン" }),
		{ target: { value: "1024" } },
	);
	fireEvent.change(screen.getByRole("spinbutton", { name: "Temperature" }), {
		target: { value: "0.2" },
	});
	fireEvent.click(screen.getByRole("button", { name: "SVGに変換" }));
	expect(setup.onConvert).toHaveBeenCalledWith({
		imageRef: source.ref,
		maxNewTokens: 1024,
		temperature: 0.2,
	});
	rerender(
		<VectorizationWorkspace
			{...setup}
			busy
			selectedJob={{
				id: "job",
				options: { maxNewTokens: 1024, temperature: 0.2 },
				source,
				status: "running",
				statusTitle: "SVGに変換しています",
			}}
		/>,
	);
	expect(screen.getByRole("button", { name: "SVGに変換" })).toBeDisabled();
	expect(screen.queryByRole("progressbar")).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "生成を取り消す" }));
	expect(setup.onCancel).toHaveBeenCalledWith("job");
});
