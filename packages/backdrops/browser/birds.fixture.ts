import { createAerial } from "../src/themes/flight";
import {
	defaultFlightChoice,
	type FlightChoice,
} from "../src/themes/flight/environment";
import { createTrain } from "../src/themes/train";
import {
	defaultTrainChoice,
	type TrainChoice,
} from "../src/themes/train/environment";
import { createWalk } from "../src/themes/walk";
import {
	defaultWalkChoice,
	type WalkChoice,
} from "../src/themes/walk/environment";

export type BirdsAsked = {
	seed: number;
	/** The local hour and the month (1 to 12). */
	hour: number;
	month: number;
	/** The picture is taken once a bird in it is as near as this, metres. */
	within: number;
	/** Seconds after which it is taken all the same. */
	most: number;
} & (
	| {
			theme: "walk";
			choice: Partial<WalkChoice>;
			/** Metres along the way it sets out from. */
			start: number;
	  }
	| { theme: "train"; choice: Partial<TrainChoice> }
	| { theme: "flight"; choice: Partial<FlightChoice> }
);

declare global {
	interface Window {
		/** Runs one theme by itself on a clock of its own until a bird is near enough; the picture then stays. Returns after how many seconds, and how near that bird is. */
		birdsAbout: (
			asked: BirdsAsked,
		) => Promise<{ seconds: number; near: number }>;
		/** Goes on for a while, and until a bird is near enough again. */
		birdsLater: () => Promise<{ seconds: number; near: number }>;
		/** Draws that same moment again, with or without the birds. */
		birdsDrawn: (drawn: boolean) => void;
	}
}

const pause = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
let shown: { dispose(): void } | undefined;
let again = () => {};

/** Leaves out what is drawn with the birds' poses (uPoses) while `drawn` is false. */
let drawn = true;
const draw = WebGL2RenderingContext.prototype.drawElementsInstanced;
WebGL2RenderingContext.prototype.drawElementsInstanced = function (...args) {
	if (!drawn) {
		const program = this.getParameter(this.CURRENT_PROGRAM);
		if (program && this.getUniformLocation(program, "uPoses")) return;
	}
	draw.apply(this, args);
};
window.birdsDrawn = (now) => {
	drawn = now;
	// (More than once: clouds are put together from several pictures.)
	for (let i = 0; i < 8; i++) again();
};

window.birdsAbout = async (asked) => {
	shown?.dispose();
	const host = document.getElementById("root")!;
	const now = new Date(2026, asked.month - 1, 15, asked.hour);
	const options = { seed: asked.seed, now: () => now, random: () => 0.3 };
	const open = () => {
		if (asked.theme === "walk") {
			const { start } = asked;
			const walk = createWalk(host, undefined, { ...options, start });
			walk.environment({ ...defaultWalkChoice, ...asked.choice });
			return walk;
		}
		if (asked.theme === "train") {
			const train = createTrain(host, undefined, options);
			train.environment({ ...defaultTrainChoice, ...asked.choice });
			return train;
		}
		const flight = createAerial(host, undefined, options);
		flight.environment({ ...defaultFlightChoice, ...asked.choice });
		return flight;
	};
	const theme = open();
	shown = theme;
	theme.resize();
	const canvas = host.querySelector("canvas")!;
	let clock = 0;
	let seconds = 0;
	let near = Number.POSITIVE_INFINITY;
	const go = async (from: number) => {
		for (let i = 0; seconds < asked.most; i++) {
			theme.render(clock, false);
			if (theme.lost) throw new Error(`${asked.theme} was lost`);
			// Its mountains are still being made.
			if (canvas.style.opacity === "0") {
				clock += 0.02;
				await pause(20);
				continue;
			}
			// In long steps until some come near, then as it runs.
			near = theme.nearestBird;
			if (near < asked.within && seconds >= from) break;
			const step = near < asked.within * 1.3 ? 1 / 24 : 1 / 5;
			seconds += step;
			clock += step;
			if (i % 4 === 0) await pause();
		}
		return { seconds, near };
	};
	again = () => theme.render(clock, false);
	window.birdsLater = () => go(seconds + 1.5);
	return go(0);
};
