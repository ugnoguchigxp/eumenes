import type { District, Style } from "./layout";
import {
	Kind,
	Wall,
	pick,
	seedOf,
	shade,
	tree,
	type Grid,
	type Writer,
} from "./parts";
import { farmhouse } from "./farm";

/**
 * The buildings of the town, each written as a few boxes, prisms and cylinders. Near the line
 * (`near`) they get their small things in geometry: parapet fences, stair houses, outdoor units,
 * pipes, balcony railings. Further back the shader draws the same walls with fewer pieces, and
 * far off only outlines and the light of windows are left.
 */
export type Plan = {
	/** The footprint's middle, x from the chunk's start. */
	x: number;
	z: number;
	w: number;
	d: number;
	floors: number;
	style: Style;
	district: District;
	/** A lit shop front on the ground floor. */
	shop: boolean;
	near: boolean;
	/** The plot faces its back street: balconies and shop fronts are on the far side. */
	rear: boolean;
};

const houseWalls = [
	[0.8, 0.78, 0.72],
	[0.72, 0.68, 0.6],
	[0.64, 0.62, 0.58],
	[0.76, 0.74, 0.7],
	[0.6, 0.56, 0.5],
];
const roofs = [
	[0.32, 0.35, 0.4],
	[0.5, 0.37, 0.33],
	[0.3, 0.33, 0.31],
	[0.42, 0.4, 0.38],
];
/** Glass towers: a muted tint under the mirrored sky. */
const glassTints = [
	[0.42, 0.5, 0.56],
	[0.46, 0.52, 0.5],
	[0.5, 0.48, 0.46],
	[0.38, 0.42, 0.5],
];
/** Signs: greyed neon, never a primary. */
const signColours = [
	[0.86, 0.56, 0.5],
	[0.56, 0.76, 0.8],
	[0.86, 0.78, 0.52],
	[0.7, 0.62, 0.84],
	[0.62, 0.8, 0.6],
	[0.88, 0.86, 0.8],
];
const awnings = [
	[0.62, 0.42, 0.38],
	[0.4, 0.5, 0.46],
	[0.5, 0.48, 0.58],
	[0.66, 0.6, 0.46],
];
const metal = [0.56, 0.57, 0.58];

function wallOf(plan: Plan, random: () => number) {
	return shade(pick(plan.style.walls, random), random, 0.05);
}
function flagsOf(plan: Plan, extra = 0) {
	return (
		extra |
		(plan.shop ? Wall.shop : 0) |
		(plan.style.era === "old" ? Wall.weathered : 0)
	);
}
/** Which side faces the line: +1 for a plot on the line's side of its block, -1 for one behind. */
function facing(plan: Plan) {
	return plan.rear ? -1 : 1;
}

/** A detached house: gabled or flat-roofed; out of town behind a low wall, with a tree. */
export function house(out: Writer, plan: Plan, random: () => number) {
	const town = plan.district === "dense" || plan.district === "shopping";
	const floors = town ? (random() < 0.5 ? 3 : 2) : random() < 0.65 ? 2 : 1;
	const h = floors * 2.9;
	const flat = random() < (town ? 0.45 : 0.2);
	out.put(
		"box",
		[plan.x, 0, plan.z, 0],
		[plan.w, flat ? h + 0.4 : h, plan.d, Kind.house],
		shade(flat ? [0.8, 0.79, 0.76] : pick(houseWalls, random), random),
		seedOf(random),
		[2.9, 3.2 + random() * 0.6, 0.55, Wall.fromGround | Wall.homes],
	);
	if (!flat)
		out.put(
			"prism",
			[plan.x, h, plan.z, random() < 0.35 ? 1 : 0],
			[plan.w + 0.8, 1.6 + random() * 1.4, plan.d + 0.8, Kind.plain],
			shade(pick(roofs, random), random),
			seedOf(random),
		);
	else if (plan.near) {
		fence(out, plan.x, plan.z, plan.w, plan.d, h + 0.4, random, 0.9);
		units(
			out,
			plan.x,
			plan.z,
			plan.w,
			plan.d,
			h + 0.4,
			1 + Math.floor(random() * 2),
			random,
		);
	}
	if (!town) {
		const side = facing(plan);
		if (random() < 0.5)
			out.put(
				"box",
				[plan.x, 0, plan.z + side * (plan.d / 2 + 1.8), 0],
				[plan.w + 1, 1.2, 0.25, Kind.plain],
				shade([0.66, 0.64, 0.6], random),
			);
		if (random() < 0.45)
			tree(
				out,
				plan.x + (random() < 0.5 ? -1 : 1) * (plan.w / 2 - 1),
				plan.z + side * (plan.d / 2 + 1),
				random,
				0.8,
			);
	}
}

/** A see-through fence round a flat roof, set in a little from the edge. */
function fence(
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
function units(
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
function roofTop(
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
	if (w > 6 && d > 6) {
		fence(out, x, z, w, d, top, random);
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
function beacon(out: Writer, x: number, z: number, top: number) {
	out.put(
		"box",
		[x, top, z, 0],
		[0.6, 0.6, 0.6, Kind.lamp],
		[0.82, 0.38, 0.34],
	);
}

/**
 * Stacks narrowing tiers of one facade: two or three for tall buildings. Every tier above the
 * first has windows from its own ground floor up. Returns the top tier's size and height.
 */
function tiers(
	out: Writer,
	shape: "box" | "cylinder",
	plan: Plan,
	kind: number,
	look: readonly number[],
	grid: Grid,
	random: () => number,
) {
	const { x, z, w, d, floors } = plan;
	let count =
		floors >= 9 && random() < 0.5
			? floors >= 24 && random() < 0.5
				? 3
				: 2
			: 1;
	let left = floors;
	let base = 0;
	let width = w;
	let depth = d;
	const storey = grid[0];
	let flags = grid[3];
	while (count > 0 && left > 0) {
		const here =
			count === 1
				? left
				: Math.max(2, Math.round(left * (0.55 + random() * 0.2)));
		out.put(
			shape,
			[x, base, z, 0],
			[width, here * storey, depth, kind],
			look,
			seedOf(random),
			[grid[0], grid[1], grid[2], flags],
		);
		base += here * storey;
		left -= here;
		count--;
		flags = (flags & ~Wall.shop) | Wall.fromGround;
		if (left > 0) {
			width *= 0.66 + random() * 0.16;
			depth = shape === "cylinder" ? width : depth * (0.66 + random() * 0.16);
		}
	}
	return { top: base, width, depth };
}

function awning(out: Writer, plan: Plan, random: () => number) {
	out.put(
		"box",
		[plan.x, 2.9, plan.z + facing(plan) * (plan.d / 2 + 0.8), 0],
		[plan.w * 0.92, 0.22, 1.6, Kind.plain],
		shade(pick(awnings, random), random),
	);
}

/** Concrete with punched windows. */
export function concrete(out: Writer, plan: Plan, random: () => number) {
	const look = wallOf(plan, random);
	const grid: Grid = [
		plan.style.storey,
		2.6 + random() * 1.6,
		0.3 + random() * 0.45,
		flagsOf(plan),
	];
	const top = tiers(out, "box", plan, Kind.building, look, grid, random);
	roofTop(out, plan, top.width, top.depth, top.top, look, random);
	if (plan.shop && plan.near) awning(out, plan, random);
}

/** An office with ribbon windows, floor by floor. */
export function office(out: Writer, plan: Plan, random: () => number) {
	const look = wallOf(plan, random);
	const grid: Grid = [
		plan.style.storey + 0.3,
		1.6 + random() * 0.6,
		0.35 + random() * 0.35,
		flagsOf(plan),
	];
	const top = tiers(out, "box", plan, Kind.ribbon, look, grid, random);
	roofTop(
		out,
		{ ...plan, x: plan.x },
		top.width,
		top.depth,
		top.top,
		look,
		random,
	);
	if (plan.floors >= 16) beacon(out, plan.x, plan.z, top.top + 0.2);
}

/** A glass tower, square or round, with a crown or a spire and a red light on top. */
export function tower(out: Writer, plan: Plan, random: () => number) {
	// A round tower stands in the middle of its plot, as wide as the plot is deep at most.
	const round = random() < 0.3;
	const footprint = round
		? { ...plan, w: Math.min(plan.w, plan.d), d: Math.min(plan.w, plan.d) }
		: plan;
	const grid: Grid = [
		3.9,
		1.5 + random() * 0.4,
		0.4 + random() * 0.3,
		Wall.fromGround,
	];
	const top = tiers(
		out,
		round ? "cylinder" : "box",
		footprint,
		Kind.glass,
		pick(glassTints, random),
		grid,
		random,
	);
	let peak = top.top;
	const crown = random();
	if (crown < 0.4) {
		const h = 3 + random() * 5;
		out.put(
			round ? "cylinder" : "box",
			[plan.x, peak, plan.z, 0],
			[top.width * 0.7, h, top.depth * 0.7, Kind.plain],
			shade([0.6, 0.62, 0.64], random),
		);
		peak += h;
	}
	if (crown > 0.55) {
		const h = 10 + random() * 18;
		out.put(
			"box",
			[plan.x, peak, plan.z, 0],
			[0.5, h, 0.5, Kind.plain],
			[0.6, 0.6, 0.62],
		);
		peak += h;
	}
	beacon(out, plan.x, plan.z, peak);
}

/**
 * Flats: a balcony on every floor of the side facing the line, its railing drawn with dividers,
 * outdoor units and washing by the shader; near the line the slabs are real.
 */
export function flats(out: Writer, plan: Plan, random: () => number) {
	const storey = 2.95 + random() * 0.2;
	const look = shade(
		pick(
			[
				[0.82, 0.8, 0.76],
				[0.74, 0.7, 0.62],
				[0.62, 0.52, 0.46],
				[0.74, 0.74, 0.76],
				...plan.style.walls,
			],
			random,
		),
		random,
	);
	const unit = 3.6 + random() * 1.4;
	const h = plan.floors * storey;
	out.put(
		"box",
		[plan.x, 0, plan.z, 0],
		[plan.w, h, plan.d, Kind.building],
		look,
		seedOf(random),
		[
			storey,
			unit / 2,
			0.45 + random() * 0.3,
			flagsOf(plan, Wall.homes | (plan.rear ? 0 : Wall.balconies)),
		],
	);
	if (!plan.rear) {
		const rail =
			random() < 0.6
				? shade([0.84, 0.83, 0.8], random)
				: shade([0.42, 0.46, 0.5], random);
		const front = plan.z + plan.d / 2 + 0.65;
		for (let floor = plan.shop ? 1 : 0; floor < plan.floors; floor++)
			out.put(
				"box",
				[plan.x, floor * storey + 0.05, front, 0],
				[plan.w - 0.3, 1.1, 1.3, Kind.balcony],
				rail,
				seedOf(random),
				[storey, unit, 0, 0],
			);
	}
	roofTop(out, plan, plan.w, plan.d, h, look, random);
}

/** A low block of flats: an open corridor on each floor, stairs at one end, a shallow roof. */
export function apartment(out: Writer, plan: Plan, random: () => number) {
	const floors = random() < 0.6 ? 2 : 3;
	const storey = 2.8;
	const look = shade(
		pick(
			[
				[0.78, 0.76, 0.7],
				[0.66, 0.64, 0.6],
				[0.7, 0.62, 0.54],
			],
			random,
		),
		random,
	);
	const h = floors * storey;
	out.put(
		"box",
		[plan.x, 0, plan.z, 0],
		[plan.w, h, plan.d, Kind.building],
		look,
		seedOf(random),
		[storey, 2.4, 0.5, Wall.fromGround | Wall.homes | Wall.weathered],
	);
	const side = facing(plan);
	for (let floor = 1; floor < floors; floor++)
		out.put(
			"box",
			[plan.x, floor * storey, plan.z + side * (plan.d / 2 + 0.6), 0],
			[plan.w, 1.05, 1.2, Kind.balcony],
			shade([0.5, 0.48, 0.46], random),
			seedOf(random),
			[storey, 3.2, 0, 0],
		);
	out.put(
		"box",
		[
			plan.x + (random() < 0.5 ? -1 : 1) * (plan.w / 2 + 0.7),
			0,
			plan.z + side * (plan.d / 2 - 0.8),
			0,
		],
		[1.4, h, 2.2, Kind.plain],
		[0.46, 0.46, 0.46],
	);
	out.put(
		"prism",
		[plan.x, h, plan.z, 0],
		[plan.w + 0.6, 1.2, plan.d + 0.6, Kind.plain],
		shade(pick(roofs, random), random),
		seedOf(random),
	);
}

/** A narrow building of small tenants: shop front, signs up its side and across, a billboard. */
export function tenants(out: Writer, plan: Plan, random: () => number) {
	const storey = 3.1 + random() * 0.3;
	const h = plan.floors * storey;
	const look = wallOf(plan, random);
	out.put(
		"box",
		[plan.x, 0, plan.z, 0],
		[plan.w, h, plan.d, Kind.building],
		look,
		seedOf(random),
		[
			storey,
			2.2 + random() * 0.6,
			0.55 + random() * 0.3,
			flagsOf(plan, Wall.shop),
		],
	);
	const side = facing(plan);
	const front = plan.z + side * (plan.d / 2 + 0.5);
	if (!plan.rear) {
		const edge = plan.x + (random() < 0.5 ? -1 : 1) * (plan.w / 2 - 0.4);
		const height = Math.max(3, h - storey * 1.6);
		out.put(
			"box",
			[edge, storey * 1.2, front, 0],
			[0.45, height, 1, Kind.sign],
			pick(signColours, random),
			seedOf(random),
		);
		if (random() < 0.5)
			out.put(
				"box",
				[plan.x, storey * 1.15, plan.z + plan.d / 2 + 0.1, 0],
				[plan.w * 0.8, 1.1, 0.2, Kind.sign],
				pick(signColours, random),
				seedOf(random),
			);
		if (plan.near) awning(out, plan, random);
	}
	if (random() < 0.3) {
		const width = Math.min(plan.w * 0.85, 6 + random() * 6);
		for (const s of [-1, 1])
			out.put(
				"box",
				[plan.x + (s * width) / 3, h, plan.z, 0],
				[0.25, 2, 0.25, Kind.plain],
				[0.42, 0.43, 0.45],
			);
		out.put(
			"box",
			[plan.x, h + 2, plan.z, 0],
			[width, 2.6 + random(), 0.3, Kind.sign],
			pick(signColours, random),
			seedOf(random),
		);
	} else roofTop(out, plan, plan.w, plan.d, h, look, random);
}

/** A works: a long low shed under a sawtooth roof, a chimney and a tank or two. */
export function works(out: Writer, plan: Plan, random: () => number) {
	const h = 6 + random() * 4;
	const look = shade(
		pick(
			[
				[0.66, 0.68, 0.64],
				[0.62, 0.64, 0.66],
				[0.7, 0.66, 0.6],
			],
			random,
		),
		random,
	);
	out.put(
		"box",
		[plan.x, 0, plan.z, 0],
		[plan.w, h, plan.d, Kind.ribbon],
		look,
		seedOf(random),
		// Two bands of windows: storeys of half the shed's height, windows from the ground.
		[h / 2, 2, 0.5, Wall.fromGround | Wall.weathered],
	);
	const teeth = Math.max(2, Math.round(plan.w / 6));
	const tooth = plan.w / teeth;
	const roof = shade([0.5, 0.52, 0.54], random);
	const roofSeed = seedOf(random);
	for (let i = 0; i < teeth; i++)
		out.put(
			"prism",
			[plan.x - plan.w / 2 + tooth * (i + 0.5), h, plan.z, 1],
			[tooth, 2.2, plan.d, Kind.plain],
			roof,
			roofSeed,
		);
	if (random() < 0.6) {
		const r = 1.4 + random();
		const tall = 22 + random() * 18;
		const cx = plan.x + (random() - 0.5) * plan.w * 0.6;
		const cz = plan.z - plan.d / 2 + r + 1;
		out.put(
			"cylinder",
			[cx, 0, cz, 0],
			[r * 2, tall, r * 2, Kind.plain],
			shade([0.64, 0.62, 0.6], random),
		);
		out.put(
			"cylinder",
			[cx, tall - 2.5, cz, 0],
			[r * 2 + 0.2, 2.5, r * 2 + 0.2, Kind.plain],
			[0.6, 0.44, 0.4],
		);
		beacon(out, cx, cz, tall);
	}
}

/** A redevelopment: a podium over the whole plot, a tower or two on it, trees round the square. */
export function redevelopment(out: Writer, plan: Plan, random: () => number) {
	const podium = 3 + Math.floor(random() * 3);
	const storey = 4.2;
	const look = wallOf(plan, random);
	out.put(
		"box",
		[plan.x, 0, plan.z - 4, 0],
		[plan.w * 0.85, podium * storey, plan.d * 0.7, Kind.ribbon],
		look,
		seedOf(random),
		[storey, 1.8, 0.5, Wall.shop],
	);
	const count = plan.w > 140 ? 2 : 1;
	for (let i = 0; i < count; i++) {
		const tx = plan.x + (count === 1 ? 0 : (i - 0.5) * plan.w * 0.45);
		const size = 26 + random() * 14;
		const floors = 20 + Math.floor(random() * 20);
		const top = tiers(
			out,
			"box",
			{ ...plan, x: tx, z: plan.z - 8, w: size, d: size, floors },
			Kind.glass,
			pick(glassTints, random),
			[3.9, 1.6, 0.5, Wall.fromGround],
			random,
		);
		out.put(
			"box",
			[tx, podium * storey, plan.z - 8, 0],
			[size + 2, 0.01, size + 2, Kind.plain],
			look,
		);
		beacon(out, tx, plan.z - 8, top.top);
	}
	// The square in front: a row of trees.
	if (plan.near)
		for (
			let x = plan.x - plan.w / 2 + 5;
			x < plan.x + plan.w / 2 - 4;
			x += 8 + random() * 3
		)
			tree(out, x, plan.z + plan.d / 2 - 4, random, 1.1);
}

/** A plot with nothing built: a car park's fence, or a few trees. */
export function vacant(out: Writer, plan: Plan, random: () => number) {
	if (random() < 0.5)
		out.put(
			"box",
			[plan.x, 0, plan.z + (facing(plan) * plan.d) / 2, 0],
			[plan.w, 1.4, 0.06, Kind.fence],
			[0.62, 0.63, 0.62],
		);
	for (let i = 0, n = 1 + Math.floor(random() * 3); i < n; i++)
		tree(
			out,
			plan.x + (random() - 0.5) * plan.w * 0.7,
			plan.z + (random() - 0.5) * plan.d * 0.6,
			random,
		);
}

/** A radio tower in red and white bands, now and then over the far town. */
export function mast(out: Writer, x: number, z: number, random: () => number) {
	const sections = 5;
	const tall = 110 + random() * 60;
	let base = 0;
	for (let i = 0; i < sections; i++) {
		const h = tall / sections;
		const w = 9 * (1 - i / sections) + 1.2;
		out.put(
			"box",
			[x, base, z, 0],
			[w, h, w, Kind.plain],
			i % 2 ? [0.82, 0.82, 0.8] : [0.74, 0.48, 0.44],
		);
		base += h;
	}
	out.put("box", [x, base, z, 0], [0.5, 14, 0.5, Kind.plain], [0.7, 0.7, 0.7]);
	beacon(out, x, z, base + 14);
}

type Build = (out: Writer, plan: Plan, random: () => number) => void;
/** Weighted choices of building by district, and the floors each tends to have. */
function chooser(plan: Plan, random: () => number): [Build, number] {
	const roll = random();
	const era = plan.style.era;
	const tall = plan.floors;
	switch (plan.district) {
		case "office":
			if (era === "new")
				return roll < 0.28 && tall >= 8
					? [tower, tall + 5]
					: roll < 0.68
						? [office, tall]
						: [concrete, Math.min(tall, 8)];
			if (era === "mid")
				return roll < 0.55 ? [office, tall] : [concrete, Math.min(tall, 9)];
			return [concrete, Math.min(tall, 8)];
		case "shopping":
			if (plan.w < 12 && roll < 0.75) return [tenants, Math.min(tall, 9)];
			if (roll < 0.9) return [concrete, tall];
			return [flats, tall + 2];
		case "dense":
			if (roll < 0.5) return [house, 2];
			if (roll < 0.68) return [apartment, 2];
			if (roll < 0.86) return [flats, Math.max(4, tall)];
			if (roll < 0.96) return [concrete, Math.min(tall, 5)];
			return [vacant, 0];
		case "redevelop":
			return [redevelopment, 0];
		case "suburb":
			if (roll < 0.74) return [house, 2];
			if (roll < 0.88) return [apartment, 2];
			if (roll < 0.94) return [flats, Math.min(tall, 8)];
			return [vacant, 0];
		case "works":
			return roll < 0.85 ? [works, 1] : [concrete, Math.min(tall, 4)];
		case "country":
			return roll < 0.85 ? [farmhouse, 1] : [vacant, 0];
	}
}

/** Builds whatever suits the plot. */
export function building(out: Writer, plan: Plan, random: () => number) {
	const [build, floors] = chooser(plan, random);
	build(out, { ...plan, floors: Math.max(1, floors) }, random);
}
