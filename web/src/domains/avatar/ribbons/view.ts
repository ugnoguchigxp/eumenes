import type { RibbonFrame } from "./motion";
import { EYE_DISTANCE } from "./shaders";

/** The viewer sees 65 degrees from top to bottom. */
export const VIEW_ANGLE = 65;
export const NEAR = 1;
export const FAR = 10000;
/** Half the height the viewer sees at distance 1. */
export const halfView = Math.tan((VIEW_ANGLE * Math.PI) / 360);
/**
 * How long one of the flight's own units counts as for a vision, in metres: the flight's middle is
 * then nine metres off. Nearer, the cubes are too large to follow a bend; farther, the flames stay low.
 */
const metres = 0.03;

/** How far to the side the flight is moved, for its middle to be where the figure stands. */
export const shiftOf = ({ anchor }: RibbonFrame["pose"], aspect: number) =>
	(anchor - 0.5) * 2 * EYE_DISTANCE * halfView * aspect;

/**
 * How the viewer sees the flight, told in the flight's own space, in metres: there what a ribbon has
 * laid stays where it is, and a vision's patterns stay on it, however the flight is turned and moved.
 * `matrix`: the viewer's axes and place, row by row.
 */
export function sightOf({ tilt, pose }: RibbonFrame, aspect: number) {
	const scale = metres / pose.scale;
	// The shaders' `carry` taken back: from the flight's middle to the viewer, then turned back.
	const out = [
		-shiftOf(pose, aspect),
		-pose.lift,
		EYE_DISTANCE + pose.depth,
	] as const;
	const axes = [0, 3, 6].map((i) => [tilt[i]!, tilt[i + 1]!, tilt[i + 2]!]);
	const eye = axes.map(
		([x, y, z]) => scale * (x! * out[0] + y! * out[1] + z! * out[2]),
	);
	return {
		matrix: [...axes.flatMap((row, i) => [...row, eye[i]!]), 0, 0, 0, 1],
		eye,
		near: NEAR * scale,
		far: FAR * scale,
	};
}
