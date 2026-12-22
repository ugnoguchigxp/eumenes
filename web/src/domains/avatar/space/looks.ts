import type { Rgb, World, WorldKind, WorldShape } from "./system-types";

const greyShare = 0.4;
const calmed = (channel: number) => channel * (1 - greyShare) + 0.5 * greyShare;

/** The colours are calm: pure colour mixed with grey, as the ribbons' are. */
export function calm(hex: string): Rgb {
	const value = Number.parseInt(hex.slice(1), 16);
	const channel = (shift: number) => calmed(((value >> shift) & 255) / 255);
	return [channel(16), channel(8), channel(0)];
}

/** A calm colour from its hue in degrees (any number), how strong it is and how light. */
export function tone(hue: number, strength: number, light: number): Rgb {
	const turn = (((hue % 360) + 360) % 360) / 60;
	const chroma = (1 - Math.abs(2 * light - 1)) * strength;
	const second = chroma * (1 - Math.abs((turn % 2) - 1));
	const [r, g, b] = [
		[chroma, second, 0],
		[second, chroma, 0],
		[0, chroma, second],
		[0, second, chroma],
		[second, 0, chroma],
		[chroma, 0, second],
	][Math.min(5, Math.floor(turn))]!;
	const base = light - chroma / 2;
	return [calmed(r! + base), calmed(g! + base), calmed(b! + base)];
}

/**
 * The colours, the air and the surface of one kind of world, each drawn afresh. The colours stay
 * within what worlds of that kind are seen to have: each kind follows worlds that are known.
 */
export function look(
	kind: WorldKind,
	random: () => number,
	between: (from: number, to: number) => number,
): Pick<
	World,
	"paint" | "shape" | "air" | "ember" | "clouds" | "relief" | "gloss"
> {
	const shape: WorldShape = {
		scale: between(1.2, 2.6),
		warp: between(0.25, 0.8),
		level: between(0.44, 0.6),
		rough: between(0.46, 0.58),
		bands: between(3, 10),
		twist: between(0.3, 1.6),
		storms: 0,
		craters: 0,
		caps: between(0.03, 0.3),
	};
	const plain = { ember: null, clouds: 0, relief: 0, gloss: 0 };
	if (kind === "terran") {
		// Earth: dark blue seas, forest and dry land by latitude, white poles and cloud.
		const sea = between(200, 226);
		return {
			...plain,
			paint: [
				tone(sea, between(0.55, 0.75), between(0.2, 0.3)),
				tone(between(75, 125), between(0.3, 0.5), between(0.26, 0.36)),
				tone(between(28, 45), between(0.3, 0.5), between(0.5, 0.62)),
				tone(sea, 0.1, between(0.9, 0.96)),
			],
			shape,
			// The sky scatters blue, as Earth's does, whatever colour its seas are.
			air: {
				colour: tone(sea - 5, 0.6, 0.66),
				depth: between(0.09, 0.16),
				height: 0.022,
				darkening: 1,
			},
			clouds: between(0.2, 0.6),
			relief: 0.05,
			gloss: 1,
		};
	}
	if (kind === "desert") {
		// Mars: rust-coloured dust, wide darker regions of bare rock, white caps, a canyon.
		const sand = between(12, 30);
		return {
			...plain,
			paint: [
				tone(sand, between(0.5, 0.7), between(0.42, 0.52)),
				tone(sand + between(-8, 12), between(0.15, 0.3), between(0.2, 0.28)),
				tone(sand + 10, between(0.35, 0.5), between(0.6, 0.7)),
				tone(sand, 0.3, between(0.15, 0.2)),
			],
			shape: {
				...shape,
				level: between(0.36, 0.5),
				craters: between(0.08, 0.3),
				caps: random() < 0.7 ? between(0.04, 0.14) : 0,
			},
			// Thin air full of fine dust, as on Mars: a pale tan haze along the edge.
			air: {
				colour: tone(sand + 8, 0.3, 0.7),
				depth: between(0.05, 0.13),
				height: 0.014,
				darkening: 1,
			},
			clouds: random() < 0.4 ? between(0.04, 0.1) : 0,
			relief: 0.05,
		};
	}
	if (kind === "volcanic") {
		// Io: sulphur plains in yellow and orange, pale frost, dark vents that glow at night.
		const sulphur = between(42, 62);
		return {
			...plain,
			paint: [
				tone(sulphur, between(0.32, 0.46), between(0.5, 0.6)),
				tone(between(18, 34), between(0.36, 0.5), between(0.34, 0.44)),
				tone(20, 0.2, between(0.08, 0.14)),
				tone(sulphur + 5, 0.15, between(0.82, 0.9)),
			],
			shape: {
				...shape,
				scale: between(1.2, 2.4),
				level: between(0, 1),
				storms: between(0, 0.3),
			},
			// Io's air is far too thin to see.
			air: null,
			ember: tone(between(8, 24), 0.95, 0.58),
		};
	}
	if (kind === "ice") {
		// Europa, Enceladus, Pluto: pale ice, regions stained red-brown, faint wandering
		// fractures, smooth plains of fresh frost.
		const frost = between(190, 225);
		// One world in four keeps a little air.
		const hazy = Math.max(0, between(-3, 1));
		return {
			...plain,
			paint: [
				tone(frost, between(0.12, 0.3), between(0.82, 0.9)),
				tone(frost + between(-15, 15), between(0.15, 0.3), between(0.66, 0.76)),
				tone(between(12, 38), between(0.35, 0.55), between(0.34, 0.48)),
				tone(frost, 0.08, 0.95),
			],
			shape: {
				...shape,
				warp: between(0.2, 0.6),
				level: between(0.45, 0.62),
				bands: between(2.5, 6),
				twist: between(0.25, 0.7),
				storms: random() < 0.5 ? between(0.1, 0.25) : 0,
				craters: random() < 0.5 ? between(0.08, 0.25) : 0,
				caps: between(0.03, 0.2),
			},
			// Most icy moons have no air; a world like Pluto keeps thin layers of blue haze, high up.
			air: hazy
				? {
						colour: tone(frost - 5, 0.45, 0.68),
						depth: 0.03 + 0.08 * hazy,
						height: 0.05,
						darkening: 1,
					}
				: null,
			relief: 0.04,
			gloss: between(0.2, 0.4),
		};
	}
	if (kind === "barren") {
		// The Moon, Mercury, Callisto: grey to brown rock, dark plains, craters of every size.
		const rock = between(15, 45);
		const dull = between(0.03, 0.22);
		return {
			...plain,
			paint: [
				tone(rock, dull, between(0.46, 0.58)),
				tone(rock + between(-10, 10), dull, between(0.32, 0.42)),
				tone(rock + between(-10, 10), dull * 1.3, between(0.16, 0.26)),
				tone(rock, dull * 0.5, between(0.7, 0.82)),
			],
			shape: {
				...shape,
				warp: between(0.1, 0.5),
				level: between(0.32, 0.52),
				rough: between(0.5, 0.6),
				craters: between(0.35, 0.9),
			},
			air: null,
			relief: 0.12,
		};
	}
	if (kind === "gas") {
		// Jupiter, Saturn, or a colder giant in blue-grey: pale zones, darker belts, storms.
		const family = random();
		const [hue, strong, zone, belt] =
			family < 0.45
				? [between(24, 40), between(0.3, 0.45), between(0.62, 0.7), 0.25]
				: family < 0.8
					? [between(38, 50), between(0.3, 0.4), between(0.66, 0.72), 0.16]
					: [between(205, 225), between(0.25, 0.4), between(0.55, 0.65), 0.16];
		return {
			...plain,
			paint: [
				tone(hue, strong, zone),
				tone(hue - 7, strong + 0.1, zone - belt),
				tone(hue + 6, strong * 0.55, zone + 0.13),
				// A great storm is brick red, or white.
				random() < 0.65
					? tone(between(10, 22), 0.5, between(0.42, 0.5))
					: tone(hue, 0.1, 0.85),
			],
			shape: {
				...shape,
				scale: between(0.8, 1.6),
				storms: between(0.03, 0.14),
				craters: between(2, 4),
			},
			// High haze over the cloud tops: the edge of the disc is soft and darker.
			air: {
				colour: tone(hue, 0.3, 0.75),
				depth: between(0.15, 0.3),
				height: 0.012,
				darkening: 1.15,
			},
		};
	}
	// Uranus, Neptune, Titan, Venus: all haze, with little to see in it.
	const family = random();
	const [hue, strong, light] =
		family < 0.25
			? [between(175, 190), between(0.3, 0.45), between(0.66, 0.74)]
			: family < 0.5
				? [between(215, 230), between(0.5, 0.65), between(0.42, 0.52)]
				: family < 0.75
					? [between(30, 40), between(0.5, 0.65), between(0.5, 0.58)]
					: [between(44, 54), between(0.25, 0.4), between(0.7, 0.78)];
	return {
		...plain,
		paint: [
			tone(hue, strong, light),
			tone(hue + 6, strong, light - 0.07),
			tone(hue - 6, strong * 0.7, light + 0.08),
			// A dark spot, or a streak of bright cloud.
			random() < 0.5 ? tone(hue, strong, light - 0.2) : tone(hue, 0.1, 0.86),
		],
		shape: {
			...shape,
			scale: between(0.7, 1.4),
			warp: between(0.3, 1.2),
			bands: between(2, 6),
			storms: between(0, 0.1),
			craters: between(1.5, 3),
		},
		// Deep haze, as Titan's and Venus's: it hides most of what is below and stands well above
		// the disc as a wide soft band.
		air: {
			colour: tone(hue, 0.45, 0.72),
			depth: between(0.4, 0.75),
			height: 0.018,
			darkening: 1.05,
		},
	};
}
