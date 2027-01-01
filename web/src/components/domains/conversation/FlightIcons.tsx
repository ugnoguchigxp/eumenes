import type { ReactNode } from "react";
import type { FlightLand } from "../../../domains/avatar";

/** Plain line drawings in the text colour, as the train's: the shape says the country. */
const lands: Record<FlightLand, ReactNode> = {
	auto: <path d="M19 12a7 7 0 1 1-2-4.9M19 4.5V8h-3.5" />,
	clouds: (
		<path d="M3 15.5c1.2-1.6 2.6-1.6 3.8 0 1.2-1.6 2.6-1.6 3.8 0 1.2-1.6 2.6-1.6 3.8 0 1.2-1.6 2.6-1.6 3.8 0M10 11.5 13 6l2.2 3.4M3 19.5h18" />
	),
	ocean: (
		<path d="M3 12c1.5-1.4 3-1.4 4.5 0s3 1.4 4.5 0 3-1.4 4.5 0 3 1.4 4.5 0M3 16.5c1.5-1.4 3-1.4 4.5 0s3 1.4 4.5 0 3-1.4 4.5 0 3 1.4 4.5 0M17 7.5h.01" />
	),
	archipelago: (
		<path d="M3 16q8-6 18 0M3 19h18M12 13q1-4-2-7M5 9q1-4 5-3Q7 2 4 5M10 6q3-5 7-2M10 6q5-1 7 3" />
	),
	desert: (
		<path d="M3 18c3-5 6-6.5 9-6.5 2 0 3.5.8 4.5 2.2L18 16M11 18c2.5-3 5-4 10-4M17 7.5a2 2 0 1 1 0 .01" />
	),
	glacier: (
		<path d="M3 18.5 9 9l3 4 2.5-3 6.5 8.5ZM7.2 12l1.8 1.4L10.4 12M13.4 11.6l1.1.9 1.1-.9" />
	),
	volcano: (
		<path d="M3 18.5 9.3 10h5.4L21 18.5ZM9.3 10l1.4 1.5 1.3-1 1.3 1L14.7 10M12 7.2c-1.4-1.6 1.6-2.2.3-4.2M15 7c-.9-1 .9-1.5.2-2.7" />
	),
};

/** A small drawing of the country the flight crosses. */
export function FlightIcon({ value, size }: { value: string; size: number }) {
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
			{lands[value as FlightLand]}
		</svg>
	);
}
