import { flightFrame } from "./flight";
import { createRandom } from "../../parts/backdrop-gl";
import { DEBRIS_COUNT, DEBRIS_STRIDE, strew } from "./debris";
import { createSystem, type StarSystem } from "./systems";

/** The stars lie in a box this deep; one that passes the viewer comes back at the far end. */
export const STAR_DEPTH = 1200;

/**
 * Seconds of one jump: the stars stretch, the tunnel, and the arrival at the next system.
 * The tunnel is as long as the way is far: each jump's lasts from `tunnel` to `longest` seconds.
 */
export const jump = {
	charge: 1.6,
	tunnel: 3.4,
	longest: 13.6,
	arrive: 1.5,
} as const;
/** Seconds of coasting before a jump: the first comes sooner, so a new viewer sees one. */
export const coast = { first: [20, 30], later: [45, 85] } as const;

const tunnelIn = 0.3;
const tunnelOut = 0.45;
/** Star units a second while coasting and at full speed, and the length of a star's streak there. */
const coastSpeed = 5;
const jumpSpeed = 2600;
const streakLength = 420;
/** The longest step taken at once: a tab that was hidden does not leap through a jump. */
const longestStep = 0.25;

export type SpaceFrame = {
	system: StarSystem;
	/** 0: coasting, the stars are points. 1: full speed, the stars are streaks. */
	warp: number;
	/** How much of the tunnel between two systems shows, 0 to 1. */
	tunnel: number;
	/** 0: the system is still a point far ahead. 1: everything stands in its place. */
	arrival: number;
	/** 0: in place. 1: passed and gone. */
	leaving: number;
	/** How far the stars have come towards the viewer, within STAR_DEPTH. */
	travel: number;
	/** The length of a star's streak, in the same units. */
	streak: number;
	/** Seconds of the whole voyage and of the stay in this system. */
	clock: number;
	age: number;
	/** Jumps made so far, and how many seconds the tunnel of the last one lasts. */
	jumps: number;
	through: number;
	moving: boolean;
	/** The debris passing at this moment (see `strew`), and how many pieces of it there are. */
	debris: Float32Array;
	pieces: number;
};

const smooth = (value: number) => value * value * (3 - 2 * value);

/**
 * A voyage from star system to star system. It coasts, then now and then jumps: the stars stretch
 * into streaks, a tunnel of light passes, and the next system's worlds rise from a point ahead.
 * It follows nothing but time.
 */
export function createVoyage(
	seed = 3,
	/** Whether the area is wide: a tall one shows other pictures of the same systems. */
	wide = true,
) {
	const random = createRandom(Math.imul(seed + 17, 2246822519) >>> 0);
	for (let i = 0; i < 4; i++) random();
	const wait = ([from, to]: readonly [number, number]) =>
		from + (to - from) * random();
	let phase: "coast" | "charge" | "tunnel" | "arrive" = "coast";
	let since = 0;
	let left = wait(coast.first);
	/** How long the next tunnel is to last, where the caller of `depart` has said. */
	let asked: number | undefined;
	const frame: SpaceFrame = {
		system: createSystem(seed, 0, wide),
		warp: 0,
		tunnel: 0,
		arrival: 1,
		leaving: 0,
		travel: 0,
		streak: 0,
		clock: 0,
		age: 0,
		jumps: 0,
		through: jump.tunnel,
		moving: false,
		debris: new Float32Array(DEBRIS_COUNT * DEBRIS_STRIDE),
		pieces: 0,
	};
	function advance(seconds: number) {
		since += seconds;
		if (phase === "coast") {
			left -= seconds;
			if (left > 0) return;
			phase = "charge";
			since = 0;
		} else if (phase === "charge" && since >= jump.charge) {
			// The old worlds are gone and the tunnel hides the sky: the next system takes its place.
			phase = "tunnel";
			since = 0;
			frame.jumps++;
			frame.system = createSystem(seed, frame.jumps, wide);
			frame.age = 0;
			// Some systems lie near and some far: no two jumps take the same time.
			frame.through = asked ?? wait([jump.tunnel, jump.longest]);
			asked = undefined;
		} else if (phase === "tunnel" && since >= frame.through) {
			phase = "arrive";
			since = 0;
		} else if (phase === "arrive" && since >= jump.arrive) {
			phase = "coast";
			since = 0;
			left = wait(coast.later);
		}
	}
	function pose() {
		frame.warp = 0;
		frame.tunnel = 0;
		frame.arrival = 1;
		frame.leaving = 0;
		if (phase === "charge") {
			const part = since / jump.charge;
			frame.warp = part * part;
			frame.leaving = smooth(part);
		} else if (phase === "tunnel") {
			frame.warp = 1;
			frame.arrival = 0;
			frame.tunnel = Math.min(
				1,
				since / tunnelIn,
				(frame.through - since) / tunnelOut,
			);
		} else if (phase === "arrive") {
			const rest = 1 - since / jump.arrive;
			frame.warp = rest * rest;
			// Fast at first and slowing into place, as a ship that brakes.
			frame.arrival = 1 - rest ** 4;
		}
		frame.streak = frame.warp * frame.warp * streakLength;
	}
	return {
		get flight() {
			return flightFrame(frame, phase, since, left, jump);
		},
		/**
		 * Sets off for the next system at the next step, if the viewer is coasting. `through`: how
		 * many seconds the tunnel is to last, for a caller that must know; else the voyage decides.
		 */
		depart(through?: number) {
			if (phase !== "coast") return;
			left = 0;
			asked = through;
		},
		/** The area has another shape now: the same system is shown in a picture made for it. */
		fit(next: boolean) {
			if (next === wide) return;
			wide = next;
			frame.system = createSystem(seed, frame.jumps, wide);
		},
		/** `seconds` since the last step. With `still` nothing moves and no jump is made. */
		step(seconds: number, still: boolean): SpaceFrame {
			if (still) {
				// A jump under way is not shown half done: the viewer rests in the system it had reached.
				if (phase !== "coast") {
					phase = "coast";
					since = 0;
					left = wait(coast.later);
				}
				pose();
				frame.moving = false;
				// Nothing passes a viewer who stands still.
				frame.pieces = 0;
				return frame;
			}
			const step = Number.isFinite(seconds)
				? Math.min(longestStep, Math.max(0, seconds))
				: 0;
			advance(step);
			pose();
			const speed = coastSpeed + frame.warp * frame.warp * jumpSpeed;
			frame.travel = (frame.travel + speed * step) % STAR_DEPTH;
			frame.clock += step;
			frame.age += step;
			frame.moving = true;
			frame.pieces = strew(seed, frame.clock, frame.debris);
			return frame;
		},
	};
}
