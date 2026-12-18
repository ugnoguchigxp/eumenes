import { createRandom } from "../backdrop-gl";

export type Rgb = readonly [number, number, number];

/** A system shows at most this many worlds at once. */
export const WORLD_COUNT = 3;

/** Gas giants are banded, rocky worlds have seas and land, ice worlds are pale and cracked. */
export const worldKinds = ["gas", "rock", "ice"] as const;
export type WorldKind = (typeof worldKinds)[number];

export type World = {
	kind: WorldKind;
	/** The centre: 1 is the edge of the area, across and up. Beyond 1 it is off the screen. */
	x: number;
	y: number;
	/** In half heights of the area. */
	radius: number;
	/** The surface's two colours and its accent (storms, ice caps, cracks). */
	paint: readonly [Rgb, Rgb, Rgb];
	/** The colour of the air along the lit edge. */
	air: Rgb;
	/** Radians a second around its own axis, and how far that axis leans. */
	spin: number;
	lean: number;
	/** Inner and outer edge in the world's radii, how far the ring opens towards the viewer, and how solid it is. */
	ring: {
		inner: number;
		outer: number;
		open: number;
		opacity: number;
	} | null;
	seed: number;
};

export type StarSystem = {
	index: number;
	/** Where the sun shows (the same measure as a world's centre) and how far it stands towards the viewer. */
	sun: { x: number; y: number; depth: number; colour: Rgb };
	/** The two colours of the clouds of gas between the stars, and where in them this system lies. */
	haze: { near: Rgb; far: Rgb; seed: Rgb; amount: number };
	/** How the worlds slide while the viewer coasts, in half heights a second. */
	drift: readonly [number, number];
	/** The farthest first: a later world is drawn over an earlier one. */
	worlds: World[];
};

const greyShare = 0.4;

/** The colours are calm: pure colour mixed with grey, as the ribbons' are. */
function calm(hex: string): Rgb {
	const value = Number.parseInt(hex.slice(1), 16);
	const channel = (shift: number) =>
		(((value >> shift) & 255) / 255) * (1 - greyShare) + 0.5 * greyShare;
	return [channel(16), channel(8), channel(0)];
}

type Palette = { paint: [string, string, string]; air: string };

const palettes: Record<WorldKind, Palette[]> = {
	gas: [
		{ paint: ["#d9a45c", "#8f5a2b", "#f2d6a8"], air: "#f0c890" },
		{ paint: ["#5f8fd0", "#2f4f9a", "#bcd4f5"], air: "#8fb8ff" },
		{ paint: ["#4fb0a0", "#1f6a70", "#c0ece0"], air: "#80e0d0" },
		{ paint: ["#c0708a", "#6a3050", "#f0c0c8"], air: "#f0a0b8" },
		{ paint: ["#9a84d0", "#4a3a8a", "#d8ccf5"], air: "#b8a8ff" },
	],
	rock: [
		{ paint: ["#1f5fb0", "#4f8a3f", "#f0f4f8"], air: "#7fb8ff" },
		{ paint: ["#b0582a", "#7a3a1f", "#e8c8a0"], air: "#f0a070" },
		{ paint: ["#6a6f78", "#3f434a", "#b0b4bc"], air: "#a0a8b8" },
		{ paint: ["#2a7a80", "#a08a4a", "#e8f0e0"], air: "#80d8d0" },
	],
	ice: [
		{ paint: ["#bcdcf5", "#7fa8d8", "#4f78b0"], air: "#c0e0ff" },
		{ paint: ["#c8f0e0", "#80c0b0", "#4f8a88"], air: "#b0f0e0" },
		{ paint: ["#e0d8f5", "#a898d8", "#6a5aa0"], air: "#d0c8ff" },
	],
};

const suns = ["#fff0d0", "#ffd9a0", "#ffb070", "#cfe0ff", "#a8c8ff", "#ffffff"];
const hazes: [string, string][] = [
	["#3f5fb0", "#8a3f9a"],
	["#2a8a8a", "#3f5fb0"],
	["#9a4f3f", "#b08a3f"],
	["#5a3f9a", "#2a6a9a"],
	["#3f8a5a", "#2a5f8a"],
	["#9a3f6a", "#4f3f9a"],
];

/**
 * One star system, the same for the same voyage and number: a sun, clouds of gas and one to three
 * worlds. The largest stands to one side of the figure or rises from below as a horizon.
 */
export function createSystem(seed: number, index: number): StarSystem {
	const random = createRandom(
		(Math.imul(seed, 2654435761) ^ Math.imul(index + 1, 40503)) >>> 0,
	);
	// The first numbers of this generator follow the seed closely: let it run before it is used.
	for (let i = 0; i < 4; i++) random();
	const between = (from: number, to: number) => from + (to - from) * random();
	const pick = <T>(list: readonly T[]) =>
		list[Math.floor(random() * list.length)]!;
	const side = random() < 0.5 ? -1 : 1;
	function world(
		kind: WorldKind,
		x: number,
		y: number,
		radius: number,
		/** Turned on its side: what shows of a horizon is then its middle, not the ice at its pole. */
		sideways = false,
	): World {
		const palette = pick(palettes[kind]);
		const ringed =
			!sideways && (kind === "gas" ? random() < 0.6 : random() < 0.12);
		const inner = between(1.25, 1.5);
		return {
			kind,
			x,
			y,
			radius,
			paint: [
				calm(palette.paint[0]),
				calm(palette.paint[1]),
				calm(palette.paint[2]),
			],
			air: calm(palette.air),
			spin: between(0.01, 0.035) * (random() < 0.5 ? -1 : 1),
			lean: between(-0.45, 0.45) + (sideways ? Math.PI / 2 : 0),
			ring: ringed
				? {
						inner,
						outer: inner + between(0.45, 0.9),
						open: between(0.14, 0.42),
						opacity: between(0.55, 0.85),
					}
				: null,
			seed: between(1, 90),
		};
	}
	const main = pick(worldKinds);
	const worlds: World[] = [];
	// A small far world on the other side of the figure, in most systems.
	if (random() < 0.75)
		worlds.push(
			world(
				pick(worldKinds),
				-side * between(0.35, 0.8),
				between(0.25, 0.75),
				between(0.05, 0.13),
			),
		);
	const horizon = random() < 0.35;
	if (horizon) {
		// So large that only its edge shows, across the bottom of the area.
		const radius = between(1.5, 2.3);
		worlds.push(
			world(
				main,
				side * between(0.1, 0.5),
				-radius - between(0.15, 0.45),
				radius,
				main === "rock",
			),
		);
	} else {
		const radius = between(0.42, 0.8);
		worlds.push(
			world(main, side * between(0.5, 0.85), between(-0.45, 0.3), radius),
		);
	}
	const largest = worlds[worlds.length - 1]!;
	// A moon close to the largest world, in front of it.
	if (random() < 0.6)
		worlds.push(
			world(
				random() < 0.7 ? "rock" : "ice",
				horizon
					? -side * between(0.3, 0.7)
					: largest.x - side * between(0.28, 0.45),
				horizon ? between(-0.3, 0.1) : largest.y + between(0.3, 0.55),
				between(0.035, 0.08),
			),
		);
	const haze = pick(hazes);
	const flip = random() < 0.5;
	return {
		index,
		sun: {
			x: -side * between(0.15, 1.25),
			y: between(0.2, 0.9),
			depth: between(0.35, 0.8),
			colour: calm(pick(suns)),
		},
		haze: {
			near: calm(haze[flip ? 1 : 0]),
			far: calm(haze[flip ? 0 : 1]),
			seed: [between(0, 40), between(0, 40), between(0, 40)],
			amount: between(0.55, 1),
		},
		drift: [side * between(0.0006, 0.0016), between(-0.0005, 0.0005)],
		worlds,
	};
}
