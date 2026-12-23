import { drawingRatio } from "../../parts/pixels";
import { createSceneryClock } from "../../parts/climate/clock";
import type { SceneryChoice } from "../../parts/climate/choice";
import type { Look, Vision } from "../../parts/vision/kinds";
import { createCourse, type Course, type FlightPose } from "./course";
import {
	defaultFlightChoice,
	flightCountries,
	type FlightChoice,
	type FlightCountry,
} from "./environment";
import { groundReady } from "./ground";
import type { FlightScene } from "./scene";
import { lampOf } from "./sun";

/** The light of the day on the figure, a little less by night. */
const dayShare = 0.36;
const nightShare = 0.14;
/** Going over to another country: the picture fades out over this long, and in again there. */
const fadeSeconds = 0.6;
/** With `auto`, each country is flown for this long, give or take. */
const stayShortest = 170;
const stayLongest = 260;
/**
 * The flight draws at most this many pixels: smooth at full HD is enough, and a larger area is
 * drawn at this size and scaled up.
 */
const pixelBudget = 1920 * 1080;

/** Always a clear sky, at the height of summer's sun: the flight has no weather or season. */
const climate = (time: FlightChoice["time"]): SceneryChoice => ({
	time,
	season: "summer",
	weather: "clear",
});

export type FlightOptions = {
	/** Which world: the same number flies the same way. A new one each time by default. */
	seed?: number;
	/** The local time the sky follows; the real one by default. */
	now?: () => Date;
	/** The order countries come in with `auto`; a random one by default. */
	random?: () => number;
};

/**
 * An endless flight behind the figure, low and fast over a sea of clouds, the open ocean, desert
 * dunes, an ice field or a land of volcanoes, the heading wandering a little left and right, under the clear sky of the
 * local time. Made from code alone, without three.js. The caller's one drawing loop drives it;
 * without WebGL2 the layer reports itself lost.
 */
export function createAerial(
	host: HTMLElement,
	/** Asks for another frame: the context was lost, or the scene has just become ready. */
	onLost?: () => void,
	options: FlightOptions = {},
) {
	const canvas = document.createElement("canvas");
	canvas.className = "avatar-flight";
	canvas.setAttribute("aria-hidden", "true");
	// Before the ribbons' canvas and the model's, whichever was made first: later ones lie over it.
	host.insertBefore(canvas, host.querySelector("canvas"));
	const random = options.random ?? Math.random;
	let flights = 0;
	const seedOf = () =>
		options.seed !== undefined
			? options.seed + flights++
			: Math.floor(random() * 100000);
	/** Countries that could not be made while another was flown: `auto` leaves them out. */
	const barred = new Set<FlightCountry>();
	const pick = (not?: FlightCountry) => {
		const others = flightCountries.filter(
			(land) => land !== not && !barred.has(land),
		);
		return others[Math.floor(random() * others.length)] ?? "clouds";
	};
	let choice: FlightChoice = { ...defaultFlightChoice };
	let country: FlightCountry = pick();
	/** Undefined while the country's mountains are still being made. */
	let course: Course | undefined;
	let seed = seedOf();
	const stay = () => stayShortest + random() * (stayLongest - stayShortest);
	/** With `auto`, when the next country comes (seconds flown in this one). */
	let until = stay();
	let flownHere = 0;
	const daylight = createSceneryClock(options.now);
	daylight.environment(climate(choice.time));
	const light = new Float32Array(8);
	light[7] = 1;
	/** How the picture is drawn; the scene reads it each frame. */
	const look: Look = { vision: "none" };
	let lost = false;
	let disposed = false;
	let scene: FlightScene | undefined;
	let previous: number | undefined;
	let begun: number | undefined;
	let drawn = false;
	/** The country's mountains are still being made: nothing shows until they are. */
	let waiting = false;
	let pose: FlightPose | undefined;
	/** Another country: fading out of the old one, or in over the new, since `at`. */
	let going:
		{ phase: "out" | "in"; at?: number; to: FlightCountry } | undefined;
	function goTo(land: FlightCountry) {
		country = land;
		course = undefined;
		seed = seedOf();
		flownHere = 0;
		until = stay();
	}
	const whenLost = () => {
		if (lost) return;
		lost = true;
		onLost?.();
	};
	canvas.addEventListener("webglcontextlost", whenLost);
	function size() {
		const width = host.clientWidth;
		const height = host.clientHeight;
		const fit = Math.sqrt(pixelBudget / Math.max(1, width * height));
		const pixels = Math.min(drawingRatio(width, height, 1.5), fit);
		scene?.resize(width, height, pixels);
	}
	// Load the scene only for this theme; until then the area's own background shows.
	void import("./scene")
		.then(({ createFlightScene }) => {
			if (disposed || lost) return;
			try {
				scene = createFlightScene(canvas, seed, look);
			} catch {
				// What was made before the failure goes with the context.
				canvas
					.getContext("webgl2")
					?.getExtension("WEBGL_lose_context")
					?.loseContext();
				whenLost();
				return;
			}
			size();
			// A loop resting under reduced motion would never draw the flight.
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
		/** The country flown over now. */
		get country() {
			return country;
		},
		/** Metres flown over this country, for tests. */
		get flown() {
			return course?.flown ?? 0;
		},
		/** `seconds`: a running clock. With `still` one picture stays. Returns whether it is moving. */
		render(seconds: number, still: boolean) {
			// A long pause (a hidden tab) is not flown through at once.
			const step =
				previous === undefined ? 0 : Math.min(0.25, seconds - previous);
			previous = seconds;
			begun ??= seconds;
			if (!still) {
				course?.step(step);
				flownHere += step;
			}
			// With `auto`, on to another country after a while.
			if (!going && choice.land === "auto" && flownHere > until)
				going = { phase: "out", to: pick(country) };
			if (going) {
				if (still || !drawn || waiting) {
					// Nothing to fade out of. (A fade in is to the country already flown.)
					if (going.phase === "out") goTo(going.to);
					going = undefined;
				} else {
					going.at ??= seconds;
					const t = Math.min(1, (seconds - going.at) / fadeSeconds);
					if (going.phase === "out" && t >= 1) {
						goTo(going.to);
						going = { phase: "in", at: seconds, to: going.to };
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
			const sky = daylight.frame(seconds, step, still, drawn);
			if (!course && groundReady(country)) course = createCourse(country, seed);
			if (!scene || lost) return !still;
			// The mountains and the dunes are made the first time they may be flown over: this
			// country's first, and with `auto` the others' once it can be shown.
			for (const land of choice.land === "auto" && scene.ready(country)
				? flightCountries
				: [country])
				if (!scene.ready(land) && (land === country || !barred.has(land)))
					scene.raise(
						// (Wakes a loop resting under reduced motion, as when the scene is loaded.)
						() => {
							if (!disposed && !lost) onLost?.();
						},
						// Only the country flown over is missed; another is left out from now on.
						() => {
							if (disposed) return;
							if (land === country) whenLost();
							else barred.add(land);
						},
						land,
					);
			if (!course || !scene.ready(country)) {
				// Nothing to show yet: the area's own background, and then the new country fades in.
				waiting = true;
				canvas.style.opacity = "0";
				return true;
			}
			if (waiting) {
				waiting = false;
				// The one still picture shows at once: there is no next frame to fade in on.
				if (still) canvas.style.opacity = "";
				else going ??= { phase: "in", at: seconds, to: country };
			}
			try {
				pose = course.pose();
				scene.draw(country, pose, sky, seconds - begun, still);
				drawn = true;
			} catch {
				// The context still lives: give it back now, which also marks the layer lost.
				const broken = scene;
				scene = undefined;
				broken.dispose();
				broken.loseContext();
				if (!lost) whenLost();
				return false;
			}
			// The figure is lit from where the flight's sun stands, seen from the heading; low sun
			// or night throws less light on it.
			const [sx, sy, sz] = lampOf(sky, pose?.centre ?? 0, country);
			const yaw = pose?.yaw ?? 0;
			const dirX = Math.max(
				-1,
				Math.min(1, sx * Math.cos(yaw) + sz * Math.sin(yaw)),
			);
			light.set([
				...sky.sunColour,
				(dayShare + (nightShare - dayShare) * sky.night) *
					(0.45 + 0.55 * Math.min(1, sky.sunStrength / 0.86)),
				dirX,
				sy,
				Math.min(1, sky.night * 0.72),
				1 - sky.night * 0.45,
			]);
			return !still;
		},
		/**
		 * The time of day and the country. Cheap to call every frame: only a change starts the slow
		 * turn to the new light, or the fade over to the chosen country (at once before the first
		 * picture).
		 */
		environment(next: FlightChoice) {
			if (next.land !== choice.land) {
				choice = { ...choice, land: next.land };
				if (next.land !== "auto") {
					// Still fading out: go there instead.
					if (going?.phase === "out") going.to = next.land;
					else if (next.land !== country)
						going = { phase: "out", to: next.land };
				} else {
					// Stay over this country for a while before moving on.
					flownHere = 0;
					until = stay();
				}
			}
			if (next.time !== choice.time) choice = { ...choice, time: next.time };
			daylight.environment(climate(choice.time));
		},
		/** How the picture is drawn (../../parts/vision). Cheap to call every frame. */
		vision(next: Vision) {
			look.vision = next;
		},
		/** The light of the day on the figure in front: r, g, b, amount, dirX, dirY, darkness, floorShadow. */
		light,
		dispose() {
			disposed = true;
			canvas.removeEventListener("webglcontextlost", whenLost);
			scene?.dispose();
			// (Also when lost for want of a country's making: the context itself still lives then.)
			scene?.loseContext();
			canvas.remove();
		},
	};
}
export type Aerial = ReturnType<typeof createAerial>;
export {
	defaultFlightChoice,
	flightLands,
	flightTimes,
	type FlightChoice,
	type FlightLand,
} from "./environment";
