import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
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

test("opens a result from the SVG gallery and downloads a saved card directly", () => {
	const onSelectJob = vi.fn();
	const onDownload = vi.fn();
	const props = {
		...setup,
		onSelectJob,
		onDownload,
		selectedJob: {
			id: "latest",
			source,
			options: { maxNewTokens: 8192, temperature: 0 },
			status: "completed" as const,
			statusTitle: "保存済み",
			artifact: { name: "新しい.svg", url: "blob:latest-svg" },
		},
		history: [
			{
				id: "latest",
				title: "新しい.svg",
				createdAt: "2026-12-06T12:00:00Z",
				statusTitle: "保存済み",
				thumbnailUrl: "/svg/latest",
				downloadable: true,
			},
			{
				id: "older",
				title: "前の.svg",
				createdAt: "2026-12-06T11:00:00Z",
				statusTitle: "保存済み",
				thumbnailUrl: "/svg/older",
				downloadable: true,
			},
			{
				id: "cancelled",
				title: "取り消した画像.png",
				createdAt: "2026-12-06T10:00:00Z",
				statusTitle: "取消済み",
				downloadable: false,
			},
		],
	};
	const { rerender } = render(<VectorizationWorkspace {...props} />);
	fireEvent.click(screen.getByRole("button", { name: "SVG一覧" }));
	expect(screen.queryByRole("combobox")).toBeNull();
	expect(screen.getByRole("img", { name: "前の.svg" })).toHaveAttribute(
		"src",
		"/svg/older",
	);
	expect(screen.getAllByRole("article")).toHaveLength(2);
	expect(
		screen.getByRole("button", { name: "新しい.svgを表示" }),
	).toHaveAttribute("aria-pressed", "true");
	expect(
		screen.queryByRole("button", { name: "取り消した画像.pngをダウンロード" }),
	).toBeNull();
	fireEvent.click(screen.getByText("処理状況"));
	expect(
		screen.getByRole("button", { name: /取り消した画像.png.*取消済み/ }),
	).toBeVisible();
	fireEvent.click(
		screen.getByRole("button", { name: "前の.svgをダウンロード" }),
	);
	expect(onDownload).toHaveBeenCalledWith("older");
	expect(onSelectJob).not.toHaveBeenCalled();
	fireEvent.error(screen.getByRole("img", { name: "前の.svg" }));
	fireEvent.click(screen.getByRole("button", { name: "前の.svgを表示" }));
	expect(onSelectJob).toHaveBeenCalledWith("older");
	rerender(
		<VectorizationWorkspace
			{...props}
			selectedJob={{
				...props.selectedJob,
				id: "older",
				artifact: { name: "前の.svg", url: "blob:older-svg" },
			}}
		/>,
	);
	expect(screen.getByRole("img", { name: "変換したSVG" })).toHaveAttribute(
		"src",
		"blob:older-svg",
	);
});

test("chooses an attachment from thumbnail cards before submitting the conversion", () => {
	const onConvert = vi.fn();
	render(
		<VectorizationWorkspace
			{...setup}
			attachments={[
				source,
				{ ref: "other", name: "グラフ.png", url: "blob:chart" },
			]}
			onConvert={onConvert}
		/>,
	);
	expect(screen.queryByRole("combobox")).toBeNull();
	expect(screen.getByRole("button", { name: "SVGに変換" })).toBeDisabled();
	fireEvent.click(screen.getByRole("button", { name: "添付画像を選ぶ" }));
	fireEvent.click(screen.getByRole("button", { name: "グラフ.pngを選ぶ" }));
	expect(screen.getByRole("img", { name: "元画像" })).toHaveAttribute(
		"src",
		"blob:chart",
	);
	expect(onConvert).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "SVGに変換" }));
	expect(onConvert).toHaveBeenCalledWith({
		imageRef: "other",
		maxNewTokens: 8192,
		temperature: 0,
	});
});
