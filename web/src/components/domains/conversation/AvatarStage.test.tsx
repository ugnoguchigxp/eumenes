import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "bun:test";
import { AvatarStage } from "./AvatarStage";
import { avatarShaderOptions } from "./avatarShaderRegistry";
import { defaultAvatarView, type Bridge } from "../../../domains/avatar";
import { readAssistantMouth } from "../../../domains/audio";

const createTestModel =
	vi.fn<Parameters<typeof AvatarStage>[0]["createModel"]>();
const modelProps = { kind: "glb-maid", createModel: createTestModel } as const;
vi.mock("../../../domains/audio", () => ({ readAssistantMouth: vi.fn() }));

/** Shows the same stage with a shader kept for it, as the settings do. */
function keepShader({ rerender }: ReturnType<typeof render>) {
	const show = (chosen: string) =>
		rerender(
			<AvatarStage
				{...modelProps}
				active
				interactive
				shaders={avatarShaderOptions}
				shader={{ chosen, onChoose: show }}
			/>,
		);
	show("standard");
}

beforeEach(() => localStorage.clear());

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

async function fixture(reduced = false) {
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
		setBackgroundColor: vi.fn(),
		resize: vi.fn(),
		dispose: vi.fn(),
		render: vi.fn(),
	};
	vi.mocked(createTestModel).mockResolvedValue(model);
	vi.mocked(readAssistantMouth).mockReturnValue(0.45);
	const view = render(<AvatarStage {...modelProps} active phase="thinking" />);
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
		undefined,
	);
	view.rerender(
		<AvatarStage
			{...modelProps}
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
	const vowels = [0, 0.2, 0, 0.7, 0] as const;
	vi.mocked(readAssistantMouth).mockImplementation((articulation) => {
		if (articulation) articulation.vowels = vowels;
		return 0.45;
	});
	step();
	expect(model.render).toHaveBeenLastCalledWith(
		expect.any(Number),
		"joyful",
		0.45,
		0.6,
		defaultAvatarView,
		expect.objectContaining({ key: "speech:1", motion: "joyful" }),
		vowels,
	);
	vi.mocked(readAssistantMouth).mockImplementation((articulation) => {
		if (articulation) articulation.vowels = undefined;
		return 0;
	});
	view.rerender(<AvatarStage {...modelProps} active phase="listening" />);
	step();
	expect(model.render).toHaveBeenLastCalledWith(
		expect.any(Number),
		"listening",
		0,
		undefined,
		defaultAvatarView,
		null,
		undefined,
	);
	expect(createTestModel).toHaveBeenCalledTimes(1);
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
		undefined,
	);
	expect(readAssistantMouth).not.toHaveBeenCalled();
});

test("view controls only appear in background mode, preserve framing across chat toggles and reset without remounting", async () => {
	const { view, model, step } = await fixture();
	expect(screen.queryByText("モデルの表示調整")).toBeNull();
	view.rerender(<AvatarStage {...modelProps} active interactive />);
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
	view.rerender(<AvatarStage {...modelProps} active />);
	step();
	expect(screen.queryByText("モデルの表示調整")).toBeNull();
	expect(model.render.mock.lastCall?.[4]).toEqual({
		zoom: 2.35,
		x: 0.12,
		y: -0.08,
	});
	view.rerender(<AvatarStage {...modelProps} active interactive />);
	// Closed again, with the framing kept.
	expect(screen.queryByRole("slider", { name: "ズーム" })).toBeNull();
	fireEvent.click(screen.getByText("モデルの表示調整"));
	expect(
		(screen.getByRole("slider", { name: "ズーム" }) as HTMLInputElement).value,
	).toBe("235");
	fireEvent.click(screen.getByRole("button", { name: "胸上" }));
	expect(model.render.mock.lastCall?.[4]).toEqual({ zoom: 2.6, x: 0, y: 0 });
	fireEvent.click(screen.getByRole("button", { name: "全身" }));
	expect(model.render.mock.lastCall?.[4]).toEqual(defaultAvatarView);
	expect(createTestModel).toHaveBeenCalledTimes(1);
	expect(model.dispose).not.toHaveBeenCalled();
});

test("manual framing redraws once in reduced motion without starting animation or reloading", async () => {
	const { view, model } = await fixture(true);
	view.rerender(<AvatarStage {...modelProps} active interactive />);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	const before = model.render.mock.calls.length;
	fireEvent.click(screen.getByRole("button", { name: "胸上" }));
	expect(model.render).toHaveBeenCalledTimes(before + 1);
	expect(model.render).toHaveBeenLastCalledWith(
		0,
		"neutral",
		0,
		undefined,
		{ zoom: 2.6, x: 0, y: 0 },
		null,
		undefined,
	);
	expect(requestAnimationFrame).not.toHaveBeenCalled();
	expect(createTestModel).toHaveBeenCalledTimes(1);
});

test("turning a still model redraws without reloading and the presets preserve focus", async () => {
	const { view, model } = await fixture(true);
	keepShader(view);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	const turn = screen.getByRole("slider", { name: "モデルの回転" });
	const focus = screen.getByRole("checkbox", {
		name: "顔と視線をフォーカス",
	}) as HTMLInputElement;
	const button = (name: string) => screen.getByRole("button", { name });
	const current = () => model.render.mock.lastCall?.[4];
	expect(focus.checked).toBe(true);
	expect(turn.getAttribute("min")).toBe("-60");
	expect(turn.getAttribute("max")).toBe("60");
	const before = model.render.mock.calls.length;
	fireEvent.change(turn, { target: { value: "-35" } });
	const standard = { ...defaultAvatarView, shading: "standard" };
	expect(current()).toEqual({ ...standard, yaw: -35 });
	fireEvent.click(focus);
	expect(model.render).toHaveBeenCalledTimes(before + 2);
	expect(current()).toEqual({ ...standard, yaw: -35, focusCamera: false });
	fireEvent.click(button("胸上"));
	fireEvent.click(button("アニメ"));
	const turned = {
		...defaultAvatarView,
		yaw: -35,
		focusCamera: false,
		shading: "anime",
	};
	expect(current()).toEqual({ ...turned, zoom: 2.6 });
	fireEvent.click(button("全身"));
	expect(current()).toEqual(turned);
	fireEvent.click(button("正面"));
	expect(current()).toEqual({ ...turned, yaw: 0 });
	expect(requestAnimationFrame).not.toHaveBeenCalled();
	expect(createTestModel).toHaveBeenCalledTimes(1);
});

test("walking with the model is chosen above its turn and sets the turn and focus aside on the walk, whatever the framing", async () => {
	const { view, model } = await fixture(true);
	const theme = (kind: "walk" | "none") => ({
		kind,
		ribbons: "subtle" as const,
		onKind: vi.fn(),
		onRibbons: vi.fn(),
	});
	// The same maker each time, or the stage would load the model again.
	const noWalk = () => null;
	const stage = (kind: "walk" | "none") => (
		<AvatarStage
			{...modelProps}
			active
			interactive
			theme={theme(kind)}
			createWalkLayer={noWalk}
		/>
	);
	view.rerender(stage("walk"));
	await waitFor(() =>
		expect(
			document
				.querySelector("[data-avatar-state]")
				?.getAttribute("data-avatar-state"),
		).toBe("ready"),
	);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	const walk = screen.getByRole("button", { name: "モデルと歩く" });
	const turn = screen.getByRole("slider", { name: "モデルの回転" });
	const focus = screen.getByRole("checkbox", { name: "顔と視線をフォーカス" });
	// Above the turn.
	expect(
		walk.compareDocumentPosition(turn) & Node.DOCUMENT_POSITION_FOLLOWING,
	).toBeTruthy();
	expect(walk.getAttribute("aria-pressed")).toBe("false");
	expect(turn.matches(":disabled")).toBe(false);
	const current = () => model.render.mock.lastCall?.[4];
	fireEvent.click(walk);
	expect(current()).toEqual({ ...defaultAvatarView, walk: true });
	expect(walk.getAttribute("aria-pressed")).toBe("true");
	expect(turn.matches(":disabled")).toBe(true);
	expect(focus.matches(":disabled")).toBe(true);
	// The framings can still be chosen, and keep the walking.
	fireEvent.click(screen.getByRole("button", { name: "胸上" }));
	expect(current()).toEqual({ ...defaultAvatarView, zoom: 2.6, walk: true });
	const whole = screen.getByRole("button", { name: "全身" });
	expect(whole.matches(":disabled")).toBe(false);
	fireEvent.click(whole);
	expect(current()).toEqual({ ...defaultAvatarView, walk: true });
	expect(turn.matches(":disabled")).toBe(true);
	// Away from the walk the choice is kept, and the turn and focus can be set.
	view.rerender(stage("none"));
	expect(walk.getAttribute("aria-pressed")).toBe("true");
	expect(turn.matches(":disabled")).toBe(false);
	expect(focus.matches(":disabled")).toBe(false);
});

test.each([false, true])(
	"the model is hidden next to walking with it while the theme behind goes on, and comes back as it was framed (reduced motion: %s)",
	async (reduced) => {
		const { view, model, step } = await fixture(reduced);
		const bridge = { camera: {} } as Bridge;
		const maid = { ...model, bridge: () => bridge };
		const ship = vi.fn();
		const space = {
			lost: false,
			light: new Float32Array(4),
			resize() {},
			render(_seconds: number, _still: boolean, under: unknown) {
				ship(under);
				return false;
			},
			vision() {},
			dispose: vi.fn(),
		};
		view.unmount();
		vi.mocked(createTestModel).mockResolvedValue(maid);
		const element = (
			<AvatarStage
				{...modelProps}
				active
				interactive
				createSpaceLayer={() => space as never}
				theme={{
					kind: "space",
					ribbons: "subtle",
					onKind: vi.fn(),
					onRibbons: vi.fn(),
				}}
			/>
		);
		const shown = render(element);
		await waitFor(() => expect(ship).toHaveBeenLastCalledWith(bridge));
		fireEvent.click(screen.getByText("モデルの表示調整"));
		fireEvent.click(screen.getByRole("button", { name: "胸上" }));
		const hide = screen.getByRole("button", { name: "モデルを隠す" });
		expect(hide.parentElement).toBe(
			screen.getByRole("button", { name: "モデルと歩く" }).parentElement,
		);
		const visibility = () => model.canvas.style.visibility;
		expect(visibility()).toBe("");

		const renders = model.render.mock.calls.length;
		fireEvent.click(hide);
		expect(visibility()).toBe("hidden");
		// Its ship goes with it, and space is drawn on.
		expect(ship).toHaveBeenLastCalledWith(null);
		const behind = ship.mock.calls.length;
		step();
		if (!reduced) expect(ship.mock.calls.length).toBeGreaterThan(behind);
		// Framed while it is away.
		fireEvent.click(screen.getByRole("button", { name: "全身" }));
		expect(visibility()).toBe("hidden");
		expect(model.render).toHaveBeenCalledTimes(renders);

		// Still away when the stage is opened again.
		shown.unmount();
		render(element);
		await waitFor(() => expect(visibility()).toBe("hidden"));
		expect(model.render).toHaveBeenCalledTimes(renders);
		fireEvent.click(screen.getByText("モデルの表示調整"));
		fireEvent.click(screen.getByRole("button", { name: "モデルを表示" }));
		expect(visibility()).toBe("");
		expect(model.render.mock.lastCall?.[4]).toEqual({
			...defaultAvatarView,
			hidden: false,
		});
		expect(ship).toHaveBeenLastCalledWith(bridge);
		expect(screen.getByRole("button", { name: "モデルを隠す" })).toBeTruthy();
	},
);

test("changing GLB shading keeps the mounted still model and is independent of framing", async () => {
	const { view, model } = await fixture(true);
	keepShader(view);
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
	expect(createTestModel).toHaveBeenCalledTimes(1);
	expect(model.dispose).not.toHaveBeenCalled();
	expect(requestAnimationFrame).not.toHaveBeenCalled();

	// If a saved shader is later removed from the registry, framing is preserved and standard becomes active.
	view.unmount();
	const withoutHologram = avatarShaderOptions.filter(
		(option) => option.id !== "hologram",
	);
	render(
		<AvatarStage
			{...modelProps}
			active
			interactive
			shaders={withoutHologram}
			shader={{ chosen: "hologram", onChoose() {} }}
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
			undefined,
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
	first.view.rerender(<AvatarStage {...modelProps} active interactive />);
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
	second.view.rerender(<AvatarStage {...modelProps} active interactive />);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	fireEvent.click(screen.getByRole("button", { name: "全身" }));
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

test("a picked colour immediately updates the background and ambient light, is saved once when the picker rests, and the saved colour returns after remounting", async () => {
	const first = await fixture();
	const area = () => document.querySelector<HTMLElement>(".avatar-background")!;
	expect(area().style.background).toBe("");
	const backdrop = backdropOf();
	first.view.rerender(
		<AvatarStage {...modelProps} active interactive backdrop={backdrop} />,
	);
	fireEvent.click(screen.getByText("背景テーマ"));
	expect(
		(screen.getByRole("button", { name: "既定の背景" }) as HTMLButtonElement)
			.disabled,
	).toBe(true);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	fireEvent.click(screen.getByRole("button", { name: "胸上" }));
	// One menu at a time: the background's own takes the view's place.
	fireEvent.click(screen.getByText("背景テーマ"));
	expect(screen.queryByRole("button", { name: "胸上" })).toBeNull();
	const renders = first.model.render.mock.calls.length;
	const picker = screen.getByLabelText("背景色", { selector: "input" });
	fireEvent.input(picker, { target: { value: "#000000" } });
	fireEvent.input(picker, { target: { value: "#f0e6d2" } });
	expect(area().style.background).toBe("rgb(240, 230, 210)");
	expect(screen.getByText("#f0e6d2")).toBeTruthy();
	expect(first.model.render.mock.calls.length).toBe(renders + 2);
	expect(first.model.setBackgroundColor).toHaveBeenLastCalledWith("#f0e6d2");
	expect(first.model.render.mock.lastCall?.[4]).toEqual({
		zoom: 2.6,
		x: 0,
		y: 0,
	});
	await waitFor(() => expect(backdrop.onColor).toHaveBeenCalledTimes(1));
	expect(backdrop.onColor).toHaveBeenCalledWith("#f0e6d2");
	const saved = { ...backdrop, color: "#f0e6d2" };
	first.view.rerender(
		<AvatarStage {...modelProps} active interactive backdrop={saved} />,
	);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	fireEvent.click(screen.getByRole("button", { name: "全身" }));
	expect(first.model.render.mock.lastCall?.[4]).toEqual(defaultAvatarView);
	expect(area().style.background).toBe("rgb(240, 230, 210)");
	first.view.rerender(<AvatarStage {...modelProps} active backdrop={saved} />);
	expect(area().style.background).toBe("rgb(240, 230, 210)");
	expect(createTestModel).toHaveBeenCalledTimes(1);
	first.view.unmount();
	// The saved colour has nothing left to save on unmount.
	expect(saved.onColor).toHaveBeenCalledTimes(1);

	const second = await fixture();
	second.view.rerender(
		<AvatarStage {...modelProps} active interactive backdrop={saved} />,
	);
	expect(area().style.background).toBe("rgb(240, 230, 210)");
	fireEvent.click(screen.getByText("背景テーマ"));
	fireEvent.click(screen.getByRole("button", { name: "既定の背景" }));
	expect(saved.onReset).toHaveBeenCalledTimes(1);
	second.view.rerender(
		<AvatarStage
			{...modelProps}
			active
			interactive
			backdrop={{ ...saved, color: null }}
		/>,
	);
	expect(area().style.background).toBe("");
});

test("a colour that is not saved falls back to the saved one, and nothing saves while another save is in flight", async () => {
	const first = await fixture();
	const area = () => document.querySelector<HTMLElement>(".avatar-background")!;
	const busy = { ...backdropOf("#123456"), busy: true };
	busy.onColor.mockResolvedValue(false);
	first.view.rerender(
		<AvatarStage {...modelProps} active interactive backdrop={busy} />,
	);
	fireEvent.click(screen.getByText("背景テーマ"));
	fireEvent.input(screen.getByLabelText("背景色", { selector: "input" }), {
		target: { value: "#654321" },
	});
	expect(area().style.background).toBe("rgb(101, 67, 33)");
	await new Promise((resolve) => setTimeout(resolve, 400));
	expect(busy.onColor).not.toHaveBeenCalled();
	first.view.rerender(
		<AvatarStage
			{...modelProps}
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
		<AvatarStage {...modelProps} active interactive backdrop={backdrop} />,
	);
	fireEvent.click(screen.getByText("背景テーマ"));
	fireEvent.input(screen.getByLabelText("背景色", { selector: "input" }), {
		target: { value: "#abcdef" },
	});
	expect(backdrop.onColor).not.toHaveBeenCalled();
	first.view.unmount();
	expect(backdrop.onColor).toHaveBeenCalledExactlyOnceWith("#abcdef");
});

test("a saved image shows between the area's colour and the model, and is chosen and removed from the background controls", async () => {
	const first = await fixture();
	const layer = () => document.querySelector<HTMLElement>(".avatar-backdrop");
	const area = () => document.querySelector<HTMLElement>(".avatar-background")!;
	const button = (name: string) =>
		screen.getByRole("button", { name }) as HTMLButtonElement;
	const backdrop = backdropOf();
	first.view.rerender(
		<AvatarStage {...modelProps} active interactive backdrop={backdrop} />,
	);
	fireEvent.click(screen.getByText("背景テーマ"));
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
		<AvatarStage {...modelProps} active interactive backdrop={chosen} />,
	);
	expect(layer()!.style.backgroundImage).toBe(
		'url("/api/images/image_1/content")',
	);
	// The colour stays underneath, so an image that cannot be read leaves it showing.
	expect(area().style.background).toBe("rgb(240, 230, 210)");
	expect(first.model.render.mock.calls.length).toBe(renders);
	expect(first.model.setBackgroundColor).toHaveBeenLastCalledWith("#f0e6d2");
	expect(createTestModel).toHaveBeenCalledTimes(1);
	fireEvent.click(button("画像を外す"));
	expect(chosen.onClear).toHaveBeenCalledTimes(1);
	fireEvent.click(button("既定の背景"));
	expect(chosen.onClear).toHaveBeenCalledTimes(1);
	expect(chosen.onReset).toHaveBeenCalledTimes(1);
	expect(area().style.background).toBe("");

	// An image alone enables the reset; outside background mode it shows without controls.
	expect(button("既定の背景").disabled).toBe(false);
	first.view.rerender(<AvatarStage {...modelProps} active backdrop={chosen} />);
	expect(layer()).not.toBeNull();
	expect(screen.queryByText("背景テーマ")).toBeNull();
	first.view.rerender(<AvatarStage {...modelProps} active interactive />);
	expect(layer()).toBeNull();
	fireEvent.click(screen.getByText("背景テーマ"));
	expect(screen.queryByRole("button", { name: "画像を選ぶ" })).toBeNull();
});
