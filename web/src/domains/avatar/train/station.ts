import { createRandom } from "../backdrop-gl";
import { DECK, Kind, Wall, pick, type Writer } from "./parts";
import { mix, type LineEvent } from "./route";

/** The platform's top, its edge by the train, and its back. */
const TOP = DECK + 1.05;
const EDGE = -2.6;
const BACK = -9.4;

/** Posters along the low wall at the back. */
const posters = [
	[0.78, 0.72, 0.6],
	[0.55, 0.64, 0.72],
	[0.72, 0.56, 0.52],
	[0.62, 0.7, 0.58],
];

/** A stair down from the platform, under its own roof, with railings and an escalator beside it. */
function stair(out: Writer, x: number) {
	const long = 14;
	const z = -6.4;
	// The opening: the platform is solid, so the well is painted on it, dark going down, with the
	// pale edges of the steps across it and the escalator's black handrails beside them.
	out.put(
		"box",
		[x, TOP, z, 0],
		[long, 0.012, 3.6, Kind.plain],
		[0.16, 0.16, 0.17],
	);
	for (let step = 0; step < 12; step++)
		out.put(
			"box",
			[x - long / 2 + 0.8 + step * 1.05, TOP, z + 0.75, 0],
			[0.12, 0.016, 1.8, Kind.plain],
			[0.62 - step * 0.035, 0.62 - step * 0.035, 0.6 - step * 0.035],
		);
	for (const side of [-1.55, -0.45])
		out.put(
			"box",
			[x, TOP, z + side, 0],
			[long, 0.02, 0.12, Kind.plain],
			[0.08, 0.08, 0.09],
		);
	// Its low walls and railings.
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
		0,
		[1.55, 1.9, 0, Wall.clear],
	);
}

/**
 * A station on the viaduct, seen from a train at its platform: the platform with its white edge
 * line, the yellow studded strip and the marks where each car's doors stop; the canopy on its
 * pillars, with lights, the station's name board and hanging signs; benches, a vending machine,
 * the departures board and a clock; the stair and escalator down (their well painted on the platform); a windscreen of glass along the
 * back, and fences at the ends.
 */
export function station(
	out: Writer,
	event: LineEvent,
	from: number,
	to: number,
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
		let x = Math.ceil((a - event.start - 4) / 20) * 20 + event.start + 4;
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
		[0.54, 0.54, 0.56],
		0,
		[3, 3, 0, Wall.station],
	);
	out.put(
		"box",
		[mid, DECK + 4.3, EDGE - 0.6, 0],
		[length, 0.55, 0.12, Kind.plain],
		[0.64, 0.65, 0.66],
		0,
		[3, 3, 0, Wall.station],
	);
	out.put(
		"box",
		[mid, DECK + 4.3, BACK + 0.6, 0],
		[length, 0.35, 0.3, Kind.plain],
		[0.44, 0.45, 0.47],
		0,
		[3, 3, 0, Wall.station],
	);
	// The windscreen along the back, see-through glass above a low wall; beyond it, the town.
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
		0,
		[1.6, 2.2, 0, Wall.clear],
	);
	for (const end of [event.start, event.end])
		if (end >= from && end < to)
			out.put(
				"box",
				[end - from, TOP, (EDGE + BACK) / 2 - 0.4, 0],
				[0.08, 1.2, EDGE - BACK - 1.8, Kind.fence],
				[0.66, 0.67, 0.66],
			);

	// Transverse H-beams under the canopy every 5 metres for structural depth.
	for (let x = Math.ceil(a / 5) * 5; x < b; x += 5)
		out.put(
			"box",
			[x - from, DECK + 4.44, -5.6, 0],
			[0.24, 0.18, 8.1, Kind.plain],
			[0.44, 0.46, 0.49],
			0,
			[3, 3, 0, Wall.station],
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
			0,
			[3, 3, 0, Wall.station],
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
			// The station's name, large on a white board facing the train, with a line-colour band.
			out.put(
				"box",
				[here + 4, TOP + 1.2, -6.6, 0],
				[3.4, 1.1, 0.12, Kind.sign],
				[0.86, 0.86, 0.84],
			);
			out.put(
				"box",
				[here + 4, TOP + 1.38, -6.53, 0],
				[3.36, 0.16, 0.02, Kind.plain],
				[0.28, 0.52, 0.62],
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
			out.put(
				"box",
				[here + 7, TOP + 1.16, -8.28, 0],
				[0.74, 0.05, 0.02, Kind.plain],
				[0.36, 0.38, 0.42],
			);
			out.put(
				"box",
				[here + 7, TOP + 0.22, -8.31, 0],
				[0.72, 0.26, 0.04, Kind.plain],
				[0.18, 0.19, 0.21],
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
}
