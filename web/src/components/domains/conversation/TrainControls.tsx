import {
	defaultTrainChoice,
	trainSeasons,
	trainTimes,
	trainWeathers,
	type TrainChoice,
} from "../../../domains/avatar";
import { SceneryControls, type SceneryRow } from "./SceneryControls";
import { TrainIcon } from "./TrainIcons";

export const timeLabels: Record<TrainChoice["time"], string> = {
	auto: "自動",
	dawn: "夜明け",
	morning: "朝",
	day: "日中",
	evening: "夕方",
	sunset: "夕焼け",
	dusk: "薄暮",
	night: "夜",
	midnight: "深夜",
};
const seasonLabels: Record<TrainChoice["season"], string> = {
	auto: "自動",
	spring: "春",
	summer: "夏",
	autumn: "秋",
	winter: "冬",
};
const weatherLabels: Record<TrainChoice["weather"], string> = {
	clear: "快晴",
	fine: "晴れ",
	cloudy: "曇り",
	drizzle: "小雨",
	rain: "雨",
	fog: "霧",
	snow: "雪",
};

const rows: readonly SceneryRow[] = [
	{
		key: "time",
		title: "時刻",
		values: trainTimes,
		labels: timeLabels,
		icon: (value, size) => <TrainIcon kind="time" value={value} size={size} />,
	},
	{
		key: "season",
		title: "季節",
		values: trainSeasons,
		labels: seasonLabels,
		icon: (value, size) => (
			<TrainIcon kind="season" value={value} size={size} />
		),
	},
	{
		key: "weather",
		title: "天候",
		values: trainWeathers,
		labels: weatherLabels,
		icon: (value, size) => (
			<TrainIcon kind="weather" value={value} size={size} />
		),
	},
];

/** The train window's own control: the time, the season and the weather it shows. */
export function TrainControls({
	choice,
	onChange,
	onReset,
	error,
}: {
	choice: TrainChoice;
	onChange(next: Partial<TrainChoice>): void;
	onReset(): void;
	/** Why the last save failed; absent or null: none. */
	error?: string | null;
}) {
	return (
		<SceneryControls
			label="車窓の時刻・季節・天候"
			panelLabel="車窓の設定"
			rows={rows}
			choice={choice}
			automatic={
				choice.time === defaultTrainChoice.time &&
				choice.season === defaultTrainChoice.season &&
				choice.weather === defaultTrainChoice.weather
			}
			onChange={onChange}
			onReset={onReset}
			error={error}
		/>
	);
}
