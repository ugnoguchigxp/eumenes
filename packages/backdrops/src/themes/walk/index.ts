import { drawingRatio } from "../../parts/pixels";
import { createSceneryClock } from "../../parts/climate/clock";
import { hangarAreas, quayside } from "./areas";
import { beforeDistrict, beforeView, beginningOf } from "./beginning";
import { defaultWalkChoice, type WalkChoice } from "./environment";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import type { WebGLRenderer } from "three";
import type { Look, Vision } from "../../parts/vision/kinds";
import type { CityScene, TownView } from "./city-scene";
import { createLand } from "./nature/land";
import { createRoute } from "./nature/route";
import type { NatureScene } from "./nature/scene";
import { natureWay } from "./nature/way";
import type {
	District as CityDistrict,
	Road,
} from "../../parts/megacity/kinds";
import {
	plan as steampunk,
	type District as TownDistrict,
} from "../../parts/steamtown/kinds";
import {
	createRingRoad,
	type District as RingDistrict,
} from "../../parts/ringtown/kinds";
import {
	plan as hangar,
	type District as HangarDistrict,
} from "../../parts/hangar/kinds";
import { hangarWay } from "./hangar-way";
import { ringWay } from "./ring-way";
import { createStreet, createTownStreet } from "./street";
import { createWalker, type CompanionGait } from "./walker";
import { cityWay } from "./way";

/** The light of the day on the figure, a little less by night. */
const dayShare = 0.36;
const nightShare = 0.14;
/** The most that a city's walls throw on it. */
const streetShare = 0.34;
/** Going elsewhere: the picture fades out over this long, and in again from the new road. */
const fadeSeconds = 0.5;

/** The one area to keep to, if any. */
const only = <A extends string>(area: A) =>
	area === "auto" ? undefined : (area as Exclude<A, "auto">);
/**
 * The way to walk: through nature or through a town, or through the one area chosen there; and `from` where on it.
 * That is `start`, if given, on a way that is nothing but the area; else anywhere (./beginning.ts), or a little
 * before the area begins, which one comes to as ever.
 */
function courseOf(seed: number, choice: WalkChoice, start?: number) {
	const { land } = choice;
	const past = start === undefined ? beginningOf(seed) : undefined;
	/** Where to set out on `road`, if the area on it begins with `first`. */
	const fromOf = <D extends string>(road: Road<D>, first?: D) =>
		past === undefined
			? start!
			: first
				? beforeDistrict(road, first, past)
				: past;
	if (land === "cyberpunk") {
		const area = only(choice.cyberpunk);
		const kept = area === "quay" ? quayside : area;
		const road = createStreet(seed, kept, past);
		const from = fromOf(road, area);
		return { kind: land, road, way: cityWay(road), from } as const;
	}
	if (land === "steampunk") {
		const area = only(choice.steampunk);
		const road = createTownStreet(steampunk, seed, area, past);
		const from = fromOf(road, area);
		return { kind: land, road, way: cityWay(road), from } as const;
	}
	if (land === "spacestation") {
		const area = only(choice.spacestation);
		const road = createRingRoad(seed, area, past);
		const from = fromOf(road, area);
		return { kind: land, road, way: ringWay(road), from } as const;
	}
	if (land === "hangar") {
		const area = only(choice.hangar);
		const kept = area && hangarAreas[area];
		const road = createTownStreet(hangar, seed, kept, past);
		const from = fromOf(road, area);
		return { kind: land, road, way: hangarWay(road), from } as const;
	}
	const view = only(choice.nature);
	const route = createRoute(seed, view, past);
	const from =
		past === undefined ? start! : view ? beforeView(route, view, past) : past;
	const road = createLand(route);
	return { kind: land, road, way: natureWay(road), from } as const;
}
type Course = ReturnType<typeof courseOf>;
/** What draws a road, by its kind. */
type Shown =
	| { kind: "nature"; scene: NatureScene }
	| { kind: "cyberpunk"; scene: CityScene<CityDistrict> }
	| { kind: "steampunk"; scene: CityScene<TownDistrict> }
	| { kind: "spacestation"; scene: CityScene<RingDistrict> }
	| { kind: "hangar"; scene: CityScene<HangarDistrict> };
/** Has the scene go on with another road, if it draws that kind. */
function goesOn(shown: Shown, course: Course) {
	if (shown.kind === "nature" && course.kind === "nature")
		shown.scene.restart(course.road);
	else if (shown.kind === "cyberpunk" && course.kind === "cyberpunk")
		shown.scene.restart(course.road);
	else if (shown.kind === "steampunk" && course.kind === "steampunk")
		shown.scene.restart(course.road);
	else if (shown.kind === "spacestation" && course.kind === "spacestation")
		shown.scene.restart(course.road);
	else if (shown.kind === "hangar" && course.kind === "hangar")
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
			// As much as in nature: the houses are low, and their roofs are to be seen.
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
	if (kind === "hangar") {
		const [
			{ createCityScene },
			{ loadHangar },
			{ createSceneHangar, hangarFinish },
			{ indoors },
		] = await Promise.all([
			import("./city-scene"),
			import("../../parts/hangar/load"),
			import("../../parts/hangar/three"),
			import("../../parts/hangar/hours"),
		]);
		const shapes = await loadHangar();
		const view: TownView<HangarDistrict> = {
			create: (renderer, heaven, road) =>
				createSceneHangar(renderer, heaven, shapes, road),
			finish: hangarFinish,
			// As much as shows a machine from its chest to its head, and the lamps over it.
			fov: () => 50,
			enclosed: indoors,
		};
		return (renderer, { kind, road }, look) =>
			kind === "hangar"
				? { kind, scene: createCityScene(renderer, road, view, look) }
				: undefined;
	}
	const [{ createNatureScene }, { closeTreeStock }] = await Promise.all([
		import("./nature/scene"),
		import("../../parts/trees/stock"),
	]);
	// (Which kinds of tree grow there shows as the land is made: they are asked for then.)
	const trees = await closeTreeStock([]);
	return (renderer, { kind, road }, look) =>
		kind === "nature"
			? { kind, scene: createNatureScene(renderer, road, trees, look) }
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
	/** Metres along the road to start from; by default the seed decides, anywhere along it. */
	start?: number;
	/** The local time the sky follows; the real one by default. */
	now?: () => Date;
};

/**
 * An endless walk behind the figure: an earth path made up as it goes, through woods, over brooks, along the
 * sea, across meadows and over ridges with the far ranges in view, or along the streets of a megacity or an old
 * town without end, or round a ring in space, under the sky of the local time of day. No one else is about. The caller's one drawing loop drives it; null where WebGL is not available.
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
	/** A new road through the chosen area, and one who sets out on it, `start` metres along if that is given. */
	function setOut(start?: number) {
		const course = courseOf(seedOf(), choice, start);
		return {
			course,
			walker: createWalker(course.way, course.from, choice.pace),
		};
	}
	let { course, walker } = setOut(options.start);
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
	/** Another place or area chosen: fading out from the old road, or in on the new one, since `at`. */
	let going: { phase: "out" | "in"; at?: number } | undefined;
	/** The last of the numbers by which the walker asks for another walk. */
	let asked: number | undefined;
	/** Starts again on a new road through the chosen area, at the chosen pace. */
	function goElsewhere() {
		({ course, walker } = setOut(drawn ? undefined : options.start));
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
			walker.walked,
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
			return shown?.kind === "nature"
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
				// Another kind of land is drawn by another scene, which is loaded first; the new way is made first.
				if (!shown?.scene.ready) return wait(sky, still);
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
			const town = shown.kind === "nature" ? undefined : shown.scene;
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
		 * The walker's time, season, weather, pace, place and area. Cheap to call every frame: only a
		 * change starts the slow turn to the new light and weather, or to the new pace; another place
		 * or area, or the same once more (`again` is another number than the last time), starts the walk
		 * again on a new road there (at once while nothing shows).
		 */
		environment(next: WalkChoice, again = 0) {
			const { land } = next;
			const anew = again !== (asked ?? again);
			asked = again;
			if (anew || land !== choice.land || next[land] !== choice[land]) {
				choice = { ...next, pace: choice.pace };
				// (While what was chosen before is still being made there is nothing to fade out.)
				if (!drawn || waiting) goElsewhere();
				else if (going?.phase !== "out") going = { phase: "out" };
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
	walkAreas,
	walkLands,
	walkPaces,
	walkSeasons,
	walkTimes,
	walkWeathers,
	type WalkArea,
	type WalkAreas,
	type WalkChoice,
	type WalkLand,
	type WalkPace,
} from "./environment";
export { gaits, type CompanionGait } from "./walker";
