import {
	createWalk,
	defaultWalkChoice,
	type WalkChoice,
} from "../src/themes/walk";

const STEP = 1 / 24;
const wake: (() => void)[] = [];
let seconds = 0;
let walk: NonNullable<ReturnType<typeof createWalk>>;
let choice: WalkChoice;
let again = 0;
const host = document.createElement("div");

const show = {
	/** Begins a walk `start` metres along, in a field of `size`. */
	begin(
		asked: Partial<WalkChoice>,
		seed: number,
		start: number,
		size: [number, number],
	) {
		walk?.dispose();
		host.style.cssText = `position:relative;width:${size[0]}px;height:${size[1]}px`;
		document.body.replaceChildren(host);
		seconds = 0;
		choice = { ...defaultWalkChoice, ...asked };
		walk = createWalk(host, () => wake.splice(0).forEach((go) => go()), {
			seed,
			start,
			now: () => new Date(2026, 9, 10, 18),
		})!;
		walk.resize();
	},
	choose(asked: Partial<WalkChoice>) {
		choice = { ...choice, ...asked };
	},
	/** Asks for the same place and area once more. */
	again() {
		again++;
	},
	/** Goes on until the picture has come in whole, at most `most` seconds of the clock on the wall. */
	async shown(most = 40) {
		const canvas = host.querySelector("canvas")!;
		const until = performance.now() + most * 1000;
		let drawn = 0;
		while (performance.now() < until && !walk.lost) {
			show.go(1);
			// (Fading out, the old picture is still there.)
			drawn = canvas.style.opacity === "" ? drawn + 1 : 0;
			if (drawn > 3) return true;
			await new Promise((resolve) => setTimeout(resolve, 4));
		}
		return false;
	},
	/** Goes on for so many pictures; the longest, in milliseconds of the page's own work. */
	go(pictures: number) {
		let longest = 0;
		for (let i = 0; i < pictures; i++) {
			const from = performance.now();
			walk.environment(choice, again);
			walk.render((seconds += STEP), false);
			longest = Math.max(longest, performance.now() - from);
		}
		return longest;
	},
	/**
	 * How much of the picture flickers while one goes on by some millimetres at a time: of a thousand
	 * places in it so many are neither what they were nor on their way to what they come to be.
	 */
	shimmer() {
		const canvas = host.querySelector("canvas")!;
		const { width, height } = canvas;
		const flat = new OffscreenCanvas(width, height).getContext("2d", {
			willReadFrequently: true,
		})!;
		// (All that is far ahead is built first.)
		show.go(48);
		const pictures = Array.from({ length: 5 }, () => {
			walk.environment(choice, again);
			walk.render((seconds += 0.003), false);
			flat.drawImage(canvas, 0, 0);
			const { data } = flat.getImageData(0, 0, width, height);
			return Float32Array.from(
				{ length: width * height },
				(_, i) =>
					0.3 * data[i * 4]! +
					0.59 * data[i * 4 + 1]! +
					0.11 * data[i * 4 + 2]!,
			);
		});
		let jumps = 0;
		let changed = 0;
		for (let i = 0; i < width * height; i++) {
			const at = pictures.map((picture) => picture[i]!);
			const turns = [1, 2, 3].map((k) =>
				Math.abs(at[k - 1]! - 2 * at[k]! + at[k + 1]!),
			);
			if ((turns[0]! + turns[1]! + turns[2]!) / 3 > 40) jumps++;
			if (at[0] !== at[4]) changed++;
		}
		return {
			perMille: (jumps / (width * height)) * 1000,
			changed: changed / (width * height),
		};
	},
	/** The picture as it is now, and what is known of the walk. */
	look() {
		show.go(1);
		const canvas = host.querySelector("canvas")!;
		const url = canvas.toDataURL("image/png");
		const error = canvas.getContext("webgl2")!.getError();
		return {
			url,
			error,
			lost: walk.lost,
			walked: walk.walked,
			held: walk.held,
			light: [...walk.light].map((v) => +v.toFixed(3)),
			gait: walk.gait,
		};
	},
	end() {
		walk.dispose();
		return walk.held;
	},
};
export type WalkCityPage = typeof show;
declare global {
	interface Window {
		walkCity: WalkCityPage;
	}
}
window.walkCity = show;
