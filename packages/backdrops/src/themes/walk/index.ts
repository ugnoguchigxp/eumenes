import { drawingRatio } from "../../parts/pixels";
import { createSceneryClock } from "../../parts/climate/clock";
import { defaultWalkChoice, type WalkChoice } from "./environment";
import { createRoad } from "./road";
import type { WalkScene } from "./scene";
import { createWalker, type CompanionGait } from "./walker";
import { createWorld } from "./world";

/** The light of the day on the figure, a little less by night. */
const dayShare = 0.36;
const nightShare = 0.14;
/** Going elsewhere: the picture fades out over this long, and in again from the new road. */
const fadeSeconds = 0.5;

export type WalkOptions = {
	/** Which land: the same number walks the same roads. A new one each time by default. */
	seed?: number;
	/** Metres along the road to start from. */
	start?: number;
	/** The local time the sky follows; the real one by default. */
	now?: () => Date;
};

/**
 * An endless walk behind the figure: a paved road made up as it goes, along coasts, over wooded
 * hills, up mountains in hairpins and now and then across an open highland with the far ranges in
 * view, under the sky of the local time of day. No towns and no one else. The caller's one drawing
 * loop drives it; null where WebGL is not available.
 */
export function createWalk(
	host: HTMLElement,
	/** Asks for another frame: the context was lost, or the scene has just become ready. */
	onLost?: () => void,
	options: WalkOptions = {},
) {
	const canvas = document.createElement("canvas");
	canvas.className = "avatar-walk";
	canvas.setAttribute("aria-hidden", "true");
	// Before the ribbons' canvas and the model's, whichever was made first: later ones lie over it.
	host.insertBefore(canvas, host.querySelector("canvas"));
	// Each walk in a land of its own: a given seed, then the next ones for the next walks.
	let walks = 0;
	const seedOf = () =>
		options.seed !== undefined
			? options.seed + walks++
			: Math.floor(Math.random() * 100000);
	let seed = seedOf();
	let road = createRoad(createWorld(seed), seed);
	let walker = createWalker(road, options.start ?? 0);
	const daylight = createSceneryClock(options.now);
	const light = new Float32Array(8);
	light[7] = 1;
	let lost = false;
	let disposed = false;
	let scene: WalkScene | undefined;
	let previous: number | undefined;
	let begun: number | undefined;
	let choice: WalkChoice = { ...defaultWalkChoice };
	let drawn = false;
	/** The big mountains are still being made: nothing shows until they are. */
	let waiting = false;
	let gait: CompanionGait | null = null;
	/** A new country chosen: fading out from the old road, or in on the new one, since `at`. */
	let going: { phase: "out" | "in"; at?: number } | undefined;
	/** Starts again on a new road through the chosen country, at the chosen pace. */
	function goElsewhere() {
		seed = seedOf();
		road = createRoad(createWorld(seed, choice.land), seed);
		walker = createWalker(road, drawn ? 0 : (options.start ?? 0), choice.pace);
		scene?.restart(road);
	}
	const whenLost = () => {
		if (lost) return;
		lost = true;
		onLost?.();
	};
	/** Lost for want of the mountains: the context itself still lives, and is given back in dispose. */
	const whenLostAlive = () => {
		if (!disposed) whenLost();
	};
	canvas.addEventListener("webglcontextlost", whenLost);
	function size() {
		const pixels = drawingRatio(host.clientWidth, host.clientHeight, 1.5);
		scene?.resize(host.clientWidth, host.clientHeight, pixels);
	}
	// Load three.js only for this theme; until then the area's own background shows.
	void Promise.all([import("./scene"), import("../../parts/trees/stock")])
		.then(async ([{ createWalkScene }, { treeStock }]) => {
			const trees = await treeStock();
			if (disposed || lost) return;
			scene = createWalkScene(canvas, road, trees);
			size();
			// A loop resting under reduced motion would never draw the road.
			onLost?.();
		})
		.catch(() => {
			if (!disposed) whenLost();
		});
	return {
		resize: size,
		get lost() {
			return lost;
		},
		/** Metres to the nearest bird in the picture, for tests; Infinity with none. */
		get nearestBird() {
			return scene?.nearestBird ?? Number.POSITIVE_INFINITY;
		},
		/** Metres walked, for tests. */
		get walked() {
			return walker.walked;
		},
		/** `seconds`: a running clock. With `still` one picture stays. Returns whether it is moving. */
		render(seconds: number, still: boolean) {
			// A long pause (a hidden tab) is not walked through at once.
			const step =
				previous === undefined ? 0 : Math.min(0.25, seconds - previous);
			previous = seconds;
			begun ??= seconds;
			const sky = daylight.frame(seconds, step, still, drawn);
			if (!scene || lost) return !still;
			if (!scene.ready) {
				// Nothing to show yet: the area's own background, and then the walk fades in.
				waiting = true;
				canvas.style.opacity = "0";
				// (Wakes a loop resting under reduced motion, as when the scene is loaded.)
				scene.raise(() => {
					if (!disposed && !lost) onLost?.();
				}, whenLostAlive);
				return true;
			}
			// Going elsewhere: out, then the new road made whole while nothing shows, then in.
			let whole = still;
			if (waiting) {
				// The first picture comes in the same way.
				waiting = false;
				going = { phase: "in" };
				whole = true;
			}
			if (going) {
				if (still) {
					// (A fade in is to the road already walked.)
					if (going.phase === "out") goElsewhere();
					going = undefined;
				} else {
					going.at ??= seconds;
					const t = Math.min(1, (seconds - going.at) / fadeSeconds);
					if (going.phase === "out" && t >= 1) {
						goElsewhere();
						going = { phase: "in", at: seconds };
						whole = true;
					} else if (going.phase === "in" && t >= 1) going = undefined;
				}
				const t =
					going?.at === undefined
						? 1
						: Math.min(1, (seconds - going.at) / fadeSeconds);
				canvas.style.opacity = going
					? String(going.phase === "out" ? 1 - t : t)
					: "";
			}
			if (!still) walker.step(step);
			try {
				const pose = walker.pose(step, whole);
				scene.draw(pose, seconds - begun, sky, whole, step);
				const { speed, roadYaw, phase, bob, sway } = pose;
				gait = still ? null : { speed, roadYaw, phase, bob, sway };
				drawn = true;
			} catch {
				// The context still lives: give it back now, which also marks the layer lost.
				const broken = scene;
				scene = undefined;
				broken.dispose();
				broken.renderer.forceContextLoss();
				if (!lost) whenLost();
				return false;
			}
			// Overcast days throw less light on the figure, and a greyer one.
			const clear = 0.45 + 0.55 * Math.min(1, sky.sunStrength / 0.86);
			const dirX = Math.max(-1, Math.min(1, sky.sun[0]));
			const darkness = Math.min(
				1,
				sky.night * 0.72 + sky.cloud * sky.thick * 0.18,
			);
			const floorShadow = 1 - sky.night * 0.45;
			light.set([
				...sky.sunColour,
				(dayShare + (nightShare - dayShare) * sky.night) * clear,
				dirX,
				sky.sun[1],
				darkness,
				floorShadow,
			]);
			return !still;
		},
		/**
		 * The walker's time, season, weather, pace and country. Cheap to call every frame: only a
		 * change starts the slow turn to the new light and weather, or to the new pace; another
		 * country starts the walk again on a new road there (at once before the first picture).
		 */
		environment(next: WalkChoice) {
			if (next.land !== choice.land) {
				choice = { ...choice, land: next.land };
				if (drawn) going = { phase: "out" };
				else goElsewhere();
			}
			if (next.pace !== choice.pace) {
				walker.pace = next.pace;
				// Before the first picture the walk starts at the chosen pace; later it eases into it.
				if (!drawn) walker.settle();
				choice = { ...choice, pace: next.pace };
			}
			daylight.environment(next);
		},
		/** The light of the day on the figure in front: r, g, b, amount, dirX, dirY, darkness, floorShadow. */
		light,
		/** Share the heading and step of the last rendered road. */
		get gait(): CompanionGait | null {
			return lost ? null : gait;
		},
		dispose() {
			disposed = true;
			canvas.removeEventListener("webglcontextlost", whenLost);
			scene?.dispose();
			// (Also when lost for want of the mountains: the context itself still lives then.)
			scene?.renderer.forceContextLoss();
			canvas.remove();
		},
	};
}
export type Walk = ReturnType<typeof createWalk>;
export {
	defaultWalkChoice,
	walkLands,
	walkPaces,
	walkSeasons,
	walkTimes,
	walkWeathers,
	type WalkChoice,
	type WalkLand,
	type WalkPace,
} from "./environment";
export { gaits, type CompanionGait } from "./walker";
