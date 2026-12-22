import { along, type Track } from "./course";
import {
	SAMPLE,
	smooth,
	STEP,
	wrap,
	type Leg,
	type Sight,
	type Stage,
	type Start,
} from "./dive-plan";

/** Which way the passenger looks along a dive: ahead, now and then up, and a little toward the sight. */

/** The bow goes up and down, and the eye turns to a sight, no faster than this: radians a second. */
const TILTING = 0.052;
const GLANCING = 0.105;
const degrees = Math.PI / 180;

/** A step on toward a value, no faster than `most` a second. */
function ease(value: number, toward: number, tau: number, most: number) {
	const step = (toward - value) * (1 - Math.exp(-STEP / tau));
	return value + Math.max(-most * STEP, Math.min(most * STEP, step));
}

/** Where the eye is and how it looks at each sample. */
export function eyeAlong(
	from: Start,
	track: Track,
	metres: readonly number[],
	y: readonly number[],
	legs: readonly Leg[],
	sight: Sight,
	climbs: boolean,
) {
	const path = new Float32Array(metres.length * SAMPLE);
	// On from where the last dive looked, so that the view does not jump.
	let { look, pitch } = from;
	let k = 0;
	const here = metres.map((s) => along(track, s));
	for (let i = 0; i < metres.length; i++) {
		const t = from.start + i * STEP;
		while (k < legs.length - 1 && t >= legs[k]!.end) k++;
		const { stage, start } = legs[k]!;
		const { x, z, heading } = here[i]!;
		const j = Math.min(metres.length - 1, i + 1);
		const climb = Math.atan2(
			y[j]! - y[i]!,
			Math.max(0.6, metres[j]! - metres[i]!),
		);
		let turn = 0;
		let tilt = 0;
		let slow = 2;
		let slowly = 3;
		if (stage === "cruise") {
			// Into the turn a little, and up and down with the ground it follows.
			const ahead = here[Math.min(here.length - 1, i + 4)]!.heading;
			turn = Math.max(-0.12, Math.min(0.12, (ahead - heading) * 1.5));
			tilt = Math.max(
				-0.3,
				Math.min(0.3, nodding(t - from.start, -y[i]!) + climb * 0.7),
			);
			slow = 2.5;
		} else if (stage === "floor") {
			const focus = nearest(sight, x, z);
			const toward = wrap(Math.atan2(focus[1] - z, focus[0] - x) - heading);
			// A little toward it as it comes, and ahead again once it is well abeam.
			const share = 0.3 * (1 - smooth((Math.abs(toward) - 1.3) / 0.7));
			turn = Math.max(-0.44, Math.min(0.44, toward * share));
			tilt = pitchTo(sight, x, y[i]!, z, focus) + climb * 0.5;
			slow = 3;
		} else if (stage === "ascent") {
			tilt = 10 * degrees;
			slow = 5;
			slowly = 4;
		} else if (stage === "surface") {
			// Afloat and still, like a train at a station; the boat swings a little on the swell.
			turn = 0.2 * Math.sin((t - start + 6) / 30);
			slow = 3;
			slowly = 10;
		} else if (stage !== "submerge" && stage !== "breach")
			tilt = climbs
				? (9 + 3 * Math.sin((t * 2 * Math.PI) / 23)) * degrees
				: downward(stage, t - start);
		look = ease(look, turn, slowly, GLANCING);
		pitch = ease(pitch, tilt, slow, TILTING);
		path.set([x, y[i]!, z, heading, look, pitch], i * SAMPLE);
	}
	return { path, look, pitch };
}

/** The point of the sight's long axis nearest (x, z): the boat looks there. */
export function nearest(sight: Sight, x: number, z: number): [number, number] {
	const [ax, az] = sight.axis;
	const on = Math.max(
		-sight.half,
		Math.min(
			sight.half,
			(x - sight.centre[0]) * ax + (z - sight.centre[1]) * az,
		),
	);
	return [sight.centre[0] + ax * on, sight.centre[1] + az * on];
}

function pitchTo(
	sight: Sight,
	x: number,
	y: number,
	z: number,
	focus: [number, number],
) {
	const height = -sight.floorDepth + sight.focus - y;
	const flat = Math.hypot(focus[0] - x, focus[1] - z);
	return Math.max(-0.3, Math.min(0.31, Math.atan2(height, flat) * 0.7));
}

/**
 * Where the bow points on the way down, `t` seconds into a stage of it: a little down, slowly
 * nodding; in the bright water every forty seconds up to the surface overhead for a while.
 */
function downward(stage: Stage, t: number) {
	const nod = 4 * Math.sin((t * 2 * Math.PI) / 23);
	if (stage !== "shallow") return (-12 + nod) * degrees;
	return (-6 + nod + (24 - nod) * upward(t + 6)) * degrees;
}
/** Along the floor: ahead and a little down, over the shallows now and then up to the bright surface. */
function nodding(t: number, depth: number) {
	const nod = -5 + 2.5 * Math.sin((t * 2 * Math.PI) / 27);
	const bright = 1 - smooth((depth - 30) / 20);
	return (nod + (15 - nod) * bright * upward(t)) * degrees;
}
const upward = (t: number) =>
	smooth(((t % 40) - 18) / 8) - smooth(((t % 40) - 31) / 8);
