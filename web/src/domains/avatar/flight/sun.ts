/**
 * The sun the flight is lit by: turned round so that the low sun of evening stands ahead of the
 * way the flight swings about and the midday sun to the side, and never higher than this
 * (radians), so the land keeps its shadows.
 */
const SUN_TURN = (-70 * Math.PI) / 180;
const SUN_HIGHEST = (40 * Math.PI) / 180;

/**
 * The flight's sun, a unit vector in the world, from the clock's sun; `centre` is the heading the
 * flight swings about (radians, as the pose's yaw).
 */
export function sunOf(
	sun: readonly number[],
	centre = 0,
): [number, number, number] {
	const c = Math.cos(SUN_TURN + centre);
	const s = Math.sin(SUN_TURN + centre);
	const x = sun[0]! * c - sun[2]! * s;
	const z = sun[0]! * s + sun[2]! * c;
	const y = Math.min(sun[1]!, Math.sin(SUN_HIGHEST));
	const flat = Math.hypot(x, z) || 1;
	const across = Math.sqrt(Math.max(0, 1 - y * y));
	return [(x / flat) * across, y, (z / flat) * across];
}
