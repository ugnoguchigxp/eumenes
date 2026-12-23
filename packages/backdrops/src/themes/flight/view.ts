/** Where the flight looks, and what lies outside the picture. */
import type { FlightPose } from "./course";
import { RING_FAR } from "./shaders";

/** Past this the ground has gone into the sky (inside the coarsest ring's square). */
export const FAR = RING_FAR * 0.94;
/** A tall view, so that the ground below shows under the figure. */
export const VIEW = (52 * Math.PI) / 180;

/**
 * Whether a box, given relative to the eye, lies wholly out of the picture `m` (column-major,
 * from eye-relative metres to clip space): all its corners behind the eye, or past one edge.
 */
export function outOfSight(
	m: Float32Array,
	x0: number,
	x1: number,
	y0: number,
	y1: number,
	z0: number,
	z1: number,
) {
	let left = 0;
	let right = 0;
	let below = 0;
	let above = 0;
	let behind = 0;
	for (let n = 0; n < 8; n++) {
		const x = n & 1 ? x1 : x0;
		const y = n & 2 ? y1 : y0;
		const z = n & 4 ? z1 : z0;
		const cx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
		const cy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
		const cw = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
		if (cw <= 0) behind++;
		if (cx < -cw) left++;
		if (cx > cw) right++;
		if (cy < -cw) below++;
		if (cy > cw) above++;
	}
	return (
		behind === 8 || left === 8 || right === 8 || below === 8 || above === 8
	);
}

/** Rotation from the world to the eye (rows: right, up, back), for yaw, pitch and roll. */
function eyeBasis(yaw: number, pitch: number, roll: number) {
	const forward = [
		Math.sin(yaw) * Math.cos(pitch),
		Math.sin(pitch),
		-Math.cos(yaw) * Math.cos(pitch),
	];
	const flatRight = [Math.cos(yaw), 0, Math.sin(yaw)];
	// Up, square to forward and the level right.
	const up0 = [
		flatRight[1]! * forward[2]! - flatRight[2]! * forward[1]!,
		flatRight[2]! * forward[0]! - flatRight[0]! * forward[2]!,
		flatRight[0]! * forward[1]! - flatRight[1]! * forward[0]!,
	];
	const c = Math.cos(roll);
	const s = Math.sin(roll);
	// Rolling right: the right wing dips, the up leans to the right.
	const right = flatRight.map((r, i) => r * c - up0[i]! * s);
	const up = up0.map((u, i) => u * c + flatRight[i]! * s);
	return { right, up, forward };
}

/** The picture's own directions and its projection, worked out anew for each frame. */
export function createView() {
	const viewProj = new Float32Array(16);
	const skyRay = new Float32Array(16);
	const mirrorRay = new Float32Array(16);
	let forward: readonly number[] = [0, 0, -1];
	let across = 0;
	return {
		/** From metres relative to the eye to clip space, column-major. */
		viewProj,
		/** From a place in the picture to the way it looks, and the same as seen in level water. */
		skyRay,
		mirrorRay,
		get forward() {
			return forward;
		},
		/** Half the picture's angle from side to side. */
		get across() {
			return across;
		},
		aim({ yaw, pitch, roll }: FlightPose, aspect: number) {
			const tanY = Math.tan(VIEW / 2);
			const tanX = tanY * aspect;
			const basis = eyeBasis(yaw, pitch, roll);
			const { right, up } = basis;
			forward = basis.forward;
			across = Math.atan(tanX);
			const near = 2;
			const far = FAR * 1.6;
			// Projection × rotation, column-major; the eye sits at the origin.
			const a = (far + near) / (near - far);
			const b = (2 * far * near) / (near - far);
			for (let col = 0; col < 3; col++) {
				viewProj[col * 4] = right[col]! / tanX;
				viewProj[col * 4 + 1] = up[col]! / tanY;
				viewProj[col * 4 + 2] = -forward[col]! * a;
				viewProj[col * 4 + 3] = forward[col]!;
			}
			viewProj[12] = 0;
			viewProj[13] = 0;
			viewProj[14] = b;
			viewProj[15] = 0;
			for (let i = 0; i < 3; i++) {
				skyRay[i] = right[i]! * tanX;
				skyRay[4 + i] = up[i]! * tanY;
				skyRay[8 + i] = forward[i]!;
			}
			mirrorRay.set(skyRay);
			for (const i of [1, 5, 9]) mirrorRay[i] = -mirrorRay[i]!;
		},
	};
}
export type View = ReturnType<typeof createView>;
