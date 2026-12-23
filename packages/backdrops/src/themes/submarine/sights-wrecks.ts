import { hullWidth, vary, type Options } from "./parts";
import {
	wood,
	iron,
	sand,
	between,
	dwellers,
	overgrow,
	type Point,
	type Context,
} from "./sight-kit";

/** The oldest wreck: a sailing ship of the age of exploration (the warship and the alien ship have files of their own). */

/**
 * A wooden sailing ship of the age of exploration, centuries down, heeled over in the sand with
 * its guns and cargo. Below, its hull lies sunk in the sand and its hold is full of it; above,
 * the planking has rotted away to its ribs, with only some strakes left between them. Its sails
 * and rigging are long gone, its masts are stumps, its upper decks fallen in.
 */
export function galleon(c: Context) {
	const { out, next, floor, sight } = c;
	const length = between(next, 32, 38);
	const beam = length * 0.27;
	const depth = length * 0.18;
	const y = floor(0, 0) - depth * 0.3;
	const list = between(next, 0.3, 0.5) * (next() < 0.5 ? 1 : -1);
	const broken = 1 + Math.floor(next() * 2);
	const rot = between(next, 0.7, 0.95);
	const timber = (): Options => ({ colour: vary(wood, next), rot });
	/** The hull's half width at x, and how far its sides come in above the lower hull. */
	const half = (x: number) =>
		hullWidth(Math.min(1, Math.max(0, x / length + 0.5))) * beam;
	// The lower hull stands to here; above it, only ribs and what planks are left.
	const low = depth * 0.55;
	out.within(
		[0, y, 0],
		// Heeled over along its length, bow a little down or up.
		[between(next, -0.15, 0.15), list, between(next, -0.05, 0.08)],
		() => {
			out.put("hull", [0, 0, 0], [length, low, beam], timber());
			// The hold filled with sand.
			out.put(
				"box",
				[0, low * 0.9, 0],
				[length * 0.86, low * 0.12, beam * 0.8],
				{
					colour: sand,
				},
			);
			// The keelson and the stem and stern posts.
			out.rod([-length * 0.47, low, 0], [length * 0.47, low, 0], 0.6, timber());
			out.rod(
				[length * 0.5, low * 0.4, 0],
				[length * 0.56, depth * 1.05, 0],
				0.7,
				timber(),
			);
			out.rod(
				[-length * 0.5, low * 0.3, 0],
				[-length * 0.52, depth * 1.3, 0],
				0.8,
				timber(),
			);
			// The ribs, rising from the lower hull and curving in, many broken short.
			const ribs = Math.floor(length / 1.25);
			for (let k = 1; k < ribs; k++) {
				const x = -length * 0.47 + (k / ribs) * length * 0.94;
				const w = half(x);
				for (const side of [-1, 1]) {
					const roll = next();
					if (roll < 0.12) continue;
					const reach = roll < 0.45 ? between(next, 0.2, 0.7) : 1;
					const foot: Point = [x, low * 0.92, side * w * 0.98];
					const mid: Point = [x, low + (depth - low) * 0.5, side * w * 1.0];
					const top: Point = [x, depth * 1.02, side * w * 0.86];
					if (reach < 0.5) {
						out.rod(
							foot,
							[x, low + (mid[1] - low) * reach * 2, side * w],
							0.42,
							timber(),
						);
						continue;
					}
					out.rod(foot, mid, 0.45, timber());
					const end: Point = [
						x,
						mid[1] + (top[1] - mid[1]) * (reach - 0.5) * 2,
						mid[2] + (top[2] - mid[2]) * (reach - 0.5) * 2,
					];
					out.rod(mid, end, 0.38, timber());
				}
			}
			// What is left of the planking: strakes between the ribs, fewer the higher they are.
			const strakes = [0.62, 0.72, 0.82, 0.92];
			strakes.forEach((h, i) => {
				const py = depth * h;
				const keep = 0.75 - i * 0.17;
				for (let x = -length * 0.44; x < length * 0.42; x += 2.4) {
					if (next() > keep) continue;
					const w = half(x + 1.2);
					const lean = (py - low) / (depth - low);
					for (const side of [-1, 1]) {
						if (next() < 0.25) continue;
						out.put(
							"box",
							[x + 1.2, py, side * w * (1 - 0.12 * lean * lean) + side * 0.15],
							[2.5, 0.38, 0.18],
							{
								turn: [0, (next() - 0.5) * 0.08, side * 0.15 * lean],
								...timber(),
							},
						);
					}
				}
			});
			// Gun ports in the lower hull's top strake, the guns long fallen out.
			for (let x = -length * 0.3; x < length * 0.3; x += 2.3)
				for (const z of [-1, 1])
					out.put("box", [x, low * 0.78, z * half(x) * 0.98], [0.8, 0.7, 0.4], {
						colour: [0.08, 0.07, 0.06],
					});
			// Beams that carried the decks, a few still across.
			for (let k = 0; k < 9; k++) {
				const x = between(next, -length * 0.38, length * 0.38);
				const w = half(x) * 0.88;
				out.rod(
					[x, depth * 0.95, -w],
					[x + (next() - 0.5) * 1.5, depth * 0.95 - next() * 1.5, w],
					0.4,
					timber(),
				);
			}
			// The stern castle and forecastle down to their frames, a slab of deck slid askew.
			for (const [cx, span, rise] of [
				[-length * 0.4, length * 0.16, depth * 0.6],
				[length * 0.36, length * 0.12, depth * 0.35],
			] as const) {
				const w = half(cx) * 0.8;
				for (const [px, pz] of [
					[cx - span / 2, -w],
					[cx - span / 2, w],
					[cx + span / 2, -w],
					[cx + span / 2, w],
				] as const) {
					const stands = next() < 0.65;
					out.rod(
						[px, depth, pz],
						[
							px + (stands ? 0 : 1.5),
							depth + rise * (stands ? 1 : 0.5),
							pz * (stands ? 1 : 0.8),
						],
						0.45,
						timber(),
					);
				}
				out.put(
					"box",
					[cx, depth + rise * 0.55, 0],
					[span * 0.8, 0.35, w * 1.6],
					{
						turn: [
							(next() - 0.5) * 0.3,
							(next() - 0.5) * 0.3,
							between(next, 0.25, 0.45),
						],
						...timber(),
					},
				);
			}
			// Growth on the sand that fills the hold, upright though the hull lies heeled.
			for (let k = 0; k < (sight.deep ? 10 : 30); k++) {
				const x = between(next, -length * 0.42, length * 0.42);
				const z = between(next, -0.7, 0.7) * Math.min(half(x), beam * 0.4);
				out.upright([x, low * 1.02, z], () => overgrow(c, 0, 0, 0, 0, 1));
			}
			// The masts: stumps, snapped and splintered; no sail or rope is left.
			for (const x of [length * 0.24, 0, -length * 0.22]) {
				const h = between(next, 2, 7);
				out.put("cylinder", [x, low, 0], [0.9, depth - low + h, 0.9], timber());
				// Its top splintered.
				for (let k = 0; k < 3; k++)
					out.put(
						"cone",
						[x + (next() - 0.5) * 0.4, depth + h - 0.1, (next() - 0.5) * 0.4],
						[0.3, between(next, 0.5, 1.4), 0.3],
						{
							turn: [next() * 6, (next() - 0.5) * 0.5, (next() - 0.5) * 0.5],
							...timber(),
						},
					);
			}
		},
	);
	// What fell overboard: masts and yards, guns, barrels, an anchor, and a chest of coins.
	for (let i = 0; i < broken + 2; i++) {
		const x = between(next, -length * 0.3, length * 0.3);
		// On the side it heels toward.
		const z = Math.sign(list) * between(next, beam, beam + 5);
		out.put(
			"cylinder",
			[x, floor(x, z) + 0.3, z],
			[0.7, between(next, 8, 20), 0.7],
			{
				turn: [next() * 1.2 - 0.6, 0, Math.PI / 2],
				...timber(),
			},
		);
	}
	for (let i = 0; i < 6; i++) {
		const x = between(next, -length * 0.6, length * 0.6);
		const z = between(next, beam * 0.8, beam * 2.2) * (next() < 0.5 ? -1 : 1);
		out.put("cylinder", [x, floor(x, z) + 0.25, z], [0.5, 2.6, 0.5], {
			turn: [next() * 6, 0, Math.PI / 2],
			colour: vary(iron, next),
			rust: 0.8,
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
				rot,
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
			rust: 0.9,
		});
		out.rod([x - 1.6, y0 + 0.3, z - 1.4], [x - 1.6, y0 + 0.3, z + 1.4], 0.35, {
			colour: iron,
			rust: 0.9,
		});
	}
	{
		const x = -length * 0.62;
		const z = -beam * 1.1;
		const y0 = floor(x, z);
		out.put("box", [x, y0, z], [1.3, 0.8, 0.9], {
			turn: [0.3, 0, 0],
			colour: [0.42, 0.3, 0.2],
			rot,
		});
		out.put("box", [x - 0.4, y0 + 0.8, z], [1.3, 0.1, 0.9], {
			turn: [0.3, 0, 0.9],
			colour: [0.42, 0.3, 0.2],
			rot,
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
	// Fish about it: a shoal over it, others low along the side the boat passes.
	const way = -sight.side;
	dwellers(c, 140, 14, {
		open: [0, y + depth + 5, 0],
		among: [-length * 0.2, floor(0, 0) + 3, way * beam * 0.7],
		foot: [
			length * 0.15,
			floor(length * 0.15, way * beam) + 1.5,
			way * (beam * 0.5 + 3),
		],
		lights: [0, y + depth + 2, way * 3],
	});
}
