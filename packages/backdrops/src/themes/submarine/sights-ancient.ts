import { Glow, vary, type Options } from "./parts";
import {
	stone,
	teal,
	between,
	dwellers,
	fromWay,
	lowOver,
	overgrow,
	type Context,
	type Point,
} from "./sight-kit";

/**
 * A city of old under the sea: an avenue of fluted columns on their bases, capped and carrying
 * the beams between them where two still stand, others broken off or fallen into their drums;
 * a gate of stepped towers where the avenue begins, an arch of wedged stones over it, statues,
 * jars, and at its far end a temple under its gabled roof or a stepped pyramid with its stair.
 * A sleeping city's carvings glow.
 */
export function ancient(c: Context) {
	const { out, next, floor, sight } = c;
	const glowing = sight.sleeping;
	const carving = (strength: number): Options =>
		glowing
			? {
					glow: strength,
					emit: teal,
					pattern: Glow.carvings,
					pulse: next() * 6.3,
				}
			: {};
	const rock = () => vary(stone, next);
	// Paving stones along the avenue, some gone and some tilted.
	for (let x = -38; x <= 38; x += 2.1)
		for (let z = -4; z <= 4; z += 2.1) {
			if (next() < 0.25) continue;
			out.put("box", [x, floor(x, z) - 0.2, z], [1.9, 0.4, 1.9], {
				turn: [next() * 0.1, (next() - 0.5) * 0.12, (next() - 0.5) * 0.12],
				colour: rock(),
			});
		}
	// Columns both sides of the avenue: standing, broken, fallen. All stood as high once.
	const D = 1.2;
	const H = between(next, 6.5, 7.5);
	for (const z of [-6.5, 6.5]) {
		let standing: { x: number; top: number } | null = null;
		for (let x = -34; x <= 34; x += 5) {
			const y = floor(x, z);
			const roll = next();
			if (roll < 0.15) {
				fallen(c, x, y, z, D, H);
				standing = null;
				continue;
			}
			const whole = roll >= 0.45;
			const h = whole ? H : between(next, 1.5, 4);
			const top = column(c, x, y, z, D, h, whole, carving(0.35));
			if (whole && standing && next() < 0.75)
				beam(c, standing.x, x, Math.min(standing.top, top), z, carving(0.4));
			standing = whole ? { x, top } : null;
			overgrow(c, x, top, z, D * 0.3, sight.deep ? 1 : 3);
		}
	}
	// The gate where the avenue begins: two stepped towers and the lintel between them.
	{
		const x = -40;
		const y = floor(x, 0);
		for (const z of [-5.5, 5.5]) {
			let at = y;
			for (const [w, h] of [
				[3.2, 4],
				[2.7, 3.5],
				[2.3, 3],
			] as const) {
				out.put("box", [x, at, z], [w, h, w], {
					colour: rock(),
					...carving(0.5),
				});
				out.put("box", [x, at + h - 0.3, z], [w + 0.3, 0.3, w + 0.3], {
					colour: rock(),
				});
				at += h;
			}
		}
		const top = y + 10.5;
		out.put("box", [x, top - 1.4, 0], [2.4, 1.4, 13.5], {
			colour: rock(),
			...carving(0.6),
		});
		out.put("box", [x, top, 0], [2.9, 0.5, 14.4], { colour: rock() });
		// The teeth under the cornice.
		for (let k = -12; k <= 12; k++)
			out.put("box", [x + 1.3, top - 0.25, k * 0.55], [0.3, 0.25, 0.28], {
				colour: rock(),
			});
	}
	// An arch over the avenue: wedged stones round it, the key at the top, on piers with caps.
	{
		const x = 12;
		const y = floor(x, 0);
		const spring = 5.4;
		const radius = 6;
		const stones = 13;
		for (let k = 0; k < stones; k++) {
			const a = ((k + 0.5) / stones) * Math.PI;
			const key = k === (stones - 1) / 2;
			const size = key ? 1.9 : 1.6;
			out.put(
				"box",
				[x, y + spring + Math.sin(a) * radius - size / 2, Math.cos(a) * radius],
				[2, size, ((Math.PI * radius) / stones) * 0.94],
				{
					turn: [0, a - Math.PI / 2, 0],
					colour: rock(),
					...(key ? carving(0.6) : {}),
				},
			);
		}
		for (const z of [-6, 6]) {
			out.put("box", [x, y, z], [2.4, 0.6, 2.4], { colour: rock() });
			out.put("box", [x, y + 0.6, z], [1.8, spring - 1.2, 1.8], {
				colour: rock(),
				...carving(0.3),
			});
			out.put("box", [x, y + spring - 0.6, z], [2.3, 0.6, 2.3], {
				colour: rock(),
			});
		}
	}
	// The temple (on its steps, under its gable) or a stepped pyramid with its stair, at the far end.
	const far =
		sight.variant % 2 === 0 ? pyramid(c, 66, carving) : temple(c, 66, carving);
	// Fish about it: shoals by the far end and among the columns, others low by the stones.
	const way = -sight.side;
	// Those low and those in the dark keep near the boat's way, where its lamps reach.
	const lit = fromWay(c, 12);
	dwellers(c, 160, 16, {
		open: far,
		among: [-8, floor(-8, 0) + 3, way * 5],
		foot: lowOver(c, -6, fromWay(c, 8), 4),
		lights: [12, floor(12, lit) + 5, lit],
	});
	// Ruined walls of houses beyond the columns: courses of blocks, the top ones gone.
	const walls = 8 + Math.floor(next() * 6);
	for (let i = 0; i < walls; i++) {
		const x = between(next, -34, 34);
		const z = (next() < 0.5 ? -1 : 1) * between(next, 13, 26);
		const y = floor(x, z);
		const w = between(next, 4, 10);
		const yaw = next() * 3.2;
		out.within([x, y - 0.3, z], [yaw, 0, 0], () => {
			const courses = 1 + Math.floor(next() * 5);
			/** The blocks of the top course, where growth takes hold. */
			const tops: number[] = [];
			for (let k = 0; k < courses; k++) {
				const left = w * (1 - k * 0.12 * next());
				for (let s = -left / 2; s < left / 2 - 0.4; s += 1.6) {
					if (k > 0 && next() < 0.15) continue;
					const bx = s + (k % 2) * 0.8 + 0.4;
					out.put("box", [bx, k * 0.9, 0], [1.5, 0.86, 1.1], {
						colour: rock(),
						...carving(0.2),
					});
					if (k === courses - 1) tops.push(bx);
				}
			}
			const top = (courses - 1) * 0.9 + 0.86;
			for (let k = 0; k < (sight.deep ? 1 : 4) && tops.length; k++) {
				const bx = tops[Math.floor(next() * tops.length)]!;
				overgrow(c, bx + (next() - 0.5) * 1.1, top, (next() - 0.5) * 0.8, 0, 1);
			}
		});
	}
	// Statues on their pedestals, one still whole, the others broken.
	for (let i = 0; i < 3; i++) {
		const x = -24 + i * 22 + between(next, -3, 3);
		const z = (i % 2 ? 1 : -1) * 10;
		const y = floor(x, z);
		statue(c, x, y, z, next() < 0.5, carving(0.4));
	}
	// Jars spilled about the avenue, standing, lying and half sunk.
	for (let i = 0; i < 16; i++) {
		const x = between(next, -34, 34);
		const z = (next() < 0.5 ? -1 : 1) * between(next, 2, 11);
		const s = between(next, 0.9, 1.5);
		const lying = next() < 0.5;
		out.put(
			"amphora",
			[x, floor(x, z) - (lying ? 0.05 : next() * 0.4), z],
			[s, s, s],
			{
				turn: [next() * 6, 0, lying ? Math.PI / 2 - 0.2 : (next() - 0.5) * 0.3],
				colour: vary([0.62, 0.44, 0.32], next),
			},
		);
	}
}

/** A standing column, whole or broken; gives the height of its top. */
function column(
	c: Context,
	x: number,
	y: number,
	z: number,
	D: number,
	h: number,
	whole: boolean,
	glow: Options,
) {
	const { out, next } = c;
	const rock = () => vary(stone, next);
	out.put("box", [x, y, z], [D * 1.6, 0.35, D * 1.6], { colour: rock() });
	out.put("base", [x, y + 0.35, z], [D, D, D], { colour: rock() });
	const foot = y + 0.35 + 0.34 * D;
	// A ruin's column leans a little.
	const lean: [number, number, number] = [
		0,
		(next() - 0.5) * 0.05,
		(next() - 0.5) * 0.05,
	];
	out.put("fluted", [x, foot, z], [D, h, D], {
		colour: rock(),
		turn: lean,
		...glow,
	});
	if (!whole) {
		// The break: a drum knocked askew on top, and its pieces at the foot.
		if (next() < 0.6)
			out.put(
				"fluted",
				[x + 0.1, foot + h - 0.1, z],
				[D * 0.86, between(next, 0.4, 0.9), D * 0.86],
				{
					turn: [next() * 6, (next() - 0.5) * 0.5, (next() - 0.5) * 0.5],
					colour: rock(),
				},
			);
		out.put(
			"fluted",
			[x + 2.5, y + D * 0.4, z + (next() - 0.5) * 2],
			[D * 0.86, 1.4, D * 0.86],
			{
				turn: [(next() - 0.5) * 0.6, 0, Math.PI / 2],
				colour: rock(),
			},
		);
		return foot + h;
	}
	const top = foot + h * 0.995;
	out.put("capital", [x, top, z], [D, D, D], { colour: rock() });
	out.put("box", [x, top + 0.46 * D, z], [D * 1.45, 0.18 * D, D * 1.45], {
		colour: rock(),
	});
	return top + 0.64 * D;
}

/** A column fallen in its drums, in a row on the floor, its capital beside them. */
function fallen(
	c: Context,
	x: number,
	y: number,
	z: number,
	D: number,
	H: number,
) {
	const { out, next } = c;
	const rock = () => vary(stone, next);
	out.put("box", [x, y, z], [D * 1.6, 0.35, D * 1.6], { colour: rock() });
	out.put("base", [x, y + 0.35, z], [D, D, D], { colour: rock() });
	const yaw = (next() - 0.5) * 0.8;
	const drums = 4;
	const length = H / drums;
	for (let k = 0; k < drums; k++) {
		const along = 1.2 + k * (length + 0.15) + next() * 0.3;
		out.within(
			[
				x + Math.sin(yaw) * along,
				y + D * 0.42,
				z + Math.sign(z) * Math.cos(yaw) * along,
			],
			[yaw, 0, 0],
			() =>
				out.put("fluted", [0, 0, 0], [D, length, D], {
					turn: [(next() - 0.5) * 0.3, Math.sign(z) * (Math.PI / 2), 0],
					colour: rock(),
				}),
		);
	}
	const end = 1.6 + drums * (length + 0.15);
	out.put(
		"capital",
		[x + Math.sin(yaw) * end, y, z + Math.sign(z) * Math.cos(yaw) * end],
		[D, D, D],
		{
			turn: [next() * 6, 0, 0.6],
			colour: rock(),
		},
	);
}

/** The beam between two standing columns: its plain lower face, the frieze and the cornice. */
function beam(
	c: Context,
	x0: number,
	x1: number,
	top: number,
	z: number,
	glow: Options,
) {
	const { out, next } = c;
	const rock = () => vary(stone, next);
	const mid = (x0 + x1) / 2;
	const length = x1 - x0 + 1.6;
	out.put("box", [mid, top, z], [length, 0.7, 1.5], { colour: rock() });
	out.put("box", [mid, top + 0.7, z], [length, 0.7, 1.4], {
		colour: rock(),
		...glow,
	});
	// The frieze's grooved blocks, facing the avenue.
	for (let k = 0; k < 9; k++)
		out.put(
			"box",
			[x0 - 0.4 + (k / 8) * (x1 - x0 + 0.8), top + 0.7, z - Math.sign(z) * 0.7],
			[0.36, 0.7, 0.08],
			{ colour: vary(stone, next, 0.03) },
		);
	out.put("box", [mid, top + 1.4, z], [length + 0.4, 0.3, 1.9], {
		colour: rock(),
	});
}

/** A temple on three steps: columns all round its hall, the beams on them and a gabled roof. */
function temple(
	c: Context,
	x: number,
	carving: (strength: number) => Options,
): Point {
	const { out, build, next, floor, sight } = c;
	const rock = () => vary(stone, next, 0.05);
	const y = floor(x, 0) - 0.5;
	const L = 22;
	const W = 14;
	for (let k = 0; k < 3; k++)
		out.put("box", [x, y + k * 0.6, 0], [L + 3 - k, 0.6, W + 3 - k], {
			colour: rock(),
			...carving(0.2),
		});
	const floorY = y + 1.8;
	out.put("box", [x, floorY, 0], [L - 6, 6, W - 6], {
		colour: rock(),
		...carving(0.6),
	});
	const D = 1.1;
	const h = 6;
	let top = floorY;
	for (let i = 0; i <= 7; i++)
		for (let j = 0; j <= 4; j++) {
			if (i !== 0 && i !== 7 && j !== 0 && j !== 4) continue;
			const cx = x - L / 2 + 1 + (i / 7) * (L - 2);
			const cz = -W / 2 + 1 + (j / 4) * (W - 2);
			// Two of them are down.
			if ((i * 5 + j) % 11 === 3) {
				fallen(c, cx, floorY, cz, D, h);
				continue;
			}
			top = column(c, cx, floorY, cz, D, h, true, {});
		}
	out.put("box", [x, top, 0], [L, 1.2, W], { colour: rock(), ...carving(0.4) });
	out.put("box", [x, top + 1.2, 0], [L + 0.6, 0.35, W + 0.6], {
		colour: rock(),
	});
	// The roof's two slopes meet at the ridge; the gables at the ends are stepped stone.
	const roofY = top + 1.55;
	const pitch = 0.3;
	for (const side of [-1, 1])
		out.put(
			"box",
			[x, roofY + Math.sin(pitch) * (W / 4), side * (W / 4)],
			[L + 0.6, 0.35, W / 2 / Math.cos(pitch) + 0.3],
			{
				turn: [0, side * pitch, 0],
				colour: rock(),
			},
		);
	for (const end of [-1, 1])
		for (let k = 0; k < 4; k++)
			out.put(
				"box",
				[x + end * (L / 2 - 0.3), roofY + k * 0.5, 0],
				[0.4, 0.5, W * (1 - (k + 0.5) / 4.2)],
				{
					colour: rock(),
					...carving(0.5),
				},
			);
	if (sight.sleeping)
		build.lamps.push({ at: c.world(x, top + 3, 0), colour: teal, reach: 38 });
	return [x - 6, top * 0.7, 0];
}

/** A stepped pyramid with a stair up its face to the shrine on top. */
function pyramid(
	c: Context,
	x: number,
	carving: (strength: number) => Options,
): Point {
	const { out, build, next, floor, sight } = c;
	const rock = () => vary(stone, next, 0.05);
	const y = floor(x, 0) - 0.5;
	const steps = 9;
	const width = 24;
	for (let k = 0; k < steps; k++) {
		const w = width * (1 - k / (steps + 1));
		out.put("box", [x, y + k * 1.8, 0], [w, 1.8, w], {
			colour: rock(),
			...carving(0.3),
		});
		out.put("box", [x, y + k * 1.8 + 1.6, 0], [w + 0.3, 0.2, w + 0.3], {
			colour: rock(),
		});
	}
	const top = y + steps * 1.8;
	// The stair up the face toward the avenue, between its two walls.
	const rise = top - y;
	const run = (width / 2) * (1 - 1 / (steps + 1));
	for (let k = 0; k < 24; k++) {
		const s = k / 24;
		out.put(
			"box",
			[x - width / 2 - 1 + s * run, y + s * rise, 0],
			[1.4, rise / 24 + 0.1, 4],
			{ colour: rock() },
		);
	}
	for (const z of [-2.4, 2.4])
		out.put(
			"box",
			[x - width / 2 - 1 + run / 2, y + rise / 2 - 0.7, z],
			[Math.hypot(run, rise), 1.4, 0.8],
			{
				turn: [0, 0, Math.atan2(rise, run)],
				colour: rock(),
			},
		);
	out.put("box", [x, top, 0], [5, 4, 5], { colour: rock(), ...carving(0.7) });
	out.put("box", [x - 2.45, top, 0], [0.2, 2.6, 1.6], {
		colour: [0.14, 0.13, 0.12],
	});
	out.put("box", [x, top + 4, 0], [5.8, 0.5, 5.8], { colour: rock() });
	if (sight.sleeping)
		build.lamps.push({ at: c.world(x, top + 3, 0), colour: teal, reach: 38 });
	return [x - 6, top * 0.7, 0];
}

/** A statue on its pedestal: a robed figure, whole or with its head and arm gone. */
function statue(
	c: Context,
	x: number,
	y: number,
	z: number,
	whole: boolean,
	glow: Options,
) {
	const { out, next } = c;
	const rock = () => vary(stone, next);
	out.put("box", [x, y, z], [2.6, 0.5, 2.6], { colour: rock() });
	out.put("box", [x, y + 0.5, z], [2.2, 2.2, 2.2], { colour: rock(), ...glow });
	out.put("box", [x, y + 2.7, z], [2.5, 0.35, 2.5], { colour: rock() });
	const foot = y + 3.05;
	out.within([x, foot, z], [next() * 6, 0, 0], () => {
		// The robe falls in folds to the feet; the body above it, then the head.
		out.put("fluted", [0, 0, 0], [1.05, 2.1, 0.75], { colour: rock() });
		out.put("ball", [0, 2.55, 0], [0.95, 1.4, 0.6], { colour: rock() });
		// Shoulders, an arm down at the side.
		out.put("ball", [0, 3.15, 0], [1.15, 0.45, 0.55], { colour: rock() });
		out.rod([0.5, 3.2, 0], [0.62, 2.1, 0.12], 0.22, { colour: rock() });
		if (whole) {
			// The other arm raised, holding something up; the neck and the head.
			out.rod([-0.5, 3.2, 0], [-0.62, 4.3, 0.2], 0.2, { colour: rock() });
			out.put("ball", [-0.64, 4.45, 0.22], [0.36, 0.36, 0.36], {
				colour: rock(),
			});
			out.put("cylinder", [0, 3.3, 0], [0.24, 0.3, 0.24], { colour: rock() });
			out.put("ball", [0, 3.85, 0], [0.5, 0.64, 0.56], { colour: rock() });
		}
	});
	if (!whole)
		out.put("ball", [x + 2.2, y + 0.25, z + 0.6], [0.5, 0.64, 0.56], {
			turn: [next() * 6, 0, 1.2],
			colour: rock(),
		});
}
