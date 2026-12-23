import { WIND } from "../../parts/dunes";
import { landLamp, moonOn } from "../../parts/sky/lamps";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import type { FlightCountry } from "./environment";

/**
 * The sun the flight is lit by: turned round so that the low sun of evening stands ahead of the
 * way the flight swings about and the midday sun to the side, and never higher than this
 * (radians), so the land keeps its shadows.
 */
const SUN_TURN = (-70 * Math.PI) / 180;
const SUN_HIGHEST = (40 * Math.PI) / 180;

/**
 * Over the desert it stands lower still, and always in the same quarter, 40 degrees off the line
 * the wind blows along (../../parts/dunes/sea.ts): the wind lays every slip face on the lee side, so those
 * lie in shade while the long windward slopes are lit aslant, dunes and ripples alike. Were the two
 * in one line, or square to each other, there would be no light and shade to tell the dunes by.
 */
const DESERT_HIGHEST = (21 * Math.PI) / 180;
const DESERT_SUN = WIND + Math.PI + (40 * Math.PI) / 180;
/** The moon stands as far off that line on its other side. */
const DESERT_MOON = WIND + Math.PI - (40 * Math.PI) / 180;

/**
 * The moon is turned like the sun when it is near it in the sky, and the more the other way the
 * fuller it is, so that a full moon rising stands ahead too; and it stays low enough to be seen.
 */
const MOON_TURN = (160 * Math.PI) / 180;
const MOON_HIGHEST = (17 * Math.PI) / 180;

/** Turned about the upright by `turn`, no higher than `highest`. */
function turned(
	from: readonly number[],
	turn: number,
	highest: number,
): [number, number, number] {
	const y = Math.min(from[1]!, Math.sin(highest));
	const across = Math.sqrt(Math.max(0, 1 - y * y));
	const c = Math.cos(turn);
	const s = Math.sin(turn);
	const x = from[0]! * c - from[2]! * s;
	const z = from[0]! * s + from[2]! * c;
	const flat = Math.hypot(x, z);
	// From straight overhead, any way will do.
	if (flat < 1e-6) return [s * across, y, -c * across];
	return [(x / flat) * across, y, (z / flat) * across];
}
const standing = (
	from: readonly number[],
	around: number,
): [number, number, number] => {
	const y = Math.min(from[1]!, Math.sin(DESERT_HIGHEST));
	const across = Math.sqrt(Math.max(0, 1 - y * y));
	return [Math.sin(around) * across, y, -Math.cos(around) * across];
};

/**
 * The flight's sun over `land`, a unit vector in the world, from the clock's sun; `centre` is the
 * heading the flight swings about (radians, as the pose's yaw).
 */
export const sunOf = (
	sun: readonly number[],
	centre = 0,
	land?: FlightCountry,
) =>
	land === "desert"
		? standing(sun, DESERT_SUN)
		: turned(sun, SUN_TURN + centre, SUN_HIGHEST);
/** Its moon likewise; `month`: 0 new, 0.5 full. */
export const moonOf = (
	moon: readonly number[],
	month: number,
	centre = 0,
	land?: FlightCountry,
) =>
	land === "desert"
		? standing(moon, DESERT_MOON)
		: turned(
				moon,
				SUN_TURN +
					centre +
					(MOON_TURN * (1 - Math.cos(2 * Math.PI * month))) / 2,
				MOON_HIGHEST,
			);
/**
 * Where the light on the land comes from: the clock's (Atmosphere's sun), its lamps turned like
 * these. A moonless night's comes aslant too, as low as the moon's: from overhead no dune or ridge
 * would show its shape.
 */
export const lampOf = (
	{ lamps, sky }: Pick<Atmosphere, "lamps" | "sky">,
	centre = 0,
	land?: FlightCountry,
) =>
	landLamp({
		...lamps,
		sun: sunOf(lamps.sun, centre, land),
		moon: moonOf(lamps.moon, sky.month, centre, land),
		rest: moonOf([0, 1, 0], sky.month, centre, land),
	});
/** How wide the eye opens in the dark: the most on a night without a moon. */
export const opened = ({ sky }: Pick<Atmosphere, "sky">) =>
	1 + 0.6 * sky.dark * (1 - moonOn(sky));
