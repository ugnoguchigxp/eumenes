import type { ReactNode } from "react";
import type { SubmarineSight, SubmarineWater } from "../../../domains/avatar";

/** Plain line drawings in the text colour, as the train's: the shape says the value. */
const drop = (
	<path d="M12 3.8c3.2 4.2 6 7.2 6 10.2a6 6 0 0 1-12 0c0-3 2.8-6 6-10.2Z" />
);

const sights: Record<SubmarineSight, ReactNode> = {
	auto: <path d="M19 12a7 7 0 1 1-2-4.9M19 4.5V8h-3.5" />,
	city: (
		<path d="M3.5 19.5h17M6 19.5a6 6 0 0 1 12 0M10 13.6V6.5M14 13.6V8.5M10 9h4" />
	),
	ancient: (
		<path d="M4 9l8-4.5L20 9M5 9h14M7.5 9v9M12 9v9M16.5 9v9M4 19.5h16" />
	),
	abyss: (
		<path d="M4.5 3.5v8l3 2.5v5.5M3 19.5h18M11.5 17h7M13 15v4M15.5 15v4M18 15v4" />
	),
	galleon: (
		<path d="M4 15.5h16l-2.5 4h-11ZM12 4v11.5M12 5l5.5 7.5H12M11 6.5 7 12.5h4" />
	),
	warship: (
		<path d="M3 16h18l-2.5 3.5h-13ZM7.5 16v-3h6v3M10.5 13V9.5M13.5 11.5h4.5" />
	),
	alien: (
		<path d="M3 13.5c0-2 4-3.5 9-3.5s9 1.5 9 3.5-4 3.5-9 3.5-9-1.5-9-3.5ZM8 10.4a4 4 0 0 1 8 0M7 13.5h.01M12 14h.01M17 13.5h.01" />
	),
	volcano: (
		<path d="M3 19.5 9 10h6l6 9.5ZM9 10l1.5 2.2L12 10l1.5 2.2L15 10M12 7V4M9 5.5l1 1M15 5.5l-1 1" />
	),
	reef: (
		<path d="M12 19.5V9M12 13.5 8 10.5V6.5M12 11.5l4-3V5M7 19.5h10M5 19.5c0-3 1-4.5 2.3-5.5M19 19.5c0-3-1-4.5-2.3-5.5" />
	),
};
const waters: Record<SubmarineWater, ReactNode> = {
	clear: drop,
	normal: (
		<>
			{drop}
			<path d="M9 15.5h6" />
		</>
	),
	murky: (
		<>
			{drop}
			<path d="M9.5 13h.01M14 12.5h.01M11.5 16h.01M14.5 16.5h.01M9 17h.01" />
		</>
	),
};

/** A small drawing of the submarine window's sight or water. */
export function SubmarineIcon({
	kind,
	value,
	size,
}: {
	kind: "sight" | "water";
	value: string;
	size: number;
}) {
	const shapes: Record<string, ReactNode> = kind === "sight" ? sights : waters;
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
