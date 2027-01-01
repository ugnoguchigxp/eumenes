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

test("the backdrop's shader is a section of its own right after the themes, and there is none without a theme", () => {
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
	const section = () => screen.queryByRole("group", { name: "シェーダー" });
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
		["標準", "true"],
		["アニメ", "false"],
		["漫画", "false"],
		["ホログラム", "false"],
		["ワイヤーフレーム", "false"],
		["Code", "false"],
		["ドット絵", "false"],
		["ボクセル", "false"],
		["錆", "false"],
		["メタル", "false"],
		["火", "false"],
		["水", "false"],
		["土", "false"],
		["風", "false"],
		["雷", "false"],
		["闇", "false"],
		["光", "false"],
	]);
	fireEvent.click(screen.getByRole("button", { name: "ワイヤーフレーム" }));
	expect(onVision).toHaveBeenCalledExactlyOnceWith("wireframe");
	hook.rerender(envisioned("ribbons", "flame"));
	expect(buttons().filter(([, pressed]) => pressed === "true")).toEqual([
		["火", "true"],
	]);
	hook.rerender(envisioned("walk", "manga"));
	expect(buttons().filter(([, pressed]) => pressed === "true")).toEqual([
		["漫画", "true"],
	]);
	// Nothing is there to be drawn.
	hook.rerender(envisioned("none", "manga"));
	expect(section()).toBeNull();
});
