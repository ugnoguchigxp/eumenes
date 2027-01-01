import type { ReactNode } from "react";
import type {
	ScenerySeason,
	SceneryTime,
	SceneryWeather,
} from "../../../domains/avatar";
import { areaShapes } from "./WalkAreaIcons";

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

const times: Record<SceneryTime, ReactNode> = {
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

const seasons: Record<ScenerySeason, ReactNode> = {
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

const weathers: Record<SceneryWeather, ReactNode> = {
	// A sun and a cloud going round each other: the weather changes by itself.
	auto: (
		<>
			<circle cx="8.5" cy="8.5" r="2.6" />
			<path d="M10.5 18.5a2.8 2.8 0 0 1-.3-5.6 3.9 3.9 0 0 1 7.5.9 2.4 2.4 0 0 1-.1 4.7Z" />
			<path d="M4 15a8 8 0 0 0 4 4.5M20 9a8 8 0 0 0-4-4.5" />
		</>
	),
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

/** How the walk goes: a figure walking, one running, a road bike. */
const paces: Record<string, ReactNode> = {
	walk: (
		<>
			<circle cx="12" cy="4.5" r="1.6" />
			<path d="M12 7.5v6l-2.5 6.5M12 13.5l2.5 6.5M9 11l3-3.5 3 3.5" />
		</>
	),
	jog: (
		<>
			<circle cx="14" cy="4.5" r="1.6" />
			<path d="M13 7.5l-2 6-4 2M11 13.5l3.5 2.5-1 4.5M8.5 10l4.5-2.5 3 3.5 2.5-1" />
		</>
	),
	bike: (
		<>
			<circle cx="6" cy="16" r="3.5" />
			<circle cx="18" cy="16" r="3.5" />
			<path d="M6 16l4-7h6l2 7M10 9l3 7h-7M15 6.5h2.5" />
		</>
	),
};

/** Chance: a die. */
const chance = (
	<>
		<rect x="5" y="5" width="14" height="14" rx="3" />
		<circle cx="9.5" cy="9.5" r="0.9" />
		<circle cx="14.5" cy="14.5" r="0.9" />
		<circle cx="12" cy="12" r="0.9" />
	</>
);

/** Where one walks: a footpath to the hills; then the towns: towers, a chimney and a cogwheel, a ring with its spokes, a machine that stands between two gantries; a temple's roof over raked sand; a button, and the steps of one no bigger. */
const lands: Record<string, ReactNode> = {
	nature: (
		<path d="M2.5 11.5 8 5l3.5 4L14 6.5l7.5 5M2.5 11.5h19M12.5 11.5c-3 1.5-1 3 .5 4s0 3-5 5.5M14 11.5c-1 1.5 1.5 2.5 2.5 4s0 3.5-2 5" />
	),
	cyberpunk: (
		<>
			<path d="M3 20V7h5v13M16 20V4h5v16M8 11h8M10 20l1.2-6M14 20l-1.2-6" />
			<path d="M10.5 3.5h3v5h-3zM5.5 10.5v2M5.5 15.5v2M18.5 7.5v2M18.5 12.5v2" />
		</>
	),
	edo: (
		<path d="M2 11h20L17 5H7zM4 11v10h16V11M8 11v10m4-10v10m4-10v10M3 15h18" />
	),
	steampunk: (
		<>
			<path d="M6 21V10M4 21h4M4 10h4l-.6-4.5H4.6zM5 5.5 6 3.5l1 2" />
			<circle cx="15.5" cy="13" r="3.6" />
			<circle cx="15.5" cy="13" r="0.9" />
			<path d="M15.5 9.4V7.4M15.5 18.6v-2M19.1 13h2M9.9 13h2M18 10.5l1.5-1.5M11.5 17l1.5-1.5M18 15.5l1.5 1.5M11.5 9l1.5 1.5" />
		</>
	),
	spacestation: (
		<>
			<circle cx="12" cy="12" r="8.8" />
			<circle cx="12" cy="12" r="6.2" />
			<circle cx="12" cy="12" r="1.9" />
			<path d="M12 5.8v4.3M12 13.9v4.3M5.8 12h4.3M13.9 12h4.3" />
		</>
	),
	hangar: (
		<>
			<path d="M2.5 21V3.5h19V21M2.5 11h3M18.5 11h3" />
			<path d="M10.8 5.5h2.4v2.3h-2.4zM8.5 8.8h7l-1.3 5h-4.4zM10.2 14.6 9.2 21M13.8 14.6l1 6.4M7.8 9.5 7 14.5M16.2 9.5l.8 5" />
		</>
	),
	garden: (
		<>
			<path d="M2.5 9.5c3.8-.6 7-2.6 9.5-6 2.5 3.4 5.7 5.4 9.5 6zM6 9.5v3.5M18 9.5v3.5" />
			<path d="M9.8 18c.2-3 4.2-3 4.4 0zM6.8 18c0-6.6 10.4-6.6 10.4 0M2.5 18h4.3M17.2 18h4.3M2.5 21h19" />
		</>
	),
	tiny: (
		<>
			<circle cx="9" cy="9" r="6.5" />
			<path d="M7 7h.1M11 7h.1M7 11h.1M11 11h.1" />
			<path d="M13.6 20.6c-.9-.2-1.2-1.1-1-2s.8-1.5 1.5-1.3 1 1 .8 1.9-.6 1.6-1.3 1.4ZM19 17.4c-.9-.2-1.2-1.1-1-2s.8-1.5 1.5-1.3 1 1 .8 1.9-.6 1.6-1.3 1.4Z" />
		</>
	),
};

/** The train window's landscape: chance (a die), skyline, houses, peaks, fields, waves, chimneys. */
const landscapes: Record<string, ReactNode> = {
	auto: chance,
	city: (
		<>
			<path d="M4 20V8h5v12M9 20V4h6v16M15 20v-9h5v9M2 20h20" />
			<path d="M11.5 8h1M11.5 11.5h1M11.5 15h1M6 12h1M6 15.5h1" />
		</>
	),
	suburb: (
		<>
			<path d="M2.5 20h19M4 20v-6.5L8.5 9.5 13 13.5V20M13 20v-5l4-3.5 4 3.5V20" />
			<path d="M7.5 16.5h2v3.5h-2z" />
		</>
	),
	mountains: (
		<path d="M2.5 19.5 9 8l3.5 6 2.5-4 6.5 9.5ZM7.2 11.2 9 12.5l1.8-1.3" />
	),
	fields: (
		<>
			<path d="M2.5 14h19M2.5 18h19M8 10h8M6 14l-2 6M12 14v6M18 14l2 6" />
		</>
	),
	sea: (
		<path d="M3 10c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0M3 15c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0M3 20c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0" />
	),
	industry: (
		<>
			<path d="M2.5 20.5h19M4 20.5v-7l5 3v-3l5 3v-3l1.5 1V20.5M17 20.5 17.6 8.5h2L20.2 20.5" />
			<path d="M18.6 5.6c-.9-.6-.7-1.9.4-2 .3-1.2 2-1.3 2.4-.2" />
		</>
	),
};

const kinds = {
	time: times,
	season: seasons,
	weather: weathers,
	landscape: landscapes,
	pace: paces,
	land: lands,
	area: { auto: chance, ...areaShapes },
} satisfies Record<string, Record<string, ReactNode>>;
type Icon = { kind: keyof typeof kinds; value: string; size: number };

/** One small stroked drawing; decorative, so its name is always the label beside it. */
export function TrainIcon({ kind, value, size }: Icon) {
	const shapes: Record<string, ReactNode> = kinds[kind];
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
