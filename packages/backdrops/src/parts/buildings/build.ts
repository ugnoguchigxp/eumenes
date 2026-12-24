import { farmhouse } from "./farm";
import * as midrise from "./midrise";
import { flagsOf, type Plan, type Type } from "./plan";
import { beacon, fence, roofTop, units } from "./roofs";
import { hang } from "./signs";
import {
	Kind,
	Wall,
	pick,
	seedOf,
	shade,
	tree,
	type Grid,
	type Writer,
} from "./writer";

/**
 * The buildings of the town, each written as a few boxes, prisms and cylinders. Near the eye
 * (`near`) they get their small things in geometry: parapet fences, stair houses, outdoor units,
 * pipes, balcony railings. Further back the shader draws the same walls with fewer pieces, and
 * far off only outlines and the light of windows are left.
 */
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
const awnings = [
	[0.62, 0.42, 0.38],
	[0.4, 0.5, 0.46],
	[0.5, 0.48, 0.58],
	[0.66, 0.6, 0.46],
];
/** Which side faces the line: +1 for a plot on the line's side of its block, -1 for one behind. */
function facing(plan: Plan) {
	return plan.rear ? -1 : 1;
}

/** A detached house: gabled or flat-roofed; out of town behind a low wall, with a tree. */
export function house(out: Writer, plan: Plan, random: () => number) {
	const town = plan.district === "dense" || plan.district === "shopping";
	const h = plan.floors * plan.storey;
	const flat = random() < (town ? 0.45 : 0.2);
	out.put(
		"box",
		[plan.x, 0, plan.z, 0],
		[plan.w, flat ? h + 0.4 : h, plan.d, Kind.house],
		shade(flat ? [0.8, 0.79, 0.76] : pick(houseWalls, random), random),
		seedOf(random),
		[plan.storey, plan.column, 0.55, Wall.fromGround | Wall.homes],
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
	const look = plan.wall;
	const grid: Grid = [
		plan.storey,
		plan.column,
		0.3 + random() * 0.45,
		flagsOf(plan),
	];
	const top = tiers(out, "box", plan, Kind.building, look, grid, random);
	roofTop(out, plan, top.width, top.depth, top.top, look, random);
	if (plan.shop && plan.near) awning(out, plan, random);
}

/** An office with ribbon windows, floor by floor. */
export function office(out: Writer, plan: Plan, random: () => number) {
	const look = plan.wall;
	const grid: Grid = [
		plan.storey,
		plan.column,
		0.35 + random() * 0.35,
		flagsOf(plan),
	];
	const top = tiers(out, "box", plan, Kind.ribbon, look, grid, random);
	roofTop(out, plan, top.width, top.depth, top.top, look, random);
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
		plan.storey,
		plan.column,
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
	const { storey } = plan;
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
	const unit = plan.column * 2;
	const h = plan.floors * storey;
	out.put(
		"box",
		[plan.x, 0, plan.z, 0],
		[plan.w, h, plan.d, Kind.building],
		look,
		seedOf(random),
		[
			storey,
			plan.column,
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
	const { floors, storey } = plan;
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
		[storey, plan.column, 0.5, Wall.fromGround | Wall.homes | Wall.weathered],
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

/** A narrow building of small tenants, a shop on the ground floor and signs all over (./signs.ts). */
export function tenants(out: Writer, plan: Plan, random: () => number) {
	const h = plan.floors * plan.storey;
	const look = plan.wall;
	out.put(
		"box",
		[plan.x, 0, plan.z, 0],
		[plan.w, h, plan.d, Kind.building],
		look,
		seedOf(random),
		[plan.storey, plan.column, 0.55 + random() * 0.3, flagsOf(plan, Wall.shop)],
	);
	if (!plan.rear && plan.near) awning(out, plan, random);
	roofTop(out, plan, plan.w, plan.d, h, look, random);
}

/** A redevelopment: a podium over the whole plot, a tower or two on it, trees round the square. */
export function redevelopment(out: Writer, plan: Plan, random: () => number) {
	const podium = 3 + Math.floor(random() * 3);
	const storey = 4.2;
	const look = plan.wall;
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
const builds: Record<Type, Build> = {
	...midrise.builds,
	tenants,
	concrete,
	flats,
	office,
	house,
	apartment,
	farmhouse,
	tower,
	redevelopment,
	vacant,
};
/** Builds what was settled for the plot (./plans.ts), and hangs up its signs. */
export function building(out: Writer, plan: Plan, random: () => number) {
	builds[plan.type](out, plan, random);
	hang(out, plan, random);
}
