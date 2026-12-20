import {
	defaultTrainChoice,
	defaultWalkChoice,
	trainLandscapes,
	trainSeasons,
	trainTimes,
	trainWeathers,
	walkLands,
	walkPaces,
	type SceneryChoice,
	type TrainLandscape,
	type WalkLand,
	type WalkPace,
} from "../../../domains/avatar";
import { SceneryControls, type SceneryRow } from "./SceneryControls";
import { TrainIcon } from "./TrainIcons";

export const timeLabels: Record<SceneryChoice["time"], string> = {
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
const seasonLabels: Record<SceneryChoice["season"], string> = {
	auto: "自動",
	spring: "春",
	summer: "夏",
	autumn: "秋",
	winter: "冬",
};
const weatherLabels: Record<SceneryChoice["weather"], string> = {
	auto: "自動",
	clear: "快晴",
	fine: "晴れ",
	cloudy: "曇り",
	drizzle: "小雨",
	rain: "雨",
	fog: "霧",
	snow: "雪",
};
const landscapeLabels: Record<TrainLandscape, string> = {
	auto: "おまかせ",
	city: "都市部",
	suburb: "住宅地",
	mountains: "山",
	fields: "田園",
	sea: "海",
};
const landscapeRow: SceneryRow = {
	key: "landscape",
	title: "景色",
	values: trainLandscapes,
	labels: landscapeLabels,
	icon: (value, size) => (
		<TrainIcon kind="landscape" value={value} size={size} />
	),
};

const paceLabels: Record<WalkPace, string> = {
	walk: "徒歩",
	jog: "ジョギング",
	bike: "ロードバイク",
};
const paceRow: SceneryRow = {
	key: "pace",
	title: "移動",
	values: walkPaces,
	labels: paceLabels,
	icon: (value, size) => <TrainIcon kind="pace" value={value} size={size} />,
};

const landLabels: Record<WalkLand, string> = {
	auto: "おまかせ",
	coast: "海岸",
	hills: "丘",
	forest: "森",
	plain: "平原",
	mountain: "山",
};
const landRow: SceneryRow = {
	key: "land",
	title: "地形",
	values: walkLands,
	labels: landLabels,
	icon: (value, size) => <TrainIcon kind="land" value={value} size={size} />,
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

/**
 * Time, season and weather for the lab, train and walk. The moving scenes add their own choices.
 */
export function TrainControls<
	Choice extends SceneryChoice & {
		landscape?: TrainLandscape;
		pace?: WalkPace;
		land?: WalkLand;
	},
>({
	choice,
	onChange,
	onReset,
	error,
	name = "車窓",
	walk = false,
}: {
	choice: Choice;
	onChange(next: Partial<Choice>): void;
	onReset(): void;
	/** Why the last save failed; absent or null: none. */
	error?: string | null;
	/** What the scene is called in the control's labels. */
	name?: string;
	/** The walk's: with the country (any, or one kind) and the pace (on foot, jogging or on a bike). */
	walk?: boolean;
}) {
	const extra = walk
		? [landRow, paceRow]
		: choice.landscape
			? [landscapeRow]
			: [];
	const choices = [...rows, ...extra];
	return (
		<SceneryControls
			label={`${name}の${choices.map((row) => row.title).join("・")}`}
			panelLabel={`${name}の設定`}
			rows={choices}
			choice={choice}
			automatic={
				choice.time === defaultTrainChoice.time &&
				choice.season === defaultTrainChoice.season &&
				choice.weather === defaultTrainChoice.weather &&
				(walk
					? choice.pace === defaultWalkChoice.pace &&
						choice.land === defaultWalkChoice.land
					: choice.landscape === undefined ||
						choice.landscape === defaultTrainChoice.landscape)
			}
			onChange={onChange}
			onReset={onReset}
			error={error}
		/>
	);
}
