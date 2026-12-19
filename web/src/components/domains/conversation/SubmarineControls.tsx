import {
	defaultSubmarineChoice,
	submarineSights,
	submarineTimes,
	submarineWaters,
	type SubmarineChoice,
} from "../../../domains/avatar";
import { SceneryControls, type SceneryRow } from "./SceneryControls";
import { SubmarineIcon } from "./SubmarineIcons";
import { timeLabels } from "./TrainControls";
import { TrainIcon } from "./TrainIcons";

const sightLabels: Record<SubmarineChoice["sight"], string> = {
	auto: "おまかせ",
	city: "海底都市",
	ancient: "古代都市",
	abyss: "深海の崖",
	galleon: "帆船",
	warship: "軍艦",
	alien: "宇宙船",
	volcano: "海底火山",
	reef: "サンゴ礁",
};
const waterLabels: Record<SubmarineChoice["water"], string> = {
	clear: "澄んだ水",
	normal: "ふつう",
	murky: "にごり",
};

const rows: readonly SceneryRow[] = [
	{
		key: "time",
		title: "時刻",
		values: submarineTimes,
		labels: timeLabels,
		icon: (value, size) => <TrainIcon kind="time" value={value} size={size} />,
	},
	{
		key: "sight",
		title: "行き先（次の潜航から）",
		values: submarineSights,
		labels: sightLabels,
		icon: (value, size) => (
			<SubmarineIcon kind="sight" value={value} size={size} />
		),
	},
	{
		key: "water",
		title: "水",
		values: submarineWaters,
		labels: waterLabels,
		icon: (value, size) => (
			<SubmarineIcon kind="water" value={value} size={size} />
		),
	},
];

/** The submarine window's own control: the time of day, where the dives go and the water. */
export function SubmarineControls({
	choice,
	onChange,
	onReset,
	error,
}: {
	choice: SubmarineChoice;
	onChange(next: Partial<SubmarineChoice>): void;
	onReset(): void;
	/** Why the last save failed; absent or null: none. */
	error?: string | null;
}) {
	return (
		<SceneryControls
			label="海中探索の時刻・行き先・水"
			panelLabel="海中探索の設定"
			rows={rows}
			choice={choice}
			automatic={
				choice.time === defaultSubmarineChoice.time &&
				choice.sight === defaultSubmarineChoice.sight &&
				choice.water === defaultSubmarineChoice.water
			}
			onChange={onChange}
			onReset={onReset}
			error={error}
		/>
	);
}
