import { random } from "../noise";
import { Mesh, ROUND, unit, type Shade, type V3 } from "./forms-mesh";

/**
 * The branching corals: limbs that part again at each joint and turn up toward the light, drawn as
 * thin rods of three or four faces. Three habits of the reef (a domed cushion with its tips all on
 * one face, open antlers, short thick fingers), a small stubby bush, a coarse one for far off, and the bamboo
 * coral of the deep, which branches in one plane like a candlestick. A thicket is dark down among
 * its limbs and pale at its growing tips.
 */

type Next = () => number;

/**
 * Little light gets down among the limbs of a thicket `high` and `wide` (half across): the lower
 * and the nearer the middle, the darker.
 */
function shadow(mesh: Mesh, high: number, wide: number) {
	mesh.darken((x, y, z) => {
		const out = Math.max(y / high, Math.hypot(x, z) / wide);
		const lit = Math.min(1, Math.max(0, (out - 0.4) / 0.55));
		return -0.4 * (1 - lit);
	}, -0.57);
}

const add = (a: V3, b: V3, k = 1): V3 => [
	a[0] + b[0] * k,
	a[1] + b[1] * k,
	a[2] + b[2] * k,
];
const mix = (a: V3, b: V3, t: number): V3 => [
	a[0] + (b[0] - a[0]) * t,
	a[1] + (b[1] - a[1]) * t,
	a[2] + (b[2] - a[2]) * t,
];
const spread = (next: Next, k: number): V3 => [
	(next() - 0.5) * k,
	(next() - 0.5) * k,
	(next() - 0.5) * k,
];
/** A way out from the axis at `yaw`, `rise` up from level. */
const way = (yaw: number, rise: number): V3 => [
	Math.cos(yaw) * Math.cos(rise),
	Math.sin(rise),
	Math.sin(yaw) * Math.cos(rise),
];

/** How one habit of branching grows. */
type Habit = {
	seed: number;
	/** Trunks from the foot, and how many times each limb parts. */
	trunks: number;
	forks: number;
	/** How many it parts into at the first joint, the second, and so on. */
	parts: readonly number[];
	/** The first limb's length and thickness, and what each joint leaves of them. */
	length: number;
	thick: number;
	shorter: number;
	thinner: number;
	/** How far a child turns off its parent, and how strongly it then turns upward. */
	open: number;
	lift: number;
	/** The trunks' rise from level. */
	rise: readonly [number, number];
	tip: number;
};

/** Grows a limb from `at` along `heading`, then its children from its end. */
function limb(
	mesh: Mesh,
	next: Next,
	habit: Habit,
	at: V3,
	heading: V3,
	depth: number,
) {
	const length = habit.length * habit.shorter ** depth * (0.75 + 0.5 * next());
	const thick = habit.thick * habit.thinner ** depth;
	// It bends upward along its way, so its end stands more upright than its start.
	const turned = unit(add(heading, [0, habit.lift, 0]));
	const mid = add(add(at, heading, length * 0.55), spread(next, length * 0.2));
	const end = add(mid, turned, length * 0.5);
	const last = depth >= habit.forks;
	// Paler at each joint, from the dark foot outward.
	const tone = (joint: number) => -0.54 + (joint / (habit.forks + 1)) * 0.6;
	mesh.rod(
		last ? [at, mid, end] : [at, end],
		last ? [thick, thick * 0.85, thick * 0.62] : [thick, thick * habit.thinner],
		3,
		last ? habit.tip : 0.2,
		last
			? [tone(depth), tone(depth + 0.6), 0.22, 0.4]
			: [tone(depth), tone(depth + 1)],
	);
	if (last) return;
	const count = habit.parts[depth] ?? 2;
	const turn = next() * Math.PI * 2;
	for (let k = 0; k < count; k++) {
		const a = turn + (k / count) * Math.PI * 2;
		const off: V3 = unit([Math.cos(a), (next() - 0.5) * 0.4, Math.sin(a)]);
		limb(
			mesh,
			next,
			habit,
			mix(at, end, 0.94),
			unit(add(turned, off, habit.open * (0.7 + 0.6 * next()))),
			depth + 1,
		);
	}
}

function thicket(habit: Habit, foot: number) {
	const mesh = new Mesh();
	const next = random(habit.seed);
	const [low, high] = habit.rise;
	for (let k = 0; k < habit.trunks; k++) {
		const yaw = ((k + (next() - 0.5) * 0.5) / habit.trunks) * Math.PI * 2;
		// Every other trunk stands steeper, to fill the middle.
		const part = k % 2 ? 0.55 + 0.45 * next() : next() * 0.45;
		limb(
			mesh,
			next,
			habit,
			[Math.cos(yaw) * foot, 0, Math.sin(yaw) * foot],
			way(yaw, low + (high - low) * part),
			0,
		);
	}
	shadow(mesh, 0.8, 0.5);
	return mesh.geometry({ crease: ROUND });
}

/**
 * A cushion (Acropora of the shallows): many limbs out from one foot, each with a branchlet off its
 * side, their tips all reaching one domed face.
 */
export function cushion() {
	const mesh = new Mesh();
	const next = random(1201);
	const limbs = 34;
	for (let k = 0; k < limbs; k++) {
		// Spread over the dome, the lowest nearly level.
		const up = 1 - ((k + 0.5) / limbs) * 0.9;
		const yaw = k * 2.39996 + (next() - 0.5) * 0.5;
		const out = Math.sqrt(1 - up * up);
		const long = 0.9 + next() * 0.18;
		const tip: V3 = [
			Math.cos(yaw) * out * 0.5 * long,
			0.18 + up * 0.42 * long,
			Math.sin(yaw) * out * 0.5 * long,
		];
		const foot: V3 = [Math.cos(yaw) * 0.05, 0, Math.sin(yaw) * 0.05];
		// Out low, then turning up to the face.
		const knee: V3 = [tip[0] * 0.82, tip[1] * 0.62, tip[2] * 0.82];
		mesh.rod(
			[foot, knee, tip],
			[0.064, 0.044, 0.032],
			3,
			0.8,
			[-0.55, -0.28, 0.26, 0.4],
		);
		// A branchlet off its inner side, standing up to the same face.
		const side = next() < 0.5 ? 1 : -1;
		const root = mix(foot, knee, 0.72);
		const end: V3 = [
			root[0] - Math.sin(yaw) * 0.08 * side + tip[0] * 0.04,
			tip[1] + 0.02 + next() * 0.05,
			root[2] + Math.cos(yaw) * 0.08 * side + tip[2] * 0.04,
		];
		mesh.rod([root, end], [0.04, 0.03], 3, 0.9, [-0.42, 0.2, 0.36]);
	}
	shadow(mesh, 0.6, 0.5);
	return mesh.geometry({ crease: ROUND });
}

/** Open antlers (staghorn): few long limbs, parting and parting again, much water between them. */
export const antlers = () =>
	thicket(
		{
			seed: 77,
			trunks: 7,
			forks: 2,
			parts: [2, 3],
			length: 0.34,
			thick: 0.06,
			shorter: 0.82,
			thinner: 0.74,
			open: 0.95,
			lift: 0.75,
			rise: [0.35, 1.25],
			tip: 2.4,
		},
		0.05,
	);

/** Short thick fingers crowded on a low base. */
export function fingers() {
	const mesh = new Mesh();
	const next = random(415);
	const count = 44;
	for (let k = 0; k < count; k++) {
		const r = 0.43 * Math.sqrt((k + 0.4) / count);
		const yaw = k * 2.39996 + (next() - 0.5) * 0.6;
		const foot: V3 = [Math.cos(yaw) * r * 0.8, 0, Math.sin(yaw) * r * 0.8];
		const tall = (0.52 - 0.5 * r) * (0.7 + 0.6 * next());
		const lean = add(way(yaw, 1.35 - r * 1.7), spread(next, 0.45));
		const mid = add(foot, unit(lean), tall * 0.55);
		const end = add(mid, unit(add(lean, [0, 0.8, 0])), tall * 0.5);
		const thick = 0.037 + 0.018 * next();
		// Knobbed: a finger swells again below its blunt end.
		mesh.rod(
			[foot, mid, end],
			[thick * 1.1, thick * 0.82, thick],
			4,
			0.9,
			[-0.55, -0.22, 0.22, 0.38],
		);
	}
	shadow(mesh, 0.45, 0.46);
	return mesh.geometry({ crease: ROUND });
}

/**
 * A small bush (Pocillopora): stubby branches crowded all over one rounded body, blunt and pale at
 * their ends, few enough faces for many of them.
 */
export function sprigs() {
	const mesh = new Mesh();
	const next = random(904);
	// The dark among the branches, so that nobody sees through to what is behind.
	const foot = mesh.ring([0, 0, 0], 6, () => [0.2, 0], 0, -0.6);
	const body = mesh.ring([0, 0.2, 0], 6, () => [0.31, 0], 0.5, -0.56);
	mesh.band(foot, body);
	mesh.fan(body, mesh.point(0, 0.36, 0, -0.5));
	const count = 19;
	for (let k = 0; k < count; k++) {
		const up = 1 - ((k + 0.5) / count) * 0.88;
		const yaw = k * 2.39996 + (next() - 0.5) * 0.5;
		const out = Math.sqrt(1 - up * up);
		const long = 0.84 + next() * 0.26;
		const tip: V3 = [
			Math.cos(yaw) * out * 0.5 * long,
			0.08 + up * 0.46 * long + 0.05 * out,
			Math.sin(yaw) * out * 0.5 * long,
		];
		const root: V3 = [tip[0] * 0.55, tip[1] * 0.5, tip[2] * 0.55];
		// Thicker toward its end than where it leaves the body.
		const thick = 0.06 + 0.016 * next();
		mesh.rod([root, tip], [thick * 0.8, thick], 3, 0.6, [-0.5, 0.06, 0.26]);
	}
	return mesh.geometry({ crease: ROUND });
}

/** What stands for any thicket far off: a few stout straight limbs within the same outline. */
export function coarseThicket() {
	const mesh = new Mesh();
	const next = random(12);
	for (let k = 0; k < 13; k++) {
		const up = 1 - ((k + 0.5) / 13) * 0.82;
		const yaw = k * 2.39996;
		const out = Math.sqrt(1 - up * up) * 0.5;
		const tip: V3 = [
			Math.cos(yaw) * out,
			0.14 + up * (0.4 + 0.14 * next()),
			Math.sin(yaw) * out,
		];
		mesh.rod([[0, 0, 0], tip], [0.12, 0.055], 3, 1, [-0.42, 0.08, 0.22]);
	}
	return mesh.geometry({ crease: ROUND });
}

/**
 * Bamboo coral: in one plane (x–y), a stem and limbs that leave it, run out and turn straight up,
 * swelling at every joint.
 */
export function candelabrum() {
	const mesh = new Mesh();
	const next = random(58);
	/** A limb of joints through `through`, thicker at each. */
	const jointed = (through: readonly V3[], thick: number) => {
		const path: V3[] = [through[0]!];
		const radii = [thick * 1.3];
		// Chalk white between the joints, brown horn at them.
		const node: Shade = [-0.42, -0.52, -0.6];
		const tones: Shade[] = [node];
		for (let i = 1; i < through.length; i++) {
			path.push(mix(through[i - 1]!, through[i]!, 0.5), through[i]!);
			radii.push(thick * 0.72, thick * 1.45);
			tones.push(0.3, i < through.length - 1 ? node : 0.2);
		}
		mesh.rod(path, radii, 3, 1.2, [...tones, 0.4]);
	};
	const stem: V3[] = [
		[0, 0, 0],
		[0.015, 0.24, 0],
		[-0.01, 0.48, 0.01],
		[0.02, 0.72, 0],
		[0.01, 0.96, 0],
	];
	jointed(stem, 0.027);
	const limbs: [joint: number, out: number, top: number][] = [
		[1, -0.42, 0.72],
		[1, 0.36, 0.88],
		[2, -0.27, 0.93],
		[2, 0.45, 0.7],
		[3, -0.16, 1],
		[3, 0.21, 0.99],
	];
	for (const [joint, out, top] of limbs) {
		const from = stem[joint]!;
		const elbow: V3 = [
			from[0] + out * 0.72,
			from[1] + 0.09 + next() * 0.04,
			(next() - 0.5) * 0.08,
		];
		const turn: V3 = [from[0] + out, from[1] + 0.2, (next() - 0.5) * 0.1];
		jointed([from, elbow, turn, [turn[0] + out * 0.05, top, turn[2]]], 0.019);
	}
	return mesh.geometry({ crease: ROUND });
}
