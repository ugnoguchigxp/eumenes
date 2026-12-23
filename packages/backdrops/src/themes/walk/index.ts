import { drawingRatio } from "../../parts/pixels";
import { createSceneryClock } from "../../parts/climate/clock";
import { defaultWalkChoice, type WalkChoice } from "./environment";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import type { WebGLRenderer } from "three";
import type { Look, Vision } from "../../parts/vision/kinds";
import type { CityScene, TownView } from "./city-scene";
import { createRoad } from "./road";
import type { WalkScene } from "./scene";
import type { District as CityDistrict } from "../../parts/megacity/kinds";
import {
	plan as steampunk,
	type District as TownDistrict,
} from "../../parts/steamtown/kinds";
import {
	createRingRoad,
	type District as RingDistrict,
} from "../../parts/ringtown/kinds";
import { ringWay } from "./ring-way";
import { createStreet, createTownStreet } from "./street";
import { createWalker, type CompanionGait } from "./walker";
import { cityWay, countryWay } from "./way";
import { createWorld, type WalkLand } from "./world";

/** The light of the day on the figure, a little less by night. */
const dayShare = 0.36;
const nightShare = 0.14;
/** The most that a city's walls throw on it. */
const streetShare = 0.34;
/** Going elsewhere: the picture fades out over this long, and in again from the new road. */
const fadeSeconds = 0.5;

/** The road to walk: through open country, or through a town. */
function courseOf(seed: number, land: WalkLand) {
	if (land === "cyberpunk") {
		const road = createStreet(seed);
		return { kind: land, road, way: cityWay(road) } as const;
	}
	if (land === "steampunk") {
		const road = createTownStreet(steampunk, seed);
		return { kind: land, road, way: cityWay(road) } as const;
	}
	if (land === "spacestation") {
		const road = createRingRoad(seed);
		return { kind: land, road, way: ringWay(road) } as const;
	}
	const road = createRoad(createWorld(seed, land), seed);
	return { kind: "country", road, way: countryWay(road) } as const;
}
type Course = ReturnType<typeof courseOf>;
/** What draws a road, by its kind. */
type Shown =
	| { kind: "country"; scene: WalkScene }
	| { kind: "cyberpunk"; scene: CityScene<CityDistrict> }
	| { kind: "steampunk"; scene: CityScene<TownDistrict> }
	| { kind: "spacestation"; scene: CityScene<RingDistrict> };
/** Has the scene go on with another road, if it draws that kind. */
function goesOn(shown: Shown, course: Course) {
	if (shown.kind === "country" && course.kind === "country")
		shown.scene.restart(course.road);
	else if (shown.kind === "cyberpunk" && course.kind === "cyberpunk")
		shown.scene.restart(course.road);
	else if (shown.kind === "steampunk" && course.kind === "steampunk")
		shown.scene.restart(course.road);
	else if (shown.kind === "spacestation" && course.kind === "spacestation")
		shown.scene.restart(course.road);
	else return false;
	return true;
}

/** Loads what draws one kind of road, and three.js with it. It draws none of another kind. */
async function loadScene(
	kind: Course["kind"],
): Promise<
	(
		renderer: WebGLRenderer,
		course: Course,
		look: Readonly<Look>,
	) => Shown | undefined
> {
	if (kind === "cyberpunk") {
		const [
			{ cityFov, createCityScene },
			{ loadProps },
			{ cityFinish, createSceneMegacity },
		] = await Promise.all([
			import("./city-scene"),
			import("../../parts/megacity/load"),
			import("../../parts/megacity/three"),
		]);
		const shapes = await loadProps();
		const view: TownView<CityDistrict> = {
			create: (renderer, heaven, road) =>
				createSceneMegacity(renderer, heaven, shapes, road),
			finish: cityFinish,
			fov: cityFov,
		};
		return (renderer, { kind, road }, look) =>
			kind === "cyberpunk"
				? { kind, scene: createCityScene(renderer, road, view, look) }
				: undefined;
	}
	if (kind === "steampunk") {
		const [
			{ createCityScene },
			{ loadTownProps },
			{ createSceneSteamtown, townFinish },
		] = await Promise.all([
			import("./city-scene"),
			import("../../parts/steamtown/load"),
			import("../../parts/steamtown/three"),
		]);
		const shapes = await loadTownProps();
		const view: TownView<TownDistrict> = {
			create: (renderer, heaven, road) =>
				createSceneSteamtown(renderer, heaven, shapes, road),
			finish: townFinish,
			// As much as in open country: the houses are low, and their roofs are to be seen.
			fov: () => 55,
		};
		return (renderer, { kind, road }, look) =>
			kind === "steampunk"
				? { kind, scene: createCityScene(renderer, road, view, look) }
				: undefined;
	}
	if (kind === "spacestation") {
		// (They take the longest, and are not waited for: the rest of the ring is made ready meanwhile.)
		const trees = import("../../parts/trees/stock").then(({ closeTreeStock }) =>
			closeTreeStock(),
		);
		trees.catch(() => {});
		const [
			{ createCityScene },
			{ loadRingProps },
			{ createSceneRingtown, ringFinish },
			{ indoors },
		] = await Promise.all([
			import("./city-scene"),
			import("../../parts/ringtown/load"),
			import("../../parts/ringtown/three"),
			import("../../parts/ringtown/hours"),
		]);
		const shapes = await loadRingProps();
		const view: TownView<RingDistrict> = {
			create: (renderer, heaven, road) =>
				createSceneRingtown(renderer, heaven, shapes, trees, road),
			finish: ringFinish,
			// As much as shows both the floor ahead and what is overhead.
			fov: () => 54,
			enclosed: indoors,
		};
		return (renderer, { kind, road }, look) =>
			kind === "spacestation"
				? { kind, scene: createCityScene(renderer, road, view, look) }
				: undefined;
	}
	const [{ createWalkScene }, { closeTreeStock }] = await Promise.all([
		import("./scene"),
		import("../../parts/trees/stock"),
	]);
	const trees = await closeTreeStock();
	return (renderer, { kind, road }, look) =>
		kind === "country"
			? { kind, scene: createWalkScene(renderer, road, trees, look) }
			: undefined;
}

/**
 * The light on the figure: r, g, b, amount, dirX, dirY, darkness, floorShadow. `walls`: what the
 * city's walls throw on it from the left and the right.
 */
function figureLight(
	sky: Atmosphere,
	walls?: readonly (readonly [number, number, number])[],
) {
	// Overcast days throw less light on the figure, and a greyer one.
	const clear = 0.45 + 0.55 * Math.min(1, sky.sunStrength / 0.86);
	const day = (dayShare + (nightShare - dayShare) * sky.night) * clear;
	const darkness = Math.min(1, sky.night * 0.72 + sky.cloud * sky.thick * 0.18);
	const light = {
		colour: [...sky.sunColour],
		amount: day,
		dirX: Math.max(-1, Math.min(1, sky.sun[0])),
	};
	if (walls) {
		// Among the houses the lamps and the boards take the sun's place as it goes down.
		const [left, right] = walls.map((c) => (c[0] + c[1] + c[2]) / 3);
		const lamps = Math.min(1, sky.night * 1.15);
		const amount = Math.min(streetShare, (left! + right!) * 2) * lamps;
		const all = Math.max(1e-6, day * (1 - lamps) + amount);
		const most = Math.max(
			1e-6,
			...[0, 1, 2].map((c) => walls[0]![c]! + walls[1]![c]!),
		);
		light.colour = light.colour.map(
			(c, i) =>
				(c * day * (1 - lamps) +
					((walls[0]![i]! + walls[1]![i]!) / most) * amount) /
				all,
		);
		light.dirX =
			light.dirX * (1 - lamps) +
			((right! - left!) / Math.max(1e-6, right! + left!)) * lamps;
		light.amount = all;
	}
	return [
		...light.colour,
		light.amount,
		light.dirX,
		sky.sun[1],
		darkness,
		1 - sky.night * 0.45,
	];
}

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
 * view, or along the streets of a megacity or an old town without end, under the sky of the local time of day. No one
 * else is about. The caller's one drawing loop drives it; null where WebGL is not available.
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
	let choice: WalkChoice = { ...defaultWalkChoice };
	let course = courseOf(seedOf(), choice.land);
	let walker = createWalker(course.way, options.start ?? 0);
	const daylight = createSceneryClock(options.now);
	const light = new Float32Array(8);
	light[7] = 1;
	/** How the picture is drawn; the scene's last pass reads it each frame. */
	const look: Look = { vision: "none" };
	let lost = false;
	let disposed = false;
	/** One for all the scenes that come and go: a browser gives a page only a few contexts. */
	let renderer: WebGLRenderer | undefined;
	let shown: Shown | undefined;
	let loading = false;
	let previous: number | undefined;
	let begun: number | undefined;
	let drawn = false;
	/** The scene is still being made: nothing shows until it is. */
	let waiting = false;
	let gait: CompanionGait | null = null;
	/** A new country chosen: fading out from the old road, or in on the new one, since `at`. */
	let going: { phase: "out" | "in"; at?: number } | undefined;
	/** Starts again on a new road through the chosen country, at the chosen pace. */
	function goElsewhere() {
		course = courseOf(seedOf(), choice.land);
		walker = createWalker(
			course.way,
			drawn ? 0 : (options.start ?? 0),
			choice.pace,
		);
		if (!shown || goesOn(shown, course)) return;
		// Another kind of scene is drawn with other things altogether.
		shown.scene.dispose();
		shown = undefined;
	}
	const whenLost = () => {
		if (lost) return;
		lost = true;
		onLost?.();
	};
	/** Lost for want of what the scene needs: the context itself still lives, and is given back in dispose. */
	const whenLostAlive = () => {
		if (!disposed) whenLost();
	};
	canvas.addEventListener("webglcontextlost", whenLost);
	function size() {
		const pixels = drawingRatio(host.clientWidth, host.clientHeight, 1.5);
		shown?.scene.resize(host.clientWidth, host.clientHeight, pixels);
	}
	/** Gives the graphics card back all it holds, and the context with it. */
	function release() {
		shown?.scene.dispose();
		shown = undefined;
		renderer?.dispose();
		renderer?.forceContextLoss();
		renderer = undefined;
	}
	/** Loads what draws the course; until then the area's own background shows. */
	async function load() {
		loading = true;
		try {
			const [{ createWalkRenderer }, make] = await Promise.all([
				import("./renderer"),
				loadScene(course.kind),
			]);
			if (disposed || lost) return;
			renderer ??= createWalkRenderer(canvas);
			// (None if the other kind of land was chosen meanwhile: the next picture loads that.)
			shown = make(renderer, course, look);
			size();
			loading = false;
			// A loop resting under reduced motion would never draw the road.
			onLost?.();
		} catch {
			if (disposed) return;
			release();
			whenLost();
		}
	}
	/** Nothing to show yet: the area's own background, and then the walk fades in. */
	function wait(sky: Atmosphere, still: boolean) {
		waiting = true;
		canvas.style.opacity = "0";
		if (!shown) {
			if (!loading) void load();
			return !still;
		}
		// (Wakes a loop resting under reduced motion, as when the scene is loaded.)
		shown.scene.raise(
			() => {
				if (!disposed && !lost) onLost?.();
			},
			whenLostAlive,
			sky,
		);
		return true;
	}
	return {
		resize: size,
		get lost() {
			return lost;
		},
		/** Metres to the nearest bird in the picture, for tests; Infinity with none. */
		get nearestBird() {
			return shown?.kind === "country"
				? shown.scene.nearestBird
				: Number.POSITIVE_INFINITY;
		},
		/** What the graphics card holds, for tests. */
		get held() {
			return { ...renderer?.info.memory };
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
			if (lost) return !still;
			if (!shown?.scene.ready) return wait(sky, still);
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
				// Another kind of land is drawn by another scene: it is loaded first.
				if (!shown) return wait(sky, still);
			}
			if (!still) walker.step(step);
			try {
				const pose = walker.pose(step, whole);
				shown.scene.draw(pose, seconds - begun, sky, whole, step);
				const { speed, roadYaw, phase, bob, sway } = pose;
				gait = still ? null : { speed, roadYaw, phase, bob, sway };
				drawn = true;
			} catch {
				// The context still lives: give it back now, which also marks the layer lost.
				release();
				if (!lost) whenLost();
				return false;
			}
			const town = shown.kind === "country" ? undefined : shown.scene;
			light.set(
				figureLight(
					town?.on(sky) ?? sky,
					town &&
						([-1, 1] as const).map((side) => town.lightAt(walker.walked, side)),
				),
			);
			return !still;
		},
		/**
		 * The walker's time, season, weather, pace and country. Cheap to call every frame: only a
		 * change starts the slow turn to the new light and weather, or to the new pace; another
		 * country starts the walk again on a new road there (at once while nothing shows).
		 */
		environment(next: WalkChoice) {
			if (next.land !== choice.land) {
				choice = { ...choice, land: next.land };
				// (While what was chosen before is still being made there is nothing to fade out.)
				if (drawn && !waiting) going = { phase: "out" };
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
		/** How the picture is drawn (../../parts/vision). Cheap to call every frame. */
		vision(next: Vision) {
			look.vision = next;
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
			// (Also when lost for want of what the scene needs: the context itself still lives then.)
			release();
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
