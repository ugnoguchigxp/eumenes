import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { HiyoriAvatarBackground } from "./HiyoriAvatarBackground";
import { avatarShaderOptions } from "./avatarShaderRegistry";
import { createHiyori, defaultAvatarView } from "../../../domains/avatar";
import { readAssistantMouth } from "../../../domains/audio";

vi.mock("../../../domains/avatar", async (original) => ({
	...(await original<typeof import("../../../domains/avatar")>()),
	createHiyori: vi.fn(),
}));
vi.mock("../../../domains/audio", () => ({ readAssistantMouth: vi.fn() }));

beforeEach(() => localStorage.clear());

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

async function fixture(reduced = false, kind?: "glb-maid") {
	vi.clearAllMocks();
	let draw: FrameRequestCallback | undefined;
	let time = performance.now();
	vi.stubGlobal(
		"requestAnimationFrame",
		vi.fn((next: FrameRequestCallback) => {
			draw = next;
			return 1;
		}),
	);
	vi.stubGlobal("cancelAnimationFrame", vi.fn());
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	vi.stubGlobal("matchMedia", () => ({
		matches: reduced,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));
	const model = {
		canvas: document.createElement("canvas"),
		resize: vi.fn(),
		dispose: vi.fn(),
		render: vi.fn(),
		stats: () => ({ mouthOpen: 0, eyeOpen: 1, textures: 2 }),
	};
	vi.mocked(createHiyori).mockResolvedValue(model);
	vi.mocked(readAssistantMouth).mockReturnValue(0.45);
	const view = render(
		<HiyoriAvatarBackground active phase="thinking" kind={kind} />,
	);
	await waitFor(() => expect(model.render).toHaveBeenCalled());
	return {
		view,
		model,
		step: () => act(() => draw?.((time += 1000))),
	};
}

test("phase and replay cues reach the same mounted model with speech amplitude", async () => {
	const { view, model, step } = await fixture();
	expect(model.render).toHaveBeenLastCalledWith(
		expect.any(Number),
		"thinking",
		0.45,
		undefined,
		defaultAvatarView,
		null,
	);
	view.rerender(
		<HiyoriAvatarBackground
			active
			phase="listening"
			cue={{
				key: "speech:1",
				motion: "joyful",
				speaking: true,
				intensity: 0.6,
			}}
		/>,
	);
	step();
	expect(model.render).toHaveBeenLastCalledWith(
		expect.any(Number),
		"joyful",
		0.45,
		0.6,
		defaultAvatarView,
		expect.objectContaining({ key: "speech:1", motion: "joyful" }),
	);
	vi.mocked(readAssistantMouth).mockReturnValue(0);
	view.rerender(<HiyoriAvatarBackground active phase="listening" />);
	step();
	expect(model.render).toHaveBeenLastCalledWith(
		expect.any(Number),
		"listening",
		0,
		undefined,
		defaultAvatarView,
		null,
	);
	expect(createHiyori).toHaveBeenCalledTimes(1);
	view.unmount();
	expect(model.dispose).toHaveBeenCalledOnce();
});

test("reduced motion renders a still neutral reference without speech analysis", async () => {
	const { model } = await fixture(true);
	expect(model.render).toHaveBeenLastCalledWith(
		0,
		"neutral",
		0,
		undefined,
		defaultAvatarView,
		null,
	);
	expect(readAssistantMouth).not.toHaveBeenCalled();
});

test("view controls only appear in background mode, preserve framing across chat toggles and reset without remounting", async () => {
	const { view, model, step } = await fixture();
	expect(screen.queryByText("モデルの表示調整")).toBeNull();
	view.rerender(<HiyoriAvatarBackground active interactive />);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	expect(screen.queryByText("シェーダー")).toBeNull();
	fireEvent.change(screen.getByRole("slider", { name: "ズーム" }), {
		target: { value: "235" },
	});
	fireEvent.change(screen.getByRole("slider", { name: "左右の位置" }), {
		target: { value: "12" },
	});
	fireEvent.change(screen.getByRole("slider", { name: "上下の位置" }), {
		target: { value: "-8" },
	});
	expect(model.render.mock.lastCall?.[4]).toEqual({
		zoom: 2.35,
		x: 0.12,
		y: -0.08,
	});
	view.rerender(<HiyoriAvatarBackground active />);
	step();
	expect(screen.queryByText("モデルの表示調整")).toBeNull();
	expect(model.render.mock.lastCall?.[4]).toEqual({
		zoom: 2.35,
		x: 0.12,
		y: -0.08,
	});
	view.rerender(<HiyoriAvatarBackground active interactive />);
	expect(
		(
			screen.getByRole("slider", {
				name: "ズーム",
				hidden: true,
			}) as HTMLInputElement
		).value,
	).toBe("235");
	fireEvent.click(screen.getByText("モデルの表示調整"));
	fireEvent.click(screen.getByRole("button", { name: "上半身" }));
	expect(model.render.mock.lastCall?.[4]).toEqual({ zoom: 2.2, x: 0, y: 0 });
	fireEvent.click(screen.getByRole("button", { name: "リセット" }));
	expect(model.render.mock.lastCall?.[4]).toEqual(defaultAvatarView);
	expect(createHiyori).toHaveBeenCalledTimes(1);
	expect(model.dispose).not.toHaveBeenCalled();
});

test("manual framing redraws once in reduced motion without starting animation or reloading", async () => {
	const { view, model } = await fixture(true);
	view.rerender(<HiyoriAvatarBackground active interactive />);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	const before = model.render.mock.calls.length;
	fireEvent.click(screen.getByRole("button", { name: "上半身" }));
	expect(model.render).toHaveBeenCalledTimes(before + 1);
	expect(model.render).toHaveBeenLastCalledWith(
		0,
		"neutral",
		0,
		undefined,
		{ zoom: 2.2, x: 0, y: 0 },
		null,
	);
	expect(requestAnimationFrame).not.toHaveBeenCalled();
	expect(createHiyori).toHaveBeenCalledTimes(1);
});

test("changing GLB shading keeps the mounted still model and is independent of framing", async () => {
	const { view, model } = await fixture(true, "glb-maid");
	view.rerender(
		<HiyoriAvatarBackground
			active
			interactive
			kind="glb-maid"
			shaders={avatarShaderOptions}
		/>,
	);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	const button = (name: string) => screen.getByRole("button", { name });
	const current = () => model.render.mock.lastCall?.[4];
	expect(button("標準").getAttribute("aria-pressed")).toBe("true");
	fireEvent.click(button("アニメ"));
	expect(current()).toEqual({ ...defaultAvatarView, shading: "anime" });
	fireEvent.click(button("胸上"));
	expect(current()).toEqual({ zoom: 2.6, x: 0, y: 0, shading: "anime" });
	expect(button("胸上").getAttribute("aria-pressed")).toBe("true");
	// 3D models zoom in to a face close-up.
	expect(
		screen.getByRole("slider", { name: "ズーム" }).getAttribute("max"),
	).toBe("800");
	fireEvent.click(button("全身"));
	expect(current()).toEqual({ ...defaultAvatarView, shading: "anime" });
	fireEvent.change(screen.getByRole("slider", { name: "左右の位置" }), {
		target: { value: "12" },
	});
	fireEvent.click(button("ぬいぐるみ"));
	expect(current()).toEqual({ zoom: 1, x: 0.12, y: 0, shading: "plush" });
	expect(button("ぬいぐるみ").getAttribute("aria-pressed")).toBe("true");
	expect(button("アニメ").getAttribute("aria-pressed")).toBe("false");
	expect(button("標準").getAttribute("aria-pressed")).toBe("false");
	fireEvent.click(button("ホログラム"));
	expect(button("ホログラム").getAttribute("aria-pressed")).toBe("true");
	expect(current()).toEqual({
		zoom: 1,
		x: 0.12,
		y: 0,
		shading: "hologram",
	});
	fireEvent.click(button("クレイ"));
	expect(button("クレイ").getAttribute("aria-pressed")).toBe("true");
	expect(button("ホログラム").getAttribute("aria-pressed")).toBe("false");
	expect(current()).toEqual({
		zoom: 1,
		x: 0.12,
		y: 0,
		shading: "clay",
	});
	fireEvent.click(button("標準"));
	expect(button("クレイ").getAttribute("aria-pressed")).toBe("false");
	expect(button("ホログラム").getAttribute("aria-pressed")).toBe("false");
	expect(button("ぬいぐるみ").getAttribute("aria-pressed")).toBe("false");
	expect(current()).toEqual({ zoom: 1, x: 0.12, y: 0, shading: "standard" });
	expect(createHiyori).toHaveBeenCalledTimes(1);
	expect(model.dispose).not.toHaveBeenCalled();
	expect(requestAnimationFrame).not.toHaveBeenCalled();

	// If a saved shader is later removed from the registry, framing is preserved and standard becomes active.
	fireEvent.click(button("ホログラム"));
	view.unmount();
	const withoutHologram = avatarShaderOptions.filter(
		(option) => option.id !== "hologram",
	);
	render(
		<HiyoriAvatarBackground
			active
			interactive
			kind="glb-maid"
			shaders={withoutHologram}
		/>,
	);
	await waitFor(() =>
		expect(model.render).toHaveBeenLastCalledWith(
			expect.any(Number),
			"neutral",
			0,
			undefined,
			{ zoom: 1, x: 0.12, y: 0 },
			null,
		),
	);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	expect(screen.queryByRole("button", { name: "ホログラム" })).toBeNull();
	expect(
		screen.getByRole("button", { name: "標準" }).getAttribute("aria-pressed"),
	).toBe("true");
});

test("framing and reset survive destroying and recreating the background", async () => {
	const first = await fixture();
	first.view.rerender(<HiyoriAvatarBackground active interactive />);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	for (const [name, value] of [
		["ズーム", "245"],
		["左右の位置", "-17"],
		["上下の位置", "9"],
	]) {
		fireEvent.change(screen.getByRole("slider", { name }), {
			target: { value },
		});
	}
	first.view.unmount();
	const second = await fixture();
	expect(second.model.render.mock.calls[0]?.[4]).toEqual({
		zoom: 2.45,
		x: -0.17,
		y: 0.09,
	});
	second.view.rerender(<HiyoriAvatarBackground active interactive />);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	fireEvent.click(screen.getByRole("button", { name: "リセット" }));
	second.view.unmount();
	const third = await fixture();
	expect(third.model.render.mock.calls[0]?.[4]).toEqual(defaultAvatarView);
});

function backdropOf(color: string | null = null) {
	return {
		url: null as string | null,
		color,
		busy: false,
		onPick: vi.fn(),
		onClear: vi.fn(),
		onColor: vi.fn<(color: string | null) => Promise<boolean>>(
			async () => true,
		),
		onReset: vi.fn(),
	};
}

test("a picked colour paints only the drawing area at once, is saved once when the picker rests, and the saved colour returns after remounting", async () => {
	const first = await fixture();
	const area = () =>
		document.querySelector<HTMLElement>(".hiyori-avatar-background")!;
	expect(area().style.background).toBe("");
	const backdrop = backdropOf();
	first.view.rerender(
		<HiyoriAvatarBackground active interactive backdrop={backdrop} />,
	);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	expect(
		(screen.getByRole("button", { name: "既定の背景" }) as HTMLButtonElement)
			.disabled,
	).toBe(true);
	fireEvent.click(screen.getByRole("button", { name: "上半身" }));
	const renders = first.model.render.mock.calls.length;
	const picker = screen.getByLabelText("背景色", { selector: "input" });
	fireEvent.input(picker, { target: { value: "#000000" } });
	fireEvent.input(picker, { target: { value: "#f0e6d2" } });
	expect(area().style.background).toBe("rgb(240, 230, 210)");
	expect(screen.getByText("#f0e6d2")).toBeTruthy();
	expect(first.model.render.mock.calls.length).toBe(renders);
	expect(first.model.render.mock.lastCall?.[4]).toEqual({
		zoom: 2.2,
		x: 0,
		y: 0,
	});
	await waitFor(() => expect(backdrop.onColor).toHaveBeenCalledTimes(1));
	expect(backdrop.onColor).toHaveBeenCalledWith("#f0e6d2");
	const saved = { ...backdrop, color: "#f0e6d2" };
	first.view.rerender(
		<HiyoriAvatarBackground active interactive backdrop={saved} />,
	);
	fireEvent.click(screen.getByRole("button", { name: "リセット" }));
	expect(first.model.render.mock.lastCall?.[4]).toEqual(defaultAvatarView);
	expect(area().style.background).toBe("rgb(240, 230, 210)");
	first.view.rerender(<HiyoriAvatarBackground active backdrop={saved} />);
	expect(area().style.background).toBe("rgb(240, 230, 210)");
	expect(createHiyori).toHaveBeenCalledTimes(1);
	first.view.unmount();
	// The saved colour has nothing left to save on unmount.
	expect(saved.onColor).toHaveBeenCalledTimes(1);

	const second = await fixture();
	second.view.rerender(
		<HiyoriAvatarBackground active interactive backdrop={saved} />,
	);
	expect(area().style.background).toBe("rgb(240, 230, 210)");
	fireEvent.click(screen.getByText("モデルの表示調整"));
	fireEvent.click(screen.getByRole("button", { name: "既定の背景" }));
	expect(saved.onReset).toHaveBeenCalledTimes(1);
	second.view.rerender(
		<HiyoriAvatarBackground
			active
			interactive
			backdrop={{ ...saved, color: null }}
		/>,
	);
	expect(area().style.background).toBe("");
});

test("a colour that is not saved falls back to the saved one, and nothing saves while another save is in flight", async () => {
	const first = await fixture();
	const area = () =>
		document.querySelector<HTMLElement>(".hiyori-avatar-background")!;
	const busy = { ...backdropOf("#123456"), busy: true };
	busy.onColor.mockResolvedValue(false);
	first.view.rerender(
		<HiyoriAvatarBackground active interactive backdrop={busy} />,
	);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	fireEvent.input(screen.getByLabelText("背景色", { selector: "input" }), {
		target: { value: "#654321" },
	});
	expect(area().style.background).toBe("rgb(101, 67, 33)");
	await new Promise((resolve) => setTimeout(resolve, 400));
	expect(busy.onColor).not.toHaveBeenCalled();
	first.view.rerender(
		<HiyoriAvatarBackground
			active
			interactive
			backdrop={{ ...busy, busy: false }}
		/>,
	);
	await waitFor(() => expect(busy.onColor).toHaveBeenCalledWith("#654321"));
	await waitFor(() => expect(area().style.background).toBe("rgb(18, 52, 86)"));
});

test("a colour picked just before the background is switched away is still saved", async () => {
	const first = await fixture();
	const backdrop = backdropOf();
	first.view.rerender(
		<HiyoriAvatarBackground active interactive backdrop={backdrop} />,
	);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	fireEvent.input(screen.getByLabelText("背景色", { selector: "input" }), {
		target: { value: "#abcdef" },
	});
	expect(backdrop.onColor).not.toHaveBeenCalled();
	first.view.unmount();
	expect(backdrop.onColor).toHaveBeenCalledExactlyOnceWith("#abcdef");
});

test("a saved image shows between the area's colour and the model, and is chosen and removed from the background controls", async () => {
	const first = await fixture();
	const layer = () =>
		document.querySelector<HTMLElement>(".hiyori-avatar-backdrop");
	const area = () =>
		document.querySelector<HTMLElement>(".hiyori-avatar-background")!;
	const button = (name: string) =>
		screen.getByRole("button", { name }) as HTMLButtonElement;
	const backdrop = backdropOf();
	first.view.rerender(
		<HiyoriAvatarBackground active interactive backdrop={backdrop} />,
	);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	expect(layer()).toBeNull();
	expect(button("画像を外す").disabled).toBe(true);
	expect(button("既定の背景").disabled).toBe(true);
	fireEvent.click(button("画像を選ぶ"));
	expect(backdrop.onPick).toHaveBeenCalledTimes(1);

	fireEvent.input(screen.getByLabelText("背景色", { selector: "input" }), {
		target: { value: "#f0e6d2" },
	});
	const renders = first.model.render.mock.calls.length;
	const chosen = { ...backdrop, url: "/api/images/image_1/content" };
	first.view.rerender(
		<HiyoriAvatarBackground active interactive backdrop={chosen} />,
	);
	expect(layer()!.style.backgroundImage).toBe(
		'url("/api/images/image_1/content")',
	);
	// The colour stays underneath, so an image that cannot be read leaves it showing.
	expect(area().style.background).toBe("rgb(240, 230, 210)");
	expect(first.model.render.mock.calls.length).toBe(renders);
	expect(createHiyori).toHaveBeenCalledTimes(1);
	fireEvent.click(button("画像を外す"));
	expect(chosen.onClear).toHaveBeenCalledTimes(1);
	fireEvent.click(button("既定の背景"));
	expect(chosen.onClear).toHaveBeenCalledTimes(1);
	expect(chosen.onReset).toHaveBeenCalledTimes(1);
	expect(area().style.background).toBe("");

	// An image alone enables the reset; outside background mode it shows without controls.
	expect(button("既定の背景").disabled).toBe(false);
	first.view.rerender(<HiyoriAvatarBackground active backdrop={chosen} />);
	expect(layer()).not.toBeNull();
	expect(screen.queryByText("モデルの表示調整")).toBeNull();
	first.view.rerender(<HiyoriAvatarBackground active interactive />);
	expect(layer()).toBeNull();
	expect(screen.queryByRole("button", { name: "画像を選ぶ" })).toBeNull();
});

/** The ribbons' layer as the background drives it: one render per drawn frame. */
async function ribbonFixture(reduced = false) {
	vi.clearAllMocks();
	let draw: FrameRequestCallback | undefined;
	let pending = 0;
	let time = performance.now();
	vi.stubGlobal(
		"requestAnimationFrame",
		vi.fn((next: FrameRequestCallback) => {
			draw = next;
			pending++;
			return pending;
		}),
	);
	vi.stubGlobal("cancelAnimationFrame", vi.fn());
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	vi.stubGlobal("matchMedia", () => ({
		matches: reduced,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));
	const model = {
		canvas: document.createElement("canvas"),
		resize: vi.fn(),
		dispose: vi.fn(),
		render: vi.fn(),
	};
	const layer = {
		resize: vi.fn(),
		light: new Float32Array(4),
		lost: false,
		render: vi.fn(() => false),
		dispose: vi.fn(),
	};
	const createRibbonLayer = vi.fn(() => layer);
	const createModel = vi.fn(async () => model);
	vi.mocked(readAssistantMouth).mockReturnValue(0.35);
	const onChange = vi.fn();
	const element = (
		strength: "off" | "subtle" | "standard" | "rich",
		rest: Partial<Parameters<typeof HiyoriAvatarBackground>[0]> = {},
	) => (
		<HiyoriAvatarBackground
			active
			createModel={createModel}
			createRibbonLayer={createRibbonLayer}
			ribbons={{ strength, onChange }}
			{...rest}
		/>
	);
	return {
		model,
		layer,
		createRibbonLayer,
		onChange,
		element,
		/** Frames asked for since the last call. */
		asked: () => {
			const count = pending;
			pending = 0;
			return count;
		},
		step: () => act(() => draw?.((time += 1000))),
		/** The display's next frame, sooner than the model's own pace asks for. */
		blink: () => act(() => draw?.((time += 8))),
	};
}

test("the ribbons share the model's loop and are told the feeling, tone, loudness and state", async () => {
	const { model, layer, createRibbonLayer, element, step } =
		await ribbonFixture();
	const view = render(element("subtle", { phase: "thinking" }));
	await waitFor(() => expect(layer.render).toHaveBeenCalled());
	expect(createRibbonLayer).toHaveBeenCalledTimes(1);
	expect(layer.render).toHaveBeenLastCalledWith(
		expect.any(Number),
		{
			emotion: undefined,
			tone: undefined,
			// The mouth is moving without a cue (a live voice): that is the agent speaking.
			expressing: true,
			speaking: true,
			utterance: undefined,
			phase: "thinking",
			level: 0.5,
			anchor: 0.5,
			still: false,
		},
		"subtle",
	);
	view.rerender(
		element("rich", {
			phase: "listening",
			cue: {
				key: "voice:1:0",
				gestureKey: "voice:1",
				motion: "joyful",
				emotion: "joy",
				tone: "bright",
				speaking: false,
			},
		}),
	);
	await step();
	expect(layer.render).toHaveBeenLastCalledWith(
		expect.any(Number),
		expect.objectContaining({
			emotion: "joy",
			tone: "bright",
			expressing: true,
			speaking: false,
			utterance: "voice:1",
			phase: "listening",
		}),
		"rich",
	);
	// A reply that is only shown is silent, whatever its gesture is called and however the mouth reads.
	view.rerender(
		element("rich", {
			cue: { key: "message:9", motion: "speaking", emotion: "joy" },
		}),
	);
	await step();
	expect(layer.render).toHaveBeenLastCalledWith(
		expect.any(Number),
		expect.objectContaining({ expressing: true, speaking: false }),
		"rich",
	);
	// One frame, one drawing of each.
	expect(layer.render).toHaveBeenCalledTimes(model.render.mock.calls.length);
	// A failing layer is dropped without taking the model's loop down.
	layer.render.mockImplementation(() => {
		throw new Error("lost");
	});
	await step();
	expect(layer.dispose).toHaveBeenCalledTimes(1);
	const drawn = model.render.mock.calls.length;
	await step();
	expect(model.render).toHaveBeenCalledTimes(drawn + 1);
	expect(createRibbonLayer).toHaveBeenCalledTimes(1);
	expect(
		document.querySelector<HTMLElement>(".hiyori-avatar-background")!.dataset
			.avatarState,
	).toBe("ready");
});

test('"なし" makes no ribbons, removes them when chosen later, and unmounting releases them', async () => {
	const { layer, createRibbonLayer, element, step } = await ribbonFixture();
	const view = render(element("off"));
	await step();
	expect(createRibbonLayer).not.toHaveBeenCalled();
	view.rerender(element("standard"));
	await step();
	expect(createRibbonLayer).toHaveBeenCalledTimes(1);
	view.rerender(element("off"));
	await step();
	expect(layer.dispose).toHaveBeenCalledTimes(1);
	const drawn = layer.render.mock.calls.length;
	await step();
	expect(layer.render).toHaveBeenCalledTimes(drawn);
	view.rerender(element("subtle"));
	await step();
	expect(createRibbonLayer).toHaveBeenCalledTimes(2);
	view.unmount();
	expect(layer.dispose).toHaveBeenCalledTimes(2);
});

test("with reduced motion the loop runs only while the ribbons' colour is changing, and the model is drawn once", async () => {
	const { model, layer, element, asked, step } = await ribbonFixture(true);
	layer.render.mockReturnValue(true);
	const view = render(element("standard"));
	await waitFor(() => expect(layer.render).toHaveBeenCalled());
	expect(layer.render).toHaveBeenLastCalledWith(
		expect.any(Number),
		expect.objectContaining({ still: true, level: 0, expressing: false }),
		"standard",
	);
	expect(model.render).toHaveBeenCalledTimes(1);
	expect(asked()).toBe(1);
	await step();
	await step();
	expect(layer.render).toHaveBeenCalledTimes(3);
	expect(model.render).toHaveBeenCalledTimes(1);
	layer.render.mockReturnValue(false);
	asked();
	await step();
	expect(asked()).toBe(0);
	// A new feeling starts the loop again; nothing else does.
	view.rerender(
		element("standard", {
			cue: { key: "message:1", motion: "joyful", emotion: "joy" },
		}),
	);
	expect(asked()).toBe(1);
	await step();
	expect(layer.render).toHaveBeenLastCalledWith(
		expect.any(Number),
		expect.objectContaining({ emotion: "joy", still: true }),
		"standard",
	);
	expect(model.render).toHaveBeenCalledTimes(1);
});

test("the ribbons have their own choice in the panel, apart from the colour and the image", async () => {
	const { onChange, element } = await ribbonFixture();
	const onReset = vi.fn();
	const backdrop = {
		url: "/image.png",
		color: "#123456",
		busy: false,
		onPick: vi.fn(),
		onClear: vi.fn(),
		onColor: vi.fn(async () => true),
		onReset,
	};
	const view = render(element("subtle", { interactive: true, backdrop }));
	const group = screen.getByRole("group", { name: "光のリボン" });
	const names = Array.from(group.querySelectorAll("button"), (button) => [
		button.textContent,
		button.getAttribute("aria-pressed"),
	]);
	expect(names).toEqual([
		["なし", "false"],
		["控えめ", "true"],
		["標準", "false"],
		["豊か", "false"],
	]);
	// Not inside the background's own section.
	expect(screen.getByRole("group", { name: "背景" }).contains(group)).toBe(
		false,
	);
	fireEvent.click(screen.getByRole("button", { name: "豊か" }));
	expect(onChange).toHaveBeenCalledExactlyOnceWith("rich");
	fireEvent.click(screen.getByRole("button", { name: "既定の背景" }));
	expect(onReset).toHaveBeenCalledTimes(1);
	expect(onChange).toHaveBeenCalledTimes(1);
	// Without the ribbons' choice the panel has no such section.
	view.rerender(
		<HiyoriAvatarBackground active interactive backdrop={backdrop} />,
	);
	expect(screen.queryByRole("group", { name: "光のリボン" })).toBeNull();
});

test("a 3D figure picks up the ribbons' light, and a still one is drawn again only when that light changed", async () => {
	const { model, layer, element, asked, step } = await ribbonFixture(true);
	layer.light.set([1, 0.85, 0.3, 0.6]);
	const lit = layer;
	const setRibbonLight = vi.fn(() => true);
	Object.assign(model, { setRibbonLight });
	const view = render(element("standard", { kind: "glb-maid" }));
	await waitFor(() => expect(lit.render).toHaveBeenCalled());
	expect(setRibbonLight).toHaveBeenLastCalledWith(layer.light);
	expect(model.render).toHaveBeenCalledTimes(1);
	// The lights changed: one more frame draws the still figure under them.
	expect(asked()).toBe(1);
	setRibbonLight.mockReturnValue(false);
	await step();
	expect(model.render).toHaveBeenCalledTimes(2);
	expect(asked()).toBe(0);
	// Turning the ribbons off takes their light off the figure as well.
	setRibbonLight.mockReturnValue(true);
	view.rerender(element("off", { kind: "glb-maid" }));
	await step();
	expect(setRibbonLight).toHaveBeenLastCalledWith(null);
	expect(lit.dispose).toHaveBeenCalledTimes(1);
	setRibbonLight.mockReturnValue(false);
	await step();
	expect(model.render).toHaveBeenCalledTimes(3);
	expect(asked()).toBe(2);
});

test("ribbons whose context was lost are made again, a few times at most", async () => {
	const { layer, createRibbonLayer, element, step } = await ribbonFixture();
	const state = layer;
	render(element("standard"));
	await waitFor(() => expect(layer.render).toHaveBeenCalled());
	expect(createRibbonLayer).toHaveBeenCalledTimes(1);
	state.lost = true;
	await step();
	expect(layer.dispose).toHaveBeenCalledTimes(1);
	expect(createRibbonLayer).toHaveBeenCalledTimes(2);
	// A browser that keeps taking the context away is left alone after three more tries.
	for (let i = 0; i < 6; i++) await step();
	expect(createRibbonLayer).toHaveBeenCalledTimes(4);
	const drawn = layer.render.mock.calls.length;
	await step();
	expect(layer.render).toHaveBeenCalledTimes(drawn);
});

test("with reduced motion a lost context wakes the resting loop, which makes the ribbons again", async () => {
	const { layer, createRibbonLayer, element, asked, step } =
		await ribbonFixture(true);
	const state = layer;
	render(element("standard"));
	await waitFor(() => expect(layer.render).toHaveBeenCalled());
	// Settled: nothing asks for another frame.
	expect(asked()).toBe(0);
	const onLost = (
		createRibbonLayer.mock.calls[0] as unknown as [HTMLElement, () => void]
	)[1];
	state.lost = true;
	act(() => onLost());
	expect(asked()).toBe(1);
	await step();
	expect(layer.dispose).toHaveBeenCalledTimes(1);
	expect(createRibbonLayer).toHaveBeenCalledTimes(2);
});

test("ribbons that have drawn well for a while are forgiven an old loss", async () => {
	const { layer, createRibbonLayer, element, step } = await ribbonFixture();
	const state = layer;
	render(element("standard"));
	await waitFor(() => expect(layer.render).toHaveBeenCalled());
	state.lost = true;
	await step();
	expect(createRibbonLayer).toHaveBeenCalledTimes(2);
	state.lost = false;
	for (let i = 0; i < 241; i++) await step();
	// A later loss gets the full three tries again, not the two that were left.
	state.lost = true;
	for (let i = 0; i < 6; i++) await step();
	expect(createRibbonLayer).toHaveBeenCalledTimes(5);
});

test("the ribbons fly on every frame of the display while the model keeps its own pace, except with reduced motion", async () => {
	const { model, layer, element, step, blink } = await ribbonFixture();
	layer.render.mockReturnValue(true);
	render(element("standard"));
	await waitFor(() => expect(layer.render).toHaveBeenCalled());
	await step();
	const models = model.render.mock.calls.length;
	const ribbons = layer.render.mock.calls.length;
	await blink();
	await blink();
	expect(model.render).toHaveBeenCalledTimes(models);
	expect(layer.render).toHaveBeenCalledTimes(ribbons + 2);
	cleanup();

	const still = await ribbonFixture(true);
	still.layer.render.mockReturnValue(true);
	render(still.element("standard"));
	await waitFor(() => expect(still.layer.render).toHaveBeenCalled());
	const drawn = still.layer.render.mock.calls.length;
	await still.blink();
	expect(still.layer.render).toHaveBeenCalledTimes(drawn);
});
