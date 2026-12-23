import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import { defaultTrainChoice, type TrainChoice } from "../../../domains/avatar";
import { TrainControls } from "./TrainControls";

afterEach(cleanup);

function setup(
	choice: TrainChoice = defaultTrainChoice,
	error?: string | null,
) {
	const onChange = vi.fn();
	const onReset = vi.fn();
	const view = render(
		<TrainControls
			choice={choice}
			onChange={onChange}
			onReset={onReset}
			error={error}
		/>,
	);
	const group = (name: string) => screen.getByRole("radiogroup", { name });
	return { onChange, onReset, view, group };
}
const radios = (group: HTMLElement) =>
	Array.from(group.querySelectorAll<HTMLInputElement>('input[type="radio"]'));

test("the section is named after the scene and has four radio groups with their labels", () => {
	const { group } = setup();
	expect(screen.getByRole("group", { name: "車窓の設定" })).toBeTruthy();
	expect(screen.getAllByRole("radiogroup")).toHaveLength(4);
	const names = (label: string) =>
		radios(group(label)).map((radio) => radio.closest("label")?.textContent);
	expect(names("時刻")).toEqual([
		"自動",
		"夜明け",
		"朝",
		"日中",
		"夕方",
		"夕焼け",
		"薄暮",
		"夜",
		"深夜",
	]);
	expect(names("季節")).toEqual(["自動", "春", "夏", "秋", "冬"]);
	expect(names("天候")).toEqual([
		"自動",
		"快晴",
		"晴れ",
		"曇り",
		"小雨",
		"雨",
		"霧",
		"雪",
	]);
	expect(names("景色")).toEqual([
		"おまかせ",
		"都市部",
		"住宅地",
		"山",
		"田園",
		"海",
	]);
	// The saved choice is the checked one in each row.
	const checked = (label: string) =>
		radios(group(label))
			.filter((radio) => radio.checked)
			.map((radio) => radio.closest("label")?.textContent);
	expect(checked("時刻")).toEqual(["自動"]);
	expect(checked("季節")).toEqual(["自動"]);
	expect(checked("天候")).toEqual(["晴れ"]);
	expect(checked("景色")).toEqual(["おまかせ"]);
});

test("choosing a value reports only that part, at once", () => {
	const { onChange } = setup();
	fireEvent.click(screen.getByRole("radio", { name: "夕焼け" }));
	expect(onChange).toHaveBeenLastCalledWith({ time: "sunset" });
	fireEvent.click(screen.getByRole("radio", { name: "冬" }));
	expect(onChange).toHaveBeenLastCalledWith({ season: "winter" });
	fireEvent.click(screen.getByRole("radio", { name: "雪" }));
	expect(onChange).toHaveBeenLastCalledWith({ weather: "snow" });
	fireEvent.click(screen.getByRole("radio", { name: "海" }));
	expect(onChange).toHaveBeenLastCalledWith({ landscape: "sea" });
	expect(onChange).toHaveBeenCalledTimes(4);
});

test("the four rows are separate groups, so one choice leaves the others alone", () => {
	const { group, onChange } = setup({
		time: "midnight",
		season: "autumn",
		weather: "clear",
		landscape: "city",
	});
	const sameName = (label: string) =>
		new Set(radios(group(label)).map((radio) => radio.name)).size;
	expect([
		sameName("時刻"),
		sameName("季節"),
		sameName("天候"),
		sameName("景色"),
	]).toEqual([1, 1, 1, 1]);
	const names = ["時刻", "季節", "天候", "景色"].map(
		(label) => radios(group(label))[0]?.name,
	);
	expect(new Set(names).size).toBe(4);
	// Choosing the one already chosen is no change.
	fireEvent.click(screen.getByRole("radio", { name: "深夜" }));
	expect(onChange).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("radio", { name: "秋" }));
	expect(onChange).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("radio", { name: "都市部" }));
	expect(onChange).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("radio", { name: "雨" }));
	expect(onChange).toHaveBeenCalledExactlyOnceWith({ weather: "rain" });
});

test("「自動に戻す」 resets the choice, and is idle while it already is the default", () => {
	const first = setup({
		time: "auto",
		season: "auto",
		weather: "fine",
		landscape: "sea",
	});
	fireEvent.click(screen.getByRole("button", { name: "自動に戻す" }));
	expect(first.onReset).toHaveBeenCalledTimes(1);
	// The button is about to be disabled: the focus stays in the section.
	expect(document.activeElement).toBe(
		screen.getByRole("group", { name: "車窓の設定" }),
	);
	cleanup();
	setup();
	expect(
		(screen.getByRole("button", { name: "自動に戻す" }) as HTMLButtonElement)
			.disabled,
	).toBe(true);
});

test("a failed save is told inside the section", () => {
	const { view, onChange, onReset } = setup(
		defaultTrainChoice,
		"背景テーマを保存できませんでした",
	);
	expect(screen.getByRole("alert").textContent).toBe(
		"背景テーマを保存できませんでした",
	);
	view.rerender(
		<TrainControls
			choice={defaultTrainChoice}
			onChange={onChange}
			onReset={onReset}
			error={null}
		/>,
	);
	expect(screen.queryByRole("alert")).toBeNull();
});

test("the walk's section has rows for the country and how one goes, and resets them with the rest", () => {
	const onChange = vi.fn();
	const onReset = vi.fn();
	render(
		<TrainControls
			name="散歩"
			walk
			choice={{
				...defaultTrainChoice,
				weather: "auto",
				pace: "bike",
				land: "auto",
			}}
			onChange={onChange}
			onReset={onReset}
		/>,
	);
	expect(screen.getByRole("group", { name: "散歩の設定" })).toBeTruthy();
	const land = screen.getByRole("radiogroup", { name: "地形" });
	expect(
		radios(land).map((radio) => radio.closest("label")?.textContent),
	).toEqual([
		"おまかせ",
		"海岸",
		"丘",
		"森",
		"平原",
		"山",
		"サイバーパンク",
		"スチームパンク",
		"宇宙ステーション",
	]);
	fireEvent.click(screen.getByRole("radio", { name: "宇宙ステーション" }));
	expect(onChange).toHaveBeenLastCalledWith({ land: "spacestation" });
	fireEvent.click(screen.getByRole("radio", { name: "スチームパンク" }));
	expect(onChange).toHaveBeenLastCalledWith({ land: "steampunk" });
	fireEvent.click(screen.getByRole("radio", { name: "サイバーパンク" }));
	expect(onChange).toHaveBeenLastCalledWith({ land: "cyberpunk" });
	fireEvent.click(screen.getByRole("radio", { name: "山" }));
	expect(onChange).toHaveBeenLastCalledWith({ land: "mountain" });
	const row = screen.getByRole("radiogroup", { name: "移動" });
	expect(
		radios(row).map((radio) => radio.closest("label")?.textContent),
	).toEqual(["徒歩", "ジョギング", "ロードバイク"]);
	expect(
		radios(row)
			.find((radio) => radio.checked)
			?.closest("label")?.textContent,
	).toBe("ロードバイク");
	fireEvent.click(screen.getByRole("radio", { name: "ジョギング" }));
	expect(onChange).toHaveBeenLastCalledWith({ pace: "jog" });
	// Not the default while the bike is chosen, so 「自動に戻す」 is there to press.
	const reset = screen.getByRole("button", {
		name: "自動に戻す",
	}) as HTMLButtonElement;
	expect(reset.disabled).toBe(false);
	fireEvent.click(reset);
	expect(onReset).toHaveBeenCalledTimes(1);
});
