import { createRandom } from "../backdrop-gl";
import { DECK, Kind, pick, shade, type Writer } from "./parts";
import { mix, type LineEvent } from "./route";

/** The platform's top, its edge by the train, and its back. */
const TOP = DECK + 1.05;
const EDGE = -2.6;
const BACK = -9.4;

const clothes = [
	[0.3, 0.31, 0.34],
	[0.42, 0.4, 0.38],
	[0.24, 0.25, 0.3],
	[0.55, 0.52, 0.46],
	[0.5, 0.36, 0.33],
	[0.36, 0.42, 0.48],
	[0.62, 0.6, 0.56],
];

const posters = [
	[0.78, 0.72, 0.6],
	[0.55, 0.64, 0.72],
	[0.72, 0.56, 0.52],
	[0.62, 0.7, 0.58],
];

/** A person waiting: legs, a coat, a head; now and then a bag. */
function person(out: Writer, x: number, z: number, random: () => number) {
	const tall = 1.55 + random() * 0.3;
	const legs = tall * 0.47;
	out.put(
		"cylinder",
		[x, TOP, z, 0],
		[0.3, legs, 0.24, Kind.plain],
		shade([0.22, 0.22, 0.25], random),
	);
	out.put(
		"cylinder",
		[x, TOP + legs, z, 0],
		[0.44, tall * 0.36, 0.3, Kind.plain],
		shade(pick(clothes, random), random, 0.1),
	);
	const head = tall * 0.075;
	out.put(
		"blob",
		[x, TOP + tall - head, z, 0],
		[head * 0.9, head, head * 0.9, Kind.plain],
		shade([0.7, 0.58, 0.5], random),
	);
	out.put(
		"blob",
		[x, TOP + tall - head * 0.6, z - 0.03, 0],
		[head * 0.95, head * 0.65, head * 0.95, Kind.plain],
		[0.16, 0.14, 0.13],
	);
	if (random() < 0.3)
		out.put(
			"box",
			[x + 0.28, TOP + legs * 0.75, z, 0],
			[0.12, 0.34, 0.3, Kind.plain],
			shade([0.3, 0.27, 0.25], random),
		);
}

/** A stair down from the platform, under its own roof, with railings and an escalator beside it. */
function stair(out: Writer, x: number) {
	const long = 14;
	const z = -6.4;
	// The opening, its low walls and railings.
	out.put(
		"box",
		[x, TOP - 0.2, z, 0],
		[long, 0.22, 3.6, Kind.plain],
		[0.22, 0.22, 0.23],
	);
	for (const side of [-1.9, 1.9])
		out.put(
			"box",
			[x, TOP, z + side, 0],
			[long, 1.05, 0.12, Kind.plain],
			[0.7, 0.7, 0.68],
		);
	out.put(
		"box",
		[x - long / 2, TOP, z, 0],
		[0.12, 1.05, 3.8, Kind.plain],
		[0.7, 0.7, 0.68],
	);
	// The steps going down, seen through the opening.
	for (let step = 0; step < 8; step++)
		out.put(
			"box",
			[x - long / 2 + 1 + step * 1.5, TOP - 0.25 - step * 0.45, z + 0.8, 0],
			[1.5, 0.1, 1.9, Kind.plain],
			[0.55, 0.55, 0.53],
		);
	// The escalator: a sloping band beside the steps.
	const slope = Math.atan2(3.6, long);
	out.put(
		"box",
		[x, TOP - 1.8, z - 1, -slope],
		[long, 0.25, 1.1, Kind.plain],
		[0.4, 0.42, 0.45],
	);
	// The stair's roof and the glass round its head.
	out.put(
		"box",
		[x + 1, TOP + 2.6, z, 0],
		[long + 2, 0.18, 4.2, Kind.plain],
		[0.58, 0.6, 0.62],
	);
	out.put(
		"box",
		[x - long / 2 - 0.1, TOP + 1.05, z, 0],
		[0.08, 1.55, 3.8, Kind.glass],
		[0.6, 0.65, 0.68],
	);
}

/**
 * A station on the viaduct, seen from a train at its platform: the platform with its white edge
 * line, the yellow studded strip and the marks where each car's doors stop; the canopy on its
 * pillars, with lights, the station's name board and hanging signs; benches, a vending machine,
 * the departures board and a clock; the stair and escalator down; a windscreen of glass along the
 * back, fences at the ends; and people waiting.
 */
export function station(
	out: Writer,
	event: LineEvent,
	from: number,
	to: number,
	busy: number,
) {
	const a = Math.max(event.start, from);
	const b = Math.min(event.end, to);
	if (b <= a) return;
	const mid = (a + b) / 2 - from;
	const length = b - a;
	const random = createRandom(mix(Math.floor(event.start), Math.floor(a)));
	// The platform, its edge and the two lines along it.
	out.put(
		"box",
		[mid, DECK, (EDGE + BACK) / 2, 0],
		[length, 1.05, EDGE - BACK, Kind.plain],
		[0.58, 0.58, 0.56],
	);
	out.put(
		"box",
		[mid, TOP, EDGE - 0.12, 0],
		[length, 0.02, 0.2, Kind.plain],
		[0.86, 0.86, 0.84],
	);
	out.put(
		"box",
		[mid, TOP, EDGE - 0.9, 0],
		[length, 0.03, 0.3, Kind.plain],
		[0.74, 0.66, 0.38],
	);
	// Where each car's doors stop: numbers painted on the floor every 20 metres.
	for (
		let x = Math.ceil((a - event.start) / 20) * 20 + event.start + 4;
		x < b;
		x += 20
	)
		out.put(
			"box",
			[x - from, TOP, EDGE - 1.6, 0],
			[0.9, 0.02, 0.5, Kind.plain],
			[0.4, 0.56, 0.66],
		);
	// The canopy: a roof sloping back to a gutter, a fascia along its front, beams to the pillars.
	out.put(
		"box",
		[mid, DECK + 4.6, -5.6, 0],
		[length, 0.25, 8.6, Kind.plain],
		[0.5, 0.5, 0.52],
	);
	out.put(
		"box",
		[mid, DECK + 4.3, EDGE - 0.6, 0],
		[length, 0.55, 0.12, Kind.plain],
		[0.64, 0.65, 0.66],
	);
	out.put(
		"box",
		[mid, DECK + 4.3, BACK + 0.6, 0],
		[length, 0.35, 0.3, Kind.plain],
		[0.42, 0.43, 0.45],
	);
	// The windscreen along the back, glass above a low wall; beyond it, the town.
	out.put(
		"box",
		[mid, TOP, BACK + 0.15, 0],
		[length, 0.9, 0.2, Kind.plain],
		[0.62, 0.62, 0.6],
	);
	out.put(
		"box",
		[mid, TOP + 0.9, BACK + 0.15, 0],
		[length, 1.6, 0.06, Kind.glass],
		[0.58, 0.63, 0.66],
	);
	for (const end of [event.start, event.end])
		if (end >= from && end < to)
			out.put(
				"box",
				[end - from, TOP, (EDGE + BACK) / 2 - 0.4, 0],
				[0.08, 1.2, EDGE - BACK - 1.8, Kind.fence],
				[0.66, 0.67, 0.66],
			);

	const stairAt = event.start + 70;
	for (let x = Math.ceil(a / 10) * 10; x < b; x += 10) {
		const along = x - event.start;
		const here = x - from;
		// Pillars every 10 metres, and the lights between them.
		out.put(
			"box",
			[here, TOP, -6.8, 0],
			[0.36, 3.5, 0.36, Kind.plain],
			[0.52, 0.54, 0.57],
		);
		out.put(
			"box",
			[here + 5, DECK + 4.4, -4.4, 0],
			[1.6, 0.08, 0.28, Kind.lamp],
			[0.88, 0.86, 0.78],
		);
		out.put(
			"box",
			[here + 5, DECK + 4.4, -7.4, 0],
			[1.6, 0.08, 0.28, Kind.lamp],
			[0.88, 0.86, 0.78],
		);
		if (Math.abs(along - stairAt) < 9) continue;
		const slot = Math.round(along / 10) % 6;
		if (slot === 1) {
			// The station's name, large on a white board facing the train.
			out.put(
				"box",
				[here + 4, TOP + 1.2, -6.6, 0],
				[3.4, 1.1, 0.12, Kind.sign],
				[0.86, 0.86, 0.84],
			);
			out.put(
				"box",
				[here + 2.6, TOP, -6.6, 0],
				[0.1, 1.2, 0.1, Kind.plain],
				[0.5, 0.52, 0.55],
			);
			out.put(
				"box",
				[here + 5.4, TOP, -6.6, 0],
				[0.1, 1.2, 0.1, Kind.plain],
				[0.5, 0.52, 0.55],
			);
		} else if (slot === 3) {
			// A bench of four seats, and a vending machine against the windscreen.
			out.put(
				"box",
				[here + 3, TOP + 0.42, -7.6, 0],
				[2.2, 0.08, 0.5, Kind.plain],
				[0.42, 0.52, 0.6],
			);
			out.put(
				"box",
				[here + 3, TOP + 0.5, -7.86, 0],
				[2.2, 0.45, 0.06, Kind.plain],
				[0.42, 0.52, 0.6],
			);
			out.put(
				"box",
				[here + 3, TOP, -7.6, 0],
				[2, 0.42, 0.1, Kind.plain],
				[0.35, 0.36, 0.38],
			);
			out.put(
				"box",
				[here + 7, TOP, -8.7, 0],
				[1.1, 1.85, 0.75, Kind.plain],
				pick(
					[
						[0.74, 0.74, 0.72],
						[0.55, 0.36, 0.34],
						[0.36, 0.46, 0.58],
					],
					random,
				),
			);
			out.put(
				"box",
				[here + 7, TOP + 0.95, -8.31, 0],
				[0.8, 0.7, 0.04, Kind.lamp],
				[0.8, 0.8, 0.76],
			);
		} else if (slot === 5) {
			// The departures board and a clock, hanging from the canopy.
			out.put(
				"box",
				[here + 4, DECK + 3.15, -5, 0],
				[2.6, 0.7, 0.14, Kind.sign],
				[0.16, 0.16, 0.18],
			);
			out.put(
				"box",
				[here + 4, DECK + 3.85, -5, 0],
				[0.05, 0.6, 0.05, Kind.plain],
				[0.4, 0.4, 0.42],
			);
			// The clock: a white face in a dark frame, with its hands.
			out.put(
				"box",
				[here + 7, DECK + 3.05, -5, 0],
				[0.62, 0.62, 0.1, Kind.plain],
				[0.24, 0.24, 0.26],
			);
			out.put(
				"box",
				[here + 7, DECK + 3.1, -4.98, 0],
				[0.52, 0.52, 0.1, Kind.plain],
				[0.9, 0.9, 0.88],
			);
			out.put(
				"box",
				[here + 7, DECK + 3.36, -4.96, 0.6],
				[0.04, 0.2, 0.1, Kind.plain],
				[0.15, 0.15, 0.16],
			);
		} else if (slot === 2 || slot === 4) {
			// Posters along the low wall of the windscreen.
			out.put(
				"box",
				[here + 4, TOP + 0.15, BACK + 0.28, 0],
				[1.6, 0.7, 0.04, Kind.sign],
				pick(posters, random),
			);
		} else if (slot === 0) {
			// A sign hanging over the platform: the way out, the platform's number.
			out.put(
				"box",
				[here + 6, DECK + 3.3, -5.2, 0],
				[1.9, 0.42, 0.1, Kind.sign],
				[0.32, 0.36, 0.44],
			);
		}
	}
	if (stairAt >= a && stairAt < b) stair(out, stairAt - from);
	// People waiting by the doors, more at a busy station, a few at night.
	const people = Math.round(length * (0.04 + 0.12 * busy));
	for (let i = 0; i < people; i++) {
		const x = a + random() * length;
		if (Math.abs(x - stairAt) < 8) continue;
		const door = Math.round((x - event.start - 4) / 5) * 5 + event.start + 4;
		person(
			out,
			door - from + (random() - 0.5) * 1.6,
			EDGE - 1.7 - random() * 4.2,
			random,
		);
	}
}
