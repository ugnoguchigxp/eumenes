import { drawingRatio } from "../../parts/pixels";
import { defaultSceneryChoice } from "../../parts/climate/choice";
import {
	atmosphere,
	inputsOf,
	lerpInputs,
	type Atmosphere,
	type Inputs,
} from "../../parts/climate/atmosphere";
import { defaultSubmarineChoice, type SubmarineChoice } from "./environment";
import type { Look, Vision } from "../../parts/vision/kinds";
import { floorAt } from "./ground";
import {
	createJourney,
	openingAt,
	poseAt,
	stageAt,
	type Journey,
} from "./journey";
import type { SeaScene } from "./scene";
import { mixWater, waterKinds, type WaterKind } from "./optics/kinds";
import { figureLight, opticsAt } from "./optics/optics";

/** The local time is read again this often; the sky changes far more slowly than that. */
const clockSeconds = 20;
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
 * The view ahead from a small craft under the sea, behind the figure: down through the bright water
 * and the twilight to a sight on the floor (a city, a sunken city of old, the deep, a wreck, a
 * volcano, a reef), past it, up again and a minute afloat before the next dive. Schools of fish, a pod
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
	/** Laid out once the hills of the floor are made: its way follows their valleys. */
	let journey: Journey | undefined;
	const now = options.now ?? (() => new Date());
	const light = new Float32Array(8);
	let time = options.start ?? 0;
	/** How the picture is drawn; the scene's last pass reads it each frame. */
	const look: Look = { vision: "none" };
	let lost = false;
	let disposed = false;
	/** Calls off the wait for the hills. */
	let making: (() => void) | undefined;
	let scene: SeaScene | undefined;
	let previous: number | undefined;
	let read = clockSeconds;
	let choice: SubmarineChoice = { ...defaultSubmarineChoice };
	const inputs = () =>
		inputsOf(now(), { ...defaultSceneryChoice, time: choice.time });
	let target: Inputs = inputs();
	/** The light and the water as last shown, and where a turn to a new choice began. */
	let shown: Inputs = target;
	let from: Inputs = target;
	let water: WaterKind = waterKinds[choice.water];
	let waterFrom = water;
	/** Seconds into the turn to a new choice; at `turnSeconds`, none is under way. */
	let turning = turnSeconds;
	/** Whether a picture has been shown: the saved choice is the first one, with no turn to it. */
	let drawn = false;
	let sky: Atmosphere = atmosphere(target);
	const whenLost = () => {
		lost = true;
		making?.();
		onLost?.();
	};
	canvas.addEventListener("webglcontextlost", whenLost);
	function size() {
		const pixels = drawingRatio(host.clientWidth, host.clientHeight, 1.5);
		scene?.resize(host.clientWidth, host.clientHeight, pixels);
	}
	/** Lays out the voyage, to the saved sight if one is chosen, and with no set start opens it somewhere on its first dive. */
	function open() {
		journey = createJourney(seed);
		if (choice.sight !== "auto") journey.choose(choice.sight, time, true);
		if (options.start === undefined)
			time = openingAt(journey.diveAt(0), Math.random());
		return journey;
	}
	/** Where the boat is now, and the light and the water there. */
	function frameAt(journey: Journey, step: number, still: boolean) {
		const dive = journey.diveAt(time);
		const pose = poseAt(dive, time);
		const floor = -floorAt(dive.floor, pose.x, pose.z);
		const optics = opticsAt(
			-pose.y,
			sky,
			water,
			// Past this the light from it does not come back up.
			floor + pose.y < 100 ? floor : null,
		);
		const leg = stageAt(dive, time);
		return { optics, frame: { time, step, dive, pose, leg, optics, still } };
	}
	/** Lets the page do its own work in between. */
	const breath = () => new Promise((resume) => setTimeout(resume));
	// Load three.js only for this theme; until then the area's own background shows.
	void import("./scene")
		.then(async ({ createSeaScene }) => {
			// Choosing the theme, the making and the compiling each hold the page up for a moment: not
			// in one go.
			await breath();
			if (disposed || lost) return;
			const made = createSeaScene(canvas, seed, look);
			made.resize(16, 16, 1);
			const gone = () => disposed || lost;
			/** Everything it needs before its first picture; whether it is to be shown. */
			async function prepare() {
				const raised = await new Promise<boolean>((done) => {
					making = () => done(false);
					if (gone()) done(false);
					else
						made.raise(
							() => done(true),
							() => done(false),
						);
				});
				if (!raised || gone()) return false;
				const voyage = open();
				await breath();
				if (!gone()) await made.fill();
				if (!gone()) await made.compile(frameAt(voyage, 0, true).frame);
				return !gone();
			}
			if (!(await prepare().catch(() => false))) {
				made.dispose();
				if (!lost) made.renderer.forceContextLoss();
				if (!gone()) whenLost();
				return;
			}
			scene = made;
			size();
			// A loop resting under reduced motion would never draw the sea.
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
		/** `seconds`: a running clock. With `still` one picture stays. Returns whether it is moving. */
		render(seconds: number, still: boolean) {
			const step =
				previous === undefined ? 0 : Math.min(0.25, seconds - previous);
			previous = seconds;
			// The voyage waits for its first picture.
			if (!still && scene) time += step;
			read += step;
			if (read >= clockSeconds || still) {
				read = 0;
				target = inputs();
			}
			// A new choice turns the light and the water to it over a few seconds; a still
			// picture shows it at once.
			turning =
				still || !drawn ? turnSeconds : Math.min(turnSeconds, turning + step);
			const u = turning / turnSeconds;
			const eased = u * u * (3 - 2 * u);
			shown = u < 1 ? lerpInputs(from, target, eased) : target;
			sky = atmosphere(shown);
			const wanted = waterKinds[choice.water];
			water = u < 1 ? mixWater(waterFrom, wanted, eased) : wanted;
			if (!scene || !journey || lost) {
				// The bright water, until it is known where the boat is.
				figureLight(opticsAt(12, sky, water, null), light);
				return !still;
			}
			drawn = true;
			const { frame, optics } = frameAt(journey, still ? 0 : step, still);
			figureLight(optics, light);
			try {
				scene.draw(frame);
				if (!still) journey.prepare(time);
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
				journey?.choose(
					next.sight === "auto" ? null : next.sight,
					time,
					!drawn,
				);
			from = shown;
			waterFrom = water;
			choice = { ...next };
			target = inputs();
			turning = 0;
		},
		/** How the picture is drawn (../../parts/vision). Cheap to call every frame. */
		vision(next: Vision) {
			look.vision = next;
		},
		/** The light the water throws on the figure in front of it: r, g, b and an amount (0 to 1). */
		light,
		/** Where the voyage is now, for tests: seconds, the dive's number, its stage and its sight. */
		get place() {
			if (!journey) return;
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
			making?.();
			canvas.removeEventListener("webglcontextlost", whenLost);
			scene?.dispose();
			if (!lost) scene?.renderer.forceContextLoss();
			canvas.remove();
		},
	};
}
export type Submarine = ReturnType<typeof createSubmarine>;
export {
	defaultSubmarineChoice,
	submarineSights,
	submarineTimes,
	submarineWaters,
	type SubmarineChoice,
	type SubmarineSight,
	type SubmarineWater,
} from "./environment";
