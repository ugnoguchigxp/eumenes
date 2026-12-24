import {
	box,
	cap,
	concrete,
	drum,
	hull,
	lamp,
	name,
	pipes as pipeLooks,
	roofs,
	sheets,
	shutters,
	SLAT,
	steels,
	strut,
	turbine,
	windowBand,
	type Raise,
} from "./plant-kit";
import {
	between,
	Kind,
	pick,
	Ridge,
	seedOf,
	shade,
	Wall,
	type Writer,
} from "./writer";

/**
 * The low plant by the line: sheds, workshops under saw-toothed roofs, offices, docks and yards. In
 * the first row no roof stands over the eye; an office may, by a little.
 */
const LOW = 9.9;

/** What sits on a shed's roof and by its wall: turning ventilators, a duct up the wall, a vent along the ridge. */
function onShed(
	out: Writer,
	x: number,
	z: number,
	w: number,
	front: number,
	eaves: number,
	ridge: number,
	random: () => number,
) {
	const spare = LOW - ridge;
	if (spare > 1.2 && random() < 0.6)
		for (let at = -w / 2 + 3; at < w / 2 - 2; at += between([4, 7], random))
			turbine(out, [x + at, ridge - 0.2, z]);
	else if (spare > 0.9) {
		// A long vent along the ridge, under a lid of its own.
		box(out, [x, ridge - 0.35, z], [w * 0.7, 0.75, 1.5], [0.4, 0.41, 0.42]);
		box(
			out,
			[x, ridge + 0.4, z],
			[w * 0.7 + 0.5, 0.12, 2.1],
			[0.55, 0.56, 0.56],
		);
	}
	if (random() < 0.55) {
		const at = x + (random() - 0.5) * w * 0.7;
		const look = shade(pick(pipeLooks, random), random);
		const top = Math.min(LOW - 0.35, eaves + between([1.2, 2.6], random));
		drum(out, [at, 0, front + 0.6], [0.7, top, 0.7], look);
		drum(out, [at, top, front + 0.6], [1.05, 0.3, 1.05], [0.5, 0.5, 0.5]);
	}
	const fans = Math.floor(random() * 4);
	for (let i = 0; i < fans; i++) {
		const at = x + ((i + 0.5) / fans - 0.5) * w * 0.8;
		box(
			out,
			[at, eaves - 2, front + 0.06],
			[1.1, 1.1, 0.16],
			[0.36, 0.37, 0.38],
		);
		box(
			out,
			[at, eaves - 1.9, front + 0.12],
			[0.9, 0.9, 0.2],
			[0.18, 0.19, 0.2],
		);
	}
}

export const shed: Raise = ({ out }, { x, z, w, d }, random) => {
	const look = shade(pick(sheets, random), random);
	const roof = shade(pick(roofs, random), random);
	const front = z + d / 2;
	const across = random() < 0.4;
	const bays = across
		? Math.max(1, Math.round(w / between([10, 15], random)))
		: 1;
	const eaves = between(across ? [5.6, 6.6] : [6, 7.2], random);
	hull(out, [x, 0, z], [w, eaves, d], look, random);
	let ridge = eaves;
	if (across)
		// Gables side by side towards the line, one to a bay.
		for (let i = 0; i < bays; i++) {
			const wide = w / bays;
			const rise = Math.min(wide * 0.2, 2.7);
			ridge = eaves + rise;
			const at = x + ((i + 0.5) / bays - 0.5) * w;
			cap(
				out,
				[at, eaves, z],
				[wide, rise, d + 0.8],
				roof,
				look,
				random,
				Ridge.across,
			);
			// The gable itself is in the wall's sheet, and has a window or a vent in it.
			box(
				out,
				[at, eaves + 0.2, front + 0.42],
				[1.5, rise * 0.38, 0.1],
				[0.3, 0.32, 0.34],
			);
		}
	else {
		ridge = eaves + between([1.3, 2.1], random);
		cap(
			out,
			[x, eaves, z],
			[w + 0.6, ridge - eaves, d + 1],
			roof,
			look,
			random,
		);
		box(
			out,
			[x, eaves - 0.12, front + 0.56],
			[w + 0.6, 0.18, 0.16],
			[0.42, 0.43, 0.44],
		);
	}
	if (random() < 0.75)
		windowBand(out, [x, eaves - 0.5, front], w * 0.86, random);
	else
		name(
			out,
			[x, eaves - 1.5, front],
			[Math.min(7, w * 0.4), 0.9],
			random,
			false,
		);
	onShed(out, x, z, w, front, eaves, ridge, random);
	lamp(out, [x + w * 0.3, eaves - 0.3, front + 0.4], random, 0.16);
};

/** Workshops under a saw's teeth, their upright sides glazed. */
export const sawtooth: Raise = ({ out }, unit, random) => {
	const { x, z, w, d } = unit;
	const look = shade(pick(sheets, random), random);
	const roof = shade(pick(roofs, random), random);
	const near = z > -40;
	const eaves = near ? between([5.4, 6.4], random) : between([7, 9], random);
	const teeth = Math.max(3, Math.round(w / between([5.5, 7.5], random)));
	const wide = w / teeth;
	const rise = Math.min(wide * 0.42, 3);
	const side = random() < 0.5 ? Ridge.right : Ridge.left;
	hull(out, [x, 0, z], [w, eaves, d], look, random);
	const seed = seedOf(random);
	for (let i = 0; i < teeth; i++)
		cap(
			out,
			[x + ((i + 0.5) / teeth - 0.5) * w, eaves, z],
			[wide, rise, d],
			roof,
			look,
			random,
			side,
			seed,
		);
	const front = z + d / 2;
	windowBand(out, [x, eaves - 0.6, front], w * 0.9, random, 0.45);
	if (random() < 0.6) {
		const at = x + (random() - 0.5) * w * 0.8;
		const top = near ? LOW - 0.4 : eaves + rise + 3;
		drum(out, [at, 0, front + 0.6], [0.6, top, 0.6], [0.56, 0.56, 0.54]);
		drum(out, [at, top, front + 0.6], [0.9, 0.3, 0.9], [0.44, 0.44, 0.44]);
	}
};

/** The works' office, three floors of ribbon windows. */
export const office: Raise = ({ out }, { x, z, w, d }, random) => {
	const look = shade(
		pick([concrete, [0.68, 0.67, 0.63], [0.6, 0.62, 0.62]], random),
		random,
	);
	const wide = Math.min(w - 2, 20);
	const deep = Math.min(d - 2, 11);
	const storey = 3.25;
	const top = storey * 3 + 0.5;
	const front = z + d / 2 - 1;
	const middle = front - deep / 2;
	out.put(
		"box",
		[x, 0, middle, 0],
		[wide, top, deep, random() < 0.6 ? Kind.ribbon : Kind.building],
		look,
		seedOf(random),
		[
			storey,
			2.4,
			0.5,
			Wall.fromGround | Wall.free | (random() < 0.5 ? Wall.weathered : 0),
		],
	);
	// The stair stands at one end, blind.
	const side = random() < 0.5 ? -1 : 1;
	out.put(
		"box",
		[x + side * (wide / 2 - 1.5), 0, middle, 0],
		[3, 11.4, deep + 0.6, Kind.building],
		shade(look, random, 0.12),
		seedOf(random),
		[storey, 3, 0, Wall.blind | Wall.free],
	);
	name(
		out,
		[x + side * (wide / 2 - 1.5), 7.6, front + 0.3],
		[2.4, 0.5],
		random,
		false,
	);
	for (let i = 0; i < 3; i++)
		box(
			out,
			[x - side * (i * 2.1 + 1), top, middle],
			[1.4, 1.1, 1.2],
			[0.6, 0.61, 0.61],
		);
};

/** An empty plot: gravel, a few drums, and the weeds of a year or two. */
export const vacant: Raise = ({ out }, { x, z, w, d }, random) => {
	for (let i = 0; i < 9; i++)
		drum(
			out,
			[x + (random() - 0.5) * w * 0.7, 0, z + (random() - 0.5) * d * 0.5],
			[0.6, 0.9, 0.6],
			shade(pick(pipeLooks, random), random),
		);
	for (let i = 0; i < 3; i++)
		box(
			out,
			[x + (random() - 0.5) * w * 0.6, 0, z - d * 0.3],
			[2.4, 1 + random(), 1.6],
			shade([0.5, 0.45, 0.38], random),
		);
};

/** A store with its shutters open to the yard under one long canopy. */
export const dock: Raise = ({ out }, { x, z, w, d }, random) => {
	const look = shade(pick(sheets, random), random);
	const high = between([8, 10.4], random);
	const front = z + d / 2 - 4;
	const deep = d - 4;
	hull(out, [x, 0, front - deep / 2], [w, high, deep], look, random);
	box(
		out,
		[x, high, front - deep / 2],
		[w + 0.5, 0.35, deep + 0.5],
		shade(pick(roofs, random), random),
	);
	box(out, [x, 0, front + 1.4], [w, 1.1, 2.8], concrete);
	shutters(out, [x, 1.1, front], w * 0.92, 3.8, random);
	box(out, [x, 5.9, front + 1.9], [w * 0.96, 0.25, 3.8], [0.56, 0.57, 0.57]);
	for (const side of [-1, 1])
		strut(
			out,
			[x + side * w * 0.46, 6.1],
			[x + side * w * 0.46, 7.6],
			front + 0.4,
			[0.12, 0.12],
			steels[1],
		);
	name(
		out,
		[x - w * 0.22, high - 1.7, front],
		[Math.min(9, w * 0.36), 1.15],
		random,
		look[1]! < 0.5,
	);
	for (let i = 0; i < 3; i++)
		turbine(out, [
			x + (i / 3 - 0.33) * w * 0.8,
			high + 0.3,
			front - deep * 0.4,
		]);
};

/** A yard of what waits to be used: crates, drums, pipes in piles, containers. */
export const stock: Raise = ({ out }, { x, z, w, d }, random) => {
	for (let at = -w / 2 + 2; at < w / 2 - 4;) {
		const roll = random();
		const px = x + at;
		if (roll < 0.35) {
			const layers = 1 + Math.floor(random() * 3);
			for (let i = 0; i < layers; i++)
				out.put(
					"box",
					[px + 3, i * 2.6, z + (random() - 0.5) * 2, 0],
					[6.1, 2.55, 2.45, Kind.plain],
					shade(pick([...sheets, [0.5, 0.33, 0.28]], random), random, 0.1),
					0,
					[3, SLAT, 0, Wall.sheet],
				);
			at += 7.4;
		} else if (roll < 0.6) {
			for (let i = 0; i < 9; i++)
				box(
					out,
					[
						px + (i % 3) * 1.5,
						Math.floor(i / 6) * 1.3,
						z + Math.floor((i % 6) / 3) * 1.6,
					],
					[1.35, 1.25, 1.4],
					shade([0.56, 0.48, 0.38], random, 0.12),
				);
			at += 6;
		} else if (roll < 0.8) {
			const look = shade(pick(pipeLooks, random), random);
			for (let i = 0; i < 12; i++)
				drum(
					out,
					[px + (i % 6) * 0.75, 0, z + Math.floor(i / 6) * 0.8],
					[0.62, 0.92, 0.62],
					look,
				);
			at += 6;
		} else {
			// Pipes piled to a ridge.
			for (let row = 0; row < 3; row++)
				for (let i = 0; i < 4 - row; i++)
					box(
						out,
						[px + 4, 0.2 + row * 0.7, z + (i + row / 2) * 0.8 - 1.4],
						[8, 0.62, 0.62],
						shade([0.48, 0.42, 0.38], random),
					);
			at += 10;
		}
	}
	const post = x + w / 2 - 1;
	drum(out, [post, 0, z - d * 0.3], [0.25, 9.5, 0.25], steels[1]);
	lamp(out, [post, 9.4, z - d * 0.3 + 0.4], random);
};

/** Transformers behind a fence, under the portals that the lines come in by. */
export const substation: Raise = ({ out }, { x, z, w, d }, random) => {
	const grey = shade([0.58, 0.61, 0.6], random);
	for (let i = -1; i <= 1; i++) {
		const at = x + i * w * 0.28;
		box(out, [at, 0.4, z], [3, 3.2, 2.2], grey);
		box(out, [at, 0.8, z + 1.5], [2.4, 2.4, 0.5], [0.5, 0.53, 0.53]);
		for (const k of [-0.9, 0, 0.9])
			drum(out, [at + k, 3.6, z], [0.28, 1.5, 0.28], [0.46, 0.36, 0.31]);
	}
	for (const back of [-0.3, 0.28]) {
		for (const side of [-1, 1])
			box(
				out,
				[x + side * w * 0.44, 0, z + back * d],
				[0.35, 9.6, 0.35],
				steels[1],
			);
		box(out, [x, 9.2, z + back * d], [w * 0.92, 0.4, 0.4], steels[1]);
		for (let i = -2; i <= 2; i++)
			drum(
				out,
				[x + i * w * 0.16, 7.9, z + back * d],
				[0.24, 1.3, 0.24],
				[0.5, 0.4, 0.35],
			);
	}
	for (const face of [-0.48, 0.48])
		out.put(
			"box",
			[x, 0, z + face * d, 0],
			[w, 2, 0.06, Kind.fence],
			[0.6, 0.61, 0.6],
		);
};

/** A great shed further back: two colours of sheet, shutters, and vents along its flat roof. */
export const warehouse: Raise = ({ out }, { x, z, w, d }, random) => {
	const look = shade(pick(sheets, random), random);
	const high = between([11, 15], random);
	const front = z + d / 2;
	hull(out, [x, 0, z], [w, high, d], look, random);
	const lower = shade(pick(sheets, random), random);
	hull(out, [x, 0, front + 0.1], [w + 0.1, high * 0.42, 0.2], lower, random);
	box(
		out,
		[x, high, z],
		[w + 0.8, 0.5, d + 0.8],
		shade(pick(roofs, random), random),
	);
	windowBand(out, [x, high - 1.4, front], w * 0.8, random, 0.3);
	shutters(out, [x, 0, front + 0.2], w * 0.7, 4.6, random);
	name(
		out,
		[x + w * 0.26, high * 0.52, front],
		[w * 0.2, w * 0.026],
		random,
		look[1]! < 0.5,
	);
	for (let at = -w / 2 + 5; at < w / 2 - 4; at += 8)
		turbine(out, [x + at, high + 0.5, z + d * 0.2]);
	const units = 2 + Math.floor(random() * 3);
	for (let i = 0; i < units; i++)
		box(
			out,
			[x + (random() - 0.5) * w * 0.7, high + 0.5, z + d * 0.1],
			[4, 2.2, 3],
			shade(steels[1], random),
		);
};

/** Where steel is rolled: the longest roof of all, with a second one along its ridge to let the heat out. */
export const mill: Raise = ({ out }, { x, z, w, d }, random) => {
	const look = shade(pick(sheets, random), random);
	const roof = shade(pick(roofs, random), random);
	const high = between([13, 17], random);
	const front = z + d / 2;
	const rise = Math.min(d * 0.14, 5);
	hull(out, [x, 0, z], [w, high, d], look, random);
	cap(out, [x, high, z], [w + 1, rise, d + 1.4], roof, look, random);
	const vent = rise * 0.62;
	hull(
		out,
		[x, high + vent, z],
		[w * 0.88, 4.4, 7],
		shade(look, random, 0.1),
		random,
	);
	cap(
		out,
		[x, high + vent + 4.4, z],
		[w * 0.88 + 0.8, 1.6, 8.4],
		roof,
		look,
		random,
	);
	windowBand(out, [x, high + vent + 3.8, z + 3.5], w * 0.86, random, 0.5);
	windowBand(out, [x, high - 1.2, front], w * 0.94, random, 0.4);
	windowBand(out, [x, high - 6.2, front], w * 0.94, random, 0.3);
	for (let at = -w / 2 + 10; at < w / 2 - 6; at += between([18, 30], random)) {
		const tall = high + between([14, 30], random);
		drum(
			out,
			[x + at, 0, front + 1.6],
			[1.7, tall, 1.7],
			shade([0.5, 0.46, 0.43], random),
		);
		drum(out, [x + at, tall, front + 1.6], [2.1, 0.5, 2.1], [0.4, 0.39, 0.38]);
		lamp(out, [x + at + 2, high - 3, front + 0.6], random);
	}
};
