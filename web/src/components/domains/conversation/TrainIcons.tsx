import type { ReactNode } from "react";
import type {
	TrainSeason,
	TrainTime,
	TrainWeather,
} from "../../../domains/avatar";

/** Plain line drawings in the text colour: the shape says the value, never a colour. */
const sun = (
	<>
		<circle cx="12" cy="12" r="3.6" />
		<path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M18 6l-1.4 1.4M7.4 16.6 6 18" />
	</>
);
const horizon = <path d="M3 18.5h18" />;
const moon = <path d="M17.5 14.5A6.5 6.5 0 0 1 9.5 6.5a6.5 6.5 0 1 0 8 8Z" />;
const cloud = (
	<path d="M7.5 17.5a3.6 3.6 0 0 1-.4-7.2 5 5 0 0 1 9.6 1.2 3 3 0 0 1-.2 6Z" />
);
/** A cloud lifted a little, to leave room for what falls from it. */
const highCloud = (
	<path d="M7.5 13.5a3.2 3.2 0 0 1-.3-6.4 4.5 4.5 0 0 1 8.7 1 2.7 2.7 0 0 1-.1 5.4Z" />
);

const times: Record<TrainTime, ReactNode> = {
	auto: (
		<>
			<circle cx="12" cy="12" r="8.5" />
			<path d="M12 7v5l3.2 2" />
		</>
	),
	dawn: (
		<>
			{horizon}
			<path d="M7.5 18.5a4.5 4.5 0 0 1 9 0M12 8.5v2M5.8 12.3l1.4 1.3M18.2 12.3l-1.4 1.3" />
		</>
	),
	morning: (
		<>
			{horizon}
			<path d="M8 18.5a4 4 0 0 1 8 0M3.5 13h2M18.5 13h2M6 8l1.4 1.4M18 8l-1.4 1.4M12 5v2" />
		</>
	),
	day: sun,
	evening: (
		<>
			{horizon}
			<path d="M6.5 18.5a5.5 5.5 0 0 1 11 0M12 7v2M5.5 11l1.5 1.2M18.5 11 17 12.2" />
		</>
	),
	sunset: (
		<>
			{horizon}
			<path d="M7 18.5a5 5 0 0 1 10 0M5 21.5h14" />
		</>
	),
	dusk: (
		<>
			{moon}
			{horizon}
		</>
	),
	night: moon,
	midnight: (
		<>
			{moon}
			<path d="M18 4v3M16.5 5.5h3M20 11v1.5M19.2 11.8h1.6" />
		</>
	),
};

const seasons: Record<TrainSeason, ReactNode> = {
	auto: (
		<>
			<rect x="4" y="5.5" width="16" height="14" rx="2" />
			<path d="M4 10h16M8.5 3.5v3M15.5 3.5v3" />
		</>
	),
	spring: (
		<>
			<circle cx="12" cy="12" r="1.6" />
			<path d="M12 10.4C10 7.5 10.6 4.5 12 4c1.4.5 2 3.5 0 6.4ZM13.5 11.5c3-.7 5.5.8 5.7 2.3-.9 1.3-3.9 1.6-5.9-.9ZM13 13.4c1.8 2.4 1.2 5.4-.3 6.1-1.6-.3-2.7-3.2-.4-5.7ZM11 13.4c-1.8 2.4-1.2 5.4.3 6.1M10.5 11.5c-3-.7-5.5.8-5.7 2.3.9 1.3 3.9 1.6 5.9-.9Z" />
		</>
	),
	summer: (
		<>
			<path d="M5 19c0-8 5-13 14-14 0 8-5 13-14 14ZM5 19l7-7" />
		</>
	),
	autumn: (
		<>
			<path d="M12 4.5 14.3 8l3.7-.7-1.2 3.6 3 1.7-3.7 1.5.7 3.4-3.4-1.2L12 20l-1.4-2.7-3.4 1.2.7-3.4L4.2 13.6l3-1.7L6 8.3 9.7 9Z" />
			<path d="M12 20v-9" />
		</>
	),
	winter: (
		<path d="M12 3.5v17M4.6 7.8l14.8 8.4M4.6 16.2l14.8-8.4M9.5 5 12 7l2.5-2M9.5 19l2.5-2 2.5 2" />
	),
};

const weathers: Record<TrainWeather, ReactNode> = {
	clear: sun,
	fine: (
		<>
			<path d="M9 4v1.6M3.6 8.5l1.2.9M14.4 5.5l-.9 1.2" />
			<circle cx="9" cy="10" r="2.6" />
			<path d="M9 19.5a3 3 0 0 1-.3-6 4.2 4.2 0 0 1 8.1.9 2.6 2.6 0 0 1-.1 5.1Z" />
		</>
	),
	cloudy: cloud,
	drizzle: (
		<>
			{highCloud}
			<path d="M9 17v2M14 17v2" />
		</>
	),
	rain: (
		<>
			{highCloud}
			<path d="M8 16.5l-1 3M12.5 16.5l-1 3M17 16.5l-1 3" />
		</>
	),
	fog: <path d="M4 8h13M7 12h13M4 16h11M9 20h9" />,
	snow: (
		<>
			{highCloud}
			<path d="M8.5 17.5v.1M12 19v.1M15.5 17.5v.1M10.2 21v.1M13.8 21v.1" />
		</>
	),
};

type Icon = {
	kind: "time" | "season" | "weather";
	value: string;
	size: number;
};

/** One small stroked drawing; decorative, so its name is always the label beside it. */
export function TrainIcon({ kind, value, size }: Icon) {
	const shapes: Record<string, ReactNode> =
		kind === "time" ? times : kind === "season" ? seasons : weathers;
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.7}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			focusable="false"
		>
			{shapes[value]}
		</svg>
	);
}
