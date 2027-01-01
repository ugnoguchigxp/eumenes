import {
	defaultTrainChoice,
	defaultWalkChoice,
	trainLandscapes,
	scenerySeasons,
	sceneryTimes,
	sceneryWeathers,
	walkAreas,
	walkLands,
	walkPaces,
	type SceneryChoice,
	type TrainLandscape,
	type WalkArea,
	type WalkAreas,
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
	industry: "工業地帯",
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
	nature: "自然",
	cyberpunk: "サイバーパンク",
	steampunk: "スチームパンク",
	edo: "江戸",
	spacestation: "宇宙ステーション",
	hangar: "整備ドック",
	garden: "日本庭園",
	tiny: "小人の散歩",
};
const landRow: SceneryRow = {
	key: "land",
	title: "ロケーション",
	values: walkLands,
	labels: landLabels,
	icon: (value, size) => <TrainIcon kind="land" value={value} size={size} />,
};
const areaLabels: { [L in WalkLand]: Record<WalkArea<L>, string> } = {
	nature: {
		auto: "おまかせ",
		seaside: "海沿い",
		valley: "谷",
		highland: "高原",
		mountain: "山あい",
	},
	cyberpunk: {
		auto: "おまかせ",
		neon: "ネオン街",
		avenue: "商業大通り",
		backstreet: "住宅の裏通り",
		market: "夜市",
		quay: "岸壁と橋",
		arcade: "屋内の繁華街",
		station: "駅",
	},
	edo: { auto: "おまかせ", omote: "表通り", wells: "井戸への寄り道" },
	steampunk: {
		auto: "おまかせ",
		galerie: "石の商店街",
		portes: "門の続く通り",
		ruelle: "坂の路地",
		place: "機械の広場",
		quai: "運河岸",
	},
	spacestation: {
		auto: "おまかせ",
		lift: "エレベーターの広場",
		view: "展望の通り",
		homes: "住宅地",
		shops: "商店街",
		works: "工場",
		engine: "エンジニア室",
		farm: "農業プラント",
		water: "水プラント",
		aquaria: "養殖の水槽",
		woods: "空気の森",
		waterwall: "水の壁の回廊",
		clinic: "病院",
	},
	hangar: {
		auto: "おまかせ",
		gantry: "格納庫の通路",
		floor: "格納庫の床",
		guns: "砲塔の廊下",
		command: "指揮所",
		scrap: "廃棄所",
	},
	garden: {
		auto: "おまかせ",
		gate: "門と延段",
		court: "縁側と石庭",
		pond: "池と石橋",
		pagoda: "五重塔",
		bamboo: "竹林",
		cedars: "巨木としめ縄",
	},
	tiny: {
		auto: "おまかせ",
		bedroom: "寝室",
		kids: "子供部屋",
		study: "書斎",
		living: "リビングルーム",
		kitchen: "台所",
		entry: "玄関",
		garden: "朝露の庭",
	},
};
/** The areas of the chosen place; each place keeps its own choice, under its name. */
const areaRow = (land: WalkLand, onAgain?: () => void): SceneryRow => ({
	key: land,
	title: "地形",
	values: walkAreas[land],
	labels: areaLabels[land],
	icon: (value, size) => <TrainIcon kind="area" value={value} size={size} />,
	onAgain,
});

const rows: readonly SceneryRow[] = [
	{
		key: "time",
		title: "時刻",
		values: sceneryTimes,
		labels: timeLabels,
		icon: (value, size) => <TrainIcon kind="time" value={value} size={size} />,
	},
	{
		key: "season",
		title: "季節",
		values: scenerySeasons,
		labels: seasonLabels,
		icon: (value, size) => (
			<TrainIcon kind="season" value={value} size={size} />
		),
	},
	{
		key: "weather",
		title: "天候",
		values: sceneryWeathers,
		labels: weatherLabels,
		icon: (value, size) => (
			<TrainIcon kind="weather" value={value} size={size} />
		),
	},
];

/** Time, season and weather for the train and the walk, each with its own choices after them. */
export function TrainControls<
	Choice extends SceneryChoice & {
		landscape?: TrainLandscape;
		pace?: WalkPace;
		land?: WalkLand;
	} & Partial<WalkAreas>,
>({
	choice,
	onChange,
	onReset,
	onAgain,
	error,
	name = "車窓",
	walk = false,
}: {
	choice: Choice;
	onChange(next: Partial<Choice>): void;
	onReset(): void;
	/** The walk's area was chosen once more: another walk through it. */
	onAgain?(): void;
	/** Why the last save failed; absent or null: none. */
	error?: string | null;
	/** What the scene is called in the control's labels. */
	name?: string;
	/** The walk's: with the place, the area of it (any, or one) and the pace (on foot, jogging or on a bike). */
	walk?: boolean;
}) {
	const defaults = walk ? defaultWalkChoice : defaultTrainChoice;
	const chosen: Readonly<Record<string, string | undefined>> = choice;
	const land = choice.land ?? defaultWalkChoice.land;
	const area = areaRow(land, onAgain);
	const extra = walk
		? [landRow, area, paceRow]
		: choice.landscape
			? [landscapeRow]
			: [];
	return (
		<SceneryControls
			label={`${name}の設定`}
			rows={[...rows, ...extra]}
			choice={choice}
			automatic={Object.entries(defaults).every(
				([key, value]) => (chosen[key] ?? value) === value,
			)}
			onChange={onChange}
			onReset={onReset}
			error={error}
		/>
	);
}
