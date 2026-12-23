import { Kind, type Writer } from "../../parts/buildings/writer";
import { DECK } from "./parts";
import type { LineEvent } from "./route";

/** What stands on and beside the line itself: tunnel walls and hills, river bridges, stations. */

export function tunnel(
	out: Writer,
	event: LineEvent,
	from: number,
	to: number,
) {
	const a = Math.max(event.start, from);
	const b = Math.min(event.end, to);
	const wall = -4.4;
	if (b > a) {
		// The wall outside the window: concrete in bays between ribs, and a lamp every 12 metres.
		out.put(
			"box",
			[(a + b) / 2 - from, 0, wall, 0],
			[b - a, 26, 0.4, Kind.plain],
			[0.24, 0.24, 0.24],
		);
		for (let rib = Math.ceil(a / 6) * 6; rib < b; rib += 6)
			out.put(
				"box",
				[rib - from, 0, wall + 0.25, 0],
				[0.35, 26, 0.1, Kind.plain],
				[0.3, 0.3, 0.3],
			);
		for (let lamp = Math.ceil(a / 12) * 12; lamp < b; lamp += 12)
			out.put(
				"box",
				[lamp - from + 3, DECK + 2.7, wall + 0.25, 0],
				[1.6, 0.22, 0.12, Kind.lamp],
				[0.9, 0.72, 0.48],
			);
	}
	for (const end of [event.start, event.end])
		if (end >= from && end < to)
			out.put(
				"box",
				[end - from, 0, wall - 6.2, 0],
				[1.4, DECK + 12, 12, Kind.plain],
				[0.55, 0.55, 0.53],
			);
	// The hill it runs through is the ground's own (see land.ts).
}

export function bridge(
	out: Writer,
	event: LineEvent,
	from: number,
	to: number,
) {
	const steel = [0.42, 0.47, 0.5];
	const a = Math.max(event.start, from);
	const b = Math.min(event.end, to);
	if (b > a)
		out.put(
			"box",
			[(a + b) / 2 - from, DECK - 0.6, -4, 0],
			[b - a, 0.6, 0.5, Kind.plain],
			steel,
		);
	const panel = 10;
	const height = 7;
	const slant = Math.atan2(panel, height);
	const brace = Math.hypot(panel, height);
	for (let x = event.start; x <= event.end; x += panel) {
		if (x < from || x >= to) continue;
		out.put(
			"box",
			[x - from, DECK, -4, 0],
			[0.3, height, 0.3, Kind.plain],
			steel,
		);
		if (x + panel <= event.end) {
			const flip = Math.round((x - event.start) / panel) % 2 === 0;
			out.put(
				"box",
				[x - from + (flip ? 0 : panel), DECK, -4, flip ? -slant : slant],
				[0.22, brace, 0.22, Kind.plain],
				steel,
			);
		}
	}
}
