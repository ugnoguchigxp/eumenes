import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "bun:test";
import {
	defaultTrainChoice,
	type AvatarThemeKind,
	type AvatarVision,
} from "../../../domains/avatar";
import { AvatarStage } from "./AvatarStage";

/** The menu of what is behind the model, beside the model's own, in the interactive stage. */
vi.mock("../../../domains/audio", () => ({ readAssistantMouth: vi.fn() }));

beforeEach(() => {
	localStorage.clear();
	vi.stubGlobal("requestAnimationFrame", vi.fn());
	vi.stubGlobal("cancelAnimationFrame", vi.fn());
	vi.stubGlobal("matchMedia", () => ({
		matches: true,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

// The model never arrives: the controls do not wait for it.
const createModel = () => new Promise<never>(() => {});
const stage = (kind: AvatarThemeKind) => (
	<AvatarStage
		kind="glb-maid"
		active
		interactive
		createModel={createModel}
		theme={{
			kind,
			ribbons: "subtle",
			onKind: vi.fn(),
			onRibbons: vi.fn(),
			train: defaultTrainChoice,
			onTrain: vi.fn(),
			onTrainReset: vi.fn(),
		}}
	/>
);
const view = () => fireEvent.click(screen.getByText("モデルの表示調整"));
const theme = () => fireEvent.click(screen.getByText("背景テーマ"));
const options = () => screen.queryByRole("group", { name: "車窓の設定" });

test("the model's menu and the theme menu take turns, and each closes from its own name", () => {
	render(stage("train"));
	const zoom = () => screen.queryByRole("slider", { name: "ズーム" });
	expect([zoom(), options()]).toEqual([null, null]);
	theme();
	expect(options()).not.toBeNull();
	expect(zoom()).toBeNull();
	view();
	expect(options()).toBeNull();
	expect(zoom()).not.toBeNull();
	theme();
	expect(options()).not.toBeNull();
	expect(zoom()).toBeNull();
	theme();
	expect([zoom(), options()]).toEqual([null, null]);
});

test("Esc and a press outside close the theme menu; a press inside or in the image library does not", () => {
	render(stage("train"));
	theme();
	const morning = screen.getByRole("radio", { name: "朝" });
	fireEvent.pointerDown(morning);
	expect(options()).not.toBeNull();
	morning.focus();
	fireEvent.keyDown(document, { key: "Escape" });
	expect(options()).toBeNull();
	expect(document.activeElement).toBe(screen.getByText("背景テーマ"));
	theme();
	const library = document.createElement("div");
	library.setAttribute("role", "dialog");
	library.dataset.state = "open";
	document.body.append(library);
	fireEvent.pointerDown(library);
	fireEvent.keyDown(document, { key: "Escape" });
	expect(options()).not.toBeNull();
	library.remove();
	fireEvent.pointerDown(document.body);
	expect(options()).toBeNull();
});

test("the snow globe's season, shake and pause are in the theme menu; pulling back stays on the scene", () => {
	render(stage("snow-globe"));
	const button = (name: string) => screen.queryByRole("button", { name });
	expect(button("視点を引く")).not.toBeNull();
	expect(button("春の桜")).toBeNull();
	theme();
	fireEvent.click(button("春の桜")!);
	expect(button("春の桜")!.getAttribute("aria-pressed")).toBe("true");
	expect(button("揺らす")).not.toBeNull();
	fireEvent.click(button("一時停止")!);
	expect(button("再生")).not.toBeNull();
	// The scene still takes gestures beside its own menu.
	fireEvent.click(button("視点を引く")!);
	expect(button("視点を引く")).toBeNull();
	fireEvent.click(button("街へ戻る")!);
	expect(button("視点を引く")).not.toBeNull();
	// While the model is being framed the scene takes none.
	view();
	expect(button("視点を引く")).toBeNull();
});

test("the vision is a section of its own right after the themes, whichever theme is chosen", () => {
	const onVision = vi.fn();
	const envisioned = (kind: AvatarThemeKind, vision: AvatarVision) => {
		const base = stage(kind);
		return {
			...base,
			props: {
				...base.props,
				theme: { ...base.props.theme, vision, onVision },
			},
		};
	};
	const section = () => screen.queryByRole("group", { name: "ビジョン" });
	const note = () => section()!.querySelector("p")?.textContent;
	const hook = render(stage("train"));
	theme();
	expect(section()).toBeNull();
	hook.rerender(envisioned("train", "none"));
	const themes = screen.getByRole("group", { name: "背景テーマ" });
	expect(themes.nextElementSibling).toBe(section());
	expect(section()!.nextElementSibling).toBe(options());
	const buttons = () =>
		Array.from(section()!.querySelectorAll("button"), (button) => [
			button.textContent,
			button.getAttribute("aria-pressed"),
		]);
	expect(buttons()).toEqual([
		["通常", "true"],
		["ワイヤーフレーム", "false"],
		["Code", "false"],
		["Flame", "false"],
		["ドット絵", "false"],
		["ボクセル", "false"],
	]);
	fireEvent.click(screen.getByRole("button", { name: "ワイヤーフレーム" }));
	expect(onVision).toHaveBeenCalledExactlyOnceWith("wireframe");
	expect(note()).toBeUndefined();
	hook.rerender(envisioned("none", "flame"));
	expect(buttons().map(([, pressed]) => pressed)).toEqual([
		"false",
		"false",
		"false",
		"true",
		"false",
		"false",
	]);
	hook.rerender(envisioned("none", "voxel"));
	expect(note()).toBeUndefined();
	// The snow globe's own scene is left as it is, and the menu says so.
	hook.rerender(envisioned("snow-globe", "code"));
	expect(note()).toBe("スノードームでは人物だけが変わります");
	// The fire leaves the model as it is: with nothing else to burn, nothing changes.
	for (const kind of ["none", "ribbons", "snow-globe"] as const) {
		hook.rerender(envisioned(kind, "flame"));
		expect(note(), kind).toBe(
			"Flameは背景だけに効くので、このテーマでは変わりません",
		);
	}
	hook.rerender(envisioned("walk", "flame"));
	expect(note()).toBe("Flameは背景だけが変わります");
});
