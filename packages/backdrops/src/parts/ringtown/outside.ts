/**
 * The ring as it looks from without, all the way round: what one sees through the glass of its
 * ceilings, rising before one. (Its axis and the port are right overhead, higher than one ever looks:
 * only the screens show them, ./buoy.ts.) Every area has decks in steps to
 * either side of its glass, with all that stands on them; a lift's shaft goes up from every
 * thirteenth. Rows of numbers, `ROW` each, laid out by how far round the ring (s), how high (h) and
 * how far to the side (u) their middle's foot is; what they look like is ./outside-glsl.ts.
 */
import type { Side, Tint } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import {
	AREA,
	RADIUS,
	RING,
	accents,
	ceilings,
	roomsTo,
	skylights,
	type Area,
	type RingRoad,
} from "./kinds";

/** What a row's surface is. */
export const Skin = {
	/** Sheets of metal. */
	hull: 0,
	/** The same, with rows of windows on what stands upright. */
	windows: 1,
	lamp: 2,
	/** A glazed roof with the light of its area in it; left out near the eye, where one looks through the true one. */
	glazing: 3,
	/** What gives off the ring's heat. */
	fins: 4,
	/** What makes power of the sun. */
	cells: 5,
	/** Bars crossed between two chords: one sees through. */
	truss: 6,
	/** A lamp that blinks. */
	beacon: 7,
} as const;
/** s, h, u, lies; size along s, up and to the side, skin; r, g, b, seed. */
export const ROW = 12;
/** How a cylinder lies: on its foot, along the ring, or across it. The latter two are put by their middle. */
export const Lies = { up: 0, along: 1, across: 2 } as const;

/** How far the ring reaches to its left, and to its right: there it is slim next to a view, or it would stand before the planet. */
const LEFT = 118;
const RIGHT = 84;
const SLIM = 32;
/** Metres from the floor to the top of the hoops between its areas. */
const HOOP = 33;
/**
 * The bands of its decks from the glass outwards: how far each reaches, how high it lies, and what it
 * bears. They are the same all the way round, or overhead one would see a city's towers upside down.
 */
const BANDS: readonly {
	to: number;
	high: number;
	bears: "plant" | "glass" | "fins";
}[] = [
	{ to: 33, high: 15, bears: "plant" },
	{ to: 56, high: 25, bears: "glass" },
	{ to: 82, high: 28, bears: "fins" },
	{ to: 104, high: 25, bears: "glass" },
	{ to: 118, high: 20, bears: "fins" },
];

const metal = {
	bone: [0.74, 0.74, 0.72],
	zinc: [0.57, 0.59, 0.61],
	slate: [0.36, 0.38, 0.41],
	foil: [0.6, 0.52, 0.38],
	cells: [0.12, 0.15, 0.23],
} as const satisfies Record<string, Tint>;

type Size = readonly [along: number, high: number, across: number];

/** Two lists of rows, and what writes them. */
function lists() {
	const boxes: number[] = [];
	const rounds: number[] = [];
	let count = 0;
	const row = (
		list: number[],
		s: number,
		h: number,
		u: number,
		size: Size,
		skin: number,
		tint: Tint,
		lies: number = Lies.up,
	) => {
		const on = ((s % RING) + RING) % RING;
		list.push(on, h, u, lies, ...size, skin, ...tint, count++ % 997);
	};
	return {
		boxes,
		rounds,
		box: row.bind(undefined, boxes),
		round: row.bind(undefined, rounds),
	};
}

export function outsideOf(road: RingRoad) {
	const { boxes, rounds, box, round } = lists();

	/** What stands on a deck: on `long` by `wide` metres about `s`, `u`, at the height `h`. */
	function furnish(
		random: () => number,
		s: number,
		h: number,
		u: number,
		long: number,
		wide: number,
	) {
		const roll = random();
		if (roll < 0.26) {
			const high = 4 + 4 * random();
			for (let x = -long / 2 + 2; x < long / 2 - 1; x += 2.8)
				box(s + x, h, u, [0.4, high, wide * 0.72], Skin.fins, metal.bone);
			box(s, h, u, [long - 2, 0.9, 2.2], Skin.hull, metal.slate);
		} else if (roll < 0.5) {
			for (const x of [-0.25, 0.25])
				for (const z of [-0.24, 0.24]) {
					const [a, b] = [s + x * long, u + z * wide];
					box(a, h, b, [0.7, 2, 0.7], Skin.hull, metal.slate);
					box(
						a,
						h + 2,
						b,
						[long * 0.42, 0.3, wide * 0.4],
						Skin.cells,
						metal.cells,
					);
				}
		} else if (roll < 0.7) {
			const thick = Math.min(5.4, wide / 3.2);
			for (const z of [-0.3, 0, 0.3]) {
				const at = u + z * wide;
				round(
					s,
					h + thick * 0.62,
					at,
					[long * 0.72, thick, thick],
					Skin.hull,
					random() < 0.3 ? metal.foil : metal.bone,
					Lies.along,
				);
				for (const x of [-0.26, 0.26])
					box(
						s + x * long,
						h,
						at,
						[1, thick * 0.5, thick * 0.9],
						Skin.hull,
						metal.slate,
					);
			}
		} else if (roll < 0.84) {
			for (const x of [-0.26, 0.2]) {
				const thick = Math.min(8.5, wide * 0.55);
				const high = 4 + 5 * random();
				round(s + x * long, h, u, [thick, high, thick], Skin.hull, metal.zinc);
				round(
					s + x * long,
					h + high,
					u,
					[thick * 0.7, 1.1, thick * 0.7],
					Skin.hull,
					metal.slate,
				);
			}
		} else {
			box(s, h, u, [long * 0.55, 3.4, wide * 0.55], Skin.windows, metal.bone);
			box(s, h + 3.4, u, [long * 0.3, 1.6, wide * 0.3], Skin.hull, metal.slate);
		}
		// Hatches, housings and what else lies about, more to the edges.
		for (let k = 0; k < 2; k++) {
			const x = (random() - 0.5) * (long - 3);
			const z = (random() < 0.5 ? -1 : 1) * wide * (0.36 + 0.08 * random());
			box(
				s + x,
				h,
				u + z,
				[1 + 3 * random(), 0.6 + 1.9 * random(), 1 + 1.4 * random()],
				Skin.hull,
				random() < 0.4 ? metal.slate : metal.zinc,
			);
		}
	}

	/** The decks of `area` to one side: long bands, each as high as itself all the way round. */
	function decks(area: Area, side: Side, random: () => number) {
		const before = road.at(area.from + RING - 1).district;
		const beside = [before, road.at(area.to).district].includes("view");
		const over = Math.max(ceilings[before], ceilings[area.district]) + 1.4;
		const line = accents[area.district];
		const [first, last] = [
			roomsTo(area, side) + 0.6,
			side < 0 ? LEFT : beside ? SLIM : RIGHT,
		];
		for (const [n, { to, high, bears }] of BANDS.entries()) {
			const from = Math.max(n ? BANDS[n - 1]!.to : 0, first);
			const wide = Math.min(to, last) - from;
			if (wide < 3) continue;
			const top = n ? high : Math.max(high, ceilings[area.district] + 2.2);
			const u = side * (from + wide / 2);
			for (let k = 0; k < 4; k++) {
				const s = area.from + 12 + k * 24;
				box(s, -8, u, [23.8, top + 8, wide - 0.4], Skin.hull, metal.bone);
				// Its edge towards the glass: a parapet that never breaks off.
				const edge = side * (from + 0.5);
				box(s, top, edge, [24, 1.1, 0.6], Skin.hull, metal.slate);
				if (bears === "glass")
					// A gallery under glass, as warm as what lies below it.
					box(s, top, u, [22.6, 2.2, wide * 0.46], Skin.glazing, line);
				else if (bears === "fins")
					box(
						s,
						top,
						u,
						[22.4, 1.6, wide * 0.7],
						(area.from / AREA) % 3 ? Skin.fins : Skin.cells,
						(area.from / AREA) % 3 ? metal.bone : metal.cells,
					);
				else if (wide > 12 && random() < 0.42)
					furnish(random, s, top, side * (from + wide / 2 + 1), 22, wide - 6);
			}
		}
		// The ring's edge: a girder that runs all the way round, and a lamp along it. Slim beside a view.
		const edge = side * (last + 1.6);
		for (let k = 0; k < 4; k++) {
			const s = area.from + 12 + k * 24;
			box(s, 4, edge, [24, 26, 4.4], Skin.hull, metal.bone);
			box(s, 30, edge, [24, 1, 5.6], Skin.hull, metal.slate);
			box(s, 31, edge, [23.4, 0.4, 0.9], Skin.lamp, scale(line, 0.7));
		}
		// Where two areas meet a hoop goes round all of it, every 96 m the same.
		const near = first - 0.6;
		const [low, wide] = [over + 0.4, last + 3.6 - near];
		box(
			area.from,
			low,
			side * (near + wide / 2),
			[4.6, Math.max(HOOP - low, 1.5), wide],
			Skin.hull,
			metal.bone,
		);
		box(
			area.from,
			Math.max(HOOP, low + 1.5),
			side * (near + wide / 2),
			[1, 0.4, wide - 1],
			Skin.lamp,
			[0.78, 0.76, 0.7],
		);
	}

	for (const area of road.stretches(0, RING)) {
		const { district, open, from } = area;
		const random = randomOf(road.seed, from, 151);
		const [high, line] = [ceilings[district], accents[district]];
		const { half, aside } = skylights[district];
		const middle = open * aside;
		for (const side of [-1, 1] as const) {
			// (On the open side of a view there is nothing but its windows.)
			const windows = district === "view" && side === open;
			if (!windows) decks(area, side, random);
			const [near, far] = [
				middle + side * (half + 0.9),
				side * (windows ? 6.8 : roomsTo(area, side) + 0.8),
			];
			for (let k = 0; k < 4; k++) {
				const s = from + 12 + k * 24;
				if ((far - near) * side > 0.5)
					box(
						s,
						high + 1.2,
						(near + far) / 2,
						[23.9, 0.5, Math.abs(far - near)],
						Skin.hull,
						metal.zinc,
					);
				box(s, high + 0.8, near, [23.9, 1.5, 0.9], Skin.hull, metal.slate);
				box(
					s,
					high + 2.3,
					near,
					[23.4, 0.16, 0.3],
					Skin.lamp,
					scale(line, 0.8),
				);
			}
		}
		// Its glass, as it looks from afar.
		for (let k = 0; k < 8; k++) {
			const s = from + 6 + k * 12;
			if (district === "lift" && (k === 3 || k === 4)) continue;
			box(s, high + 1.4, middle, [11.6, 0.6, half * 2], Skin.glazing, line);
			box(s, high + 2, middle, [11.2, 1.2, half * 0.9], Skin.glazing, line);
		}
		// A frame that stands over the way now and then.
		if (district !== "view" && district !== "water" && random() < 0.6) {
			const [s, top] = [from + 48 + 24 * (random() < 0.5 ? 0 : 1), 39];
			box(s, top, -2, [3, 3, 58], Skin.truss, metal.bone);
			for (const u of [-31, 27]) {
				box(s, 0, u, [3, top + 3, 3], Skin.truss, metal.bone);
				box(s, top + 3, u, [0.7, 0.7, 0.7], Skin.beacon, [0.9, 0.36, 0.28]);
			}
		}
		if (district === "lift") spoke(from + AREA / 2, high);
	}

	/** A lift's shaft, up to the axis. */
	function spoke(s: number, foot: number) {
		round(s, foot + 1.2, 0, [17.4, 9, 17.4], Skin.hull, metal.zinc);
		for (const x of [-1, 1])
			for (const z of [-1, 1])
				box(
					s + x * 7,
					foot + 1.2,
					z * 7,
					[2.2, 17, 2.2],
					Skin.hull,
					metal.slate,
				);
		const [from, to] = [foot + 10, RADIUS - 58];
		const pieces = 20;
		const long = (to - from) / pieces;
		for (let k = 0; k < pieces; k++) {
			const h = from + k * long;
			round(s, h, 0, [14.6, long, 14.6], Skin.windows, metal.bone);
			round(s, h, 0, [17, 2.2, 17], Skin.hull, metal.slate);
			round(s, h + 2.2, 0, [15.4, 0.7, 15.4], Skin.lamp, [0.9, 0.76, 0.54]);
			for (const z of [-1, 1])
				box(s, h, z * 9.2, [2, long, 2], Skin.truss, metal.zinc);
		}
	}
	return { boxes, rounds };
}

/**
 * Round the axis: the station the lifts and the trains meet in, the trains' tube, a port at either
 * end with its berths and ships, and the wings that face the sun or shed the heat.
 */
export function hubOf() {
	const { boxes, rounds, box, round } = lists();
	// (Of a cylinder across the ring the size is thickness, thickness, length.)
	const across = (u: number, size: Size, skin: number, tint: Tint) =>
		round(0, RADIUS, u, size, skin, tint, Lies.across);
	across(0, [124, 124, 46], Skin.windows, metal.bone);
	for (const side of [-1, 1]) {
		across(side * 24, [132, 132, 5], Skin.hull, metal.slate);
		across(side * 31, [92, 92, 12], Skin.windows, metal.bone);
		for (let k = 0; k < 5; k++) {
			const u = side * (76 + k * 82);
			across(u, [30, 30, 78], Skin.windows, metal.bone);
			across(u + side * 40, [37, 37, 4], Skin.hull, metal.slate);
		}
		across(side * 480, [88, 88, 70], Skin.windows, metal.bone);
		across(side * 444, [98, 98, 5], Skin.hull, metal.slate);
		// The mouth of the port, in a ring of lamps.
		across(side * 516, [100, 100, 6], Skin.lamp, [0.8, 0.66, 0.46]);
		across(side * 520, [90, 90, 6], Skin.hull, metal.slate);
		across(side * 521, [44, 44, 6], Skin.hull, [0.05, 0.055, 0.07]);
		for (let k = 0; k < 12; k++) {
			const s = (k * RING) / 12;
			box(s, RADIUS - 56, side * 480, [13, 13, 30], Skin.hull, metal.slate);
			if (k % 5 > 1) continue;
			round(
				s,
				RADIUS - 66,
				side * 484,
				[11, 11, 44],
				Skin.windows,
				metal.zinc,
				Lies.across,
			);
		}
		for (let k = 0; k < 4; k++)
			for (const [u, skin, tint] of [
				[side * 170, Skin.cells, metal.cells],
				[side * 330, Skin.fins, metal.bone],
			] as const)
				box(
					((k + 0.5) * RING) / 4,
					RADIUS - 118,
					u,
					[1.4, 100, 74],
					skin,
					tint,
				);
	}
	return { boxes, rounds };
}
