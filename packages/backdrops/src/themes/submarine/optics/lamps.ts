import type { Vec3 } from "./daylight";
import type { Rgb } from "./kinds";

/** One of the craft's lamps, its places counted from the eye: to the right, up and ahead. */
export type Lamp = {
	/** Metres from the eye. */
	at: Vec3;
	/** The way it points, of length 1. */
	aim: Vec3;
	/** Its light, as much of it as is on. */
	colour: Rgb;
	/** The cosines of its cone's half angle: within the first all its light, past the second none. */
	cone: [number, number];
	/** Metres at which its light has fallen to a half. */
	reach: number;
};

/**
 * The lamps' light keeps its colour for this many metres, there and back together. In real water
 * a tenth of the red is left five metres off, and no lamp would show the colour of anything: as
 * with the daylight's balance, this is a camera's choice and not the water's.
 */
export const LAMP_FREE = 80;
/** Past that it fades by this share of what the water would take. */
const LAMP_FADES = 0.4;
/**
 * The metres of water that the lamps' light is taken to have come through after `way` metres there
 * and back: next to none at first and more and more past `LAMP_FREE`, with no edge between.
 */
export const lampWater = (way: number) =>
	(LAMP_FADES * way ** 4) / (way ** 3 + LAMP_FREE ** 3);
/** The same for the shaders. */
export const lampWaterGlsl = /* glsl */ `
float lampWater(float way) {
	float cubed = way * way * way;
	return ${LAMP_FADES.toFixed(3)} * way * cubed / (cubed + ${(LAMP_FREE ** 3).toFixed(1)});
}
`;

const toward = (from: Vec3, to: Vec3): Vec3 => {
	const way = to.map((v, i) => v - from[i]!) as Vec3;
	const length = Math.hypot(...way);
	return way.map((v) => v / length) as Vec3;
};
const cone = (inner: number, outer: number): [number, number] => [
	Math.cos((inner * Math.PI) / 180),
	Math.cos((outer * Math.PI) / 180),
];
const lamp = (
	at: Vec3,
	to: Vec3,
	colour: Rgb,
	spread: [number, number],
	reach: number,
): Lamp => ({ at, aim: toward(at, to), colour, cone: spread, reach });

/**
 * The lights that stay: one high on the right gives things their shape and their shadows, a weak
 * cold one on the left keeps the far side from going black, one under the craft lights the floor.
 * None stands at the eye, as a lamp there lights everything flat and the water before it grey.
 */
const steady: Lamp[] = [
	lamp([3.2, 2.4, 0.3], [0, -1, 16], [7.4, 6.95, 6.2], cone(20, 56), 42),
	lamp([-3, 0.4, 0.3], [0, -1, 14], [2.5, 2.9, 3.2], cone(24, 62), 40),
	lamp([0, -1, 0.5], [0, -9, 8], [1.3, 1.3, 1.25], cone(45, 75), 16),
];
const SPOT: Rgb = [9, 8.6, 7.8];
const spotCone = cone(5, 17);

/**
 * How far the two spots swing to either side, in radians. They stand well out to the craft's sides:
 * from there their beams are seen going out into the water, not looked along.
 */
const SWING = 0.61;

/**
 * Where the spot `i` of the two points at `time`: from side to side, the one going left as the
 * other goes right, each at a pace that slowly drifts so that the two never fall in step.
 */
function sweep(time: number, i: number): Vec3 {
	// Once across and back in about half a minute, a little faster or slower by turns.
	const yaw =
		SWING *
		Math.sin(
			time * 0.21 + i * Math.PI + 0.6 * Math.sin(time * 0.037 + i * 2.3),
		);
	const pitch = -0.16 + 0.1 * Math.sin(time * 0.053 + i * 1.9);
	const flat = Math.cos(pitch);
	return [Math.sin(yaw) * flat, Math.sin(pitch), Math.cos(yaw) * flat];
}

/**
 * The craft's five lamps with `on` (0 to 1) of their light: the three that stay (the first alone
 * throws shadows), then the two spots that pick out what is farther off.
 */
export const lampRig = (on: number, time: number): Lamp[] =>
	[
		...steady,
		...[0, 1].map((i): Lamp => ({
			at: [i ? -4.4 : 4.4, 1.5, 0.5],
			aim: sweep(time, i),
			colour: SPOT,
			cone: spotCone,
			reach: 48,
		})),
	].map((one) => ({ ...one, colour: one.colour.map((c) => c * on) as Rgb }));
export const LAMPS = 5;
