import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "bun:test";
import type { AvatarThemeKind, AvatarVision } from "../../../domains/avatar";
import type { FigureVision } from "../../../domains/avatar-shader-vision";
import { AvatarStage } from "./AvatarStage";
import { avatarShaderOptions } from "./avatarShaderRegistry";
import type { Projection } from "./themeShading";

vi.mock("../../../domains/audio", () => ({ readAssistantMouth: () => 0 }));

type Props = Parameters<typeof AvatarStage>[0];

/** The stage with a shader kept for it, as the settings do. */
function ShadedStage(props: Props) {
	const [chosen, onChoose] = useState("standard");
	return (
		<AvatarStage
			{...props}
			shaders={avatarShaderOptions}
			shader={{ chosen, onChoose }}
		/>
	);
}

beforeEach(() => localStorage.clear());
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

/** A figure that is told how the theme shows it, before layers that draw nothing. */
function stage(reduced = false) {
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
		setVision:
			vi.fn<(vision: FigureVision | "none", redraw: () => void) => void>(),
		canvas: document.createElement("canvas"),
		resize: vi.fn(),
		dispose: vi.fn(),
		render: vi.fn(),
		setProjection:
			vi.fn<(projection: Projection, redraw: () => void) => void>(),
	};
	const layer = () =>
		({
			lost: false,
			light: new Float32Array(4),
			resize() {},
			render: () => false,
			environment() {},
			vision,
			dispose() {},
		}) as never;
	const createModel = async () => model;
	const vision = vi.fn();
	const element = (
		kind: AvatarThemeKind,
		rest: Partial<Props> = {},
		behind: AvatarVision = "none",
	) => (
		<ShadedStage
			kind="glb-maid"
			active
			createModel={createModel}
			createSpaceLayer={layer}
			createTrainLayer={layer}
			createSubmarineLayer={layer}
			createFlightLayer={layer}
			theme={{
				kind,
				ribbons: "standard",
				vision: behind,
				onKind() {},
				onRibbons() {},
			}}
			{...rest}
		/>
	);
	return {
		model,
		element,
		/** What the theme behind is drawn in. */
		behind: () => vision.mock.lastCall?.[0],
		/** The next frame that is due. */
		step: () =>
			act(async () => {
				time += 1000;
				draw?.(time);
			}),
	};
}

const hologram: Projection = { shading: "hologram", projector: true };
const usual: Projection = { shading: null, projector: false };

test.each([false, true])(
	"under the sea and aboard the ship a figure left as it is becomes a hologram over its projector (reduced motion: %s)",
	async (reduced) => {
		const { model, element, step } = stage(reduced);
		const view = render(element("train"));
		await waitFor(() => expect(model.render).toHaveBeenCalled());
		const last = () => model.setProjection.mock.lastCall?.[0];
		expect(last()).toEqual(usual);
		for (const theme of ["submarine", "space"] as const) {
			view.rerender(element(theme));
			await step();
			expect(last()).toEqual(hologram);
			expect(model.render.mock.lastCall?.[4]).toEqual({
				zoom: 1,
				x: 0,
				y: 0,
				shading: "standard",
			});
			view.rerender(element("flight"));
			await step();
			expect(last()).toEqual(usual);
		}
	},
);

/** Which of the figure's shaders is pressed. */
const pressed = () =>
	screen
		.getByRole("group", { name: "シェーダー" })
		.querySelector('[aria-pressed="true"]')?.textContent;
const choose = (name: string) =>
	fireEvent.click(screen.getByRole("button", { name }));

test.each([false, true])(
	"what is chosen there takes the projector away and stays in the other themes; standard is a hologram again the next time (reduced motion: %s)",
	async (reduced) => {
		const { model, element, step } = stage(reduced);
		const rest = { interactive: true };
		const view = render(element("submarine", rest));
		await waitFor(() => expect(model.render).toHaveBeenCalled());
		const last = () => model.setProjection.mock.lastCall?.[0];
		const shading = () => model.render.mock.lastCall?.[4].shading;
		fireEvent.click(screen.getByText("モデルの表示調整"));
		expect(pressed()).toBe("ホログラム");

		for (const [name, id] of [
			["アニメ", "anime"],
			["標準", "standard"],
		] as const) {
			choose(name);
			await step();
			expect(pressed()).toBe(name);
			expect([last(), shading()]).toEqual([usual, id]);
		}
		// The framing is saved as ever, without the shader.
		fireEvent.change(screen.getByRole("slider", { name: "左右の位置" }), {
			target: { value: "12" },
		});
		await step();
		expect(pressed()).toBe("標準");
		expect(
			JSON.parse(localStorage.getItem("eumenes.avatar.glb-maid.view.v1")!),
		).toEqual({ zoom: 1, x: 0.12, y: 0 });

		// Out of the theme and back, standard is a hologram again.
		view.rerender(element("train", rest));
		await step();
		expect([pressed(), last()]).toEqual(["標準", usual]);
		view.rerender(element("submarine", rest));
		await step();
		expect([pressed(), last()]).toEqual(["ホログラム", hologram]);

		// Any other choice stays, there and elsewhere.
		choose("クレイ");
		for (const theme of ["train", "submarine", "space"] as const) {
			view.rerender(element(theme, rest));
			await step();
			expect([pressed(), last(), shading()]).toEqual(["クレイ", usual, "clay"]);
		}
		// A hologram chosen has its projector in these two themes only.
		choose("ホログラム");
		await step();
		expect(last()).toEqual(hologram);
		view.rerender(element("train", rest));
		await step();
		expect([pressed(), last(), shading()]).toEqual([
			"ホログラム",
			usual,
			"hologram",
		]);
	},
);

test("batler, who has no ship, keeps the chosen shading in space, and a hologram has its projector there", async () => {
	const { model, element, step } = stage();
	render(element("space", { kind: "glb-batler", interactive: true }));
	await waitFor(() => expect(model.render).toHaveBeenCalled());
	const last = () => model.setProjection.mock.lastCall?.[0];
	expect(last()).toEqual(usual);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	choose("ホログラム");
	await step();
	expect(last()).toEqual({ shading: null, projector: true });
});

test.each([false, true])(
	"the figure and what is behind it are drawn each in its own shader (reduced motion: %s)",
	async (reduced) => {
		const { model, element, behind, step } = stage(reduced);
		const rest = { interactive: true };
		const view = render(element("train", rest, "pixel"));
		await waitFor(() => expect(model.render).toHaveBeenCalled());
		await step();
		const figure = () => [
			model.setVision.mock.lastCall?.[0],
			model.render.mock.lastCall?.[4].shading,
		];
		expect([behind(), figure()]).toEqual(["pixel", ["none", "standard"]]);
		fireEvent.click(screen.getByText("モデルの表示調整"));
		choose("ボクセル");
		await step();
		expect(pressed()).toBe("ボクセル");
		expect([behind(), figure()]).toEqual(["pixel", ["voxel", undefined]]);
		// Chosen, it comes before the hologram of the theme.
		view.rerender(element("submarine", rest, "flame"));
		await step();
		expect([behind(), figure()]).toEqual(["flame", ["voxel", undefined]]);
		expect(model.setProjection.mock.lastCall?.[0]).toEqual(usual);

		// Metal may be chosen on either side of the glass or both. Neither
		// submerged nor aboard does an automatic hologram replace the pilot.
		view.rerender(element("submarine", rest, "metal"));
		await step();
		expect([behind(), figure()]).toEqual(["metal", ["voxel", undefined]]);
		choose("メタル");
		await step();
		expect([behind(), figure()]).toEqual(["metal", ["metal", undefined]]);
		expect(model.setProjection.mock.lastCall?.[0]).toEqual(usual);
		view.rerender(element("space", rest, "none"));
		await step();
		expect([behind(), figure()]).toEqual(["none", ["metal", undefined]]);
		expect(model.setProjection.mock.lastCall?.[0]).toEqual(usual);

		// The manga figure has its white rim before a manga's page only.
		choose("漫画");
		await step();
		expect(figure()).toEqual(["none", "manga"]);
		view.rerender(element("submarine", rest, "manga"));
		await step();
		expect(figure()).toEqual(["manga", "manga"]);
		view.rerender(element("none", rest, "manga"));
		await step();
		expect(figure()).toEqual(["none", "manga"]);
	},
);
