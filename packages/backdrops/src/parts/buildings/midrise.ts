import {
	BANDS,
	civic,
	CORNER,
	EAVES,
	flagsOf,
	FULL,
	frontOf,
	roofOf,
	STAIRS,
	type Plan,
} from "./plan";
import { fence, roofTop, units } from "./roofs";
import { designsOf } from "./sign-sheet";
import { Lamp, plate, Sign } from "./signs";
import {
	Kind,
	pick,
	seedOf,
	shade,
	tree,
	Wall,
	type Grid,
	type Writer,
} from "./writer";

/**
 * More buildings of four to six floors than ./build.ts has, all of them turned to the line: with
 * stairs outside, a corridor before the doors, one window to a floor, upper floors that step back, a
 * small front of glass, a round corner, or decks for cars. And those that have a block to
 * themselves: schools, hospitals, town halls and estates.
 */

type Spot = readonly [x: number, y: number, z: number];
type Size = readonly [w: number, h: number, d: number];
/** A box of one plain colour; its turn is about z. */
const slab = (
	out: Writer,
	at: Spot,
	size: Size,
	look: readonly number[],
	turn = 0,
) => out.put("box", [...at, turn], [...size, Kind.plain], look);
/** A tower without windows, for stairs or a lift, clad like the building it belongs to. */
const shaft = (
	out: Writer,
	at: Spot,
	size: Size,
	look: readonly number[],
	seed: number,
) =>
	out.put("box", [...at, 0], [...size, Kind.building], look, seed, [
		3,
		size[0] / 2,
		0,
		Wall.blind,
	]);
const lamp = (out: Writer, at: Spot, size: Size) =>
	out.put("box", [...at, 0], [...size, Kind.lamp], [0.84, 0.81, 0.72]);

const ironwork = [
	[0.62, 0.63, 0.61],
	[0.36, 0.42, 0.4],
	[0.46, 0.34, 0.3],
	[0.34, 0.36, 0.4],
];

/** Small tenants up a stair of iron that doubles back on itself at one end of the front. */
function stairs(out: Writer, plan: Plan, random: () => number) {
	const look = plan.wall;
	const { x, w } = frontOf(plan);
	const { storey, hand } = plan;
	const h = roofOf(plan);
	const front = plan.z + plan.d / 2;
	out.put(
		"box",
		[x, 0, plan.z, 0],
		[w, h, plan.d, Kind.building],
		look,
		seedOf(random),
		[storey, plan.column, 0.6, flagsOf(plan, plan.shop ? Wall.shop : 0)],
	);
	const bay = plan.x + hand * (plan.w / 2 - STAIRS / 2);
	const deep = Math.min(2.4, plan.d * 0.4);
	slab(
		out,
		[bay, 0, plan.z - deep / 2],
		[STAIRS - 0.1, h, plan.d - deep],
		look.map((c) => c * 0.82),
	);
	const iron = shade(pick(ironwork, random), random);
	const landing = 0.62;
	const run = STAIRS - 0.2 - landing * 2;
	const rise = storey / 2;
	const length = Math.hypot(run, rise);
	const lean = Math.atan2(run, rise);
	const near = front - 0.45;
	const far = front - deep + 0.75;
	for (let floor = 0; floor < plan.floors; floor++) {
		const y = floor * storey;
		// Up along the front to a landing half way, and back again behind to the next floor.
		for (const [z, at, way] of [
			[near, y, 1],
			[far, y + rise, -1],
		] as const) {
			const foot = bay - way * hand * (run / 2);
			const turn = -way * hand * lean;
			slab(out, [foot, at, z], [0.26, length, 0.8], iron, turn);
			slab(out, [foot, at + 0.95, z + 0.38], [0.06, length, 0.05], iron, turn);
			slab(
				out,
				[
					bay + way * hand * (run / 2 + landing / 2),
					at + rise - 0.06,
					(near + far) / 2,
				],
				[landing, 0.12, near - far + 0.8],
				iron,
			);
			if (plan.near)
				out.put(
					"box",
					[
						bay + way * hand * (run / 2 + landing / 2),
						at + rise,
						near + 0.38,
						0,
					],
					[landing, 0.95, 0.05, Kind.fence],
					iron,
				);
		}
		lamp(
			out,
			[bay - hand * 0.9, y + storey - 0.32, front - deep + 0.14],
			[0.5, 0.1, 0.12],
		);
	}
	for (const end of [-1, 1])
		slab(
			out,
			[bay + end * (STAIRS / 2 - 0.12), 0, near + 0.36],
			[0.12, h + 0.95, 0.12],
			iron,
		);
	slab(out, [bay, h, front - deep / 2], [STAIRS, 0.14, deep], iron);
	roofTop(out, plan, w, plan.d, h, look, random);
}

/** Flats with an open corridor on every floor towards the line, and a lift at one end. */
function corridor(out: Writer, plan: Plan, random: () => number) {
	const look = shade(
		pick(
			[
				[0.8, 0.77, 0.71],
				[0.7, 0.66, 0.6],
				[0.76, 0.76, 0.75],
				...plan.style.walls,
			],
			random,
		),
		random,
	);
	const { storey, hand } = plan;
	const h = roofOf(plan);
	const deep = 1.35;
	const front = plan.z + plan.d / 2;
	out.put(
		"box",
		[plan.x, 0, plan.z - deep / 2, 0],
		[plan.w, h, plan.d - deep, Kind.building],
		look,
		seedOf(random),
		[
			storey,
			plan.column,
			0.4,
			Wall.homes | Wall.doors | Wall.fromGround | flagsOf(plan),
		],
	);
	const rail = shade(
		random() < 0.6
			? look
			: pick(
					[
						[0.5, 0.54, 0.56],
						[0.6, 0.5, 0.43],
					],
					random,
				),
		random,
	);
	for (let floor = 1; floor <= plan.floors; floor++) {
		// The last slab is the corridor's roof.
		const top = floor === plan.floors;
		out.put(
			"box",
			[plan.x, floor * storey - 0.12, front - deep / 2 + 0.02, 0],
			[plan.w, top ? 0.3 : 0.14, deep, Kind.plain],
			rail,
		);
		if (!top)
			out.put(
				"box",
				[plan.x, floor * storey, front - 0.08, 0],
				[plan.w, 1.12, 0.12, Kind.plain],
				rail,
			);
	}
	// Walls between every second home carry the slabs.
	const homes = Math.max(1, Math.round(plan.w / plan.column));
	for (let i = 0; i <= homes; i += plan.near ? 1 : 2)
		slab(
			out,
			[plan.x + (i / homes - 0.5) * (plan.w - 0.2), 0, front - deep / 2],
			[0.16, h, deep * 0.9],
			look,
		);
	const lift = plan.x + hand * (plan.w / 2 - 1.45);
	const seed = seedOf(random);
	shaft(
		out,
		[lift, 0, front - 1.2],
		[2.9, h + 2.7, 3.2],
		look.map((c) => c * 0.94),
		seed,
	);
	out.put(
		"box",
		[lift, storey, front + 0.41, 0],
		[0.8, h - storey, 0.05, Kind.glass],
		tints[0]!,
		seed,
		[storey, 0.8, 0.9, Wall.fromGround],
	);
	roofTop(out, plan, plan.w, plan.d - deep * 2, h, look, random);
}

/** As narrow as its plot, with one wide window to a floor. */
function pencil(out: Writer, plan: Plan, random: () => number) {
	const look = plan.wall;
	const { storey } = plan;
	const h = roofOf(plan);
	const front = plan.z + plan.d / 2;
	out.put(
		"box",
		[plan.x, 0, plan.z, 0],
		[plan.w, h, plan.d, Kind.building],
		look,
		seedOf(random),
		[storey, plan.column, 0.4, Wall.gable | flagsOf(plan)],
	);
	const wide = plan.w - 0.9;
	out.put(
		"box",
		[plan.x, storey, front - 0.1, 0],
		[wide, h - storey - 0.5, 0.24, Kind.glass],
		pick(tints, random),
		seedOf(random),
		[storey, wide / 2, 0.6, Wall.fromGround],
	);
	const band = random() < 0.5 ? look : shade([0.5, 0.5, 0.49], random);
	for (let floor = 1; floor <= plan.floors; floor++)
		slab(
			out,
			[plan.x, floor * storey - 0.35, front + BANDS / 2 - 0.05],
			[plan.w, 0.62, BANDS + 0.1],
			band,
		);
	roofTop(out, plan, plan.w, plan.d, h, look, random);
}
/** The glass of small fronts. */
const tints = [
	[0.44, 0.5, 0.52],
	[0.4, 0.46, 0.47],
	[0.48, 0.48, 0.46],
];

/** From the fourth floor up each floor stands back behind a terrace, as the light for the street asks. */
function stepped(out: Writer, plan: Plan, random: () => number) {
	const look = plan.wall;
	const { storey } = plan;
	const seed = seedOf(random);
	const grid: Grid = [storey, plan.column, 0.4 + random() * 0.3, flagsOf(plan)];
	const back = plan.z - plan.d / 2;
	let top = Math.min(FULL, plan.floors) * storey;
	out.put(
		"box",
		[plan.x, 0, plan.z, 0],
		[plan.w, top, plan.d, Kind.building],
		look,
		seed,
		grid,
	);
	const step = Math.min(
		1.5 + random() * 0.9,
		(plan.d - 4) / Math.max(1, plan.floors - FULL),
	);
	// Some step in from one side as well.
	const aside = random() < 0.5 && plan.w > 9 ? plan.w * 0.16 : 0;
	let deep = plan.d;
	let wide = plan.w;
	for (let floor = FULL; floor < plan.floors; floor++) {
		fence(
			out,
			plan.x + (plan.hand * (plan.w - wide)) / 2,
			plan.z - (plan.d - deep) / 2,
			wide,
			deep,
			top,
			random,
			1.1,
		);
		deep -= step;
		wide = plan.w - aside * Math.min(2, floor - FULL + 1);
		out.put(
			"box",
			[plan.x + (plan.hand * (plan.w - wide)) / 2, top, back + deep / 2, 0],
			[wide, storey, deep, Kind.building],
			look,
			seed + floor,
			[storey, grid[1], grid[2], (grid[3] & ~Wall.shop) | Wall.fromGround],
		);
		top += storey;
	}
	const x = plan.x + (plan.hand * (plan.w - wide)) / 2;
	const z = back + deep / 2;
	fence(out, x, z, wide, deep, top, random);
	units(out, x, z, wide, deep, top, 1 + Math.floor(random() * 3), random);
}

/** A small front of glass from floor to ceiling, with thin fins standing out of it. */
function glazed(out: Writer, plan: Plan, random: () => number) {
	const { storey, column } = plan;
	const h = roofOf(plan);
	const frame = shade(
		pick(
			[
				[0.72, 0.72, 0.7],
				[0.4, 0.42, 0.44],
				[0.56, 0.54, 0.5],
			],
			random,
		),
		random,
	);
	out.put(
		"box",
		[plan.x, 0, plan.z, 0],
		[plan.w - 0.4, h, plan.d - 0.4, Kind.glass],
		pick(tints, random),
		seedOf(random),
		[storey, column, 0.75, Wall.fromGround],
	);
	const front = plan.z + plan.d / 2;
	for (const end of [-1, 1])
		slab(
			out,
			[plan.x + end * (plan.w / 2 - 0.15), 0, plan.z],
			[0.3, h, plan.d],
			frame,
		);
	slab(out, [plan.x, h, plan.z], [plan.w, 0.9, plan.d], frame);
	const every = plan.near ? column : column * 2;
	for (
		let i = Math.ceil((-plan.w / 2 + 0.4) / every);
		i * every < plan.w / 2 - 0.4;
		i++
	)
		slab(
			out,
			[plan.x + i * every, storey * 0.95, front - 0.02],
			[0.07, h - storey * 0.95, 0.42],
			frame,
		);
	roofTop(out, plan, plan.w, plan.d, h + 0.9, frame, random);
}

/** Small tiles, brown or greenish, and ribbons of windows that run round one corner. */
function rounded(out: Writer, plan: Plan, random: () => number) {
	const look = shade(
		pick(
			[
				[0.47, 0.38, 0.32],
				[0.42, 0.46, 0.42],
				[0.55, 0.47, 0.39],
				[0.38, 0.42, 0.42],
			],
			random,
		),
		random,
	);
	const h = roofOf(plan);
	const r = Math.min(CORNER, plan.d * 0.45);
	const seed = seedOf(random);
	const grid: Grid = [
		plan.storey,
		plan.column,
		0.5,
		Wall.tiled | flagsOf(plan) | (plan.shop ? Wall.shop : 0),
	];
	const { x, w } = frontOf(plan);
	const kind = Kind.ribbon;
	out.put("box", [x, 0, plan.z, 0], [w, h, plan.d, kind], look, seed, grid);
	const end = plan.x + plan.hand * (plan.w / 2 - CORNER / 2);
	out.put(
		"box",
		[end, 0, plan.z - r / 2, 0],
		[CORNER, h, plan.d - r, kind],
		look,
		seed,
		grid,
	);
	out.put(
		"cylinder",
		[plan.x + plan.hand * (plan.w / 2 - CORNER), 0, plan.z + plan.d / 2 - r, 0],
		[CORNER * 2, h, r * 2, kind],
		look,
		seed,
		grid,
	);
	roofTop(out, plan, plan.w - 1.4, plan.d - 1.4, h, look, random);
}

/** Decks for cars, open all round: no walls, only rails and the lamps under each ceiling. */
function parking(out: Writer, plan: Plan, random: () => number) {
	const { x, z, w, d, storey, floors, hand } = plan;
	const look = shade(
		pick(
			[
				[0.66, 0.66, 0.63],
				[0.6, 0.59, 0.55],
			],
			random,
		),
		random,
	);
	const front = z + d / 2;
	const h = roofOf(plan);
	slab(
		out,
		[x, 0, z - d / 2 + 0.2],
		[w, h, 0.3],
		look.map((c) => c * 0.4),
	);
	for (let floor = 1; floor <= floors; floor++) {
		const y = floor * storey;
		slab(out, [x, y - 0.4, z], [w, 0.4, d], look);
		slab(out, [x, y, front - 0.1], [w, 0.55, 0.16], look);
		out.put(
			"box",
			[x, y + 0.55, front - 0.1, 0],
			[w, 0.5, 0.05, Kind.fence],
			[0.6, 0.61, 0.6],
		);
		for (const deep of [0.3, 0.62])
			lamp(out, [x, y - 0.48, front - d * deep], [w * 0.86, 0.07, 0.16]);
	}
	const bays = Math.max(2, Math.round(w / plan.column));
	for (let i = 0; i <= bays; i++)
		for (const deep of plan.near ? [0.3, d * 0.5] : [0.3])
			slab(
				out,
				[x + (i / bays - 0.5) * (w - 0.5), 0, front - deep - 0.2],
				[0.45, h, 0.45],
				look.map((c) => c * 0.92),
			);
	// The stairs and the lift, closed.
	shaft(
		out,
		[x + hand * (w / 2 - 1.7), 0, front - 2.2],
		[3.4, h + 2.6, 4.2],
		look,
		seedOf(random),
	);
}

/** The own building of a place that has a block to itself, but for what tells it from the rest. */
function body(
	out: Writer,
	plan: Plan,
	kind: number,
	look: readonly number[],
	lit: number,
	random: () => number,
) {
	const { w, d, z } = civic(plan);
	const h = roofOf(plan);
	out.put("box", [plan.x, 0, z, 0], [w, h, d, kind], look, seedOf(random), [
		plan.storey,
		plan.column,
		lit,
		Wall.fromGround,
	]);
	fence(out, plan.x, z, w, d, h, random);
	units(out, plan.x, z, w, d, h, 3, random);
	return { w, d, z, h, front: z + d / 2 };
}

/** Trees along the front of the ground, and a fence before them. */
function yard(out: Writer, plan: Plan, random: () => number, scale: number) {
	const front = plan.z + plan.d / 2 - 1;
	out.put(
		"box",
		[plan.x, 0, front, 0],
		[plan.w, 1.5, 0.06, Kind.fence],
		[0.56, 0.6, 0.56],
	);
	for (let x = -plan.w / 2 + 3; x < plan.w / 2 - 2; x += 6 + random() * 3)
		tree(out, plan.x + x, front - 2, random, scale);
}

/** A long house of classrooms with a clock over its stairs, a gymnasium beside, a yard in front. */
function school(out: Writer, plan: Plan, random: () => number) {
	const look = shade(
		pick(
			[
				[0.8, 0.78, 0.72],
				[0.74, 0.7, 0.63],
			],
			random,
		),
		random,
	);
	const { w, h, front } = body(out, plan, Kind.building, look, 0.12, random);
	const x = plan.x + plan.hand * w * 0.16;
	shaft(out, [x, 0, front + 0.4], [6, h + 2.8, 2.4], look, seedOf(random));
	// The clock: its hands stand still, too far off to be read.
	const y = h + 0.7;
	slab(out, [x, y - 0.12, front + 1.64], [2.24, 2.24, 0.06], [0.3, 0.32, 0.34]);
	slab(out, [x, y, front + 1.68], [2, 2, 0.06], [0.88, 0.88, 0.85]);
	for (const [long, turn] of [
		[0.5, random() * 6.28],
		[0.78, random() * 6.28],
	] as const)
		slab(
			out,
			[x, y + 1, front + 1.73],
			[0.13, long, 0.03],
			[0.17, 0.18, 0.2],
			turn,
		);
	if (plan.d > 30) {
		const gym = { x: plan.x - plan.hand * plan.w * 0.33, z: front + 9 };
		out.put(
			"box",
			[gym.x, 0, gym.z, 0],
			[plan.w * 0.28, 7.5, 14, Kind.ribbon],
			look,
			seedOf(random),
			[3.7, 2.4, 0.2, Wall.fromGround],
		);
		out.put(
			"prism",
			[gym.x, 7.5, gym.z, 1],
			[plan.w * 0.28 + 1, 2.4, 14.8, Kind.plain],
			[0.42, 0.5, 0.48],
			seedOf(random),
		);
	}
	yard(out, plan, random, 0.95);
}

/** White, with more lights on than others at night, and its sign high on the tower of the lifts. */
function hospital(out: Writer, plan: Plan, random: () => number) {
	const look = shade([0.82, 0.81, 0.78], random, 0.03);
	const { w, h, front } = body(out, plan, Kind.building, look, 0.85, random);
	const x = plan.x + plan.hand * w * 0.3;
	shaft(out, [x, 0, front - 1.4], [7, h + 5, 6], look, seedOf(random));
	const green = { design: designsOf.mark[7]!, scheme: 2, lamp: Lamp.within };
	plate(out, [x, h + 0.9, front + 1.66], [3.4, 3.4, 0.16], green);
	out.put(
		"box",
		[plan.x - plan.hand * w * 0.12, 0, front + 2, 0],
		[10, 3.6, 4.4, Kind.glass],
		tints[0]!,
		seedOf(random),
		[3.6, 1.6, 0.9, Wall.fromGround],
	);
	yard(out, plan, random, 0.8);
}

/** A town hall: deep eaves over every floor, and a tower at one end. */
function hall(out: Writer, plan: Plan, random: () => number) {
	const look = shade(
		pick(
			[
				[0.64, 0.61, 0.56],
				[0.72, 0.7, 0.66],
			],
			random,
		),
		random,
	);
	const { w, d, h, z, front } = body(
		out,
		plan,
		Kind.ribbon,
		look,
		0.35,
		random,
	);
	for (let floor = 1; floor <= plan.floors; floor++)
		slab(
			out,
			[plan.x, floor * plan.storey - 0.3, z],
			[w + EAVES * 2, 0.34, d + EAVES * 2],
			look,
		);
	for (let i = 0; i <= 8; i++)
		slab(
			out,
			[plan.x + (i / 8 - 0.5) * w, 0, front + 0.7],
			[0.4, h, 0.5],
			look,
		);
	const x = plan.x + plan.hand * (w / 2 - 3);
	shaft(
		out,
		[x, 0, front - 1],
		[5, h + 7, 5],
		look.map((c) => c * 0.95),
		seedOf(random),
	);
	yard(out, plan, random, 0.9);
}

/**
 * An estate: long houses one behind another along x, their gable ends to the line with a sign on
 * each, balconies down one long side, and lawns with trees between them all the way back.
 */
function estate(out: Writer, plan: Plan, random: () => number) {
	const look = shade(
		pick(
			[
				[0.82, 0.8, 0.74],
				[0.78, 0.74, 0.68],
				[0.76, 0.78, 0.77],
			],
			random,
		),
		random,
		0.03,
	);
	const trim = shade(
		pick(
			[
				[0.56, 0.62, 0.58],
				[0.64, 0.52, 0.44],
				[0.5, 0.56, 0.62],
			],
			random,
		),
		random,
	);
	const h = roofOf(plan);
	const every = 25;
	const count = Math.max(2, Math.min(4, Math.floor((plan.w + 13) / every)));
	const long = Math.min(60, plan.d - 4);
	const z = plan.z + plan.d / 2 - 2 - long / 2;
	const marked = Math.floor(random() * 4);
	for (let i = 0; i < count; i++) {
		const x = plan.x + (i - (count - 1) / 2) * every;
		out.put(
			"box",
			[x, 0, z, 0],
			[10, h, long, Kind.building],
			look,
			seedOf(random),
			[
				plan.storey,
				plan.column,
				0.5,
				Wall.fromGround | Wall.homes | Wall.gable | Wall.weathered,
			],
		);
		slab(out, [x, h, z], [10.6, 0.35, long + 0.6], trim);
		// The gable's lower part and one stripe down it are painted.
		slab(out, [x - 3.4, 0, z + long / 2 + 0.02], [0.9, h, 0.06], trim);
		plate(
			out,
			[x + 0.8, h - 5.2, z + long / 2 + 0.05],
			[3.6, 3.6, 0.02],
			{ design: designsOf.mark[(marked + i) % 3]!, scheme: 6, lamp: Lamp.none },
			Sign.cut,
		);
		for (let floor = 0; floor < plan.floors; floor++)
			out.put(
				"box",
				[x + 5.6, floor * plan.storey + 0.05, z, 0],
				[1.2, 1.1, long - 1, Kind.balcony],
				look,
				seedOf(random),
				[plan.storey, plan.column * 2, 0, 0],
			);
		// The stairs, one to every pair of homes, on the other side.
		for (let at = -long / 2 + 7; at < long / 2 - 4; at += 14)
			slab(
				out,
				[x - 5.5, 0, z + at],
				[1.2, h + 1.6, 3],
				look.map((c) => c * 0.92),
			);
		if (i === count - 1) continue;
		slab(
			out,
			[x + every / 2 + 0.4, 0, z],
			[every - 14, 0.08, long - 2],
			[0.45, 0.5, 0.36],
		);
		for (let at = -long / 2 + 3; at < long / 2 - 2; at += 8 + random() * 5)
			tree(
				out,
				x + every / 2 + (random() - 0.5) * 6,
				z + at,
				random,
				0.9 + random() * 0.5,
			);
	}
}

/** What these are built by; the others are in ./build.ts. */
export const builds = {
	stairs,
	corridor,
	pencil,
	stepped,
	glazed,
	rounded,
	parking,
	school,
	hospital,
	hall,
	estate,
};
