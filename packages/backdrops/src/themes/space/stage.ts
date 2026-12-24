import {
	add,
	dot,
	minus,
	ray,
	times,
	trueRadius,
	unit,
	type SpaceCamera,
	type Vec3,
} from "./camera";
import { placeExtras, type Extras } from "./extras";
import { happeningsOf, type Happening } from "./happenings";
import {
	MIDDLE,
	compose,
	covers,
	shown,
	type Layout,
	type Mask,
	type Placed,
} from "./layout";
import { diceFor } from "./sights";
import type { StarSystem } from "./systems";
import { traffic, type Traffic } from "./traffic";

/** Everything of one system in its place, for one shape of the area. */
export type Stage = {
	/** Where it stands as the coasting begins; see `layoutAt` for a later moment. */
	layout: Layout;
	plan: Traffic;
	extras: Extras;
	happenings: Happening[];
};

/**
 * Sets a system up for this shape of the area, the same each time: first its worlds and its star,
 * then the fleet, and last what has to find room between them.
 */
export function arrange(
	seed: number,
	system: StarSystem,
	camera: SpaceCamera,
	mask: Mask,
): Stage {
	const composed = compose(seed, system, camera, mask);
	const orbited = (plan: Traffic) =>
		plan.others.some((other) => other.motion === "orbit");
	let layout: Layout = {
		...composed,
		things: thingsOf(seed, system, composed, camera, mask),
	};
	let plan = traffic(seed, system, layout, camera);
	// Where something is in orbit it would run into the moon.
	const crossed =
		system.crossing && !orbited(plan)
			? crossingOf(seed, system, layout, camera, mask)
			: null;
	if (crossed) {
		const again = traffic(seed, system, crossed, camera);
		// (With the moon gone from beside the world there may be room for one after all.)
		if (!orbited(again)) [layout, plan] = [crossed, again];
	}
	return {
		layout,
		plan,
		extras: placeExtras(seed, system, layout, plan, camera, mask),
		happenings: happeningsOf(seed, system, layout, plan, mask),
	};
}

/** Seconds of coasting at which the way of a crossing moon is looked at. */
const looks = [0, 14, 44] as const;
/**
 * The moon before its world, and the way it is to go: all of it on the world's face, beside the
 * figure and over the viewer's own ship; best where its shadow falls on the ground that is seen.
 */
function crossingOf(
	seed: number,
	system: StarSystem,
	layout: Layout,
	camera: SpaceCamera,
	mask: Mask,
): Layout | null {
	const { between } = diceFor("crossing", seed, system.index);
	const { aspect, focal } = camera;
	const world = system.worlds.findIndex(
		({ role, broken }) => role === "moon" && !broken,
	);
	const body =
		layout.worlds[system.worlds.findIndex((w) => w.role === "main")]!;
	const main = shown(camera, body)!;
	const r = Math.min(0.055, shown(camera, layout.worlds[world]!)!.r);
	const reach = Math.hypot(...body.at);
	const sunward = unit(minus(layout.sun.at, body.at));
	/** Whether its shadow lies on a part of the ground that the viewer sees. */
	const shades = (at: Vec3) => {
		const to = times(minus(at, body.at), 1 / body.radius);
		const on = dot(to, sunward);
		const off = dot(to, to) - on * on;
		if (on <= 0 || off > 0.8) return false;
		const ground = add(to, times(sunward, Math.sqrt(1 - off) - on));
		return dot(ground, unit(times(body.at, -1))) > 0.2;
	};
	const fits = (moon: Placed, seconds: number) => {
		const from: Vec3 = [0, 0, layout.speed * seconds];
		const spot = shown(camera, moon, from);
		const face = shown(camera, body, from);
		return (
			!!spot &&
			!!face &&
			Math.abs(spot.x) - spot.r >= MIDDLE * aspect &&
			Math.abs(spot.x) + spot.r < aspect * 0.99 &&
			Math.abs(spot.y) + spot.r < 0.97 &&
			!covers(mask, spot.x, spot.y - spot.r) &&
			Math.hypot(spot.x - face.x, spot.y - face.y) < face.r - spot.r - 0.02
		);
	};
	let kept: Layout | null = null;
	for (let tries = 0; tries < 700; tries++) {
		const x = main.x + between(-1, 1) * main.r;
		const y = main.y + between(-1, 1) * main.r;
		const turn = between(0, Math.PI * 2);
		const far = between(0.17, 0.27);
		const distance = reach - body.radius * between(1.4, 2.4);
		const at = times(ray(camera, x, y), distance);
		const end = times(
			ray(camera, x + Math.cos(turn) * far, y + Math.sin(turn) * far),
			distance,
		);
		const moon = { at, radius: trueRadius(focal, r, distance) };
		if (
			!looks.every((seconds) => fits(moon, seconds)) ||
			!looks.every((seconds) => fits({ ...moon, at: end }, seconds))
		)
			continue;
		const made: Layout = {
			...layout,
			worlds: layout.worlds.map((other, i) => (i === world ? moon : other)),
			crossing: { world, by: minus(end, at) },
		};
		const half = add(at, times(minus(end, at), 0.5));
		if ([at, half, end].every(shades)) return made;
		kept ??= made;
	}
	return kept;
}

/**
 * Which way the things among the stars lie: where no world and not the viewer's own ship hides
 * them, and the small ones beside the figure. A dark cloud lies before the band of the galaxy, or as
 * near to it as there is room: only against light is it seen.
 */
function thingsOf(
	seed: number,
	system: StarSystem,
	layout: Layout,
	camera: SpaceCamera,
	mask: Mask,
): Vec3[] {
	const { between, either } = diceFor("ways", seed, system.index);
	const { aspect } = camera;
	const { pole, width } = system.sky.band;
	const bodies = [layout.sun, ...layout.worlds].flatMap((body, i) => {
		if (!i && !layout.sun.inFrame) return [];
		const spot = shown(camera, body);
		return spot ? [{ ...spot, r: spot.r + (i ? 0.02 : 0.12) }] : [];
	});
	const taken: { x: number; y: number; r: number }[] = [];
	return system.things.map(({ kind, reach }) => {
		const dark = kind === "dark-cloud";
		let best: Vec3 | undefined;
		let least = Infinity;
		let bestSpot = { x: 0, y: 0, r: reach };
		for (let tries = 0; tries < 160; tries++) {
			const r = reach;
			const x = dark
				? between(-0.95, 0.95) * aspect
				: either() * between(Math.min(0.9, MIDDLE + r / aspect), 0.97) * aspect;
			const y = between(-0.25, 0.95);
			const way = ray(camera, x, y);
			// Of the dark one a part may be hidden: what counts is its middle.
			const own = dark ? r * 0.35 : r;
			let wrong = covers(mask, x, y - own * 0.8) ? 4 : 0;
			if (!dark) wrong += Math.max(0, Math.abs(x) + r - aspect * 0.99) * 9;
			if (y + own > 0.98) wrong += 2;
			for (const body of bodies)
				wrong +=
					(3 * Math.max(0, body.r + own - Math.hypot(body.x - x, body.y - y))) /
					own;
			for (const other of taken)
				if (Math.hypot(other.x - x, other.y - y) < other.r + r + 0.03)
					wrong += 1;
			if (dark) wrong += Math.abs(dot(way, pole)) / width;
			if (wrong >= least) continue;
			least = wrong;
			best = way;
			bestSpot = { x, y, r };
			if (!dark && !wrong) break;
		}
		if (!dark) taken.push(bestSpot);
		return best!;
	});
}
