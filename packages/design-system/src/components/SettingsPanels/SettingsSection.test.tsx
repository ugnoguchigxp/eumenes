import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "bun:test";
import {
	SettingsSection,
	type SettingsFieldGroup,
	type SettingsInputField,
} from ".";

afterEach(cleanup);

const fields: SettingsInputField[] = [
	{ id: "a", label: "LARMのURL", control: "text", value: "", group: "larm" },
	{
		id: "b",
		label: "接続名",
		control: "text",
		value: "",
		group: "connection~1",
	},
	{ id: "c", label: "モデル名", control: "text", value: "", group: "model~2" },
];
const section = (groups: SettingsFieldGroup[]) =>
	render(
		<SettingsSection
			title="AIと接続"
			fields={fields}
			groups={groups}
			dirty={false}
			onChange={() => {}}
			onReview={() => {}}
		/>,
	);

test("groups with headings are listed vertically with their state, the chosen one current", () => {
	section([
		{ id: "larm", label: "LARM接続", category: "LARMと利用先" },
		{
			id: "connection~1",
			label: "openai apis",
			category: "接続とモデル",
			meta: "OpenAI互換API・環境変数",
		},
		{
			id: "model~2",
			label: "gpt-transcribe",
			category: "接続とモデル",
			meta: "聞き取り・割当済み",
			depth: 1,
		},
	]);
	const index = screen.getByRole("navigation", { name: "設定の区分" });
	expect(index.className).toBe("ds-settings-index");
	expect(screen.getByRole("heading", { name: "接続とモデル" })).toBeTruthy();
	const model = screen.getByRole("button", { name: "gpt-transcribe" });
	expect(model.getAttribute("data-depth")).toBe("1");
	expect(model.textContent).toContain("聞き取り・割当済み");
	expect(screen.getByLabelText("LARMのURL")).toBeTruthy();
	fireEvent.click(model);
	expect(model.getAttribute("aria-current")).toBe("true");
	expect(screen.getByLabelText("モデル名")).toBeTruthy();
	expect(screen.queryByLabelText("LARMのURL")).toBeNull();
	// The narrow layout's select chooses the same groups.
	fireEvent.change(screen.getByLabelText("設定の区分を選ぶ"), {
		target: { value: "connection~1" },
	});
	expect(screen.getByLabelText("接続名")).toBeTruthy();
});

test("groups without headings stay tabs", () => {
	section([
		{ id: "larm", label: "LARM接続" },
		{ id: "connection~1", label: "openai apis" },
	]);
	expect(screen.getByRole("navigation", { name: "設定の区分" }).className).toBe(
		"ds-settings-sections",
	);
	expect(
		screen
			.getByRole("button", { name: "LARM接続" })
			.getAttribute("aria-pressed"),
	).toBe("true");
	expect(screen.queryByLabelText("設定の区分を選ぶ")).toBeNull();
});
