import { defaultTrainChoice } from "../train/environment";
import {
	atmosphere,
	inputsOf,
	lerpInputs,
	type Atmosphere,
	type Inputs,
} from "../train/sky";
import {
	clarity,
	defaultSubmarineChoice,
	type SubmarineChoice,
} from "./environment";
import { createJourney, openingAt, poseAt, stageAt } from "./journey";
import type { SeaScene } from "./scene";
import { figureLight, opticsAt } from "./water";

/** The local time is read again this often; the sky changes far more slowly than that. */
const clockSeconds = 20;
const busyFrameSeconds = 1 / 60;
const frameSeconds = 1 / 30;
/** How long the light takes to turn to a newly chosen time, and the water to clear or cloud. */
const turnSeconds = 4;

export type SubmarineOptions = {
	/** Which voyage: the same number makes the same dives. A new one each time by default. */
	seed?: number;
	/**
	 * Seconds into the voyage to start from. By default a chance place on the first dive's way
	 * down and past its sight.
	 */
	start?: number;
	/** The local time the sky and the light in the shallows follow; the real one by default. */
	now?: () => Date;
};

/**
 * The view from a submarine's window behind the figure: down through the bright water and the
 * twilight to a sight on the floor (a city, a sunken city of old, the deep, a wreck, a volcano,
 * a reef), round it, up again and a minute afloat before the next dive. Schools of fish, a pod
 * of dolphins, a whale or the fish of the deep come by on the way. The caller's one drawing loop
 * drives it. Where WebGL cannot start, the layer reports itself lost and draws nothing.
 */
export function createSubmarine(
	host: HTMLElement,
	/** Asks for another frame: the context was lost, or the scene has just become ready. */
	onLost?: () => void,
	options: SubmarineOptions = {},
) {
	const canvas = document.createElement("canvas");
	canvas.className = "avatar-submarine";
	canvas.setAttribute("aria-hidden", "true");
	host.insertBefore(canvas, host.querySelector("canvas"));
	const seed = options.seed ?? Math.floor(Math.random() * 100000);
	const journey = createJourney(seed);
	const now = options.now ?? (() => new Date());
	const light = new Float32Array(8);
	let time = options.start ?? 0;
	/**
	 * With no set start, where in the first dive to open (0 to 1): placed at the first picture,
	 * once the saved sight has decided what that dive is.
	 */
	let opening = options.start === undefined ? Math.random() : undefined;
	let lost = false;
	let disposed = false;
	let scene: SeaScene | undefined;
	let previous: number | undefined;
	let read = clockSeconds;
	let choice: SubmarineChoice = { ...defaultSubmarineChoice };
	const inputs = () =>
		inputsOf(now(), { ...defaultTrainChoice, time: choice.time });
	let target: Inputs = inputs();
	/** The light and the water as last shown, and where a turn to a new choice began. */
	let shown: Inputs = target;
	let from: Inputs = target;
	let clear = 1;
	let clearFrom = 1;
	/** Seconds into the turn to a new choice; at `turnSeconds`, none is under way. */
	let turning = turnSeconds;
	/** Whether a picture has been shown: the saved choice is the first one, with no turn to it. */
	let drawn = false;
	let sky: Atmosphere = atmosphere(target);
	const whenLost = () => {
		lost = true;
		onLost?.();
	};
	canvas.addEventListener("webglcontextlost", whenLost);
	function size() {
		const pixels = Math.min(devicePixelRatio, 1.5);
		scene?.resize(host.clientWidth, host.clientHeight, pixels);
	}
	// Load three.js only for this theme; until then the area's own background shows.
	void import("./scene")
		.then(({ createSeaScene }) => {
			if (disposed || lost) return;
			scene = createSeaScene(canvas, seed);
			size();
			// A loop resting under reduced motion would never draw the sea.
			onLost?.();
		})
		.catch(() => {
			if (!disposed) whenLost();
		});
	/** Whether the next frames need the display's full rate: under way the view scrolls past. */
	function busy() {
		return stageAt(journey.diveAt(time), time).stage !== "surface";
	}
	return {
		resize: size,
		get lost() {
			return lost;
		},
		/** `seconds`: a running clock. With `still` one picture stays. Returns whether it is moving. */
		render(seconds: number, still: boolean) {
			if (opening !== undefined) {
				time = openingAt(journey.diveAt(0), opening);
				opening = undefined;
			}
			const due = busy() ? busyFrameSeconds : frameSeconds;
			// A little early still counts: the display's frames are not exactly 1/60 s apart.
			if (!still && previous !== undefined && seconds - previous < due - 0.003)
				return true;
			const step =
				previous === undefined ? 0 : Math.min(0.25, seconds - previous);
			previous = seconds;
			if (!still) time += step;
			read += step;
			if (read >= clockSeconds || still) {
				read = 0;
				target = inputs();
			}
			// A new choice turns the light and the water to it over a few seconds; a still
			// picture shows it at once.
			turning =
				still || !drawn ? turnSeconds : Math.min(turnSeconds, turning + step);
			drawn = true;
			const u = turning / turnSeconds;
			const eased = u * u * (3 - 2 * u);
			shown = u < 1 ? lerpInputs(from, target, eased) : target;
			sky = atmosphere(shown);
			const wanted = clarity[choice.water];
			clear = u < 1 ? clearFrom + (wanted - clearFrom) * eased : wanted;
			const dive = journey.diveAt(time);
			const pose = poseAt(dive, time);
			const leg = stageAt(dive, time);
			const optics = opticsAt(-pose.y, sky, clear);
			figureLight(optics, light);
			if (!scene || lost) return !still;
			try {
				scene.draw({
					time,
					step: still ? 0 : step,
					dive,
					pose,
					leg,
					optics,
					still,
				});
			} catch {
				const broken = scene;
				scene = undefined;
				broken.dispose();
				broken.renderer.forceContextLoss();
				if (!lost) whenLost();
				return false;
			}
			return !still;
		},
		/**
		 * The passenger's time of day, sight and water. Cheap to call every frame: only a change
		 * starts the slow turn of the light and the water, and a new sight waits for the next dive.
		 */
		environment(next: SubmarineChoice) {
			if (
				next.time === choice.time &&
				next.sight === choice.sight &&
				next.water === choice.water
			)
				return;
			if (next.sight !== choice.sight)
				journey.choose(next.sight === "auto" ? null : next.sight, time, !drawn);
			from = shown;
			clearFrom = clear;
			choice = { ...next };
			target = inputs();
			turning = 0;
		},
		/** The light the water throws on the figure in front of it: r, g, b and an amount (0 to 1). */
		light,
		/** Where the voyage is now, for tests: seconds, the dive's number, its stage and its sight. */
		get place() {
			const dive = journey.diveAt(time);
			return {
				time,
				dive: dive.index,
				stage: stageAt(dive, time).stage,
				sight: dive.sight.kind,
			};
		},
		dispose() {
			disposed = true;
			canvas.removeEventListener("webglcontextlost", whenLost);
			scene?.dispose();
			if (!lost) scene?.renderer.forceContextLoss();
			canvas.remove();
		},
	};
}
export type Submarine = ReturnType<typeof createSubmarine>;
export { createJourney, sightKinds, type SightKind } from "./journey";
