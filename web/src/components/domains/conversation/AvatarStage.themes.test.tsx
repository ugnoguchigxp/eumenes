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
import { readAssistantMouth } from "../../../domains/audio";
import {
	defaultFlightChoice,
	defaultSubmarineChoice,
	defaultTrainChoice,
	type AvatarGait,
	type FlightChoice,
	type SubmarineChoice,
	type TrainChoice,
} from "../../../domains/avatar";

/** The themes behind the model: the ribbons of light, the voyage through space and the train window. */
const createTestModel = vi.fn<Parameters<typeof AvatarStage>[0]["createModel"]>(
	async () => ({
		canvas: document.createElement("canvas"),
		resize: vi.fn(),
		dispose: vi.fn(),
		render: vi.fn(),
	}),
);
const modelProps = { kind: "glb-maid", createModel: createTestModel } as const;
vi.mock("../../../domains/audio", () => ({ readAssistantMouth: vi.fn() }));

beforeEach(() => localStorage.clear());

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const openTheme = () => fireEvent.click(screen.getByText("背景テーマ"));

/** The layers behind the model as the background drives them: one render per drawn frame. */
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
		setHologram: vi.fn<(on: boolean, redraw: () => void) => void>(),
	};
	const layer = {
		resize: vi.fn(),
		light: new Float32Array(4),
		lost: false,
		render: vi.fn(() => false),
		dispose: vi.fn(),
	};
	const createRibbonLayer = vi.fn(() => layer);
	const space = {
		flight: {
			clip: "motion_cockpit_cruise" as const,
			time: 0,
			clock: 0,
			tunnel: 0,
		},
		resize: vi.fn(),
		lost: false,
		light: new Float32Array(4),
		render: vi.fn(() => false),
		vision: vi.fn(),
		depart: vi.fn(),
		dispose: vi.fn(),
	};
	const createSpaceLayer = vi.fn(() => space);
	const train = {
		resize: vi.fn(),
		lost: false,
		nearestBird: Number.POSITIVE_INFINITY,
		light: new Float32Array(4),
		render: vi.fn(() => false),
		environment: vi.fn(),
		vision: vi.fn(),
		dispose: vi.fn(),
	};
	const createTrainLayer = vi.fn(() => train);
	const submarine = {
		resize: vi.fn(),
		lost: false,
		light: new Float32Array(4),
		render: vi.fn(() => false),
		environment: vi.fn(),
		vision: vi.fn(),
		place: {
			time: 0,
			dive: 0,
			stage: "shallow" as const,
			sight: "reef" as const,
		},
		dispose: vi.fn(),
	};
	const createSubmarineLayer = vi.fn(() => submarine);
	const walk = {
		resize: vi.fn(),
		lost: false,
		light: new Float32Array(4),
		gait: {
			speed: 0.9825,
			phase: 1.2,
			roadYaw: 0.25,
			bob: 0.02,
			sway: 0.01,
		} as AvatarGait | null,
		render: vi.fn(() => false),
		environment: vi.fn(),
		vision: vi.fn(),
		dispose: vi.fn(),
	};
	const createWalkLayer = vi.fn(() => walk as never);
	const aerial = {
		resize: vi.fn(),
		lost: false,
		light: new Float32Array(4),
		render: vi.fn(() => false),
		environment: vi.fn(),
		vision: vi.fn(),
		dispose: vi.fn(),
	};
	const createFlightLayer = vi.fn(() => aerial as never);
	const onFlight = vi.fn();
	const onFlightReset = vi.fn();
	const createModel = vi.fn(async () => model);
	vi.mocked(readAssistantMouth).mockReturnValue(0.35);
	const onChange = vi.fn();
	const onKind = vi.fn();
	const onTrain = vi.fn();
	const onTrainReset = vi.fn();
	const onSubmarine = vi.fn();
	const onSubmarineReset = vi.fn();
	/** The theme: none ("off"), the voyage through space, the train window, the submarine, or the ribbons at a strength. */
	const element = (
		choice:
			| "off"
			| "space"
			| "train"
			| "submarine"
			| "walk"
			| "flight"
			| "subtle"
			| "standard"
			| "rich",
		rest: Partial<Parameters<typeof AvatarStage>[0]> = {},
		/** What the settings hold for the train window. */
		saved: TrainChoice = defaultTrainChoice,
		/** What the settings hold for the submarine window. */
		sea: SubmarineChoice = defaultSubmarineChoice,
		/** What the settings hold for the flight. */
		air: FlightChoice = defaultFlightChoice,
	) => (
		<AvatarStage
			kind="glb-maid"
			active
			createModel={createModel}
			createRibbonLayer={createRibbonLayer}
			createSpaceLayer={createSpaceLayer}
			createTrainLayer={createTrainLayer}
			createSubmarineLayer={createSubmarineLayer}
			createWalkLayer={createWalkLayer}
			createFlightLayer={createFlightLayer}
			theme={{
				kind:
					choice === "off"
						? "none"
						: choice === "space" ||
							  choice === "train" ||
							  choice === "submarine" ||
							  choice === "walk" ||
							  choice === "flight"
							? choice
							: "ribbons",
				ribbons:
					choice === "off" ||
					choice === "space" ||
					choice === "train" ||
					choice === "submarine" ||
					choice === "walk" ||
					choice === "flight"
						? "subtle"
						: choice,
				onKind,
				onRibbons: onChange,
				train: saved,
				onTrain,
				onTrainReset,
				submarine: sea,
				onSubmarine,
				onSubmarineReset,
				flight: air,
				onFlight,
				onFlightReset,
			}}
			{...rest}
		/>
	);
	return {
		model,
		layer,
		createRibbonLayer,
		space,
		createSpaceLayer,
		train,
		createTrainLayer,
		submarine,
		createSubmarineLayer,
		walk,
		aerial,
		createFlightLayer,
		onFlight,
		onFlightReset,
		onChange,
		onKind,
		onTrain,
		onTrainReset,
		onSubmarine,
		onSubmarineReset,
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
		/** One second of a 60 Hz display. */
		second: async () => {
			for (let frame = 0; frame < 60; frame++)
				await act(() => draw?.((time += 1000 / 60)));
		},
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
		document.querySelector<HTMLElement>(".avatar-background")!.dataset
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

test("the theme behind the model is one choice in a menu of its own, apart from the colour and the image", async () => {
	const { onChange, onKind, element } = await ribbonFixture();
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
	const pressed = (group: HTMLElement) =>
		Array.from(
			group.querySelectorAll(
				":scope > div:first-of-type button, :scope > button",
			),
			(button) => [button.textContent, button.getAttribute("aria-pressed")],
		);
	const view = render(element("subtle", { interactive: true, backdrop }));
	// The model's own menu has nothing of what is behind it.
	fireEvent.click(screen.getByText("モデルの表示調整"));
	expect(screen.queryByRole("group", { name: "背景テーマ" })).toBeNull();
	expect(screen.queryByRole("group", { name: "背景色と画像" })).toBeNull();
	openTheme();
	const group = screen.getByRole("group", { name: "背景テーマ" });
	expect(pressed(group)).toEqual([
		["なし", "false"],
		["光のリボン", "true"],
		["宇宙旅行", "false"],
		["車窓", "false"],
		["スノードーム", "false"],
		["海中探索", "false"],
		["散歩", "false"],
		["AI研究室", "false"],
		["飛行", "false"],
	]);
	// Not inside the colour's and the image's own section.
	expect(
		screen.getByRole("group", { name: "背景色と画像" }).contains(group),
	).toBe(false);
	// The ribbons' strength shows with the ribbons.
	const strength = screen.getByRole("group", { name: "光のリボンの強さ" });
	expect(group.contains(strength)).toBe(true);
	expect(pressed(strength)).toEqual([
		["控えめ", "true"],
		["標準", "false"],
		["豊か", "false"],
	]);
	fireEvent.click(screen.getByRole("button", { name: "豊か" }));
	expect(onChange).toHaveBeenCalledExactlyOnceWith("rich");
	fireEvent.click(screen.getByRole("button", { name: "宇宙旅行" }));
	expect(onKind).toHaveBeenCalledExactlyOnceWith("space");
	fireEvent.click(screen.getByRole("button", { name: "既定の背景" }));
	expect(onReset).toHaveBeenCalledTimes(1);
	expect(onChange).toHaveBeenCalledTimes(1);
	expect(onKind).toHaveBeenCalledTimes(1);
	// Another theme has no strength to choose.
	view.rerender(element("space", { interactive: true, backdrop }));
	expect(
		screen
			.getByRole("button", { name: "宇宙旅行" })
			.getAttribute("aria-pressed"),
	).toBe("true");
	expect(screen.queryByRole("group", { name: "光のリボンの強さ" })).toBeNull();
	// Without a theme to choose the menu has no such section.
	view.rerender(
		<AvatarStage {...modelProps} active interactive backdrop={backdrop} />,
	);
	expect(screen.queryByRole("group", { name: "背景テーマ" })).toBeNull();
});

/** The themes that cover the area: the voyage through space, the train window and the submarine. */
const sceneries = [
	["the voyage through space", "space"],
	["the train window", "train"],
	["the submarine", "submarine"],
] as const;
const sceneOf = (
	fixture: Awaited<ReturnType<typeof ribbonFixture>>,
	choice: "space" | "train" | "submarine",
) =>
	choice === "space"
		? { scene: fixture.space, create: fixture.createSpaceLayer }
		: choice === "train"
			? { scene: fixture.train, create: fixture.createTrainLayer }
			: { scene: fixture.submarine, create: fixture.createSubmarineLayer };
/** What a theme is told besides the clock and whether motion is reduced: the voyage, of the ship (none here). */
const toldOf = (choice: "space" | "train" | "submarine") =>
	choice === "space" ? [null] : [];

test.each(sceneries)(
	"%s and the ribbons are never drawn together, and each is released when the other is chosen",
	async (_, choice) => {
		const fixture = await ribbonFixture();
		const { layer, createRibbonLayer, element, step } = fixture;
		const { scene, create } = sceneOf(fixture, choice);
		const view = render(element(choice));
		await waitFor(() => expect(scene.render).toHaveBeenCalled());
		expect(create).toHaveBeenCalledTimes(1);
		expect(createRibbonLayer).not.toHaveBeenCalled();
		// It follows nothing but the clock, and whether motion is reduced.
		expect(scene.render).toHaveBeenLastCalledWith(
			expect.any(Number),
			false,
			...toldOf(choice),
		);
		view.rerender(element("standard"));
		await step();
		expect(scene.dispose).toHaveBeenCalledTimes(1);
		expect(createRibbonLayer).toHaveBeenCalledTimes(1);
		const drawn = scene.render.mock.calls.length;
		await step();
		expect(scene.render).toHaveBeenCalledTimes(drawn);
		view.rerender(element(choice));
		await step();
		expect(layer.dispose).toHaveBeenCalledTimes(1);
		expect(create).toHaveBeenCalledTimes(2);
		view.rerender(element("off"));
		await step();
		expect(scene.dispose).toHaveBeenCalledTimes(2);
		view.rerender(element(choice));
		await step();
		view.unmount();
		expect(scene.dispose).toHaveBeenCalledTimes(3);
		expect(layer.dispose).toHaveBeenCalledTimes(1);
	},
);

test.each(sceneries)(
	"%s is drawn with the model 24 times a second, rests with reduced motion, and is made again after a lost context",
	async (_, choice) => {
		const fixture = await ribbonFixture();
		const { model, element, step, blink, second } = fixture;
		const { scene, create } = sceneOf(fixture, choice);
		scene.render.mockReturnValue(true);
		render(element(choice));
		await waitFor(() => expect(scene.render).toHaveBeenCalled());
		await step();
		const models = model.render.mock.calls.length;
		const drawn = scene.render.mock.calls.length;
		// Taking turns of two and three frames, not always three.
		await second();
		expect(model.render).toHaveBeenCalledTimes(models + 24);
		expect(scene.render).toHaveBeenCalledTimes(drawn + 24);
		await blink();
		await blink();
		expect(model.render).toHaveBeenCalledTimes(models + 24);
		expect(scene.render).toHaveBeenCalledTimes(drawn + 24);
		const state = scene;
		state.lost = true;
		await step();
		expect(scene.dispose).toHaveBeenCalledTimes(1);
		expect(create).toHaveBeenCalledTimes(2);
		cleanup();

		// With reduced motion one still picture is drawn and the loop rests; choosing the theme wakes it.
		const still = await ribbonFixture(true);
		const stillScene = sceneOf(still, choice).scene;
		const view = render(still.element("off"));
		await waitFor(() => expect(still.model.render).toHaveBeenCalled());
		still.asked();
		view.rerender(still.element(choice));
		expect(still.asked()).toBe(1);
		await still.step();
		expect(stillScene.render).toHaveBeenLastCalledWith(
			expect.any(Number),
			true,
			...toldOf(choice),
		);
		const once = stillScene.render.mock.calls.length;
		expect(still.asked()).toBe(0);
		await still.blink();
		expect(stillScene.render).toHaveBeenCalledTimes(once);
		// The still figure stays as drawn, but for turning into the hologram under the sea.
		expect(still.model.render).toHaveBeenCalledTimes(
			choice === "submarine" ? 2 : 1,
		);
	},
);

test("the train window and the voyage replace each other, and the window lends the figure its light", async () => {
	const { model, space, train, element, step, onKind } = await ribbonFixture();
	const setRibbonLight = vi.fn(() => false);
	Object.assign(model, { setRibbonLight });
	train.light.set([0.9, 0.8, 0.7, 0.2]);
	const view = render(element("train", { interactive: true }));
	await waitFor(() => expect(train.render).toHaveBeenCalled());
	expect(setRibbonLight).toHaveBeenLastCalledWith(train.light);
	openTheme();
	const button = (name: string) => screen.getByRole("button", { name });
	expect(button("車窓").getAttribute("aria-pressed")).toBe("true");
	fireEvent.click(button("宇宙旅行"));
	expect(onKind).toHaveBeenCalledExactlyOnceWith("space");
	view.rerender(element("space"));
	await step();
	expect(train.dispose).toHaveBeenCalledTimes(1);
	expect(space.render).toHaveBeenCalled();
	view.rerender(element("train"));
	await step();
	expect(space.dispose).toHaveBeenCalledTimes(1);
	expect(setRibbonLight).toHaveBeenLastCalledWith(train.light);
});

test("the submarine replaces the train window and lends the figure the water's light", async () => {
	const { model, train, submarine, element, step } = await ribbonFixture();
	const setRibbonLight = vi.fn(() => false);
	Object.assign(model, { setRibbonLight });
	submarine.light.set([0.3, 0.5, 0.6, 0.4]);
	const view = render(element("submarine", { interactive: true }));
	await waitFor(() => expect(submarine.render).toHaveBeenCalled());
	expect(setRibbonLight).toHaveBeenLastCalledWith(submarine.light);
	openTheme();
	expect(
		screen
			.getByRole("button", { name: "海中探索" })
			.getAttribute("aria-pressed"),
	).toBe("true");
	view.rerender(element("train"));
	await step();
	expect(submarine.dispose).toHaveBeenCalledTimes(1);
	expect(train.render).toHaveBeenCalled();
	view.rerender(element("submarine"));
	await step();
	expect(train.dispose).toHaveBeenCalledTimes(1);
	expect(setRibbonLight).toHaveBeenLastCalledWith(submarine.light);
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

test("the ribbons are drawn with the model 24 times a second, and rest with reduced motion", async () => {
	const { model, layer, element, step, blink, second } = await ribbonFixture();
	layer.render.mockReturnValue(true);
	render(element("standard"));
	await waitFor(() => expect(layer.render).toHaveBeenCalled());
	await step();
	const models = model.render.mock.calls.length;
	const ribbons = layer.render.mock.calls.length;
	await second();
	expect(model.render).toHaveBeenCalledTimes(models + 24);
	expect(layer.render).toHaveBeenCalledTimes(ribbons + 24);
	await blink();
	await blink();
	expect(model.render).toHaveBeenCalledTimes(models + 24);
	expect(layer.render).toHaveBeenCalledTimes(ribbons + 24);
	cleanup();

	const still = await ribbonFixture(true);
	still.layer.render.mockReturnValue(true);
	render(still.element("standard"));
	await waitFor(() => expect(still.layer.render).toHaveBeenCalled());
	const drawn = still.layer.render.mock.calls.length;
	await still.blink();
	expect(still.layer.render).toHaveBeenCalledTimes(drawn);
});

test("a 3D figure picks up the light of the voyage's star, and gives it back when another theme is chosen", async () => {
	const { model, space, element, step } = await ribbonFixture();
	space.light.set([0.8, 0.7, 0.5, 0.3]);
	const setRibbonLight = vi.fn(() => false);
	Object.assign(model, { setRibbonLight });
	const view = render(element("space", { kind: "glb-maid" }));
	await waitFor(() => expect(space.render).toHaveBeenCalled());
	expect(setRibbonLight).toHaveBeenLastCalledWith(space.light);
	view.rerender(element("off", { kind: "glb-maid" }));
	await step();
	expect(setRibbonLight).toHaveBeenLastCalledWith(null);
	expect(space.dispose).toHaveBeenCalledTimes(1);
});

test("the walk supplies heading, phase and sway before painting the figure, and clears them when leaving", async () => {
	const { model, walk, element, step } = await ribbonFixture();
	const setGait = vi.fn();
	Object.assign(model, { setGait });
	const view = render(element("walk", { kind: "glb-maid" }));
	await waitFor(() => expect(walk.render).toHaveBeenCalled());
	expect(setGait).toHaveBeenLastCalledWith({
		speed: 0.9825,
		phase: 1.2,
		roadYaw: 0.25,
		bob: 0.02,
		sway: 0.01,
	});
	walk.gait = {
		speed: 0.9825,
		phase: 1.4,
		roadYaw: -0.15,
		bob: 0.01,
		sway: -0.005,
	};
	await step();
	expect(setGait).toHaveBeenLastCalledWith({
		speed: 0.9825,
		phase: 1.4,
		roadYaw: -0.15,
		bob: 0.01,
		sway: -0.005,
	});
	expect(setGait.mock.invocationCallOrder.at(-1)!).toBeLessThan(
		model.render.mock.invocationCallOrder.at(-1)!,
	);
	// A still picture lends no movement.
	walk.gait = null;
	await step();
	expect(setGait).toHaveBeenLastCalledWith(null);
	walk.gait = {
		speed: 2.352,
		phase: 3.6,
		roadYaw: -0.1,
		bob: 0.04,
		sway: 0.018,
	};
	await step();
	expect(setGait).toHaveBeenLastCalledWith({
		speed: 2.352,
		phase: 3.6,
		roadYaw: -0.1,
		bob: 0.04,
		sway: 0.018,
	});
	view.rerender(element("off", { kind: "glb-maid" }));
	await step();
	expect(setGait).toHaveBeenLastCalledWith(null);
	expect(walk.dispose).toHaveBeenCalledTimes(1);
});

test("the train window's options are in the theme menu, only for that theme and in the interactive stage", async () => {
	const { element, onTrain, onTrainReset } = await ribbonFixture();
	const options = () => screen.queryByRole("group", { name: "車窓の設定" });
	const view = render(element("train", { interactive: true }));
	expect(options()).toBeNull();
	openTheme();
	expect(options()).not.toBeNull();
	fireEvent.click(screen.getByRole("radio", { name: "夕焼け" }));
	expect(onTrain).toHaveBeenCalledExactlyOnceWith({ time: "sunset" });
	fireEvent.click(screen.getByRole("radio", { name: "海" }));
	expect(onTrain).toHaveBeenLastCalledWith({ landscape: "sea" });
	for (const choice of ["off", "space", "subtle"] as const) {
		view.rerender(element(choice, { interactive: true }));
		expect(options()).toBeNull();
	}
	// The menu goes away with the stage's controls, and is closed when they come back.
	view.rerender(element("train"));
	expect(screen.queryByText("背景テーマ")).toBeNull();
	view.rerender(element("train", { interactive: true }));
	expect(options()).toBeNull();
	// No handler for it: the menu has no options for it either.
	view.rerender(
		<AvatarStage
			{...modelProps}
			active
			interactive
			theme={{
				kind: "train",
				ribbons: "subtle",
				onKind: vi.fn(),
				onRibbons: vi.fn(),
			}}
		/>,
	);
	openTheme();
	expect(screen.getByRole("button", { name: "車窓" })).toBeTruthy();
	expect(options()).toBeNull();
	expect(onTrainReset).not.toHaveBeenCalled();
});

test("the stage hands the saved choice to the train window on every frame, and a changed one wakes a resting loop", async () => {
	const { train, element, step, asked, model } = await ribbonFixture(true);
	const chosen: TrainChoice = {
		time: "dusk",
		season: "winter",
		weather: "snow",
		landscape: "mountains",
	};
	const view = render(element("train", {}, chosen));
	await waitFor(() => expect(train.render).toHaveBeenCalled());
	expect(train.environment).toHaveBeenLastCalledWith(chosen);
	// It is told before it draws.
	expect(
		train.environment.mock.invocationCallOrder[0] ?? Infinity,
	).toBeLessThan(train.render.mock.invocationCallOrder[0] ?? 0);
	await step();
	const told = train.environment.mock.calls.length;
	expect(told).toBe(train.render.mock.calls.length);
	asked();
	const next: TrainChoice = {
		time: "dawn",
		season: "spring",
		weather: "fog",
		landscape: "sea",
	};
	view.rerender(element("train", {}, next));
	expect(asked()).toBe(1);
	await step();
	expect(train.environment).toHaveBeenLastCalledWith(next);
	expect(model.render).toHaveBeenCalledTimes(1);
	// The layer is not told while another theme is chosen, and the choice stays with the settings.
	view.rerender(element("off", {}, next));
	await step();
	const drawn = train.environment.mock.calls.length;
	await step();
	expect(train.environment).toHaveBeenCalledTimes(drawn);
});

test("the submarine window's options show only for that theme, and choose its time, sight and water", async () => {
	const { element, onSubmarine, onSubmarineReset } = await ribbonFixture();
	const options = () => screen.queryByRole("group", { name: "海中探索の設定" });
	const view = render(element("submarine", { interactive: true }));
	openTheme();
	expect(options()).not.toBeNull();
	expect(screen.queryByRole("group", { name: "車窓の設定" })).toBeNull();
	fireEvent.click(screen.getByRole("radio", { name: "夜" }));
	fireEvent.click(screen.getByRole("radio", { name: "軍艦" }));
	fireEvent.click(screen.getByRole("radio", { name: "にごり" }));
	expect(onSubmarine.mock.calls).toEqual([
		[{ time: "night" }],
		[{ sight: "warship" }],
		[{ water: "murky" }],
	]);
	// All automatic already: nothing to reset.
	expect(screen.getByRole("button", { name: "自動に戻す" })).toHaveProperty(
		"disabled",
		true,
	);
	view.rerender(
		element("submarine", { interactive: true }, defaultTrainChoice, {
			time: "day",
			sight: "reef",
			water: "clear",
		}),
	);
	fireEvent.click(screen.getByRole("button", { name: "自動に戻す" }));
	expect(onSubmarineReset).toHaveBeenCalledTimes(1);
	for (const choice of ["off", "train", "subtle"] as const) {
		view.rerender(element(choice, { interactive: true }));
		expect(options()).toBeNull();
	}
	view.rerender(element("submarine"));
	expect(options()).toBeNull();
});

test("the stage hands the saved choice to the submarine window before it draws", async () => {
	const { submarine, element, step } = await ribbonFixture(true);
	const chosen: SubmarineChoice = {
		time: "dusk",
		sight: "alien",
		water: "clear",
	};
	const view = render(element("submarine", {}, defaultTrainChoice, chosen));
	await waitFor(() => expect(submarine.render).toHaveBeenCalled());
	expect(submarine.environment).toHaveBeenLastCalledWith(chosen);
	expect(
		submarine.environment.mock.invocationCallOrder[0] ?? Infinity,
	).toBeLessThan(submarine.render.mock.invocationCallOrder[0] ?? 0);
	const next: SubmarineChoice = { ...chosen, sight: "volcano" };
	view.rerender(element("submarine", {}, defaultTrainChoice, next));
	await step();
	expect(submarine.environment).toHaveBeenLastCalledWith(next);
});

test("the flight's options choose its time and country, and the saved choice reaches the layer before it draws", async () => {
	const { aerial, createFlightLayer, element, onFlight, onFlightReset, step } =
		await ribbonFixture();
	const chosen: FlightChoice = { time: "sunset", land: "desert" };
	const view = render(
		element(
			"flight",
			{ interactive: true },
			defaultTrainChoice,
			defaultSubmarineChoice,
			chosen,
		),
	);
	await waitFor(() => expect(aerial.render).toHaveBeenCalled());
	expect(createFlightLayer).toHaveBeenCalledTimes(1);
	expect(aerial.environment).toHaveBeenLastCalledWith(chosen);
	expect(
		aerial.environment.mock.invocationCallOrder[0] ?? Infinity,
	).toBeLessThan(aerial.render.mock.invocationCallOrder[0] ?? 0);
	openTheme();
	expect(screen.getByRole("group", { name: "飛行の設定" })).toBeTruthy();
	// No weather or season for the flight.
	expect(screen.queryByRole("radiogroup", { name: "天候" })).toBeNull();
	expect(screen.queryByRole("radiogroup", { name: "季節" })).toBeNull();
	fireEvent.click(screen.getByRole("radio", { name: "夜" }));
	fireEvent.click(screen.getByRole("radio", { name: "氷河" }));
	expect(onFlight.mock.calls).toEqual([
		[{ time: "night" }],
		[{ land: "glacier" }],
	]);
	fireEvent.click(screen.getByRole("button", { name: "自動に戻す" }));
	expect(onFlightReset).toHaveBeenCalledTimes(1);
	view.rerender(element("train", { interactive: true }));
	await step();
	expect(aerial.dispose).toHaveBeenCalledTimes(1);
	expect(screen.queryByRole("group", { name: "飛行の設定" })).toBeNull();
});

test.each([false, true])(
	"under the sea alone the figure is a hologram, and the saved shading stays as it was (reduced motion: %s)",
	async (reduced) => {
		const { model, element, step } = await ribbonFixture(reduced);
		const view = render(element("train"));
		await waitFor(() => expect(model.render).toHaveBeenCalled());
		const last = () => model.setHologram.mock.lastCall?.[0];
		expect(last()).toBe(false);
		view.rerender(element("submarine"));
		await step();
		expect(last()).toBe(true);
		expect(model.render.mock.lastCall?.[4]).toEqual({ zoom: 1, x: 0, y: 0 });
		view.rerender(element("flight"));
		await step();
		expect(last()).toBe(false);
	},
);
