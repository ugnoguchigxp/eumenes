import { Glow, vary, type Options } from "./parts";
import { metal, between, type Point, type Context } from "./sight-kit";
import type { Rgb } from "./water";

/**
 * The city of a people no one knows, alive on the deep floor and seen from far off as the boat
 * goes by: in the dark water its shapes are mostly lost, and what shows is its light. A great
 * spire in the middle with rings of light floating round it, other spires of shapes no one
 * builds (needles, stacks, bulbs on stems, forks), discs hanging over the floor with lit rims,
 * a glass sphere full of lights, threads of light between the spires, lines of light over the
 * floor, and lights always moving: round the spire, from spire to spire and up and down them.
 * Every light pulses slowly, out of step.
 */
// Deep hues, so that with the grey every colour is mixed with they still read as colours.
const teal: Rgb = [0.16, 0.82, 0.72];
const violet: Rgb = [0.56, 0.38, 1];
const amber: Rgb = [1, 0.6, 0.22];
const lights: Rgb[] = [teal, violet, amber];

export function city(c: Context) {
	const { out, build, next, floor, world } = c;
	const base = floor(0, 0);
	const pick = () => lights[Math.floor(next() * lights.length)]!;
	const shell = () => vary([0.3, 0.33, 0.38], next);
	const glow = (
		strength: number,
		emit: Rgb,
		pattern: number = Glow.seams,
	): Options => ({
		glow: strength,
		emit,
		pattern,
		pulse: next() * 6.3,
	});
	// The great spire: a tapering stack, its bands of light, a crown, and floating rings.
	const tall = between(next, 80, 100);
	const tiers = 6;
	let y = base;
	for (let k = 0; k < tiers; k++) {
		const w = 14 * (1 - k / (tiers + 1.5));
		const h = (tall * 0.8) / tiers;
		out.put(
			k % 2 ? "cylinder" : "cone",
			[0, y, 0],
			[w, h * (k % 2 ? 1 : 1.4), w],
			{
				colour: shell(),
				...glow(
					k % 2 ? 0.6 : 0.8,
					k % 2 ? teal : violet,
					k % 2 ? Glow.windows : Glow.seams,
				),
			},
		);
		y += h;
	}
	out.put("cone", [0, y, 0], [2.4, tall * 0.2, 2.4], {
		colour: shell(),
		...glow(0.9, teal),
	});
	out.put("ball", [0, base + tall, 0], [2.6, 2.6, 2.6], {
		colour: teal,
		...glow(1, teal, Glow.lamp),
	});
	build.lamps.push({ at: world(0, base + tall, 0), colour: teal, reach: 90 });
	for (const [height, radius] of [
		[0.35, 16],
		[0.55, 12],
		[0.75, 8],
	] as const)
		ring(c, [0, base + tall * height, 0], radius, pick());
	// The other spires round it, each of its own kind.
	const spires: Point[] = [];
	const count = 9 + Math.floor(next() * 4);
	for (let i = 0; i < count; i++) {
		const a = (i / count) * Math.PI * 2 + between(next, -0.2, 0.2);
		const r = between(next, 18, 40);
		const x = Math.cos(a) * r;
		const z = Math.sin(a) * r;
		const foot = floor(x, z);
		const h = between(next, 28, 68) * (1 - r / 100);
		const tint = pick();
		const kind = next();
		if (kind < 0.3) {
			// A needle.
			out.put("cone", [x, foot, z], [4, h, 4], {
				colour: shell(),
				...glow(0.8, tint),
			});
		} else if (kind < 0.55) {
			// A stack of drums, narrower as it rises, the gaps between them lit.
			let at = foot;
			for (let k = 0; k < 4; k++) {
				const w = 7 * (1 - k * 0.18);
				out.put("cylinder", [x, at, z], [w, h / 4 - 0.8, w], {
					colour: shell(),
					...glow(0.55, tint, Glow.windows),
				});
				out.put("cylinder", [x, at + h / 4 - 0.8, z], [w * 0.7, 0.8, w * 0.7], {
					colour: tint,
					...glow(0.9, tint, Glow.lamp),
				});
				at += h / 4;
			}
		} else if (kind < 0.8) {
			// A bulb on a stem.
			out.put("cylinder", [x, foot, z], [1.6, h * 0.75, 1.6], {
				colour: shell(),
				...glow(0.6, tint),
			});
			const s = between(next, 7, 11);
			out.put("ball", [x, foot + h * 0.75 + s * 0.4, z], [s, s * 0.8, s], {
				colour: shell(),
				...glow(0.6, tint, Glow.windows),
			});
		} else {
			// A fork: two blades leaning apart.
			for (const lean of [-0.18, 0.18])
				out.put("cone", [x, foot, z], [3.4, h, 1.4], {
					turn: [a, 0, lean],
					colour: shell(),
					...glow(0.8, tint),
				});
		}
		out.put("cylinder", [x, foot - 0.4, z], [9, 0.8, 9], {
			colour: metal,
			...glow(0.6, tint),
		});
		spires.push([x, foot + h * 0.85, z]);
	}
	// Threads of light between neighbouring spires, high over the floor.
	for (let i = 0; i < spires.length; i++) {
		if (next() < 0.4) continue;
		const from = spires[i]!;
		const to = spires[(i + 1) % spires.length]!;
		out.rod(from, to, 0.35, { colour: teal, ...glow(1, pick(), Glow.lamp) });
	}
	// Discs hanging over the floor, their rims lit.
	const discs = 4 + Math.floor(next() * 3);
	const hanging: Point[] = [];
	for (let i = 0; i < discs; i++) {
		const a = next() * Math.PI * 2;
		const r = between(next, 14, 38);
		const x = Math.cos(a) * r;
		const z = Math.sin(a) * r;
		const at: Point = [x, floor(x, z) + between(next, 22, 48), z];
		const w = between(next, 9, 16);
		out.put("disc", at, [w, w * 0.16, w], {
			turn: [0, (next() - 0.5) * 0.2, (next() - 0.5) * 0.2],
			colour: shell(),
			...glow(0.9, pick()),
		});
		hanging.push(at);
	}
	// A glass sphere full of lights, half sunk in the floor.
	{
		const a = next() * Math.PI * 2;
		const x = Math.cos(a) * 26;
		const z = Math.sin(a) * 26;
		const foot = floor(x, z);
		for (let k = 0; k < 14; k++)
			out.put(
				"ball",
				[
					x + between(next, -6, 6),
					foot + between(next, 1, 9),
					z + between(next, -6, 6),
				],
				[1.2, 1.2, 1.2],
				{
					colour: amber,
					...glow(1, amber, Glow.lamp),
				},
			);
		out.put("ball", [x, foot, z], [26, 26, 26], {
			colour: [0.5, 0.62, 0.7],
			glass: true,
		});
		build.lamps.push({ at: world(x, foot + 6, z), colour: amber, reach: 60 });
	}
	// Lines of light over the floor: rings round the spire and spokes out to the edge.
	// A carpet of low lit buildings over the floor between the spires.
	for (let i = 0; i < 140; i++) {
		const a = next() * Math.PI * 2;
		const r = 9 + Math.sqrt(next()) * 35;
		const x = Math.cos(a) * r;
		const z = Math.sin(a) * r;
		const w = between(next, 1.6, 3.6);
		const h = between(next, 1.2, 6) * (1 - r / 60);
		out.put("box", [x, floor(x, z), z], [w, h, w * between(next, 0.7, 1.4)], {
			turn: [a, 0, 0],
			colour: shell(),
			...glow(0.6, pick(), Glow.windows),
		});
	}
	for (const r of [16, 28, 42])
		for (let k = 0; k < 36; k++) {
			const a0 = (k / 36) * Math.PI * 2;
			const a1 = ((k + 1) / 36) * Math.PI * 2;
			const p0: Point = [Math.cos(a0) * r, 0, Math.sin(a0) * r];
			const p1: Point = [Math.cos(a1) * r, 0, Math.sin(a1) * r];
			p0[1] = floor(p0[0], p0[2]) + 0.15;
			p1[1] = floor(p1[0], p1[2]) + 0.15;
			out.rod(p0, p1, 0.3, {
				colour: violet,
				...glow(0.8, violet, Glow.lamp),
				shape: "stick",
			});
		}
	for (let k = 0; k < 8; k++) {
		const a = (k / 8) * Math.PI * 2;
		for (let s = 8; s < 44; s += 4) {
			const p0: Point = [Math.cos(a) * s, 0, Math.sin(a) * s];
			const p1: Point = [Math.cos(a) * (s + 4), 0, Math.sin(a) * (s + 4)];
			p0[1] = floor(p0[0], p0[2]) + 0.15;
			p1[1] = floor(p1[0], p1[2]) + 0.15;
			out.rod(p0, p1, 0.25, {
				colour: teal,
				...glow(0.7, teal, Glow.lamp),
				shape: "stick",
			});
		}
	}
	build.lamps.push({ at: world(0, base + 4, 0), colour: violet, reach: 70 });
	// Lights always on the move: round the great spire at three heights, from spire to spire
	// along the threads, and up and down the spires.
	const round = (height: number, radius: number): Point[] =>
		Array.from({ length: 25 }, (_, k) => {
			const a = (k / 24) * Math.PI * 2;
			return world(
				Math.cos(a) * radius,
				base + height + Math.sin(a * 3) * 2,
				Math.sin(a) * radius,
			);
		});
	for (const [height, radius, ships] of [
		[tall * 0.3, 22, 4],
		[tall * 0.5, 17, 3],
		[tall * 0.7, 12, 3],
	] as const)
		for (let i = 0; i < ships; i++)
			build.movers.push({
				path: round(height, radius),
				speed: between(next, 4, 8),
				size: [2.2, 0.7, 0.9],
				colour: [0.7, 0.74, 0.78],
				emit: pick(),
				offset: i / ships + next() * 0.1,
			});
	for (let i = 0; i < spires.length && build.movers.length < 26; i++) {
		const from = spires[i]!;
		const to = hanging[i % hanging.length] ?? spires[(i + 3) % spires.length]!;
		build.movers.push({
			path: [world(...from), world(...to), world(...from)],
			speed: between(next, 5, 9),
			size: [1.6, 0.6, 0.7],
			colour: [0.7, 0.74, 0.78],
			emit: pick(),
			offset: next(),
		});
	}
	for (let i = 0; i < 4 && build.movers.length < 30; i++) {
		const s = spires[Math.floor(next() * spires.length)]!;
		build.movers.push({
			path: [
				world(s[0], floor(s[0], s[2]) + 2, s[2]),
				world(s[0], s[1], s[2]),
				world(s[0], floor(s[0], s[2]) + 2, s[2]),
			],
			speed: between(next, 3, 6),
			size: [1, 1.2, 1],
			colour: [0.7, 0.74, 0.78],
			emit: pick(),
			offset: next(),
		});
	}
}

/** A ring of light floating level round a point. */
function ring(c: Context, centre: Point, radius: number, colour: Rgb) {
	const pieces = 28;
	for (let k = 0; k < pieces; k++) {
		const a0 = (k / pieces) * Math.PI * 2;
		const a1 = ((k + 1) / pieces) * Math.PI * 2;
		c.out.rod(
			[
				centre[0] + Math.cos(a0) * radius,
				centre[1],
				centre[2] + Math.sin(a0) * radius,
			],
			[
				centre[0] + Math.cos(a1) * radius,
				centre[1],
				centre[2] + Math.sin(a1) * radius,
			],
			0.6,
			{ colour, glow: 1, emit: colour, pattern: Glow.lamp, pulse: k * 0.22 },
		);
	}
}
