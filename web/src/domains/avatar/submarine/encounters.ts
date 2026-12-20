import { write, type Herd } from "./herd";
import type { Dive, Encounter, EncounterKind } from "./journey";
import { MIDDLE_END, poseAt } from "./journey";
import type { Eye, Species } from "./life";
import { random } from "./noise";
import { muted, type Rgb } from "./water";

/**
 * The animals the boat meets on its way down and up, drawn along set paths. The boat goes at
 * about ten knots: dolphins keep up with it and swim round it; everything else swims its own
 * slower way through the water, a whale across or overhead, fish of the deep in the lamps and
 * the rest alone, in pairs or in a school, and the boat overtakes them and leaves them behind.
 */

type At = (
	forward: number,
	right: number,
	up: number,
) => [number, number, number];

/** How each kind that crosses the window does it. */
type Crossing = {
	herd: Species;
	count: readonly [number, number];
	size: readonly [number, number];
	/**
	 * How far out of the window, and how high above or below, when the boat comes level with it
	 * halfway through the meeting.
	 */
	forward: readonly [number, number];
	up: readonly [number, number];
	/** How fast it swims through the water, either way along the boat's, in metres a second. */
	swim: number;
	/** How far apart the members swim: out, across, up. */
	spread: readonly [number, number, number];
	tint: Rgb;
	/** How fast it beats its tail or wings, and how far. */
	pace: number;
	beat: number;
	/** Rises as it crosses (the oarfish swims upright). */
	rise?: number;
	/** Goes in pulses, as a squid jets. */
	jets?: boolean;
};

const crossings: Partial<Record<EncounterKind, Crossing>> = {
	turtle: {
		herd: "turtle",
		count: [1, 2.4],
		size: [1.1, 1.4],
		forward: [9, 13],
		up: [-1, 2],
		swim: 0.6,
		spread: [3, 4, 1.5],
		tint: [0.52, 0.48, 0.36],
		pace: 1.3,
		beat: 0.55,
	},
	manta: {
		herd: "manta",
		count: [1, 3.6],
		size: [2.4, 3.4],
		// A little above the window, so that its wings are seen from below, yet inside it.
		forward: [11, 14],
		up: [3, 4.2],
		swim: 1,
		spread: [4, 7, 0.8],
		tint: [0.3, 0.32, 0.36],
		pace: 0.9,
		beat: 1,
	},
	whaleshark: {
		herd: "whaleshark",
		count: [1, 1],
		size: [10, 12],
		forward: [22, 28],
		up: [-2, 2],
		swim: 1,
		spread: [0, 0, 0],
		tint: [0.36, 0.42, 0.48],
		pace: 1.2,
		beat: 0.6,
	},
	hammerheads: {
		herd: "hammerhead",
		count: [6, 12.9],
		size: [2.6, 3.4],
		forward: [18, 24],
		up: [-2, 3],
		swim: 1.2,
		spread: [6, 8, 3],
		tint: [0.46, 0.5, 0.54],
		pace: 4,
		beat: 1,
	},
	sunfish: {
		herd: "sunfish",
		count: [1, 2.3],
		size: [1.6, 2.2],
		forward: [8, 12],
		up: [-1, 1.5],
		swim: 0.4,
		spread: [3, 5, 2],
		tint: [0.62, 0.64, 0.66],
		pace: 1.6,
		beat: 0.5,
	},
	squid: {
		herd: "squid",
		count: [10, 18.9],
		size: [0.5, 0.7],
		forward: [7, 10],
		up: [-1, 1],
		swim: 0.8,
		spread: [3, 5, 2],
		tint: [0.74, 0.52, 0.46],
		pace: 2,
		beat: 0.3,
		jets: true,
	},
	oarfish: {
		herd: "oarfish",
		count: [1, 1],
		size: [4.5, 6],
		forward: [9, 13],
		up: [-8, -6],
		swim: 0.15,
		spread: [0, 0, 0],
		tint: [0.72, 0.74, 0.78],
		pace: 3,
		beat: 1.2,
		rise: 16,
	},
	siphonophore: {
		herd: "siphonophore",
		count: [1, 2.6],
		size: [7, 10],
		forward: [9, 14],
		up: [-3, 3],
		swim: 0.05,
		spread: [4, 4, 3],
		tint: [0.7, 0.74, 0.84],
		pace: 0.8,
		beat: 0.5,
	},
	giantsquid: {
		herd: "giantsquid",
		count: [1, 1],
		size: [6, 8],
		forward: [12, 16],
		up: [-2, 2],
		swim: 0.5,
		spread: [0, 0, 0],
		tint: [0.6, 0.36, 0.32],
		pace: 1,
		beat: 0.25,
		jets: true,
	},
};

const within = (next: () => number, [a, b]: readonly [number, number]) =>
	a + next() * (b - a);
/** In and out over the first and last three seconds of a meeting `length` long, at `t` into it. */
const fade = (t: number, length: number) =>
	Math.max(0, Math.min(1, t / 3, (length - t) / 3));

/** One animal or a group crossing the window from one side to the other. */
function crossing(
	herds: Record<Species, Herd>,
	e: Encounter,
	t: number,
	length: number,
	next: () => number,
	held: At,
	eye: Eye,
) {
	if (e.kind === "jellies") return bloom(herds, e, t, length, next, held, eye);
	const c = crossings[e.kind];
	if (!c) return;
	const count = Math.floor(within(next, c.count));
	const side = next() < 0.5 ? 1 : -1;
	const forward = within(next, c.forward);
	const up = within(next, c.up);
	const tint = muted(c.tint);
	for (let i = 0; i < count; i++) {
		const ox = (next() - 0.5) * 2 * c.spread[0];
		const or = (next() - 0.5) * 2 * c.spread[1];
		const ou = (next() - 0.5) * 2 * c.spread[2];
		const size = within(next, c.size) * fade(t, length);
		const phase = next() * 6.3;
		const lag = (next() - 0.5) * 0.06;
		const place = (time: number) => {
			let swum = c.swim * (time - length / 2 + lag * length);
			// A squid's jet: a quick push, then a glide. Its speed swings between 0.4 and 1.6
			// times its mean and never drops below nothing, so it never backs up or turns round.
			if (c.jets) swum += (c.swim * 0.6 * Math.sin(time * 1.4 + phase)) / 1.4;
			const bob = Math.sin(time * 0.5 + phase) * 0.6;
			return held(
				forward + ox,
				side * swum + or,
				up + ou + bob + (c.rise ?? 0) * (time / length),
			);
		};
		const p = place(t);
		const q = place(t + 0.2);
		write(
			herds[c.herd],
			p[0],
			p[1],
			p[2],
			size,
			q[0] - p[0],
			q[1] - p[1],
			q[2] - p[2],
			phase + t * c.pace,
			tint,
			c.beat,
		);
	}
}

const bloomTints = [muted([0.78, 0.74, 0.86]), muted([0.62, 0.58, 0.82])];

/** A bloom of jellyfish drifting in the water, pulsing, that the boat passes and leaves behind. */
function bloom(
	herds: Record<Species, Herd>,
	e: Encounter,
	t: number,
	length: number,
	next: () => number,
	at: At,
	eye: Eye,
) {
	const count = 14 + Math.floor(next() * 9);
	const side = next() < 0.5 ? 1 : -1;
	const forward = 10 + next() * 8;
	const tint = bloomTints[eye.depth > MIDDLE_END ? 1 : 0]!;
	for (let i = 0; i < count; i++) {
		const ox = (next() - 0.5) * 12;
		const or = (next() - 0.5) * 16;
		const ou = (next() - 0.5) * 10;
		const size = (0.4 + next() * 0.6) * fade(t, length);
		const phase = next() * 6.3;
		// Each its own lean, build and beat (two and a half to four seconds).
		const lean = (next() - 0.5) * 0.9;
		const turn = next() * Math.PI * 2;
		const form = next();
		const pace = 1.6 + next() * 0.9;
		const u = t / length;
		const p = at(
			forward + ox,
			side * (u - 0.5) * 3 + or,
			ou + Math.sin(t * 0.3 + phase) * 0.8 + t * 0.06,
		);
		write(
			herds.jelly,
			p[0],
			p[1],
			p[2],
			size,
			Math.cos(turn) * lean,
			1,
			Math.sin(turn) * lean,
			phase + t * pace,
			tint,
			form,
		);
	}
}

/** The direction the boat looked in when the encounter began: the animals' paths are laid out from it. */
function encounterYaw(dive: Dive, e: Encounter) {
	const i = Math.max(
		0,
		Math.min(
			dive.path.length / 6 - 1,
			Math.round((e.start - dive.start) / 0.5),
		),
	);
	return dive.path[i * 6 + 3]! + dive.path[i * 6 + 4]!;
}

/** Each animal met follows a set path through its encounter, in a frame that moves with the boat. */
export function encounter(
	herds: Record<Species, Herd>,
	e: Encounter,
	eye: Eye,
	dive: Dive,
) {
	const t = eye.time - e.start;
	const length = e.end - e.start;
	// Far off in the haze at the start and the end of a meeting: there it fades in and out.
	const faded = fade(t, length);
	const next = random(e.seed);
	// The dolphins' frame moves with the boat but keeps the direction it looked in when they came.
	const yaw0 = encounterYaw(dive, e);
	const fx = Math.cos(yaw0);
	const fz = Math.sin(yaw0);
	const rx = -fz;
	const rz = fx;
	const at = (
		forward: number,
		right: number,
		up: number,
	): [number, number, number] => [
		eye.x + fx * forward + rx * right,
		Math.min(-0.8, eye.y + up),
		eye.z + fz * forward + rz * right,
	];
	// Only the dolphins keep up with the boat (`at`). The rest swim in the water (`held`): from
	// out of the window where the boat will be halfway through the meeting, so the boat comes up
	// to them and leaves them behind. Up and down they keep with the boat, which dives and climbs
	// metres a second.
	const mid = poseAt(dive, e.start + length / 2);
	const mx = Math.cos(mid.heading + mid.look);
	const mz = Math.sin(mid.heading + mid.look);
	const held = (
		forward: number,
		right: number,
		up: number,
	): [number, number, number] => [
		mid.x + mx * forward - mz * right,
		Math.min(-0.8, eye.y + up),
		mid.z + mz * forward + mx * right,
	];
	if (e.kind === "dolphins") {
		const pod = 4 + Math.floor(next() * 11);
		for (let i = 0; i < pod; i++) {
			const ox = (next() - 0.5) * 8;
			const oy = (next() - 0.5) * 4;
			const oz = (next() - 0.5) * 8;
			const phase = next() * 6.3;
			const size = 2.1 + next() * 0.6;
			const place = (time: number) => {
				const u = time / length;
				const bob = Math.sin(time * 1.3 + phase) * 1.2;
				if (e.over) {
					const reach =
						38 - 28 * Math.max(0, Math.min(1, time / 8, (length - time) / 8));
					const a = -Math.PI * 0.8 + u * Math.PI * 2 + ox * 0.03;
					return at(
						Math.cos(a) * (reach + oz * 0.3),
						Math.sin(a) * (reach + oz * 0.3),
						oy + bob,
					);
				}
				return at(13 + oz, -34 + u * 68 + ox, oy + bob);
			};
			const p = place(t);
			const q = place(t + 0.1);
			write(
				herds.dolphin,
				p[0],
				p[1],
				p[2],
				size,
				q[0] - p[0],
				q[1] - p[1],
				q[2] - p[2],
				phase + t * 5,
				muted([0.55, 0.6, 0.66]),
				1,
			);
		}
	} else if (e.kind === "whale") {
		const kind = e.variant === 0 ? herds.humpback : herds.sperm;
		const size = (e.variant === 0 ? 13 + next() * 2 : 14 + next() * 2) * faded;
		const tint = muted(
			e.variant === 0 ? [0.36, 0.4, 0.46] : [0.42, 0.42, 0.44],
		);
		const side = next() < 0.5 ? 1 : -1;
		const distance = 20 + next() * 12;
		const lift = (next() - 0.5) * 8;
		const place = (time: number, dx: number, dz: number) => {
			const u = time / length;
			const sway = Math.sin(time * 0.15) * 2;
			// Across the boat's way at its own pace, overhead as the boat goes under it.
			if (e.over)
				return held(
					130 * (u - 0.5) + dz,
					side * 3 + dx + sway,
					// Overhead, but under the surface even near the top.
					Math.min(11, -eye.y - 4.5) + Math.sin(time * 0.2) * 1.5,
				);
			// Out of the window, swimming its own way slower than the boat, which overtakes it.
			return held(
				distance + dz,
				side * 1.8 * (time - length / 2) + dx + sway,
				lift + Math.sin(time * 0.18) * 1.5,
			);
		};
		const p = place(t, 0, 0);
		const q = place(t + 0.2, 0, 0);
		write(
			kind,
			p[0],
			p[1],
			p[2],
			size,
			q[0] - p[0],
			q[1] - p[1],
			q[2] - p[2],
			t * 1.1,
			tint,
			0.35,
		);
		if (e.calf) {
			const c = place(t, -side * 5, 3);
			const d = place(t + 0.2, -side * 5, 3);
			write(
				kind,
				c[0],
				c[1] - 2.5,
				c[2],
				size * 0.38,
				d[0] - c[0],
				d[1] - c[1],
				d[2] - c[2],
				t * 1.6 + 1,
				tint,
				0.6,
			);
		}
	} else if (e.kind === "deepfish") {
		const herd = e.variant === 0 ? herds.angler : herds.gulper;
		const size =
			(e.variant === 0 ? 0.8 + next() * 0.4 : 1.5 + next() * 0.6) * faded;
		const side = next() < 0.5 ? 1 : -1;
		const forward = 6 + next() * 4;
		const place = (time: number) =>
			held(
				forward + Math.sin(time * 0.2) * 0.6,
				side * 0.3 * (time - length / 2),
				Math.sin(time * 0.3) * 0.5 - 0.5,
			);
		const p = place(t);
		const q = place(t + 0.1);
		write(
			herd,
			p[0],
			p[1],
			p[2],
			size,
			q[0] - p[0],
			q[1] - p[1],
			q[2] - p[2],
			t * 2,
			muted(e.variant === 0 ? [0.3, 0.28, 0.28] : [0.22, 0.2, 0.24]),
			0.6,
		);
	} else crossing(herds, e, t, length, next, held, eye);
}
