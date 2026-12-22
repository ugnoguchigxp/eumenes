import { WIND } from "./dunes";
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
 * the wind blows along (./dunes/sea.ts): the wind lays every slip face on the lee side, so those
 * lie in shade while the long windward slopes are lit aslant, dunes and ripples alike. Were the two
 * in one line, or square to each other, there would be no light and shade to tell the dunes by.
 */
const DESERT_HIGHEST = (21 * Math.PI) / 180;
const DESERT_SUN = WIND + Math.PI + (40 * Math.PI) / 180;

/**
 * The flight's sun over `land`, a unit vector in the world, from the clock's sun; `centre` is the heading the
 * flight swings about (radians, as the pose's yaw).
 */
export function sunOf(
	sun: readonly number[],
	centre = 0,
	land?: FlightCountry,
): [number, number, number] {
	const highest = land === "desert" ? DESERT_HIGHEST : SUN_HIGHEST;
	const y = Math.min(sun[1]!, Math.sin(highest));
	const across = Math.sqrt(Math.max(0, 1 - y * y));
	if (land === "desert")
		return [Math.sin(DESERT_SUN) * across, y, -Math.cos(DESERT_SUN) * across];
	const c = Math.cos(SUN_TURN + centre);
	const s = Math.sin(SUN_TURN + centre);
	const x = sun[0]! * c - sun[2]! * s;
	const z = sun[0]! * s + sun[2]! * c;
	const flat = Math.hypot(x, z) || 1;
	return [(x / flat) * across, y, (z / flat) * across];
}
