import {
	defaultFlightChoice,
	flightLands,
	flightTimes,
	type FlightChoice,
} from "../../../domains/avatar";
import { FlightIcon } from "./FlightIcons";
import { SceneryControls, type SceneryRow } from "./SceneryControls";
import { timeLabels } from "./TrainControls";
import { TrainIcon } from "./TrainIcons";

const landLabels: Record<FlightChoice["land"], string> = {
	auto: "おまかせ",
	clouds: "雲海",
	ocean: "海",
	archipelago: "南国・諸島",
	desert: "砂漠",
	glacier: "氷河",
	volcano: "火山地帯",
};

const rows: readonly SceneryRow[] = [
	{
		key: "time",
		title: "時刻",
		values: flightTimes,
		labels: timeLabels,
		icon: (value, size) => <TrainIcon kind="time" value={value} size={size} />,
	},
	{
		key: "land",
		title: "飛ぶ所",
		values: flightLands,
		labels: landLabels,
		icon: (value, size) => <FlightIcon value={value} size={size} />,
	},
];

/** The flight's own control: the time of day and the country flown over. No weather or season. */
export function FlightControls({
	choice,
	onChange,
	onReset,
	error,
}: {
	choice: FlightChoice;
	onChange(next: Partial<FlightChoice>): void;
	onReset(): void;
	/** Why the last save failed; absent or null: none. */
	error?: string | null;
}) {
	return (
		<SceneryControls
			label="飛行の設定"
			rows={rows}
			choice={choice}
			automatic={
				choice.time === defaultFlightChoice.time &&
				choice.land === defaultFlightChoice.land
			}
			onChange={onChange}
			onReset={onReset}
			error={error}
		/>
	);
}
