import { growthProportions } from "./growth/forms";
import { Skin, type GrowthShape, type TuftForm } from "./growth/kinds";
import { boulders, PEBBLE, pebbles } from "./growth/lay-stone";
import { outcropHeight } from "./growth/outcrop";
import { FOOT, stoneProportions } from "./growth/stones";
import { vary } from "./parts";
import type { Rgb } from "./optics/kinds";
import {
	anemoneColours,
	between,
	colony,
	dwell,
	pick,
	reefColours,
	skinned,
	spongeColours,
	type Context,
	type Point,
} from "./sight-kit";

/**
 * A coral reef in bright shallow water: heads of rock one behind another, overgrown from their
 * crowns to the sand, and beyond them a forest of kelp reaching for the surface. It is laid out
 * from the side the boat passes: low in front, tall behind.
 */
export function reef(c: Context) {
	// `u`: metres toward the side the boat goes by, in the sight's frame (its way is at u = 14).
	const toward = -c.sight.side;
	const rocks = outcrops(c, toward);
	for (const rock of rocks) overgrown(c, rock, rocks);
	const low = shelf(c, toward);
	const all = [...rocks, ...low];
	for (const rock of low) carpet(c, rock, all);
	strewn(c, toward, rocks, all);
	forest(c, toward);
	const { floor, next } = c;
	const over = (x: number, u: number, up: number): Point => {
		const z = u * toward;
		return [x, floor(x, z) + up, z];
	};
	dwell(c, over(between(next, -2, 2), -3, 3.6), 9, 220, "reef", "reef");
	dwell(c, over(-18, 3, 3.5), 5, 90, "reef", "reef");
	dwell(c, over(9, 8.5, 1.6), 5, 24, "bream", "hover");
	dwell(c, over(42, -4, 2), 10, 40, "bream", "hover");
}

type Outcrop = {
	shape: "mound" | "stack";
	x: number;
	z: number;
	/** Its foot, sunk into the sand. */
	base: number;
	width: number;
	height: number;
	deep: number;
	yaw: number;
	/** The two colours that rule on it. */
	ruling: readonly [Rgb, Rgb];
};

const SINK = 0.3;
const rockColour: Rgb = [0.4, 0.38, 0.3];

/** The height of an outcrop's face at a point of the sight's frame; none off the rock. */
function faceAt(rock: Outcrop, x: number, z: number) {
	const cos = Math.cos(rock.yaw);
	const sin = Math.sin(rock.yaw);
	const dx = x - rock.x;
	const dz = z - rock.z;
	const lx = (cos * dx - sin * dz) / rock.width;
	const lz = (sin * dx + cos * dz) / rock.deep;
	if (Math.abs(lx) >= 0.5 || Math.abs(lz) >= 0.5) return undefined;
	const h = outcropHeight(rock.shape, lx, lz);
	return h > 0 ? rock.base + h * rock.height : undefined;
}

/** Puts a rock down, its foot under the sand. */
function outcrop(
	c: Context,
	rock: Pick<
		Outcrop,
		"shape" | "x" | "z" | "width" | "height" | "deep" | "yaw"
	>,
	stone: Rgb = rockColour,
): Outcrop {
	const { out, next, floor } = c;
	const base = floor(rock.x, rock.z) - SINK;
	out.put(
		rock.shape,
		[rock.x, base, rock.z],
		[rock.width, rock.height, rock.deep],
		{
			turn: [rock.yaw, 0, 0],
			colour: vary(stone, next, 0.06),
		},
	);
	const first = pick(reefColours, next);
	const second = pick(
		reefColours.filter((colour) => colour !== first),
		next,
	);
	return { ...rock, base, ruling: [first, second] };
}

/**
 * The reef's great heads, rank behind rank on the sight's side of the boat's way, low beside it
 * and tall beyond, so that the craft comes through among them on channels of sand.
 */
function outcrops(c: Context, toward: number): Outcrop[] {
	const { next } = c;
	const ranks = [
		// Its side toward the way is at u = 7.6: no great head comes nearer the way than 6 m.
		{ count: 6, long: 54, wide: [4.6, 6.8], high: [0.8, 1.5], stacks: 0 },
		{
			count: 5,
			long: 40,
			wide: [6, 8.4],
			high: [1.8, 2.8],
			stacks: 0.35,
			u: [-3, -0.5],
		},
		{
			count: 4 + Math.floor(next() * 3),
			long: 44,
			wide: [4.6, 7],
			high: [3, 4.4],
			stacks: 0.7,
			u: [-10, -7],
		},
	] as const;
	return ranks.flatMap((rank) =>
		Array.from({ length: rank.count }, (_, i) => {
			const x =
				((i + 0.5) / rank.count - 0.5) * rank.long + between(next, -2, 2);
			const width = between(next, rank.wide[0], rank.wide[1]);
			const off = next();
			const u =
				"u" in rank
					? rank.u[0] + off * (rank.u[1] - rank.u[0])
					: 7.6 - width / 2 - off * 0.6;
			return outcrop(c, {
				shape: next() < rank.stacks ? "stack" : "mound",
				x,
				z: u * toward,
				width,
				height: between(next, rank.high[0], rank.high[1]),
				deep: width * between(next, 0.75, 1),
				yaw: next() * 6.3,
			});
		}),
	);
}

/**
 * The reef's shelf under and beyond the craft's way: broad low rock, one run into the next, so that
 * sand shows only in the channels between. It lies lowest right under the way.
 */
function shelf(c: Context, toward: number): Outcrop[] {
	const { next } = c;
	const rows = 4;
	return Array.from({ length: rows * 14 }, (_, i) => {
		const row = i % rows;
		const x =
			-28 +
			Math.floor(i / rows) * 5.2 +
			(row % 2) * 2.6 +
			between(next, -0.6, 0.6);
		const u = 9.5 + row * 4.6 + between(next, -0.6, 0.6);
		const width = between(next, 6.4, 7);
		const under = Math.abs(u - 14) < 4;
		// Tinted by what crusts it.
		const tint = pick(reefColours, next);
		return outcrop(
			c,
			{
				shape: "mound",
				x,
				z: u * toward,
				width,
				height: under ? between(next, 0.6, 0.85) : between(next, 0.75, 1.2),
				deep: width * between(next, 0.85, 1),
				yaw: next() * 6.3,
			},
			rockColour.map((v, k) => v * 0.65 + tint[k]! * 0.35) as unknown as Rgb,
		);
	});
}

/** Small heads, sponges and turf all over one stretch of the shelf, so that little bare rock shows. */
function carpet(c: Context, rock: Outcrop, rocks: readonly Outcrop[]) {
	const { out, next, floor, build } = c;
	const [first, second] = rock.ruling;
	const hue = () => {
		const roll = next();
		return vary(
			roll < 0.55 ? first : roll < 0.82 ? second : pick(reefColours, next),
			next,
			0.09,
		);
	};
	/** A spot on its face where no other rock stands higher. */
	const spot = (): Point | undefined => {
		for (let tries = 0; tries < 10; tries++) {
			const x = rock.x + between(next, -0.42, 0.42) * rock.width;
			const z = rock.z + between(next, -0.42, 0.42) * rock.deep;
			const y = faceAt(rock, x, z);
			if (y === undefined || y < floor(x, z)) continue;
			if (
				rocks.some(
					(other) => other !== rock && (faceAt(other, x, z) ?? -1e9) > y + 0.15,
				)
			)
				continue;
			return [x, y - 0.04, z];
		}
		return undefined;
	};
	// Smaller right under the way, well below the craft.
	const small = Math.abs(rock.z * -c.sight.side - 14) < 4 ? 0.7 : 1;
	const put = (
		shape: GrowthShape,
		width: number,
		colour: Rgb,
		surface: { skin?: number; crust?: number; swayTop?: number } = {},
	) => {
		const at = spot();
		if (at)
			colony(out, shape, [at[0], at[1] - width * 0.08, at[2]], width, {
				turn: [next() * 6.3, 0, 0],
				colour,
				...surface,
			});
	};
	// Rounded heads in knots of one kind, each let into the rock and leaning on the next.
	for (let knot = 0; knot < 4; knot++) {
		const at = spot();
		if (!at) continue;
		const colour = hue();
		const skin = next() < 0.75 ? Skin.maze : Skin.polyps;
		const [high, deep] = growthProportions.lump;
		let width = sized(next, 0.5, 1.05) * small;
		let [x, z] = [at[0], at[2]];
		for (let i = 2 + Math.floor(next() * 2); i > 0; i--) {
			const y = faceAt(rock, x, z);
			if (y !== undefined && y > floor(x, z)) {
				const tall = width * high * between(next, 0.7, 1);
				out.put("lump", [x, y - tall * 0.32, z], [width, tall, width * deep], {
					turn: [next() * 6.3, between(next, -0.15, 0.15), 0],
					colour: vary(colour, next, 0.06),
					skin,
					crust: 1,
				});
			}
			const way = next() * 6.3;
			const smaller = width * between(next, 0.5, 0.75);
			x += Math.cos(way) * (width + smaller) * 0.4;
			z += Math.sin(way) * (width + smaller) * 0.4;
			width = smaller;
		}
	}
	for (let i = 0; i < 2; i++)
		put("thicketFar", sized(next, 0.35, 0.8) * small, hue());
	if (next() < 0.15) put("massive", between(next, 0.7, 1.2) * small, hue());
	if (next() < 0.1) put("table", between(next, 0.8, 1.4) * small, hue());
	if (next() < 0.12)
		put(
			"polyp",
			between(next, 0.35, 0.55) * small,
			vary(pick(anemoneColours, next), next),
			{ swayTop: 0.1 },
		);
	if (next() < 0.2)
		put(
			"barrel",
			between(next, 0.35, 0.6) * small,
			vary(pick(spongeColours, next), next),
		);
	const tube = next() < 0.1 ? spot() : undefined;
	if (tube) {
		const tint = vary(pick(spongeColours, next), next);
		for (let i = 0; i < 2; i++) {
			const h = between(next, 0.3, 0.55) * small;
			out.put(
				"tube",
				[tube[0] + i * 0.18, tube[1] - 0.06, tube[2] + i * 0.1],
				[h * 0.35, h, h * 0.35],
				{ ...skinned("tube"), colour: vary(tint, next, 0.05) },
			);
		}
	}
	for (let i = 0; i < 26; i++) {
		const at = spot();
		if (at)
			build.tufts.push(
				tuft(c, "turf", at, { size: between(next, 0.2, 0.45) * small }),
			);
	}
}

/** Where on a rock something of the crown, the shoulders or the foot may stand. */
type Band = "crown" | "shoulder" | "foot";
const bands: Record<Band, readonly [number, number]> = {
	crown: [0.64, 1.01],
	shoulder: [0.36, 0.7],
	foot: [0.06, 0.4],
};

type Placed = { x: number; z: number; r: number };

/** A free place in a band of a rock for something `width` across, its foot set into the face. */
function seat(
	c: Context,
	rock: Outcrop,
	rocks: readonly Outcrop[],
	taken: Placed[],
	band: Band,
	width: number,
): Point | undefined {
	const { next } = c;
	const [low, high] = bands[band];
	for (let tries = 0; tries < 40; tries++) {
		const x = rock.x + between(next, -0.55, 0.55) * rock.width;
		const z = rock.z + between(next, -0.55, 0.55) * rock.deep;
		const at = faceAt(rock, x, z);
		if (at === undefined) continue;
		const share = (at - rock.base) / rock.height;
		if (share < low || share > high) continue;
		// Apart from the others at first; crowding in where there is no other room.
		const room = tries < 24 ? 0.42 : 0.22;
		if (taken.some((o) => Math.hypot(o.x - x, o.z - z) < (o.r + width) * room))
			continue;
		// Down to where the face is lower round it, so no edge of its foot stands clear.
		let around = 0;
		for (const [dx, dz] of [
			[1, 0],
			[-1, 0],
			[0, 1],
			[0, -1],
		] as const)
			around +=
				(faceAt(rock, x + dx * width * 0.3, z + dz * width * 0.3) ??
					rock.base) / 4;
		const y = Math.max(at - 0.3, Math.min(at, around)) - 0.04;
		// Not where another rock has grown over the place.
		if (
			rocks.some(
				(other) => other !== rock && (faceAt(other, x, z) ?? -1e9) > y + 0.3,
			)
		)
			continue;
		taken.push({ x, z, r: width });
		return [x, y, z];
	}
	return undefined;
}

/** Small ones by the many, large ones few. */
const sized = (next: () => number, low: number, high: number) =>
	low * (high / low) ** (next() ** 2);

/**
 * All that grows on one head of rock: tables and branching corals on its crown, massive, leafy
 * and pillar corals on its shoulders, small heads crowding every gap between them, anemones,
 * sponges and fans at its foot, turf and bunches of weed.
 */
function overgrown(c: Context, rock: Outcrop, rocks: readonly Outcrop[]) {
	const { out, next, build } = c;
	const taken: Placed[] = [];
	const [first, second] = rock.ruling;
	const hue = () => {
		const roll = next();
		return vary(
			roll < 0.52 ? first : roll < 0.82 ? second : pick(reefColours, next),
			next,
			0.09,
		);
	};
	/** How large a head it is: the low ones bear smaller tables and fans, and fewer of them. */
	const grown = Math.min(1, 0.6 + rock.height * 0.2);
	const tall = rock.height >= 1.7;
	/** How many of a kind: `least`, or up to `more` beside them. */
	const some = (least: number, more: number) =>
		Math.floor(least + next() * (more + 1));
	const put = (
		shape: GrowthShape,
		band: Band,
		width: number,
		colour: Rgb,
		turn: readonly [number, number, number] = [next() * 6.3, 0, 0],
		sway = 0,
	) => {
		const at = seat(c, rock, rocks, taken, band, width);
		if (at) colony(out, shape, at, width, { turn, colour, swayTop: sway });
	};
	// Colonies too small for the eye to tell their shape are drawn in the plain ones.
	const massive = (band: Band, width: number) =>
		put(width < 1.1 ? "lump" : "massive", band, width, hue(), [
			next() * 6.3,
			0,
			0,
		]);
	const thickets = ["thicketA", "thicketB", "thicketC"] as const;
	const thicket = (band: Band, width: number) =>
		put(width < 1.05 ? "thicketFar" : pick(thickets, next), band, width, hue());
	// One old colony on a head, grown far larger than the rest.
	if (tall || next() < 0.4) {
		const width = between(next, 1.3, 1.6) * 1.6 * grown;
		if (next() < 0.6) massive("shoulder", width);
		else thicket("shoulder", width);
	}
	for (let i = some(1, tall ? 1 : 0); i > 0; i--)
		put("table", "crown", sized(next, 1.4, 3) * grown, hue(), [
			next() * 6.3,
			(next() - 0.5) * 0.16,
			(next() - 0.5) * 0.16,
		]);
	for (let i = some(tall ? 3 : 2, tall ? 2 : 1); i > 0; i--)
		thicket(next() < 0.7 ? "crown" : "shoulder", sized(next, 0.5, 1.5) * grown);
	for (let i = some(tall ? 2 : 1, 1); i > 0; i--)
		massive("shoulder", sized(next, 0.6, 1.8) * grown);
	for (let i = tall ? some(1, 1) : some(0, 1); i > 0; i--)
		put("plates", "shoulder", sized(next, 0.9, 2) * grown, hue());
	if (tall && next() < 0.5)
		put("pillar", "shoulder", sized(next, 0.4, 0.9), hue());
	// Small heads crowding crown and shoulders, so that little bare rock shows between.
	for (let i = 0; i < (tall ? 13 : 9); i++) {
		const width = sized(next, 0.45, 1.1) * grown;
		const kinds = width < PEBBLE ? pebbles : boulders;
		const shape = next() < 0.45 ? "lump" : kinds[i % kinds.length]!;
		const at = seat(c, rock, rocks, [], i < 4 ? "crown" : "shoulder", width);
		if (at)
			colony(out, shape, [at[0], at[1] - width * 0.1, at[2]], width, {
				turn: [next() * 6.3, 0, 0],
				colour: hue(),
				skin: next() < 0.5 ? Skin.maze : Skin.polyps,
				crust: 1,
			});
	}
	if (tall || next() < 0.6)
		put(
			"polyp",
			"foot",
			sized(next, 0.4, 0.9),
			vary(pick(anemoneColours, next), next),
			undefined,
			0.12,
		);
	if (next() < (tall ? 0.6 : 0.35))
		put(
			"barrel",
			"foot",
			sized(next, 0.5, 1.1),
			vary(pick(spongeColours, next), next),
		);
	// Tube sponges stand several together.
	const tint = vary(pick(spongeColours, next), next);
	const beside =
		next() < (tall ? 0.55 : 0.35)
			? seat(c, rock, rocks, taken, "foot", 0.8)
			: undefined;
	if (beside)
		for (let i = 2; i > 0; i--) {
			const x = beside[0] + (next() - 0.5) * 0.7;
			const z = beside[2] + (next() - 0.5) * 0.7;
			const h = between(next, 0.5, 1.5);
			const w = between(next, 0.22, 0.45);
			out.put(
				"tube",
				[x, (faceAt(rock, x, z) ?? beside[1]) - 0.08, z],
				[w, h, w],
				{
					...skinned("tube"),
					turn: [0, (next() - 0.5) * 0.3, (next() - 0.5) * 0.3],
					colour: vary(tint, next, 0.05),
				},
			);
		}
	// A sea fan, its face turned across the current, toward the way and away from it.
	if (next() < (tall ? 0.5 : 0.25)) {
		const size = sized(next, 1, 2.4) * grown;
		const at = seat(c, rock, rocks, taken, "foot", size * 0.4);
		if (at)
			out.put("fan", at, [size, size, size], {
				turn: [(next() - 0.5) * 1.1, 0, (next() - 0.5) * 0.2],
				colour: hue(),
				sway: 0.01,
				swayTop: 0.12,
			});
	}
	// Turf over what rock is left.
	for (let i = 0; i < 14; i++) {
		const x = rock.x + between(next, -0.5, 0.5) * rock.width;
		const z = rock.z + between(next, -0.5, 0.5) * rock.deep;
		const y = faceAt(rock, x, z);
		if (y === undefined) continue;
		build.tufts.push(
			tuft(c, "turf", [x, y - 0.03, z], { size: between(next, 0.14, 0.3) }),
		);
	}
	// A bunch of weed rooted together by the foot of some.
	if (next() < 0.4) {
		const at = seat(c, rock, rocks, [], "foot", 0.6);
		if (at) bunch(c, at, 0.5, 1.1);
	}
}

/** Three to eight weeds rooted close together, of unlike heights. */
function bunch(c: Context, [x, y, z]: Point, low: number, high: number) {
	const { next, build } = c;
	const tint = Math.floor(next() * 2);
	for (let i = 3 + Math.floor(next() * 6); i > 0; i--)
		build.tufts.push(
			tuft(
				c,
				"ribbon",
				[x + (next() - 0.5) * 0.8, y - 0.08, z + (next() - 0.5) * 0.8],
				{ size: between(next, low, high), tint },
			),
		);
}

/** A tuft of the sight's frame, in the world. */
function tuft(
	c: Context,
	form: TuftForm,
	at: Point,
	{ size, tint }: { size: number; tint?: number },
) {
	const { out, next } = c;
	return {
		form,
		at: out.world(at),
		size,
		yaw: next() * 6.3,
		look: Math.floor(next() * 4),
		tint: tint ?? Math.floor(next() * 2),
	};
}

const starColours: Rgb[] = [
	[0.72, 0.48, 0.36],
	[0.66, 0.42, 0.44],
	[0.72, 0.62, 0.42],
];

/** Fallen rubble, young colonies, starfish and urchins on the sand about the rocks. */
function strewn(
	c: Context,
	toward: number,
	heads: readonly Outcrop[],
	rocks: readonly Outcrop[],
) {
	const { out, next, floor, build } = c;
	/** The first place `draw` offers that no rock covers; none where every try lands on one. */
	const bare = (draw: () => [number, number]) => {
		for (let tries = 0; tries < 20; tries++) {
			const [x, z] = draw();
			if (rocks.every((rock) => faceAt(rock, x, z) === undefined))
				return [x, z] as const;
		}
		return undefined;
	};
	const byFoot = (reach: number) =>
		bare(() => {
			const rock = pick(heads, next);
			const a = next() * Math.PI * 2;
			const far = 0.4 + next() * reach;
			return [
				rock.x + Math.cos(a) * (rock.width * 0.45 + far),
				rock.z + Math.sin(a) * (rock.deep * 0.45 + far),
			];
		});
	/** A place on the sand of the channels the craft goes over. */
	const inChannel = () =>
		bare(() => [between(next, -32, 28), between(next, 7, 26) * toward]);
	for (let i = 0; i < 70; i++) {
		const place = i < 50 ? byFoot(2.6) : inChannel();
		const w = sized(next, 0.16, i < 50 ? 0.9 : 0.55);
		const kinds = w < PEBBLE ? pebbles : boulders;
		const shape = kinds[i % kinds.length]!;
		const [high] = stoneProportions[shape];
		if (!place) continue;
		const [x, z] = place;
		colony(out, shape, [x, floor(x, z) - w * high * FOOT, z], w, {
			turn: [next() * 6.3, 0, 0],
			colour: vary(rockColour, next, 0.1),
		});
	}
	// Young colonies by the rocks, and a few low ones out in the channels.
	const young = ["massive", "thicketC", "thicketA", "polyp"] as const;
	for (let i = 0; i < 20; i++) {
		const place = i < 14 ? byFoot(4) : inChannel();
		const shape = pick(young, next);
		const w = sized(next, 0.25, 0.7);
		if (!place) continue;
		const [x, z] = place;
		const y = floor(x, z) - growthProportions[shape][0] * w * 0.1 - 0.02;
		colony(out, shape, [x, y, z], w, {
			turn: [next() * 6.3, 0, 0],
			colour: vary(
				pick(shape === "polyp" ? anemoneColours : reefColours, next),
				next,
			),
		});
	}
	for (let i = 0; i < 8; i++) {
		const place = byFoot(3.5);
		if (!place) continue;
		const [x, z] = place;
		const y = floor(x, z);
		if (i % 2) {
			const s = between(next, 0.3, 0.6);
			out.put("star", [x, y + 0.01, z], [s, s, s], {
				turn: [next() * 6, (next() - 0.5) * 0.15, (next() - 0.5) * 0.15],
				colour: vary(pick(starColours, next), next),
			});
		} else {
			const s = between(next, 0.35, 0.7);
			out.put("urchin", [x, y - 0.03, z], [s, s, s], {
				turn: [next() * 6, 0, 0],
				colour: vary([0.3, 0.23, 0.3], next),
			});
		}
	}
	for (let i = 0; i < 360; i++) {
		const place = i < 90 ? byFoot(3) : inChannel();
		if (!place) continue;
		const [x, z] = place;
		build.tufts.push(
			tuft(c, "turf", [x, floor(x, z) - 0.02, z], {
				size: between(next, 0.1, 0.22),
			}),
		);
	}
}

/**
 * The kelp forest at the far end of the reef: clumps of a few stalks each, up to the surface in
 * the shallower places, over low rocks and a floor of broad weed. It stands on both sides of the
 * boat's way and leaves the way itself open.
 */
function forest(c: Context, toward: number) {
	const { out, next, floor, build, sight } = c;
	/** A place in the wood: `u` from -22 to 36, none within 6.5 m of the way. */
	const place = (): [number, number] => {
		const u = between(next, -22, 23);
		const beyond = u > 7.5 ? u + 13 : u;
		return [between(next, 25, 62), beyond * toward];
	};
	for (let i = 0; i < 6; i++) {
		const [x, z] = place();
		const width = between(next, 1.8, 3.2);
		const rock = outcrop(c, {
			shape: "mound",
			x,
			z,
			width,
			height: between(next, 0.5, 1),
			deep: width * between(next, 0.7, 1),
			yaw: next() * 6.3,
		});
		// Broad weed in bunches about its foot.
		for (let k = 0; k < 2; k++) {
			const a = next() * Math.PI * 2;
			const bx = x + Math.cos(a) * rock.width * 0.4;
			const bz = z + Math.sin(a) * rock.deep * 0.4;
			bunch(c, [bx, floor(bx, bz), bz], 0.6, 1.6);
		}
	}
	for (let i = 0; i < 2; i++) {
		const [x, z] = place();
		const s = between(next, 0.35, 0.65);
		out.put("urchin", [x, floor(x, z) - 0.03, z], [s, s, s], {
			turn: [next() * 6, 0, 0],
			colour: vary([0.3, 0.23, 0.3], next),
		});
	}
	for (let i = 0; i < 24; i++) {
		// Spread evenly: six places along it, five across, and the way left open.
		const x = 26 + ((i % 6) + next()) * 6;
		const across = -22 + (Math.floor(i / 6) + next()) * 9;
		const z = (across > 7.5 ? across + 13 : across) * toward;
		const foot = floor(x, z);
		const water = sight.floorDepth - foot;
		// Up to the surface and along it where it can; part of the way in deeper water.
		const tall =
			water *
			(sight.floorDepth <= 25
				? between(next, 0.98, 1.14)
				: between(next, 0.6, 0.8));
		const tint = Math.floor(next() * 2);
		for (let k = 3 + Math.floor(next() * 3); k > 0; k--)
			build.tufts.push(
				tuft(
					c,
					"kelp",
					[x + (next() - 0.5) * 0.7, foot - 0.1, z + (next() - 0.5) * 0.7],
					{ size: tall * between(next, 0.8, 1), tint },
				),
			);
	}
}
