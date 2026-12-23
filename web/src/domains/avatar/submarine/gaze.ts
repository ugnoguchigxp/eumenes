import { companyOf, LEVEL } from "./animals/ways";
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
import type { Encounter } from "./meetings";

/** Which way the passenger looks along a dive: ahead, now and then up, a little toward the sight and to the animals met. */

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
	return path;
}

/** The eye turns as far as this to an animal, which it keeps a third of the way out from the middle, not in it. */
const TOWARD = 40 * degrees;
const ASIDE = 17 * degrees;
/** As far up or down from the middle it may be; and the bow goes no farther up and down for it than this. */
const ABOUT = 10 * degrees;
const [LOWEST, HIGHEST] = [-12 * degrees, 18 * degrees];
/** Past this bearing it is let go. */
const GONE = 83 * degrees;
/** Farther off it is not seen, metres; and the eye turns to where it will be so many seconds on. */
const FAR = 45;
const LEAD = 1.5;

const held = (value: number, low: number, high: number) =>
	Math.max(low, Math.min(high, value));

/** Has the eye turn, in the `path` it was given, to the animals met as they come by: they swim beside the way. */
export function turnToAnimals(
	path: Float32Array,
	from: number,
	encounters: readonly Encounter[],
) {
	const last = path.length / SAMPLE - 1;
	const sample = (time: number) => {
		const at = SAMPLE * held(Math.round((time - from) / STEP), 0, last);
		return path.subarray(at, at + SAMPLE) as unknown as [
			x: number,
			y: number,
			z: number,
			heading: number,
			look: number,
			pitch: number,
		];
	};
	/** Where the middle of those met in `e` is seen from the boat then: how far to the right, and up. */
	function seen(e: Encounter, time: number) {
		const { middle, along: beside, beside: side } = companyOf(e);
		if (!middle) return undefined;
		const [x, , z, heading] = sample(time);
		const frame = beside
			? [x, 0, z, heading]
			: sample(e.start + (e.end - e.start) * LEVEL);
		const [out, ahead, up] = middle(time - e.start);
		const [c, s] = [Math.cos(frame[3]!), Math.sin(frame[3]!)];
		const dx = frame[0]! + c * ahead - s * out * side - x;
		const dz = frame[2]! + s * ahead + c * out * side - z;
		const flat = Math.hypot(dx, dz);
		const right = wrap(Math.atan2(dz, dx) - heading);
		if (flat > FAR || Math.abs(right) > GONE) return undefined;
		return { right, up: Math.atan2(up, flat) };
	}
	let [look, pitch] = [path[4]!, path[5]!];
	/** How far the eye has turned from where it would look. */
	let [aside, tilt] = [0, 0];
	for (let i = 0; i <= last; i++) {
		const t = from + i * STEP;
		const e = encounters.find(({ start, end }) => t >= start && t < end);
		const at = e && seen(e, Math.min(e.end, t + LEAD));
		const p = i * SAMPLE;
		const [ahead, level] = [path[p + 4]!, path[p + 5]!];
		aside = ease(
			aside,
			at
				? held(
						held(ahead, at.right - ASIDE, at.right + ASIDE),
						-TOWARD,
						TOWARD,
					) - ahead
				: 0,
			1.2,
			GLANCING,
		);
		tilt = ease(
			tilt,
			at
				? held(
						held(level, at.up - ABOUT, at.up + ABOUT),
						Math.min(level, LOWEST),
						Math.max(level, HIGHEST),
					) - level
				: 0,
			1.5,
			TILTING,
		);
		if (i > 0) {
			look += held(ahead + aside - look, -GLANCING * STEP, GLANCING * STEP);
			pitch += held(level + tilt - pitch, -TILTING * STEP, TILTING * STEP);
		}
		path[p + 4] = look;
		path[p + 5] = pitch;
	}
	return { look, pitch };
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
