import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "bun:test";
import type { AvatarThemeKind } from "../../../domains/avatar";
import { AvatarStage } from "./AvatarStage";
import { avatarShaderOptions } from "./avatarShaderRegistry";
import type { Projection } from "./themeShading";

vi.mock("../../../domains/audio", () => ({ readAssistantMouth: () => 0 }));

type Props = Parameters<typeof AvatarStage>[0];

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
			vision() {},
			dispose() {},
		}) as never;
	const createModel = async () => model;
	const element = (kind: AvatarThemeKind, rest: Partial<Props> = {}) => (
		<AvatarStage
			kind="glb-maid"
			active
			createModel={createModel}
			createSpaceLayer={layer}
			createTrainLayer={layer}
			createSubmarineLayer={layer}
			createFlightLayer={layer}
			theme={{ kind, ribbons: "standard", onKind() {}, onRibbons() {} }}
			{...rest}
		/>
	);
	return {
		model,
		element,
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
	"under the sea and aboard the ship the figure is a hologram over its projector, and the saved shading stays as it was (reduced motion: %s)",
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
			expect(model.render.mock.lastCall?.[4]).toEqual({ zoom: 1, x: 0, y: 0 });
			view.rerender(element("flight"));
			await step();
			expect(last()).toEqual(usual);
		}
	},
);

test.each([false, true])(
	"another shading can be chosen there; it takes the projector away, is not saved, and ends with the theme (reduced motion: %s)",
	async (reduced) => {
		const { model, element, step } = stage(reduced);
		const rest = { interactive: true, shaders: avatarShaderOptions };
		const view = render(element("submarine", rest));
		await waitFor(() => expect(model.render).toHaveBeenCalled());
		const last = () => model.setProjection.mock.lastCall?.[0];
		const pressed = () =>
			screen
				.getByRole("group", { name: "シェーダー" })
				.querySelector('[aria-pressed="true"]')?.textContent;
		const saved = () =>
			JSON.parse(localStorage.getItem("eumenes.avatar.glb-maid.view.v1")!);
		fireEvent.click(screen.getByText("モデルの表示調整"));
		expect(pressed()).toBe("ホログラム");

		for (const [name, id] of [
			["アニメ", "anime"],
			["標準", "standard"],
		] as const) {
			fireEvent.click(screen.getByRole("button", { name }));
			await step();
			expect(pressed()).toBe(name);
			expect(last()).toEqual({ shading: id, projector: false });
		}
		// The framing is saved as ever, without that shading.
		fireEvent.change(screen.getByRole("slider", { name: "左右の位置" }), {
			target: { value: "12" },
		});
		await step();
		expect(pressed()).toBe("標準");
		expect(saved()).toEqual({ zoom: 1, x: 0.12, y: 0 });
		fireEvent.click(screen.getByRole("button", { name: "ホログラム" }));
		await step();
		expect(last()).toEqual(hologram);

		// Elsewhere the choice is the saved one, without a projector.
		fireEvent.click(screen.getByRole("button", { name: "クレイ" }));
		view.rerender(element("train", rest));
		await step();
		expect(pressed()).toBe("標準");
		fireEvent.click(screen.getByRole("button", { name: "ホログラム" }));
		await step();
		expect(last()).toEqual(usual);
		expect(saved().shading).toBe("hologram");
		fireEvent.click(screen.getByRole("button", { name: "クレイ" }));
		// And in the theme it is a hologram again.
		view.rerender(element("submarine", rest));
		await step();
		expect(pressed()).toBe("ホログラム");
		expect(last()).toEqual(hologram);
		expect(saved().shading).toBe("clay");
	},
);

test("batler, who has no ship, keeps the saved shading in space, and a hologram has its projector there", async () => {
	const { model, element, step } = stage();
	const rest = {
		kind: "glb-batler",
		interactive: true,
		shaders: avatarShaderOptions,
	} as const;
	render(element("space", rest));
	await waitFor(() => expect(model.render).toHaveBeenCalled());
	const last = () => model.setProjection.mock.lastCall?.[0];
	expect(last()).toEqual(usual);
	fireEvent.click(screen.getByText("モデルの表示調整"));
	fireEvent.click(screen.getByRole("button", { name: "ホログラム" }));
	await step();
	expect(last()).toEqual({ shading: null, projector: true });
});
