import type { Plan } from "./plan";
import { Kind, shade, type Writer } from "./writer";

/** What stands on the roofs: fences, stair houses, outdoor units, pipes, tanks, red lights. */

const metal = [0.56, 0.57, 0.58];

/** A see-through fence round a flat roof, set in a little from the edge. */
export function fence(
	out: Writer,
	x: number,
	z: number,
	w: number,
	d: number,
	top: number,
	random: () => number,
	height = 1.2,
) {
	const look = shade([0.7, 0.71, 0.7], random);
	const inW = w - 0.6;
	const inD = d - 0.6;
	out.put(
		"box",
		[x, top, z + inD / 2, 0],
		[inW, height, 0.06, Kind.fence],
		look,
	);
	out.put(
		"box",
		[x, top, z - inD / 2, 0],
		[inW, height, 0.06, Kind.fence],
		look,
	);
	out.put(
		"box",
		[x - inW / 2, top, z, 0],
		[0.06, height, inD, Kind.fence],
		look,
	);
	out.put(
		"box",
		[x + inW / 2, top, z, 0],
		[0.06, height, inD, Kind.fence],
		look,
	);
}

/** Outdoor units of air conditioning, in a row or alone. */
export function units(
	out: Writer,
	x: number,
	z: number,
	w: number,
	d: number,
	top: number,
	count: number,
	random: () => number,
) {
	for (let i = 0; i < count; i++) {
		const big = random() < 0.4;
		out.put(
			"box",
			[x + (random() - 0.5) * w * 0.6, top, z + (random() - 0.5) * d * 0.6, 0],
			big
				? [1.8 + random(), 1.4, 1.2, Kind.plain]
				: [0.9, 0.7, 0.4, Kind.plain],
			shade(metal, random, 0.08),
		);
	}
}

/** What stands on a flat roof at `top`; near the line, the fence, the stair house and pipes too. */
export function roofTop(
	out: Writer,
	plan: Plan,
	w: number,
	d: number,
	top: number,
	look: readonly number[],
	random: () => number,
) {
	const { x, z } = plan;
	if (!plan.near) {
		if (random() < 0.5) units(out, x, z, w, d, top, 1, random);
		return;
	}
	const { hoarding } = plan.signs;
	if (w > 6 && d > 6) {
		// Behind a hoarding the fence stands back with all the rest.
		fence(
			out,
			x,
			hoarding ? z - 1.2 : z,
			w,
			hoarding ? d - 2.4 : d,
			top,
			random,
		);
		// The stair house, in the building's own colour, with a door.
		const sx = x + (random() - 0.5) * (w - 4) * 0.8;
		const sz = z + (random() - 0.5) * (d - 4) * 0.8;
		out.put("box", [sx, top, sz, 0], [2.6, 2.9, 3.2, Kind.plain], look);
		out.put(
			"box",
			[sx, top + 2.9, sz, 0],
			[3, 0.2, 3.6, Kind.plain],
			[0.5, 0.5, 0.5],
		);
	}
	units(out, x, z, w, d, top, Math.floor(random() * 5), random);
	for (let i = 0, n = Math.floor(random() * 3); i < n; i++) {
		const along = random() < 0.5;
		out.put(
			"box",
			[
				x + (random() - 0.5) * w * 0.5,
				top + 0.2,
				z + (random() - 0.5) * d * 0.5,
				0,
			],
			along
				? [w * 0.6, 0.18, 0.18, Kind.plain]
				: [0.18, 0.18, d * 0.6, Kind.plain],
			[0.5, 0.52, 0.5],
		);
	}
	if (random() < 0.3) {
		// A water tank on a stand.
		const tx = x + (random() - 0.5) * w * 0.4;
		const tz = z + (random() - 0.5) * d * 0.4;
		out.put(
			"box",
			[tx, top, tz, 0],
			[2, 1.2, 2, Kind.plain],
			[0.46, 0.47, 0.48],
		);
		out.put(
			"cylinder",
			[tx, top + 1.2, tz, 0],
			[2.4, 2.2, 2.4, Kind.plain],
			shade([0.68, 0.66, 0.62], random),
		);
	}
	if (random() < 0.25)
		out.put(
			"box",
			[x + (random() - 0.5) * w * 0.5, top, z + (random() - 0.5) * d * 0.5, 0],
			[0.14, 3 + random() * 4, 0.14, Kind.plain],
			[0.46, 0.47, 0.5],
		);
}

/** A red light on top of a tall building, seen at night. */
export function beacon(out: Writer, x: number, z: number, top: number) {
	out.put(
		"box",
		[x, top, z, 0],
		[0.6, 0.6, 0.6, Kind.lamp],
		[0.82, 0.38, 0.34],
	);
}
