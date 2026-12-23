import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import type { AvatarThemeKind, AvatarVision } from "../../../domains/avatar";
import { AvatarStage } from "./AvatarStage";

/** The vision on its way from the theme's choice to the figure and to what is behind it. */
vi.mock("../../../domains/audio", () => ({ readAssistantMouth: vi.fn() }));

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

function fixture(reduced: boolean) {
	let draw: FrameRequestCallback | undefined;
	let pending = 0;
	let time = performance.now();
	vi.stubGlobal("requestAnimationFrame", (next: FrameRequestCallback) => {
		draw = next;
		return ++pending;
	});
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
		setVision: vi.fn<(vision: AvatarVision, redraw: () => void) => void>(),
	};
	const layer = () => ({
		resize: vi.fn(),
		lost: false,
		light: new Float32Array(4),
		render: vi.fn(() => false),
		environment: vi.fn(),
		vision: vi.fn(),
		dispose: vi.fn(),
	});
	const layers = {
		ribbons: layer(),
		train: layer(),
		space: layer(),
		submarine: layer(),
		walk: layer(),
		"ai-lab": layer(),
		flight: layer(),
	};
	const createModel = async () => model;
	const make = Object.fromEntries(
		(
			[
				["createRibbonLayer", "ribbons"],
				["createTrainLayer", "train"],
				["createSpaceLayer", "space"],
				["createSubmarineLayer", "submarine"],
				["createWalkLayer", "walk"],
				["createAiLabLayer", "ai-lab"],
				["createFlightLayer", "flight"],
			] as const
		).map(([prop, kind]) => [prop, () => layers[kind] as never]),
	);
	return {
		model,
		layers,
		element: (kind: AvatarThemeKind, vision: AvatarVision) => (
			<AvatarStage
				kind="glb-maid"
				active
				createModel={createModel}
				{...make}
				theme={{
					kind,
					ribbons: "subtle",
					vision,
					onKind: vi.fn(),
					onRibbons: vi.fn(),
				}}
			/>
		),
		/** Frames asked for since the last call. */
		asked: () => {
			const count = pending;
			pending = 0;
			return count;
		},
		step: () => act(async () => draw?.((time += 1000))),
	};
}

test("every moving theme and the figure are told the vision before they draw", async () => {
	const { model, layers, element, step } = fixture(false);
	const view = render(element("train", "code"));
	await waitFor(() => expect(layers.train.render).toHaveBeenCalled());
	for (const [kind, layer] of Object.entries(layers)) {
		view.rerender(element(kind as AvatarThemeKind, "code"));
		await step();
		expect(layer.vision, kind).toHaveBeenLastCalledWith("code");
		expect(layer.vision.mock.invocationCallOrder[0]).toBeLessThan(
			layer.render.mock.invocationCallOrder[0]!,
		);
		expect(model.setVision).toHaveBeenLastCalledWith(
			"code",
			expect.any(Function),
		);
	}
	view.rerender(element("flight", "none"));
	await step();
	expect(layers.flight.vision).toHaveBeenLastCalledWith("none");
	expect(model.setVision).toHaveBeenLastCalledWith(
		"none",
		expect.any(Function),
	);
});

test("with reduced motion and no theme, another vision wakes the resting loop for one picture", async () => {
	const { model, element, asked, step } = fixture(true);
	const view = render(element("none", "none"));
	await waitFor(() => expect(model.render).toHaveBeenCalledTimes(1));
	await step();
	asked();
	view.rerender(element("none", "flame"));
	expect(asked()).toBe(1);
	await step();
	expect(model.setVision).toHaveBeenLastCalledWith(
		"flame",
		expect.any(Function),
	);
	expect(model.render).toHaveBeenCalledTimes(2);
	expect(asked()).toBe(0);
	view.rerender(element("none", "flame"));
	expect(asked()).toBe(0);
});
