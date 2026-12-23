import { afterEach, expect, it, vi } from "bun:test";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { ObjectRecognitionWorkspace } from "./ObjectRecognitionWorkspace";
import { DetectionPreview } from "./DetectionPreview";
import { CameraCapture } from "./CameraCapture";
import type { RecognitionItem } from "./types";
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
it("shows the LARM save outcome independently of recognition and offers recovery", () => {
	const recheck = vi.fn();
	const resume = vi.fn();
	const { rerender } = render(
		<ObjectRecognitionWorkspace
			items={[]}
			configured
			captureSaveStatus="unconfirmed"
			captureSaveCanResume
			onCaptureSaveRecheck={recheck}
			onCaptureSaveResume={resume}
		/>,
	);
	expect(
		screen.getByText("撮影画像のLARMへの保存を確認できません。"),
	).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "保存状態を再確認" }));
	fireEvent.click(screen.getByRole("button", { name: "保存を再開" }));
	expect(recheck).toHaveBeenCalledOnce();
	expect(resume).toHaveBeenCalledOnce();
	rerender(
		<ObjectRecognitionWorkspace
			items={[]}
			configured
			captureSaveStatus="saved"
		/>,
	);
	expect(screen.getByText("撮影画像をLARMに保存しました。")).toBeTruthy();
	expect(screen.queryByRole("button", { name: "保存を再開" })).toBeNull();
});
it("starts without a photo or camera actions and selects a saved image separately", () => {
	const select = vi.fn();
	const refresh = vi.fn();
	const removeImage = vi.fn().mockResolvedValue(true);
	render(
		<ObjectRecognitionWorkspace
			items={[]}
			configured
			libraryImages={[
				{ id: "saved", title: "保存画像", thumbnailUrl: "/saved" },
			]}
			onLibrarySelect={select}
			onLibraryRefresh={refresh}
			onLibraryDelete={removeImage}
		/>,
	);
	expect(screen.queryByRole("img")).toBeNull();
	expect(screen.queryByRole("button", { name: "撮影して調べる" })).toBeNull();
	expect(screen.queryByRole("button", { name: "録画を開始" })).toBeNull();
	expect(screen.queryByRole("button", { name: "会話に追加" })).toBeNull();
	expect(screen.getByRole("button", { name: "画面を共有" })).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "保存した画像を選ぶ" }));
	expect(refresh).toHaveBeenCalledOnce();
	expect(
		screen.getByRole("link", { name: "保存画像をダウンロード" }),
	).toHaveAttribute("href", "/saved");
	expect(screen.getByRole("button", { name: "保存画像を削除" })).toBeEnabled();
	const savedImage = screen.getByRole("button", { name: "保存画像を選ぶ" });
	expect(savedImage).toHaveAttribute("aria-pressed", "false");
	const selectionMark =
		savedImage.parentElement?.querySelector(".image-grid-check");
	expect(selectionMark).toHaveAttribute("data-selected", "false");
	fireEvent.click(savedImage);
	expect(savedImage).toHaveAttribute("aria-pressed", "true");
	expect(selectionMark).toHaveAttribute("data-selected", "true");
	expect(select).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "この画像を使う" }));
	expect(select).toHaveBeenCalledWith("saved");
});
const item: RecognitionItem = {
	id: "one",
	name: "desk.png",
	mime: "image/png",
	state: "completed",
	errorCode: null,
	progress: null,
	result: {
		kind: "image",
		width: 1000,
		height: 500,
		objects: [
			{ classId: 41, label: "cup", confidence: 0.83, box: [100, 50, 300, 200] },
		],
	},
};
it("renders source coordinates in an aspect-preserving SVG; exposes the selected observation", () => {
	const add = vi.fn();
	const { container } = render(
		<DetectionPreview item={item} url="blob:fixture" onIncorporate={add} />,
	);
	expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe(
		"0 0 1000 500",
	);
	expect(container.querySelector("rect")?.getAttribute("width")).toBe("200");
	expect(screen.getByText("[100, 50, 300, 200]")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "会話に追加" }));
	expect(add).toHaveBeenCalledOnce();
});
it("seek controls move the actual video to the frame and don't overlay unsampled moments", () => {
	vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
	const videoItem: RecognitionItem = {
		...item,
		mime: "video/webm",
		result: {
			kind: "video",
			video: { width: 1000, height: 500 },
			frames: [
				{ timestampSeconds: 0, objects: [] },
				{
					timestampSeconds: 1.5,
					objects: item.result!.kind === "image" ? item.result!.objects : [],
				},
			],
		},
	};
	const add = vi.fn();
	const { container } = render(
		<DetectionPreview
			item={videoItem}
			url="blob:fixture"
			onIncorporate={add}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "1.5秒 · 1件" }));
	const video = container.querySelector("video")!;
	expect(video.currentTime).toBe(1.5);
	// Only stills go to the conversation.
	expect(screen.queryByRole("button", { name: "会話に追加" })).toBeNull();
	video.currentTime = 1.2;
	fireEvent.timeUpdate(video);
	expect(container.querySelector("svg")).toBeNull();
});
it("empty detections are a completed observation; cancel is available during processing", () => {
	const cancel = vi.fn();
	const { rerender } = render(
		<ObjectRecognitionWorkspace
			items={[{ ...item, state: "running" }]}
			selectedId="one"
			configured
			onCancel={cancel}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "取消" }));
	expect(cancel).toHaveBeenCalledWith("one");
	rerender(
		<ObjectRecognitionWorkspace
			items={[
				{
					...item,
					result: { kind: "image", width: 1000, height: 500, objects: [] },
				},
			]}
			selectedId="one"
			configured
			mediaUrl="blob:fixture"
		/>,
	);
	expect(screen.getByText("検出対象は見つかりませんでした。")).toBeTruthy();
	expect(screen.queryByText("解析失敗")).toBeNull();
	expect(screen.queryByRole("dialog")).toBeNull();
});
it("a camera stream obtained after unmount is stopped and never adopted", async () => {
	let resolve!: (s: MediaStream) => void;
	const stop = vi.fn();
	Object.defineProperty(navigator, "mediaDevices", {
		configurable: true,
		value: {
			getUserMedia: () =>
				new Promise<MediaStream>((r) => {
					resolve = r;
				}),
		},
	});
	const { unmount } = render(<CameraCapture onCapture={async () => {}} />);
	fireEvent.click(screen.getByRole("button", { name: "カメラを開く" }));
	unmount();
	resolve({ getTracks: () => [{ stop }] } as unknown as MediaStream);
	await Promise.resolve();
	expect(stop).toHaveBeenCalledOnce();
});
it("a result finished after cancellation is explicitly discarded without claiming the upstream execution stopped", () => {
	render(
		<ObjectRecognitionWorkspace
			items={[
				{
					...item,
					state: "cancelled",
					errorCode: "recognition_result_discarded",
					result: null,
				},
			]}
			selectedId="one"
			configured
			mediaUrl="blob:fixture"
		/>,
	);
	expect(
		screen.getByText("取消済み（処理終了・結果不採用）", { exact: true }),
	).toBeTruthy();
	expect(screen.getByRole("img", { name: "desk.png" })).toBeTruthy();
	expect(screen.queryByLabelText("検出枠")).toBeNull();
});
it("restores a failed video's source without displaying absent detections", () => {
	const failed = {
		...item,
		mime: "video/webm",
		name: "clip.webm",
		state: "failed" as const,
		result: null,
	};
	const { container } = render(
		<DetectionPreview item={failed} url="blob:fixture" />,
	);
	const video = screen.getByLabelText("保存した動画");
	expect(video.getAttribute("src")).toBe("blob:fixture");
	fireEvent.timeUpdate(video);
	expect(container.querySelector("svg")).toBeNull();
});
it("distinguishes a saved camera image from an unconfirmed analysis submission", () => {
	render(
		<ObjectRecognitionWorkspace
			items={[
				{
					...item,
					name: "camera.jpg",
					state: "failed",
					errorCode: "recognition_submission_unconfirmed",
					result: null,
				},
			]}
			selectedId="one"
			configured
		/>,
	);
	expect(
		screen.getByText(
			/画像・動画は保存済みです。解析サービスへの受付を確認できませんでした。/,
		),
	).toBeTruthy();
});
it("opens saved media from the header menu and confirms deletion of a finished item", () => {
	const onSelect = vi.fn();
	const onRemove = vi.fn();
	render(
		<ObjectRecognitionWorkspace
			items={[
				item,
				{
					...item,
					id: "two",
					name: "recording.webm",
					state: "running",
					result: null,
				},
			]}
			selectedId="one"
			configured
			onSelect={onSelect}
			onRemove={onRemove}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "資料一覧" }));
	const menu = screen.getByRole("menu", { name: "資料一覧" });
	expect(menu).toBeTruthy();
	expect(
		(
			screen.getByRole("button", {
				name: "recording.webmを削除",
			}) as HTMLButtonElement
		).disabled,
	).toBe(true);
	fireEvent.click(screen.getByRole("button", { name: "desk.pngを削除" }));
	expect(onRemove).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "削除する" }));
	expect(onRemove).toHaveBeenCalledWith("one");
	expect(screen.queryByRole("menu", { name: "資料一覧" })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "資料一覧" }));
	fireEvent.click(screen.getByRole("menuitem", { name: /recording.webm/ }));
	expect(onSelect).toHaveBeenCalledWith("two");
});
it("offers only an available backend shared credential and sends the selected source without a secret", () => {
	const change = vi.fn();
	render(
		<ObjectRecognitionWorkspace
			items={[]}
			configured
			hasEndpoint
			credentialSource="dedicated"
			sharedCredentialAvailable
			onCredentialSourceChange={change}
		/>,
	);
	fireEvent.change(
		screen.getByRole("combobox", { name: "物体認識の認証方式" }),
		{ target: { value: "larm" } },
	);
	expect(change).toHaveBeenCalledWith("larm");
});

it("shows a labeled loading indicator while submitting and analyzing", async () => {
	let finishUpload!: () => void;
	const onFile = vi.fn(
		() =>
			new Promise<void>((resolve) => {
				finishUpload = resolve;
			}),
	);
	const { container, rerender } = render(
		<ObjectRecognitionWorkspace items={[]} configured onFile={onFile} />,
	);
	fireEvent.change(screen.getByLabelText("画像・動画を選ぶ"), {
		target: { files: [new File(["image"], "desk.png", { type: "image/png" })] },
	});
	expect(screen.getByText("画像・動画を送信中")).toBeTruthy();
	await act(async () => finishUpload());
	rerender(
		<ObjectRecognitionWorkspace
			items={[{ ...item, state: "running", result: null }]}
			selectedId="one"
			configured
		/>,
	);
	expect(screen.getByText("解析中", { selector: "div" })).toBeTruthy();
	expect(container.querySelectorAll(".recognition-spinner")).toHaveLength(2);
	rerender(
		<ObjectRecognitionWorkspace items={[item]} selectedId="one" configured />,
	);
	expect(screen.queryByRole("button", { name: "撮影して調べる" })).toBeNull();
	expect(container.querySelector(".recognition-spinner")).toBeNull();
});

it("a conversation's camera request opens the camera, counts down and hands one still with its request id", async () => {
	vi.useFakeTimers();
	try {
		const stop = vi.fn();
		const track = { stop, addEventListener: vi.fn() };
		Object.defineProperty(navigator, "mediaDevices", {
			configurable: true,
			value: {
				getUserMedia: async () =>
					({
						getTracks: () => [track],
						getVideoTracks: () => [track],
					}) as unknown as MediaStream,
			},
		});
		vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
		vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(
			640,
		);
		vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(
			480,
		);
		vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
			drawImage: vi.fn(),
		} as unknown as CanvasRenderingContext2D);
		vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
			(callback) => callback(new Blob(["jpg"], { type: "image/jpeg" })),
		);
		const onFile = vi.fn(async () => {});
		render(
			<ObjectRecognitionWorkspace
				items={[]}
				configured
				handoff={{ id: "h1", source: "camera", question: "今日の服どう？" }}
				onFile={onFile}
			/>,
		);
		expect(screen.getByText("今日の服どう？")).toBeTruthy();
		await act(async () => {
			await Promise.resolve();
		});
		await act(async () => {
			vi.advanceTimersByTime(1000);
		});
		expect(screen.getByText("1秒後に撮影します")).toBeTruthy();
		await act(async () => {
			vi.advanceTimersByTime(1000);
			await Promise.resolve();
		});
		expect(onFile).toHaveBeenCalledOnce();
		const [file, context] = onFile.mock.calls[0] as unknown as [
			File,
			{ origin: string; handoffId?: string },
		];
		expect(file.name).toBe("camera.jpg");
		expect(context).toEqual({ origin: "camera", handoffId: "h1" });
		expect(stop).toHaveBeenCalled();
	} finally {
		vi.useRealTimers();
	}
});
it("keeps the camera preview mounted behind the saved-image picker so a capture request can still be taken", async () => {
	const track = { stop: vi.fn(), addEventListener: vi.fn() };
	Object.defineProperty(navigator, "mediaDevices", {
		configurable: true,
		value: {
			getUserMedia: async () =>
				({
					getTracks: () => [track],
					getVideoTracks: () => [track],
				}) as unknown as MediaStream,
		},
	});
	vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(
		640,
	);
	vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(
		480,
	);
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
		drawImage: vi.fn(),
	} as unknown as CanvasRenderingContext2D);
	vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
		(callback) => callback(new Blob(["jpg"], { type: "image/jpeg" })),
	);
	const onFile = vi.fn(async () => {});
	const props = {
		items: [],
		configured: true,
		libraryImages: [{ id: "saved", title: "保存画像", thumbnailUrl: "/saved" }],
		onLibrarySelect: vi.fn(),
		onFile,
	};
	const { rerender, container } = render(
		<ObjectRecognitionWorkspace {...props} />,
	);
	const video = container.querySelector("video");
	fireEvent.click(screen.getByRole("button", { name: "保存した画像を選ぶ" }));
	expect(screen.getByRole("button", { name: "この画像を使う" })).toBeTruthy();
	expect(container.querySelector("video")).toBe(video);
	rerender(
		<ObjectRecognitionWorkspace
			{...props}
			handoff={{ id: "h3", source: "camera", question: "" }}
		/>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	expect(container.querySelector("video")?.srcObject).toBeTruthy();
	expect(screen.getByRole("button", { name: "この画像を使う" })).toBeTruthy();
});
it("offers recording only for an open camera, never for a shared screen", async () => {
	const track = { stop: vi.fn(), addEventListener: vi.fn() };
	const stream = {
		getTracks: () => [track],
		getVideoTracks: () => [track],
	} as unknown as MediaStream;
	Object.defineProperty(navigator, "mediaDevices", {
		configurable: true,
		value: {
			getUserMedia: async () => stream,
			getDisplayMedia: async () => stream,
		},
	});
	vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	render(<ObjectRecognitionWorkspace items={[]} configured />);
	expect(screen.queryByRole("button", { name: "録画を開始" })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "画面を共有" }));
	await screen.findByRole("button", { name: "画面共有を終了" });
	expect(screen.queryByRole("button", { name: "録画を開始" })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "画面共有を終了" }));
	expect(screen.queryByRole("button", { name: "録画を開始" })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "カメラを開く" }));
	expect(
		await screen.findByRole("button", { name: "録画を開始" }),
	).toBeEnabled();
});
it("a screen request waits for the user's click and can be declined", () => {
	const cancel = vi.fn();
	const getDisplayMedia = vi.fn();
	Object.defineProperty(navigator, "mediaDevices", {
		configurable: true,
		value: { getDisplayMedia },
	});
	render(
		<ObjectRecognitionWorkspace
			items={[]}
			configured
			handoff={{ id: "h2", source: "screen", question: "" }}
			onHandoffCancel={cancel}
		/>,
	);
	expect(getDisplayMedia).not.toHaveBeenCalled();
	expect(
		screen.getByRole("button", { name: "画面を共有して撮影" }),
	).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "撮影しない" }));
	expect(cancel).toHaveBeenCalledWith("h2");
});
it("a camera request that cannot open the camera offers to take it again instead of waiting silently", async () => {
	Object.defineProperty(navigator, "mediaDevices", {
		configurable: true,
		value: {
			getUserMedia: async () => {
				throw new Error("NotReadableError");
			},
		},
	});
	render(
		<ObjectRecognitionWorkspace
			items={[]}
			configured
			handoff={{ id: "h3", source: "camera", question: "" }}
		/>,
	);
	expect(
		await screen.findByRole("button", { name: "撮影し直す" }),
	).toBeTruthy();
});
