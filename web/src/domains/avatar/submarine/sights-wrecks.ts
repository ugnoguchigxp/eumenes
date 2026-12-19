import { Glow, vary } from "./parts";
import type { Rgb } from "./water";
import {
	wood,
	iron,
	steel,
	rust,
	teal,
	between,
	overgrow,
	type Point,
	type Context,
} from "./sight-kit";

/** The wrecks: a sailing ship of the age of exploration, a warship of the last world war, a ship from elsewhere. */

/** A wooden sailing ship of the age of exploration on its side in the sand, with its guns and cargo. */
export function galleon(c: Context) {
	const { out, next, floor, build, sight } = c;
	const length = between(next, 32, 38);
	const beam = length * 0.27;
	const depth = length * 0.18;
	const y = floor(0, 0) - depth * 0.3;
	const list = between(next, 0.3, 0.5) * (next() < 0.5 ? 1 : -1);
	const broken = 1 + Math.floor(next() * 2);
	out.within(
		[0, y, 0],
		[between(next, -0.15, 0.15), between(next, -0.05, 0.08), list],
		() => {
			out.put("hull", [0, 0, 0], [length, depth, beam], {
				colour: vary(wood, next),
			});
			out.put("box", [0, depth * 0.98, 0], [length * 0.88, 0.3, beam * 0.82], {
				colour: vary([0.46, 0.38, 0.28], next),
			});
			// The tall stern and the forecastle.
			out.put(
				"box",
				[-length * 0.38, depth * 0.95, 0],
				[length * 0.2, depth * 0.55, beam * 0.86],
				{ colour: vary(wood, next) },
			);
			out.put(
				"box",
				[-length * 0.42, depth * 1.5, 0],
				[length * 0.12, depth * 0.4, beam * 0.78],
				{ colour: vary(wood, next) },
			);
			out.put(
				"box",
				[length * 0.34, depth * 0.95, 0],
				[length * 0.14, depth * 0.35, beam * 0.7],
				{ colour: vary(wood, next) },
			);
			// Gun ports along both sides.
			for (let x = -length * 0.3; x < length * 0.3; x += 2.3)
				for (const z of [-1, 1])
					out.put("box", [x, depth * 0.62, z * beam * 0.47], [0.8, 0.7, 0.3], {
						colour: [0.08, 0.07, 0.06],
					});
			// Masts: some stand to a broken top, some to their yards with rags of sail.
			const masts = [length * 0.24, 0, -length * 0.22];
			const heights = [length * 0.75, length * 0.85, length * 0.62];
			const fallen = new Set<number>();
			while (fallen.size < broken) fallen.add(Math.floor(next() * 3));
			masts.forEach((x, i) => {
				const full = heights[i]!;
				const h = fallen.has(i) ? between(next, 3, 8) : full;
				out.put("cylinder", [x, depth, 0], [0.8, h, 0.8], {
					colour: vary(wood, next),
				});
				if (fallen.has(i)) return;
				for (const f of [0.55, 0.82]) {
					const span = beam * (f < 0.6 ? 1.5 : 1.1);
					out.rod(
						[x, depth + h * f, -span / 2],
						[x, depth + h * f, span / 2],
						0.35,
						{ colour: vary(wood, next) },
					);
					if (next() < 0.6)
						out.put(
							"box",
							[x + 0.3, depth + h * f - 2.6, (next() - 0.5) * span * 0.6],
							[0.04, 2.4, span * 0.22],
							{
								turn: [0, 0, (next() - 0.5) * 0.3],
								colour: [0.62, 0.58, 0.5],
								sway: 0.15,
								swayTop: -0.15,
							},
						);
				}
			});
		},
	);
	// What fell overboard: masts, guns, barrels, an anchor, and a chest of coins.
	for (let i = 0; i < broken; i++) {
		const x = between(next, -length * 0.3, length * 0.3);
		const z = -Math.sign(list) * between(next, beam, beam + 5);
		out.put(
			"cylinder",
			[x, floor(x, z) + 0.3, z],
			[0.7, between(next, 12, 20), 0.7],
			{
				turn: [next() * 1.2 - 0.6, 0, Math.PI / 2],
				colour: vary(wood, next),
			},
		);
	}
	for (let i = 0; i < 6; i++) {
		const x = between(next, -length * 0.6, length * 0.6);
		const z = between(next, beam * 0.8, beam * 2.2) * (next() < 0.5 ? -1 : 1);
		out.put("cylinder", [x, floor(x, z) + 0.25, z], [0.5, 2.6, 0.5], {
			turn: [next() * 6, 0, Math.PI / 2],
			colour: vary(iron, next),
		});
	}
	for (let i = 0; i < 9; i++) {
		const x = between(next, -length * 0.5, length * 0.5);
		const z = between(next, beam * 0.7, beam * 2) * (next() < 0.5 ? -1 : 1);
		const lying = next() < 0.5;
		out.put(
			"cylinder",
			[x, floor(x, z) + (lying ? 0.4 : 0), z],
			[0.8, 1.1, 0.8],
			{
				turn: [next() * 6, 0, lying ? Math.PI / 2 : 0],
				colour: vary([0.44, 0.34, 0.24], next),
			},
		);
	}
	{
		const x = length * 0.6;
		const z = beam;
		const y0 = floor(x, z);
		out.put("box", [x, y0, z], [0.4, 4, 0.4], {
			turn: [0, 0, 1.3],
			colour: iron,
		});
		out.rod([x - 1.6, y0 + 0.3, z - 1.4], [x - 1.6, y0 + 0.3, z + 1.4], 0.35, {
			colour: iron,
		});
	}
	{
		const x = -length * 0.62;
		const z = -beam * 1.1;
		const y0 = floor(x, z);
		out.put("box", [x, y0, z], [1.3, 0.8, 0.9], {
			turn: [0.3, 0, 0],
			colour: [0.42, 0.3, 0.2],
		});
		out.put("box", [x - 0.4, y0 + 0.8, z], [1.3, 0.1, 0.9], {
			turn: [0.3, 0, 0.9],
			colour: [0.42, 0.3, 0.2],
		});
		for (let i = 0; i < 30; i++) {
			const px = x + (next() - 0.3) * 3;
			const pz = z + (next() - 0.5) * 2.4;
			out.put("cylinder", [px, floor(px, pz) + 0.02, pz], [0.12, 0.03, 0.12], {
				turn: [next() * 6, next() * 0.4, 0],
				colour: [0.82, 0.68, 0.36],
				glow: 0.18,
				emit: [1, 0.85, 0.5],
			});
		}
	}
	overgrow(c, 0, y + depth, 0, length * 0.4, sight.deep ? 10 : 30);
	build.haunts.push({
		at: c.world(0, y + depth + 5, 0),
		radius: 10,
		count: sight.deep ? 0 : 140,
		reef: false,
	});
}

/**
 * A steel ship of the Second World War: a battleship, a destroyer or a transport, standing,
 * on its side or broken in two. Only the type's outline: no real ship is meant.
 */
export function warship(c: Context) {
	const { out, next, floor, sight } = c;
	const length = [150, 100, 120][sight.variant]!;
	const beam = [26, 11, 17][sight.variant]!;
	const depth = [12, 8, 11][sight.variant]!;
	const pose = sight.pose;
	const tone = (): Rgb =>
		next() < 0.35 ? vary(rust, next) : vary(steel, next);
	const turret = (
		x: number,
		d: number,
		forward: number,
		guns: number,
		height: number,
	) => {
		out.put("cylinder", [x, height, 0], [d, d * 0.32, d], { colour: tone() });
		out.put(
			"box",
			[x + forward * d * 0.2, height + 0.2, 0],
			[d * 0.7, d * 0.28, d * 0.8],
			{ colour: tone() },
		);
		for (let g = 0; g < guns; g++) {
			const z = (g - (guns - 1) / 2) * d * 0.22;
			out.rod(
				[x + forward * d * 0.5, height + d * 0.18, z],
				[x + forward * (d * 0.5 + d * 1.4), height + d * 0.2, z],
				d * 0.08,
				{ colour: iron },
			);
		}
	};
	const ship = (from: number, to: number) => {
		// One section of the ship (from and to as shares of its length, stern 0, bow 1).
		const middle = ((from + to) / 2 - 0.5) * length;
		const span = (to - from) * length;
		out.put("hull", [middle, 0, 0], [span, depth, beam], { colour: tone() });
		const has = (share: number) => share >= from && share <= to;
		const x = (share: number) => (share - 0.5) * length;
		const deck = depth;
		if (sight.variant === 0) {
			for (const s of [0.78, 0.69]) if (has(s)) turret(x(s), 11, 1, 3, deck);
			for (const s of [0.24, 0.15]) if (has(s)) turret(x(s), 11, -1, 3, deck);
			if (has(0.58)) {
				const bx = x(0.58);
				out.put("box", [bx, deck, 0], [16, 6, 13], { colour: tone() });
				out.put("box", [bx - 1, deck + 6, 0], [11, 6, 9], { colour: tone() });
				out.put("box", [bx - 1.5, deck + 12, 0], [7, 8, 6], { colour: tone() });
				out.put("box", [bx - 1.5, deck + 20, 0], [5, 3, 5], { colour: tone() });
				out.put("cylinder", [bx - 1.5, deck + 23, 0], [0.8, 12, 0.8], {
					colour: iron,
				});
			}
			if (has(0.45))
				out.put("cylinder", [x(0.45), deck + 4, 0], [6, 11, 7], {
					turn: [0, 0, 0.12],
					colour: tone(),
				});
			for (let k = 0; k < 6; k++) {
				const s = 0.32 + k * 0.05;
				if (!has(s)) continue;
				for (const z of [-1, 1]) {
					out.put("cylinder", [x(s), deck, z * beam * 0.36], [3, 1.2, 3], {
						colour: tone(),
					});
					out.rod(
						[x(s), deck + 0.8, z * beam * 0.36],
						[x(s) + 5, deck + 1, z * beam * 0.45],
						0.4,
						{ colour: iron },
					);
				}
			}
		} else if (sight.variant === 1) {
			for (const s of [0.84, 0.75]) if (has(s)) turret(x(s), 5, 1, 1, deck);
			for (const s of [0.16, 0.08]) if (has(s)) turret(x(s), 5, -1, 1, deck);
			if (has(0.66)) {
				out.put("box", [x(0.66), deck, 0], [11, 4, 8], { colour: tone() });
				out.put("box", [x(0.66) + 1, deck + 4, 0], [6, 3, 6], {
					colour: tone(),
				});
				out.put("cylinder", [x(0.66), deck + 7, 0], [0.5, 9, 0.5], {
					colour: iron,
				});
			}
			for (const s of [0.52, 0.42])
				if (has(s))
					out.put("cylinder", [x(s), deck, 0], [3.2, 7, 3.6], {
						turn: [0, 0, 0.15],
						colour: tone(),
					});
			if (has(0.3))
				for (let k = 0; k < 4; k++)
					out.rod(
						[x(0.3) - 3, deck + 1, (k - 1.5) * 0.9],
						[x(0.3) + 4, deck + 1, (k - 1.5) * 0.9],
						0.7,
						{ colour: iron },
					);
		} else {
			if (has(0.18)) {
				out.put("box", [x(0.18), deck, 0], [20, 8, 15], { colour: tone() });
				out.put("box", [x(0.16), deck + 8, 0], [12, 5, 12], { colour: tone() });
				out.put("cylinder", [x(0.12), deck + 8, 0], [5, 9, 5], {
					colour: tone(),
				});
			}
			for (const s of [0.34, 0.5, 0.66, 0.8])
				if (has(s))
					out.put("box", [x(s), deck, 0], [11, 1.6, 9], { colour: tone() });
			for (const s of [0.42, 0.73]) {
				if (!has(s)) continue;
				out.put("cylinder", [x(s), deck, 0], [1.2, 18, 1.2], { colour: iron });
				out.rod([x(s), deck + 4, 0], [x(s) + 12, deck + 10, 2], 0.5, {
					colour: iron,
				});
				out.rod([x(s), deck + 4, 0], [x(s) - 10, deck + 9, -2], 0.5, {
					colour: iron,
				});
			}
		}
		// Holes torn in the plating.
		for (let k = 0; k < 2; k++) {
			const s = from + (to - from) * next();
			out.put(
				"box",
				[x(s), depth * between(next, 0.2, 0.6), beam * 0.49],
				[between(next, 3, 7), between(next, 2, 4), 0.6],
				{ colour: [0.05, 0.05, 0.05] },
			);
		}
	};
	const y = floor(0, 0);
	if (pose === 2) {
		// Broken in two: the bow lies apart and askew, torn plates where it parted.
		const cut = between(next, 0.42, 0.58);
		out.within(
			[0, y - 2.5, 0],
			[between(next, -0.05, 0.05), 0.02, between(next, -0.12, 0.12)],
			() => ship(0, cut),
		);
		const gap = between(next, 6, 14);
		const bend = between(next, 0.18, 0.4) * (next() < 0.5 ? 1 : -1);
		const pivot = (cut - 0.5) * length;
		out.within(
			[pivot + gap, y - 2, Math.sin(bend) * 8],
			[bend, -0.05, between(next, 0.15, 0.3)],
			() => out.within([-pivot, 0, 0], [0, 0, 0], () => ship(cut, 1)),
		);
		for (let k = 0; k < 10; k++) {
			const px = pivot + between(next, -2, gap + 2);
			const pz = between(next, -beam, beam);
			out.put(
				"box",
				[px, floor(px, pz) + 0.3, pz],
				[between(next, 2, 6), 0.3, between(next, 1.5, 4)],
				{
					turn: [next() * 6, next() - 0.5, next() - 0.5],
					colour: tone(),
				},
			);
		}
	} else if (pose === 1) {
		out.within(
			[0, y + beam * 0.3, 0],
			[
				between(next, -0.05, 0.05),
				0,
				(next() < 0.5 ? 1 : -1) * between(next, 1.35, 1.5),
			],
			() => ship(0, 1),
		);
	} else {
		out.within([0, y - 2.2, 0], [0, 0.01, between(next, -0.12, 0.12)], () =>
			ship(0, 1),
		);
	}
	for (let k = 0; k < 24; k++) {
		const px = between(next, -length * 0.4, length * 0.4);
		const pz = between(next, -beam * 0.4, beam * 0.4);
		overgrow(c, px, y + depth, pz, 2, 1);
	}
}

/**
 * A ship from somewhere else, long sunk: a saucer crashed edge-first into the floor or a long
 * shell ploughed into it, silted and grown over. Its seams keep only a faint light and only a
 * few of its lamps still glow; the rest are dark.
 */
export function alien(c: Context) {
	const { out, next, floor, build, sight } = c;
	const y = floor(0, 0);
	const glow = {
		glow: 0.3,
		emit: teal,
		pattern: Glow.seams,
		pulse: next() * 6.3,
	};
	// Its metal under a skin of silt.
	const hull: Rgb = [0.4, 0.4, 0.38];
	const silt: Rgb = [0.34, 0.31, 0.26];
	if (sight.variant === 0) {
		const d = between(next, 30, 38);
		const yaw = next() * 6;
		const tilt = between(next, 0.32, 0.45);
		out.within(
			[0, y + d * 0.03, 0],
			[yaw, tilt, between(next, -0.12, 0.12)],
			() => {
				out.put("disc", [0, 0, 0], [d, d * 0.2, d], { colour: hull, ...glow });
				// The dome over its middle, broken open: the rim of glass left, and a dark hole.
				out.put("dome", [0, d * 0.07, 0], [d * 0.36, d * 0.12, d * 0.36], {
					colour: [0.5, 0.58, 0.62],
					glass: true,
				});
				// Standing just proud of the hull, so the hole shows through the broken glass.
				out.put("cylinder", [0, d * 0.092, 0], [d * 0.3, d * 0.014, d * 0.3], {
					colour: [0.1, 0.1, 0.11],
				});
				// A tear in the rim where it struck.
				out.put(
					"box",
					[0, -d * 0.01, d * 0.44],
					[d * 0.24, d * 0.09, d * 0.12],
					{
						turn: [0.3, 0, 0.1],
						colour: [0.08, 0.08, 0.09],
					},
				);
				const lights = 16;
				for (let k = 0; k < lights; k++) {
					const a = (k / lights) * Math.PI * 2;
					const alive = next() < 0.3;
					out.put(
						"ball",
						[Math.cos(a) * d * 0.47, -d * 0.02, Math.sin(a) * d * 0.47],
						[0.9, 0.5, 0.9],
						{
							colour: alive ? teal : [0.2, 0.24, 0.25],
							...(alive
								? { glow: 0.7, emit: teal, pattern: Glow.lamp, pulse: k * 1.3 }
								: {}),
						},
					);
				}
				// Legs folded under it, bent and broken.
				for (let k = 0; k < 3; k++) {
					const a = (k / 3) * Math.PI * 2 + 0.4;
					const foot: Point = [
						Math.cos(a) * d * 0.3,
						-d * 0.08,
						Math.sin(a) * d * 0.3,
					];
					const knee: Point = [
						Math.cos(a) * d * 0.36,
						-d * 0.13,
						Math.sin(a) * d * 0.36 + 1.5,
					];
					out.rod(foot, knee, 0.9, { colour: hull });
					out.rod(knee, [knee[0] + 2.5, knee[1] - 1.2, knee[2] - 1], 0.7, {
						colour: hull,
					});
				}
			},
		);
		// Glass from the dome, scattered round it.
		for (let k = 0; k < 10; k++) {
			const x = between(next, -d * 0.7, d * 0.7);
			const z = between(next, -d * 0.7, d * 0.7);
			out.put(
				"box",
				[x, floor(x, z) + 0.05, z],
				[between(next, 0.8, 2), 0.1, between(next, 0.6, 1.6)],
				{
					turn: [next() * 6, (next() - 0.5) * 0.6, (next() - 0.5) * 0.6],
					colour: [0.5, 0.6, 0.64],
					glass: true,
				},
			);
		}
		// Silt heaped against the low side, and growth on the hull.
		for (let k = 0; k < 6; k++) {
			const a = yaw - Math.PI / 2 + (k - 2.5) * 0.25;
			const x = Math.cos(a) * d * 0.45;
			const z = -Math.sin(a) * d * 0.45;
			const s = between(next, 2, 3.5);
			out.put("dome", [x, floor(x, z) - 0.3, z], [s * 1.8, s * 0.35, s], {
				turn: [a, 0, 0],
				colour: silt,
			});
		}
		overgrow(c, 0, y + d * 0.08, 0, d * 0.3, 8);
	} else {
		const length = between(next, 40, 50);
		out.within(
			[0, y + 2, 0],
			[
				between(next, -0.1, 0.1),
				between(next, -0.12, -0.05),
				between(next, -0.25, 0.25),
			],
			() => {
				out.put("ball", [0, 0, 0], [length, length * 0.2, length * 0.3], {
					colour: hull,
					...glow,
				});
				out.put(
					"ball",
					[length * 0.1, length * 0.08, 0],
					[length * 0.5, length * 0.12, length * 0.2],
					{ colour: [0.56, 0.6, 0.64], ...glow, glow: 0.25 },
				);
				for (const side of [-1, 1]) {
					let last: Point = [-length * 0.1, 0, side * length * 0.12];
					for (let k = 1; k <= 5; k++) {
						const q: Point = [
							-length * 0.1 - k * 2.6,
							Math.sin(k * 0.6) * 2,
							side * (length * 0.12 + k * 2.4),
						];
						out.rod(last, q, 1.6 - k * 0.2, {
							colour: hull,
							...glow,
							glow: 0.2,
						});
						last = q;
					}
				}
				// A row of lamps along each side, most of them dark now.
				for (let k = 0; k < 9; k++)
					for (const side of [-1, 1]) {
						const alive = next() < 0.3;
						out.put(
							"ball",
							[length * (0.3 - k * 0.07), length * 0.03, side * length * 0.14],
							[0.8, 0.5, 0.4],
							{
								colour: alive ? teal : [0.2, 0.24, 0.25],
								...(alive
									? {
											glow: 0.7,
											emit: teal,
											pattern: Glow.lamp,
											pulse: k * 0.7,
										}
									: {}),
							},
						);
					}
				// The engines, cold and dark.
				for (const z of [-3, 3])
					out.put("cylinder", [-length * 0.5, 0, z], [3, 4, 3], {
						turn: [0, 0, Math.PI / 2],
						colour: [0.26, 0.27, 0.28],
					});
			},
		);
		for (let k = 0; k < 5; k++) {
			const x = (k - 2) * length * 0.18;
			const z = length * 0.17 * (k % 2 ? 1 : -1);
			const s = between(next, 2.5, 4);
			out.put("dome", [x, floor(x, z) - 0.3, z], [s * 1.8, s * 0.35, s], {
				turn: [next() * 6, 0, 0],
				colour: silt,
			});
		}
		overgrow(c, 0, y + length * 0.1, 0, length * 0.3, 8);
	}
	// Plates torn off along the furrow behind it.
	for (let k = 0; k < 16; k++) {
		const x = -between(next, 10, 60);
		const z = (next() - 0.5) * 10;
		out.put(
			"box",
			[x, floor(x, z) + 0.2, z],
			[between(next, 1, 3.5), 0.2, between(next, 0.8, 2.5)],
			{
				turn: [next() * 6, next() - 0.5, next() - 0.5],
				colour: hull,
			},
		);
	}
	build.lamps.push({ at: c.world(0, y + 6, 0), colour: teal, reach: 26 });
}
