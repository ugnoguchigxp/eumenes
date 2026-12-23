import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "bun:test";
import { AvatarStage } from "./AvatarStage";

vi.mock("../../../domains/audio", () => ({ readAssistantMouth: () => 0 }));

type Props = Parameters<typeof AvatarStage>[0];
type Model = Awaited<ReturnType<Props["createModel"]>>;

beforeEach(() => {
	localStorage.clear();
	vi.stubGlobal(
		"requestAnimationFrame",
		vi.fn(() => 1),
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
		matches: false,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

/** A figure in some clothes, which come when the test says so. */
function clothes() {
	const model = {
		canvas: document.createElement("canvas"),
		resize: vi.fn(),
		dispose: vi.fn(),
		render: vi.fn(),
	} satisfies Model;
	const loading = Promise.withResolvers<Model>();
	let signal: AbortSignal | undefined;
	let before: Model | undefined;
	const make: Props["createModel"] = (_, own, there) => {
		signal = own;
		before = there;
		return loading.promise;
	};
	return {
		model,
		make,
		come: () => act(async () => loading.resolve(model)),
		fail: () => act(async () => loading.reject(new Error("404"))),
		get given() {
			return signal?.aborted;
		},
		/** Who stood on the stage when these were asked for. */
		get before() {
			return before;
		},
	};
}

function stage() {
	const dispose = vi.fn();
	const createRibbonLayer = vi.fn(() => ({
		lost: false,
		light: null,
		resize() {},
		vision() {},
		render: () => true,
		dispose,
	}));
	const props = {
		active: true,
		kind: "glb-maid",
		theme: { kind: "ribbons", ribbons: "standard" },
		createRibbonLayer,
	} as unknown as Props;
	const show = (make: Props["createModel"]) => (
		<AvatarStage {...props} createModel={make} />
	);
	const first = clothes();
	const view = render(show(first.make));
	const state = () =>
		view.container.querySelector<HTMLElement>(".avatar-background")!.dataset
			.avatarState;
	return {
		first,
		state,
		layers: { made: createRibbonLayer, dispose },
		wear: (next: ReturnType<typeof clothes>) => view.rerender(show(next.make)),
		unmount: view.unmount,
	};
}

test("she keeps what she wears until the other clothes have come, and what is behind her stays", async () => {
	const { first, state, layers, wear, unmount } = stage();
	expect(state()).toBe("loading");
	await first.come();
	expect(state()).toBe("ready");
	expect(layers.made).toHaveBeenCalledTimes(1);

	const next = clothes();
	wear(next);
	expect(state()).toBe("ready");
	expect(first.model.dispose).not.toHaveBeenCalled();
	expect(first.given).toBe(false);
	// They are made on the stage that she stands on, not on a new one.
	expect(first.before).toBeUndefined();
	expect(next.before).toBe(first.model);
	await next.come();
	await waitFor(() => expect(next.model.render).toHaveBeenCalled());
	expect(first.model.dispose).toHaveBeenCalledTimes(1);
	expect(first.given).toBe(true);
	expect(next.given).toBe(false);
	expect(layers.made).toHaveBeenCalledTimes(1);
	expect(layers.dispose).not.toHaveBeenCalled();

	unmount();
	expect(next.model.dispose).toHaveBeenCalledTimes(1);
	expect(next.given).toBe(true);
	expect(layers.dispose).toHaveBeenCalledTimes(1);
});

test("of clothes chosen in quick succession only the last are worn, whichever come first", async () => {
	const { first, state, wear } = stage();
	await first.come();
	const [second, third] = [clothes(), clothes()];
	wear(second);
	wear(third);
	expect(second.given).toBe(true);
	await third.come();
	await second.come();
	expect(second.model.dispose).toHaveBeenCalledTimes(1);
	expect(second.model.render).not.toHaveBeenCalled();
	expect(third.model.render).toHaveBeenCalled();
	expect(third.model.dispose).not.toHaveBeenCalled();
	expect(state()).toBe("ready");
});

test("clothes that cannot be fetched say so, and choosing others brings her back", async () => {
	const { first, state, wear } = stage();
	await first.come();
	const missing = clothes();
	wear(missing);
	await missing.fail();
	expect(state()).toBe("load-failed");
	expect(first.model.dispose).toHaveBeenCalledTimes(1);
	const uniform = clothes();
	wear(uniform);
	expect(uniform.before).toBeUndefined();
	expect(state()).toBe("loading");
	await uniform.come();
	expect(state()).toBe("ready");
	expect(uniform.model.render).toHaveBeenCalled();
});
