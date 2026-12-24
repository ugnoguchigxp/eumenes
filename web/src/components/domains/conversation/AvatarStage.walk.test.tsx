import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import { defaultWalkChoice } from "../../../domains/avatar";
import { AvatarStage } from "./AvatarStage";

vi.mock("../../../domains/audio", () => ({ readAssistantMouth: vi.fn() }));

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

test("the walk is asked for once more when its area is chosen again, also at rest, and nothing is saved", async () => {
	let draw: FrameRequestCallback | undefined;
	let time = performance.now();
	vi.stubGlobal("requestAnimationFrame", (next: FrameRequestCallback) => {
		draw = next;
		return 1;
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
		matches: true,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));
	const walk = {
		resize: vi.fn(),
		lost: false,
		light: new Float32Array(4),
		gait: null,
		render: vi.fn(() => false),
		environment: vi.fn(),
		vision: vi.fn(),
		dispose: vi.fn(),
	};
	const onWalk = vi.fn();
	render(
		<AvatarStage
			kind="glb-maid"
			active
			interactive
			createModel={async () => ({
				canvas: document.createElement("canvas"),
				resize: vi.fn(),
				dispose: vi.fn(),
				render: vi.fn(),
			})}
			createWalkLayer={() => walk as never}
			theme={{
				kind: "walk",
				ribbons: "subtle",
				onKind: vi.fn(),
				onRibbons: vi.fn(),
				walk: defaultWalkChoice,
				onWalk,
			}}
		/>,
	);
	await waitFor(() => expect(walk.environment).toHaveBeenCalled());
	expect(walk.environment).toHaveBeenLastCalledWith(defaultWalkChoice, 0);
	fireEvent.click(screen.getByText("背景テーマ"));
	const ground = within(screen.getByRole("radiogroup", { name: "地形" }));
	for (const times of [1, 2]) {
		fireEvent.click(ground.getByRole("radio", { name: "おまかせ" }));
		await act(async () => draw?.((time += 1000)));
		expect(walk.environment).toHaveBeenLastCalledWith(defaultWalkChoice, times);
	}
	expect(onWalk).not.toHaveBeenCalled();
});
