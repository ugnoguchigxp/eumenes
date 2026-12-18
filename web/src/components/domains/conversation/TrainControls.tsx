import { useEffect, useId, useRef, useState } from "react";
import {
	defaultTrainChoice,
	trainSeasons,
	trainTimes,
	trainWeathers,
	type TrainChoice,
} from "../../../domains/avatar";
import { TrainIcon } from "./TrainIcons";

const timeLabels: Record<TrainChoice["time"], string> = {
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

const rows = [
	{ key: "time", title: "時刻", values: trainTimes, labels: timeLabels },
	{ key: "season", title: "季節", values: trainSeasons, labels: seasonLabels },
	{
		key: "weather",
		title: "天候",
		values: trainWeathers,
		labels: weatherLabels,
	},
] as const;

/** One row of choices: native radio buttons, so the arrow keys move along it and choose. */
function Row({
	title,
	kind,
	name,
	values,
	labels,
	value,
	onSelect,
}: {
	title: string;
	kind: "time" | "season" | "weather";
	name: string;
	values: readonly string[];
	labels: Record<string, string>;
	value: string;
	onSelect(value: string): void;
}) {
	return (
		<div className="train-controls-row">
			<span className="train-controls-title" aria-hidden="true">
				{title}
			</span>
			<fieldset
				className="train-controls-choices"
				role="radiogroup"
				aria-label={title}
			>
				{values.map((id) => (
					<label key={id}>
						<input
							type="radio"
							name={name}
							checked={value === id}
							onChange={() => onSelect(id)}
						/>
						<span>
							<TrainIcon kind={kind} value={id} size={14} />
							{labels[id]}
						</span>
					</label>
				))}
			</fieldset>
		</div>
	);
}

/**
 * The window's own small control at the right edge of the avatar area: three tiny drawings of the
 * time, the season and the weather now chosen. It opens a quiet translucent panel to choose each.
 */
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
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const panel = useId();
	useEffect(() => {
		if (!open) return;
		const away = (event: PointerEvent) => {
			if (!root.current?.contains(event.target as Node)) setOpen(false);
		};
		const escape = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			// Focus comes back to the button only from inside the panel; typing elsewhere keeps it.
			const inside = root.current?.contains(document.activeElement);
			setOpen(false);
			if (inside) button.current?.focus();
		};
		document.addEventListener("pointerdown", away);
		document.addEventListener("keydown", escape);
		return () => {
			document.removeEventListener("pointerdown", away);
			document.removeEventListener("keydown", escape);
		};
	}, [open]);
	// Opened, the panel takes the focus on the chosen time of day.
	useEffect(() => {
		if (!open) return;
		root.current
			?.querySelector<HTMLInputElement>(".train-controls-panel input:checked")
			?.focus();
	}, [open]);
	const automatic =
		choice.time === defaultTrainChoice.time &&
		choice.season === defaultTrainChoice.season &&
		choice.weather === defaultTrainChoice.weather;
	return (
		<div className="train-controls" ref={root}>
			<button
				ref={button}
				type="button"
				className="train-controls-button"
				aria-label="車窓の時刻・季節・天候"
				aria-expanded={open}
				aria-controls={open ? panel : undefined}
				onClick={() => setOpen((now) => !now)}
			>
				<TrainIcon kind="time" value={choice.time} size={11} />
				<TrainIcon kind="season" value={choice.season} size={11} />
				<TrainIcon kind="weather" value={choice.weather} size={11} />
			</button>
			{open && (
				<fieldset
					id={panel}
					className="train-controls-panel"
					aria-label="車窓の設定"
				>
					{rows.map(({ key, title, values, labels }) => (
						<Row
							key={key}
							title={title}
							kind={key}
							name={`${panel}-${key}`}
							values={values}
							labels={labels}
							value={choice[key]}
							onSelect={(value) => onChange({ [key]: value })}
						/>
					))}
					{error && (
						<p className="train-controls-error" role="alert">
							{error}
						</p>
					)}
					<button
						type="button"
						className="train-controls-reset"
						disabled={automatic}
						onClick={() => {
							onReset();
							// The button disables itself: focus goes back to the panel's button.
							button.current?.focus();
						}}
					>
						自動に戻す
					</button>
				</fieldset>
			)}
		</div>
	);
}
