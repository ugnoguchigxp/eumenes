import { defaultTrainChoice, type TrainChoice } from "./environment";
import { CRUISE, createRide, createRoute } from "./route";
import type { TrainScene } from "./scene";
import { atmosphere, inputsOf, lerpInputs, type Inputs } from "./sky";

/** The light that falls through the window on the figure: the day's, or the tunnel lamps'. */
const dayShare = 0.22;
const nightShare = 0.1;
const tunnelLight = [0.86, 0.66, 0.44];
/** The local time is read again this often; the sky changes far more slowly than that. */
const clockSeconds = 20;
/** A new choice of time, season or weather comes in over this long. */
const turnSeconds = 6;
/** Switching landscapes fades out over this long, rebuilds, and fades back in. */
const fadeSeconds = 0.5;
const frameSeconds = 1 / 60;
const waitFrameSeconds = 1 / 15;

export type TrainOptions = {
	/** Which line: the same number runs past the same towns. A new one each time by default. */
	seed?: number;
	/** Metres along the line to start from. */
	start?: number;
	/** The local time the sky follows; the real one by default. */
	now?: () => Date;
};

/**
 * The view from a train window behind the figure: a town made up as it goes, fields and hills,
 * stations, bridges and tunnels, under the sky of the local time of day. The caller's one drawing
 * loop drives it; null where WebGL is not available.
 */
export function createTrain(
	host: HTMLElement,
	/** Asks for another frame: the context was lost, or the scene has just become ready. */
	onLost?: () => void,
	options: TrainOptions = {},
) {
	const canvas = document.createElement("canvas");
	canvas.className = "avatar-train";
	canvas.setAttribute("aria-hidden", "true");
	// Before the ribbons' canvas and the model's, whichever was made first: later ones lie over it.
	host.insertBefore(canvas, host.querySelector("canvas"));
	let rides = 0;
	const seedOf = () =>
		options.seed !== undefined
			? options.seed + rides++
			: Math.floor(Math.random() * 100000);
	let choice: TrainChoice = { ...defaultTrainChoice };
	let route = createRoute(seedOf(), choice.landscape);
	let ride = createRide(route, options.start ?? 0);
	const now = options.now ?? (() => new Date());
	const light = new Float32Array(4);
	let lost = false;
	let disposed = false;
	let scene: TrainScene | undefined;
	let previous: number | undefined;
	let read = 0;
	let begun: number | undefined;
	let changed = false;
	let target: Inputs = inputsOf(now(), choice);
	let shown: Inputs = target;
	let from: Inputs = target;
	let turnStarted: number | undefined;
	/** Whether a picture has been shown yet: the saved choice is the first one, with no turn to it. */
	let drawn = false;
	let sky = atmosphere(shown);
	/** A new landscape chosen: fading out from the old line, or in on the new one, since `at`. */
	let going: { phase: "out" | "in"; at?: number } | undefined;
	function goElsewhere() {
		route = createRoute(seedOf(), choice.landscape);
		ride = createRide(route, drawn ? 0 : (options.start ?? 0));
		scene?.restart(route);
	}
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
		.then(({ createTrainScene }) => {
			if (disposed || lost) return;
			scene = createTrainScene(canvas, route);
			size();
			// A loop resting under reduced motion would never draw the town.
			onLost?.();
		})
		.catch(() => {
			// No WebGL 2 here: the layer is lost, and the stage gives up after a few tries.
			if (!disposed) whenLost();
		});
	return {
		resize: size,
		get lost() {
			return lost;
		},
		/** `seconds`: a running clock. With `still` one picture stays. Returns whether it is moving. */
		render(seconds: number, still: boolean) {
			// Displays faster than this gain nothing a passing town needs.
			// Standing at a platform only clouds move unless rain, snow or drying drops are active.
			const hasWeather =
				sky.rain > 0.01 || sky.snow > 0.01 || Boolean(scene?.activeDrops);
			const due =
				going || !ride.waiting
					? frameSeconds
					: hasWeather
						? 1 / 30
						: waitFrameSeconds;
			if (!still && previous !== undefined && seconds - previous < due)
				return true;
			const step = previous === undefined ? 0 : seconds - previous;
			previous = seconds;
			begun ??= seconds;
			let whole = still;
			if (going) {
				if (still) {
					goElsewhere();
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
			if (!still) ride.step(step);
			read += step;
			if (read >= clockSeconds || still || changed) {
				read = 0;
				target = inputsOf(now(), choice);
				if (changed && !still && drawn) {
					from = shown;
					turnStarted = seconds;
				}
				changed = false;
			}
			// A new choice comes in slowly; the clock's own drift is followed at once.
			const turned =
				turnStarted === undefined || still
					? 1
					: Math.min(1, (seconds - turnStarted) / turnSeconds);
			if (turned >= 1) turnStarted = undefined;
			const ease = turned * turned * (3 - 2 * turned);
			shown = turned >= 1 ? target : lerpInputs(from, target, ease);
			sky = atmosphere(shown);
			if (!scene || lost) return !still;
			const clock = seconds - begun;
			// A carriage sways a little, more at speed.
			const pace = ride.speed / CRUISE;
			const sway = still
				? 0
				: pace * (0.018 * Math.sin(clock * 7.3) + 0.01 * Math.sin(clock * 2.9));
			try {
				scene.draw(ride.distance, clock, sky, sway, whole, ride.speed, step);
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
			const inside = route
				.between(ride.distance - 1, ride.distance + 1)
				.find((event) => event.kind === "tunnel");
			if (
				inside &&
				ride.distance > inside.start + 3 &&
				ride.distance < inside.end - 3
			) {
				// The lamps on the wall pass the window every 20 metres.
				const pass = 0.5 + 0.5 * Math.cos((ride.distance / 20) * 2 * Math.PI);
				light.set([...tunnelLight, 0.18 + 0.14 * pass]);
			} else {
				// Overcast days throw less light on the figure, and a greyer one.
				const clear = 0.45 + 0.55 * Math.min(1, sky.sunStrength / 0.86);
				light.set([
					...sky.sunColour,
					(dayShare + (nightShare - dayShare) * sky.night) * clear,
				]);
			}
			return !still;
		},
		/**
		 * The passenger's time, season, weather and landscape. Cheap to call every frame: only a
		 * change starts the window's slow turn to the new light and weather, or fades to the new line.
		 */
		environment(next: TrainChoice) {
			if (next.landscape !== choice.landscape) {
				choice = { ...choice, landscape: next.landscape };
				if (drawn) going = { phase: "out" };
				else goElsewhere();
			}
			if (
				next.time === choice.time &&
				next.season === choice.season &&
				next.weather === choice.weather
			)
				return;
			choice = {
				...choice,
				time: next.time,
				season: next.season,
				weather: next.weather,
			};
			changed = true;
		},
		/** The light the window throws on the figure in front of it: r, g, b and an amount (0 to 1). */
		light,
		dispose() {
			disposed = true;
			canvas.removeEventListener("webglcontextlost", whenLost);
			scene?.dispose();
			if (!lost) scene?.renderer.forceContextLoss();
			canvas.remove();
		},
	};
}
export type Train = ReturnType<typeof createTrain>;
