import { floorAt, heightAt, VOLCANO, type Floor, type Ground } from "./ground";
import { random } from "./noise";
import { Glow, Parts, vary } from "./parts";
import type { Sight } from "./dive";
import { ancient } from "./sights-ancient";
import { abyss } from "./sights-abyss";
import { city } from "./sights-city";
import { alien } from "./sights-alien";
import { warship } from "./sights-warship";
import { galleon } from "./sights-wrecks";
import {
	stone,
	wood,
	iron,
	rust,
	lava,
	frameOf,
	between,
	coralColours,
	glassColour,
	lilyColours,
	type Point,
	type Build,
	type Context,
} from "./sight-kit";
import type { Rgb } from "./optics/kinds";

/**
 * Each sight on the floor, put together from the unit shapes by its own number: the same
 * number always builds the same city, wreck or volcano, and no two numbers build quite the same.
 * Nothing is copied from a real place or ship: no names, flags, hull numbers or legible letters.
 */

export type { Build, Haunt, Lamp, Mover, Source } from "./sight-kit";

export function buildSight(sight: Sight): Build {
	const out = new Parts();
	const build: Build = {
		parts: out.list,
		movers: [],
		sources: [],
		haunts: [],
		lamps: [],
	};
	const next = random(sight.seed);
	const { at, yaw } = frameOf(sight);
	const [ax, az] = sight.axis;
	/** The floor's height above the base at a point of the sight's frame. */
	const floor = (x: number, z: number) =>
		heightAt(sight.ground, at[0] + ax * x - az * z, at[2] + az * x + ax * z);
	/** A point of the sight's frame in the world. */
	const world = (x: number, y: number, z: number): Point => [
		at[0] + ax * x - az * z,
		at[1] + y,
		at[2] + az * x + ax * z,
	];
	const context: Context = { out, build, next, floor, world, sight };
	out.within(at, [yaw, 0, 0], () => builders[sight.kind](context));
	return build;
}

const builders: Record<Sight["kind"], (c: Context) => void> = {
	city,
	ancient,
	abyss,
	galleon,
	warship,
	alien,
	volcano,
	reef,
};

/** A volcano on the deep floor: molten rock in its crater, pillow lava, and chimneys smoking at its foot. */
function volcano(c: Context) {
	const { out, next, floor, build, world } = c;
	const crater = floor(0, 0);
	out.put(
		"cylinder",
		[0, crater + 0.3, 0],
		[VOLCANO.crater * 1.2, 0.6, VOLCANO.crater * 1.2],
		{
			colour: [0.3, 0.16, 0.1],
			glow: 0.95,
			emit: lava,
			pattern: Glow.lava,
			pulse: 0,
		},
	);
	build.lamps.push({ at: world(0, crater + 8, 0), colour: lava, reach: 70 });
	build.sources.push({
		at: world(0, crater + 1, 0),
		kind: "bubbles",
		spread: VOLCANO.crater * 0.5,
	});
	// Pillow lava down its sides.
	for (let i = 0; i < 70; i++) {
		const a = next() * Math.PI * 2;
		const r = between(next, VOLCANO.crater + 2, VOLCANO.foot - 4);
		const x = Math.cos(a) * r;
		const z = Math.sin(a) * r;
		const s = between(next, 1, 2.6);
		out.put("ball", [x, floor(x, z) + s * 0.15, z], [s * 1.5, s * 0.7, s], {
			turn: [next() * 6, 0, 0],
			colour: vary([0.16, 0.15, 0.15], next),
			...(r < 30 && next() < 0.25
				? { glow: 0.35, emit: lava, pattern: Glow.lava, pulse: next() * 6 }
				: {}),
		});
	}
	// Chimneys on the flank, smoking black, with tube worms and crabs about them: inside the
	// boat's round, so that its way in and out passes none of them.
	const chimneys = 4 + Math.floor(next() * 4);
	for (let i = 0; i < chimneys; i++) {
		const a = (i / chimneys) * Math.PI * 1.5 + next() * 0.4;
		const r = between(next, 30, 36);
		const x = Math.cos(a) * r;
		const z = Math.sin(a) * r;
		const y = floor(x, z);
		let h = 0;
		const pieces = 3 + Math.floor(next() * 3);
		for (let k = 0; k < pieces; k++) {
			const w = 2.4 - k * 0.35;
			const piece = between(next, 1.4, 2.6);
			out.put(
				"cylinder",
				[x + (next() - 0.5) * 0.3, y + h, z + (next() - 0.5) * 0.3],
				[w, piece, w * 0.9],
				{
					colour: vary(k % 2 ? [0.32, 0.24, 0.2] : [0.5, 0.44, 0.36], next),
				},
			);
			h += piece;
		}
		// The drawing has room for four sources: the crater's bubbles and three chimneys' smoke.
		if (i < 3)
			build.sources.push({
				at: world(x, y + h, z),
				kind: "smoke",
				spread: 0.4,
			});
		for (let k = 0; k < 30; k++) {
			const px = x + (next() - 0.5) * 5;
			const pz = z + (next() - 0.5) * 5;
			const py = floor(px, pz);
			const tall = between(next, 0.5, 1.5);
			out.rod([px, py, pz], [px, py + tall, pz], 0.09, {
				colour: [0.9, 0.88, 0.82],
				sway: 0.01,
				swayTop: 0.12,
			});
			out.put("ball", [px, py + tall, pz], [0.18, 0.24, 0.18], {
				colour: [0.84, 0.32, 0.3],
				sway: 0.12,
			});
		}
		for (let k = 0; k < 8; k++) {
			const px = x + (next() - 0.5) * 7;
			const pz = z + (next() - 0.5) * 7;
			out.put("ball", [px, floor(px, pz) + 0.06, pz], [0.3, 0.12, 0.24], {
				turn: [next() * 6, 0, 0],
				colour: [0.86, 0.84, 0.78],
			});
		}
	}
}

/** A coral reef in bright shallow water, and past it a forest of kelp reaching for the surface. */
function reef(c: Context) {
	const { out, next, floor, build, sight } = c;
	const pick = <T>(list: readonly T[]) =>
		list[Math.floor(next() * list.length)]!;
	const colonies = 110 + Math.floor(next() * 40);
	for (let i = 0; i < colonies; i++) {
		const x = between(next, -26, 26);
		const z = between(next, -9, 9) + Math.sin(x * 0.2) * 2;
		const y = floor(x, z);
		const colour = vary(pick(coralColours), next);
		const kind = next();
		if (kind < 0.22) staghorn(c, [x, y, z], colour);
		else if (kind < 0.34) {
			// Table coral: flat plates on a short stem, one above another.
			const w = between(next, 1.6, 3.2);
			out.put("cylinder", [x, y, z], [0.32, 0.8, 0.32], { colour });
			out.put("disc", [x, y + 0.86, z], [w, 0.16, w * 0.9], { colour });
			if (next() < 0.5)
				out.put(
					"disc",
					[x + w * 0.2, y + 0.55, z - w * 0.15],
					[w * 0.6, 0.12, w * 0.55],
					{
						colour: vary(colour, next),
					},
				);
		} else if (kind < 0.56) {
			// A massive coral mound, its furrows winding over it.
			const r = between(next, 0.9, 2.4);
			out.put("brain", [x, y - r * 0.08, z], [r * 2, r * 1.4, r * 1.8], {
				turn: [next() * 6, (next() - 0.5) * 0.2, 0],
				colour,
			});
		} else if (kind < 0.68) {
			// A sea fan, turned across the current that feeds it.
			const size = between(next, 1.4, 2.8);
			out.put("fan", [x, y, z], [size, size, size], {
				turn: [(next() - 0.5) * 0.8, 0, (next() - 0.5) * 0.2],
				colour,
				sway: 0.01,
				swayTop: 0.12,
			});
		} else if (kind < 0.78) {
			// A cluster of tube sponges.
			const tint = vary(pick(spongeColours), next);
			const tubes = 3 + Math.floor(next() * 4);
			for (let k = 0; k < tubes; k++) {
				const h = between(next, 0.7, 2.2);
				const w = between(next, 0.32, 0.6);
				out.put(
					"tube",
					[x + (next() - 0.5) * 0.9, y - 0.05, z + (next() - 0.5) * 0.9],
					[w, h, w],
					{
						turn: [0, (next() - 0.5) * 0.3, (next() - 0.5) * 0.3],
						colour: vary(tint, next, 0.05),
					},
				);
			}
		} else if (kind < 0.88) {
			// Anemones, their crowns of tentacles swaying.
			const count = 1 + Math.floor(next() * 3);
			for (let k = 0; k < count; k++) {
				const s = between(next, 0.8, 1.5);
				out.put(
					"anemone",
					[x + (next() - 0.5) * 1.2, y, z + (next() - 0.5) * 1.2],
					[s, s, s],
					{
						turn: [next() * 6, 0, 0],
						colour: vary(pick(anemoneColours), next),
						sway: 0,
						swayTop: 0.3,
					},
				);
			}
		} else {
			// Soft weed in a tuft.
			for (let k = 0; k < 7; k++) {
				const h = between(next, 0.5, 1.2);
				out.put(
					"frond",
					[x + (next() - 0.5) * 0.6, y, z + (next() - 0.5) * 0.6],
					[0.6, h, 1],
					{
						turn: [next() * 6, (next() - 0.5) * 0.5, (next() - 0.5) * 0.5],
						colour: vary([0.5, 0.56, 0.32], next),
						sway: 0,
						swayTop: 0.35,
					},
				);
			}
		}
	}
	// Starfish and urchins on the sand between.
	for (let i = 0; i < 70; i++) {
		const x = between(next, -28, 28);
		const z = between(next, -11, 11);
		const y = floor(x, z);
		if (next() < 0.55) {
			const s = between(next, 0.3, 0.6);
			out.put("star", [x, y + 0.01, z], [s, s, s], {
				turn: [next() * 6, (next() - 0.5) * 0.15, (next() - 0.5) * 0.15],
				colour: vary(pick(starColours), next),
			});
		} else {
			const s = between(next, 0.35, 0.7);
			out.put("urchin", [x, y - 0.03, z], [s, s, s], {
				turn: [next() * 6, 0, 0],
				colour: vary([0.34, 0.24, 0.34], next),
			});
		}
	}
	// Kelp on the far side: a stalk with long rippling blades and the floats that hold it up,
	// swaying more the higher they reach.
	const top = sight.floorDepth * 0.85;
	for (let i = 0; i < 80; i++) {
		const x = between(next, -60, 26);
		const z = between(next, 18, 46);
		const y = floor(x, z);
		const height = between(next, top * 0.5, top);
		const pieces = Math.max(4, Math.round(height / 2.5));
		for (let k = 0; k < pieces; k++) {
			const share = k / pieces;
			const at: Point = [x, y + share * height, z];
			const sway = { sway: share * 1.4, swayTop: 1.4 / pieces };
			out.put("stick", at, [0.1, height / pieces + 0.05, 0.1], {
				colour: vary([0.46, 0.42, 0.24], next, 0.05),
				...sway,
			});
			for (const side of [-1, 1]) {
				out.put("frond", at, [3, between(next, 2, 3), 1], {
					turn: [next() * 6, 0, side * between(next, 0.3, 0.7)],
					colour: vary([0.52, 0.46, 0.24], next, 0.08),
					...sway,
				});
				if (next() < 0.5)
					out.put("knob", at, [0.18, 0.24, 0.18], {
						colour: [0.56, 0.5, 0.28],
						...sway,
					});
			}
		}
	}
	build.haunts.push({
		at: c.world(0, floor(0, 0) + 3, 0),
		radius: 8,
		count: 220,
		reef: true,
	});
	build.haunts.push({
		at: c.world(-18, floor(-18, 6) + 4, 6),
		radius: 5,
		count: 90,
		reef: true,
	});
}

/** Staghorn coral: forks of tapering branches, each with a rounded pale tip. */
function staghorn(c: Context, at: Point, colour: Rgb) {
	const { out, next } = c;
	const tip = vary([0.86, 0.8, 0.72], next, 0.04);
	const grow = (from: Point, dir: Point, length: number, left: number) => {
		const to: Point = [
			from[0] + dir[0] * length,
			from[1] + dir[1] * length,
			from[2] + dir[2] * length,
		];
		const width = 0.07 + left * 0.045;
		out.rod(from, to, width, { colour, shape: "stick" });
		if (left === 0) {
			out.put("knob", to, [width * 1.3, width * 1.6, width * 1.3], {
				colour: tip,
			});
			return;
		}
		const forks = next() < 0.4 ? 3 : 2;
		for (let k = 0; k < forks; k++) {
			const nd: Point = [
				dir[0] + (next() - 0.5) * 1.1,
				dir[1] * 0.9 + 0.15,
				dir[2] + (next() - 0.5) * 1.1,
			];
			const m = Math.hypot(...nd);
			grow(
				to,
				[nd[0] / m, nd[1] / m, nd[2] / m],
				length * between(next, 0.65, 0.85),
				left - 1,
			);
		}
	};
	const stems = 1 + Math.floor(next() * 3);
	for (let k = 0; k < stems; k++) {
		const lean: Point = [(next() - 0.5) * 0.6, 1, (next() - 0.5) * 0.6];
		const m = Math.hypot(...lean);
		grow(
			[at[0] + (next() - 0.5) * 0.5, at[1], at[2] + (next() - 0.5) * 0.5],
			[lean[0] / m, lean[1] / m, lean[2] / m],
			between(next, 0.45, 0.75),
			3,
		);
	}
}

const spongeColours: Rgb[] = [
	[0.8, 0.62, 0.38],
	[0.62, 0.48, 0.68],
	[0.76, 0.52, 0.42],
];
const anemoneColours: Rgb[] = [
	[0.88, 0.66, 0.5],
	[0.74, 0.6, 0.82],
	[0.66, 0.8, 0.62],
];
const starColours: Rgb[] = [
	[0.86, 0.5, 0.36],
	[0.8, 0.44, 0.48],
	[0.84, 0.7, 0.42],
];

/** What lies along the way over the floor, by tiles of this size. */
export const TILE = 32;

/** Rocks, weed, sponges and small remains on one tile of floor. */
export function buildTile(floor: Floor, ix: number, iz: number) {
	const out = new Parts();
	const next = random(
		(floor.to.seed ^
			Math.imul(ix + 4096, 73856093) ^
			Math.imul(iz + 4096, 19349663)) >>>
			0,
	);
	const cx = (ix + 0.5) * TILE;
	const cz = (iz + 0.5) * TILE;
	const sights = floor.from ? [floor.from, floor.to] : [floor.to];
	// A sight's own ground is its own.
	const own = (g: Ground) =>
		Math.hypot(cx - g.centre[0], cz - g.centre[1]) <
		Math.max(g.flat + 10, g.mode === 1 ? 74 : 0, g.keep - 22);
	if (sights.some(own)) return out.list;
	const shallow = floorAt(floor, cx, cz) > -200;
	/** Boulders that have come down together, a large one or two and many small. */
	const fallen = (x: number, z: number, large: number) => {
		const tone = vary(
			shallow ? [0.56, 0.54, 0.46] : [0.5, 0.48, 0.45],
			next,
		);
		const many = 5 + Math.floor(next() * 9);
		for (let k = 0; k < many; k++) {
			const r = k ? large * (0.12 + 0.5 * next() ** 2.5) : large;
			const away = k ? large * (0.7 + next() * 2.2) : 0;
			const a = next() * Math.PI * 2;
			const px = x + Math.cos(a) * away;
			const pz = z + Math.sin(a) * away;
			out.put(
				"rock",
				[px, floorAt(floor, px, pz) + r * 0.12, pz],
				[r * between(next, 1.3, 2), r * between(next, 0.8, 1.4), r * 1.5],
				{ turn: [next() * 6, next() - 0.5, 0], colour: vary(tone, next, 0.05) },
			);
		}
	};
	const heaps = Math.floor(next() * 3.6);
	for (let i = 0; i < heaps; i++)
		fallen(
			(ix + next()) * TILE,
			(iz + next()) * TILE,
			between(next, 0.5, 1.9),
		);
	const count = 12 + Math.floor(next() * 14);
	for (let i = 0; i < count; i++) {
		const x = ix * TILE + next() * TILE;
		const z = iz * TILE + next() * TILE;
		const y = floorAt(floor, x, z);
		// Nothing lies on what is as steep as a wall.
		const steep =
			Math.abs(floorAt(floor, x + 1.5, z) - y) +
			Math.abs(floorAt(floor, x, z + 1.5) - y);
		if (steep > 2.4) continue;
		const kind = next();
		if (kind < 0.35) {
			const r = 0.15 + 0.7 * next() ** 2;
			out.put("rock", [x, y + r * 0.1, z], [r * 1.6, r, r * 1.3], {
				turn: [next() * 6, next() - 0.5, 0],
				colour: vary(shallow ? [0.56, 0.54, 0.46] : [0.5, 0.48, 0.45], next),
			});
		} else if (kind < 0.7) {
			if (shallow) {
				for (let k = 0; k < 6; k++)
					out.put(
						"box",
						[x + (next() - 0.5) * 0.8, y, z + (next() - 0.5) * 0.8],
						[0.05, between(next, 0.4, 1.1), 0.12],
						{
							turn: [next() * 6, 0, 0],
							colour: vary([0.4, 0.52, 0.3], next),
							sway: 0.04,
							swayTop: 0.3,
						},
					);
			} else {
				// Glass sponges in the ooze.
				const h = between(next, 0.5, 1.6);
				out.put("glass", [x, y - 0.05, z], [h * 0.7, h, h * 0.7], {
					turn: [next() * 6, 0, 0],
					colour: vary(glassColour, next, 0.04),
				});
			}
		} else if (kind < 0.9) {
			out.put("ball", [x, y + 0.05, z], [0.35, 0.08, 0.35], {
				turn: [next() * 6, 0, 0],
				colour: vary(shallow ? [0.86, 0.56, 0.42] : [0.78, 0.64, 0.66], next),
			});
		} else if (kind < 0.97) {
			// A sea lily, its feathered arms spread to the current.
			const h = between(next, 0.8, 1.6);
			out.put("lily", [x, y - 0.05, z], [h, h, h], {
				turn: [next() * 6, 0, 0],
				colour: vary(
					lilyColours[Math.floor(next() * lilyColours.length)]!,
					next,
				),
				sway: 0.01,
				swayTop: 0.15,
			});
		} else {
			// Now and then something of people: a column, an anchor, a barrel, a plate of iron.
			const what = Math.floor(next() * 4);
			if (what === 0)
				out.put("cylinder", [x, y + 0.4, z], [1, 5, 1], {
					turn: [next() * 6, 0, Math.PI / 2],
					colour: vary(stone, next),
				});
			else if (what === 1) {
				out.put("box", [x, y, z], [0.3, 2.6, 0.3], {
					turn: [next() * 6, 0, 1.2],
					colour: iron,
				});
				out.rod([x, y + 0.2, z - 1], [x, y + 0.2, z + 1], 0.25, {
					colour: iron,
				});
			} else if (what === 2)
				out.put("cylinder", [x, y + 0.4, z], [0.8, 1.1, 0.8], {
					turn: [next() * 6, 0, Math.PI / 2],
					colour: wood,
				});
			else
				out.put("box", [x, y + 0.1, z], [2.5, 0.2, 1.6], {
					turn: [next() * 6, next() - 0.5, 0],
					colour: rust,
				});
		}
	}
	return out.list;
}
