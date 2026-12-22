import { Glow, vary } from "./parts";
import { between, dwell, type Point, type Context } from "./sight-kit";
import type { Rgb } from "./optics/kinds";

/**
 * A living city of lit bubbles in blue water, looked down on as the boat glides over its edge:
 * a field of round ribbed halls, lit warm from within, some large and many small, standing on
 * thin stems at many heights out to the edge of sight. Dark walkways curve over the floor
 * between them, lined with small blue-green lights; more such lights hang among the halls and
 * some go along the walkways. The halls glow strongly, so the city is seen by its light first.
 */
// Deep enough a gold that, over the blue of the water and with the grey mixed in, it still
// reads warm.
const cream: Rgb = [1, 0.5, 0.22];
const teal: Rgb = [0.3, 0.88, 0.82];
// The shell itself is dull: what shows is the light through it, not the water's light on it.
const shell: Rgb = [0.36, 0.34, 0.3];
const dark: Rgb = [0.2, 0.23, 0.25];
/** No part of a hall, the light on its top included, rises higher than this over the floor. */
const ROOF = 21;
/** From a hall's foot to the top of the light on it: its lift, then this many radii, then this. */
const TALL = 2.03;
const KNOB = 0.25;
const SPAN = 85;

type Hall = { at: Point; radius: number };

export function city(c: Context) {
	const { out, build, next, floor, world } = c;
	// Walkways curving out from the middle, laid first so that the halls keep off them.
	const ways = 7;
	const paths: Point[][] = [];
	for (let i = 0; i < ways; i++) {
		const a0 = (i / ways) * Math.PI * 2 + between(next, -0.2, 0.2);
		const bend = between(next, -0.9, 0.9);
		const points: Point[] = [];
		for (let s = 4; s <= SPAN; s += 3) {
			const a = a0 + bend * (s / SPAN) ** 1.5;
			const x = Math.cos(a) * s;
			const z = Math.sin(a) * s;
			points.push([x, floor(x, z) + 0.4, z]);
		}
		paths.push(points);
	}
	const halls: Hall[] = [];
	// The halls, scattered touching neither each other nor a walkway: larger towards the middle.
	const lowest = 0.6;
	for (let tries = 0; tries < 900 && halls.length < 170; tries++) {
		const a = next() * Math.PI * 2;
		const r = Math.sqrt(next()) * SPAN;
		const x = Math.cos(a) * r;
		const z = Math.sin(a) * r;
		const radius = Math.min(
			(1.3 + 8.5 * next() ** 3) * (1.25 - r / (SPAN * 1.6)),
			(ROOF - lowest - KNOB) / TALL,
		);
		if (
			halls.some(
				(h) => Math.hypot(h.at[0] - x, h.at[2] - z) < h.radius + radius + 1.2,
			)
		)
			continue;
		if (
			paths.some((way) =>
				way.some(([px, , pz]) => Math.hypot(px - x, pz - z) < radius + 2),
			)
		)
			continue;
		const foot = floor(x, z);
		const lift = Math.max(
			lowest,
			Math.min(between(next, 1.5, 14), ROOF - KNOB - radius * TALL),
		);
		halls.push({ at: [x, foot + lift + radius * 0.88, z], radius });
	}
	for (const { at, radius } of halls) hall(c, at, radius);
	// The walkways themselves: dark, lined with lights.
	for (const points of paths) {
		for (let k = 1; k < points.length; k++) {
			const p = points[k - 1]!;
			const q = points[k]!;
			out.rod(p, q, 0.9, { colour: dark, shape: "stick" });
			if (k % 2) continue;
			// A light on each side.
			const dx = q[0] - p[0];
			const dz = q[2] - p[2];
			const length = Math.hypot(dx, dz) || 1;
			for (const side of [-1, 1])
				out.put(
					"knob",
					[
						q[0] - (dz / length) * 1.3 * side,
						q[1] + 0.3,
						q[2] + (dx / length) * 1.3 * side,
					],
					[0.45, 0.45, 0.45],
					{
						colour: teal,
						glow: 0.9,
						emit: teal,
						pattern: Glow.lamp,
						pulse: k * 0.4 + side,
					},
				);
		}
	}
	// Lights hanging among the halls.
	for (let i = 0; i < 110; i++) {
		const a = next() * Math.PI * 2;
		const r = Math.sqrt(next()) * SPAN;
		const x = Math.cos(a) * r;
		const z = Math.sin(a) * r;
		out.put(
			"knob",
			[x, floor(x, z) + between(next, 1, ROOF), z],
			[0.4, 0.4, 0.4],
			{
				colour: teal,
				glow: 0.8,
				emit: teal,
				pattern: Glow.lamp,
				pulse: next() * 6.3,
			},
		);
	}
	// The glow of the four largest halls in the water.
	for (const { at, radius } of halls
		.toSorted((a, b) => b.radius - a.radius)
		.slice(0, 4))
		build.lamps.push({
			at: world(...at),
			colour: cream,
			reach: 30 + radius * 4,
		});
	// Sardines over the roofs of two of the bright halls on the side the boat looks down from.
	const way = -c.sight.side;
	for (const { at, radius } of halls
		.filter(({ at }) => at[2] * way > 0)
		.toSorted((a, b) => b.radius - a.radius)
		.slice(0, 2))
		dwell(
			c,
			[at[0], at[1] + radius + 3, at[2]],
			radius + 3,
			140,
			"sardine",
			"reef",
		);
	// Lights going along the walkways, out and back.
	for (let i = 0; i < 20; i++) {
		const path = paths[i % ways]!;
		build.movers.push({
			path: [...path, ...path.toReversed()].map(([x, y, z]) =>
				world(x, y + 1.2, z),
			),
			speed: between(next, 3, 6),
			size: [1.1, 0.5, 0.6],
			colour: [0.66, 0.7, 0.7],
			emit: i % 3 ? teal : cream,
			offset: next(),
		});
	}
}

/**
 * One hall on its stem: a round ribbed shell lit from within, a dark cap and a light on top;
 * the larger ones also have a clear outer skin.
 */
function hall(c: Context, at: Point, radius: number) {
	const { out, next, floor } = c;
	const foot = floor(at[0], at[2]);
	const bottom = at[1] - radius * 0.86;
	if (bottom > foot + 0.3)
		out.rod(
			[at[0], foot - 0.2, at[2]],
			[at[0], bottom + 0.2, at[2]],
			Math.max(0.25, radius * 0.08),
			{
				colour: dark,
				shape: "stick",
			},
		);
	out.put("ball", at, [radius * 2, radius * 1.76, radius * 2], {
		colour: vary(shell, next),
		glow: 1,
		emit: cream,
		pattern: Glow.lantern,
	});
	if (radius > 5)
		out.put("ball", at, [radius * 2.08, radius * 1.84, radius * 2.08], {
			colour: [0.55, 0.66, 0.7],
			glass: true,
		});
	const top = at[1] + radius * 0.88;
	out.put(
		"cone",
		[at[0], top - radius * 0.05, at[2]],
		[radius * 0.35, radius * 0.3, radius * 0.35],
		{
			colour: dark,
		},
	);
	out.put("knob", [at[0], top + radius * 0.27, at[2]], [0.5, 0.5, 0.5], {
		colour: teal,
		glow: 0.9,
		emit: teal,
		pattern: Glow.lamp,
		pulse: next() * 6.3,
	});
}
