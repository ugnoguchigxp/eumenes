import {
	ahead,
	fromView,
	minus,
	project,
	ray,
	times,
	trueRadius,
	unit,
	type SpaceCamera,
	type Vec3,
} from "./camera";
import { MIDDLE, covers, shown, type Layout, type Mask } from "./layout";
import { bare, beltOf, diceFor } from "./sights";
import type { Belt, Comet, Companion, StarSystem } from "./systems";
import { fleetSpots, type Spot, type Traffic } from "./traffic";

/**
 * One rock of a belt: where it is as the viewer begins to coast, and half its length, both in
 * kilometres, which of the rocks it is, and how it turns.
 */
export type Rock = {
	/** One of the few that pass near by. */
	near: boolean;
	at: Vec3;
	half: number;
	model: number;
	axis: Vec3;
	turn: number;
	rate: number;
	/** How light its stone is, and how warm. */
	shade: readonly [number, number];
};
/** An extra where it stands: its place in kilometres, and its radius there. */
type Standing<T> = { extra: T; at: Vec3; size: number };
/** A belt where it stands: a place in the middle of its band, half the band's width in half heights, and its rocks. */
export type StandingBelt = {
	extra: Belt;
	at: Vec3;
	wide: number;
	rocks: Rock[];
	/** The far grains are strewn from it. */
	seed: number;
};
/** What a system's extras come to in this shape of the area. */
export type Extras = {
	belt: StandingBelt | null;
	comet: Standing<Comet> | null;
	companion: Standing<Companion> | null;
};

/** The viewer passes the rocks of a belt at this speed, in kilometres a second. */
export const BELT_PACE = 1;
/** How many rocks of a belt are large enough to be seen as rocks, besides the few near by. */
const MIDDLING = 70;
/** The band of a belt keeps this far from the point ahead: the viewer does not fly through it. */
export const BELT_APART = 0.3;
/** How many kilometres off the grains of its band lie: they hardly move. */
export const GRAINS_AWAY = 1400;

/**
 * Where the extras of a system stand for this shape of the area. They are put where the worlds, the
 * star and the fleet have left room, and none of those gives way to them: one that finds no place is
 * left out. In a bare system a belt takes its place.
 */
export function placeExtras(
	seed: number,
	system: StarSystem,
	layout: Layout,
	plan: Traffic,
	camera: SpaceCamera,
	mask: Mask,
): Extras {
	const dice = diceFor("places", seed, system.index);
	const { random, between, either } = dice;
	const { aspect, focal } = camera;
	const star = layout.sun.inFrame ? shown(camera, layout.sun) : null;
	const [aheadX, aheadY] = ahead(camera);
	const worlds = layout.worlds.flatMap((body) => {
		const spot = shown(camera, body);
		return spot ? [{ x: spot.x, y: spot.y, radius: spot.r }] : [];
	});
	const starSpot = star && { x: star.x, y: star.y, radius: star.r };
	/** The fleet at a few moments of the first of the stay. */
	const moments = [0, 15, 30, 45] as const;
	const fleet = moments.map((seconds) => fleetSpots(plan, seconds));
	const taken: Spot[] = [...worlds, ...fleet.flat()];
	const clear = (x: number, y: number, size: number, gap: number, of: Spot[]) =>
		of.every(
			(other) =>
				Math.hypot(other.x - x, other.y - y) > other.radius + size + gap,
		);
	const fits = (x: number, y: number, size: number) =>
		Math.abs(x) - size >= MIDDLE * aspect &&
		Math.abs(x) + size < aspect * 0.98 &&
		Math.abs(y) + size < 0.97 &&
		!covers(mask, x, y - size);

	/** Which way on the screen a comet's tails point from here: straight away from the star. */
	const tailOf = (at: Vec3) => tailWay(camera, at, layout.sun.at);

	function comet(extra: Comet): Extras["comet"] {
		const { head, ion } = extra;
		const others = starSpot ? [...taken, starSpot] : taken;
		// In a minute it moves by a few pixels: as far off as that takes.
		const distance = (layout.speed * 60) / between(0.025, 0.045);
		let kept: Extras["comet"] = null;
		for (let tries = 0; tries < 240; tries++) {
			const x = either() * between(MIDDLE, 1) * aspect;
			const y = between(-0.3, 0.92);
			// Its gas needs a little room where there is some.
			const gap = tries < 160 ? 0.05 : 0.01;
			if (!fits(x, y, head) || !clear(x, y, head, gap, others)) continue;
			const at = times(ray(camera, x, y), distance);
			const place = { extra, at, size: trueRadius(focal, head, distance) };
			kept ??= place;
			// The best places have all of the tail in the area, over the viewer's own ship.
			const [dx, dy] = tailOf(at);
			const end = [x + dx * ion * 0.85, y + dy * ion * 0.85] as const;
			if (Math.abs(end[0]) < aspect && end[1] < 1 && !covers(mask, ...end))
				return place;
		}
		return kept;
	}

	function companion(extra: Companion): Extras["companion"] {
		const r = extra.size * Math.max(0.8, Math.min(1, aspect));
		const distance = Math.hypot(...layout.sun.at);
		for (let tries = 0; tries < 240; tries++) {
			let x = either() * between(MIDDLE, 1) * aspect;
			let y = between(-0.2, 0.95);
			if (star) {
				const turn = between(0, Math.PI * 2);
				const apart = between(0.16, 0.42);
				x = star.x + Math.cos(turn) * apart;
				y = star.y + Math.sin(turn) * apart;
				if (apart < star.r + r + 0.04) continue;
			}
			if (!fits(x, y, r) || !clear(x, y, r, star ? 0.03 : 0.05, taken))
				continue;
			return {
				extra,
				at: times(ray(camera, x, y), distance),
				size: trueRadius(focal, r, distance),
			};
		}
		return null;
	}

	/** `lights`: what no rock is to stand before as the coasting begins. */
	function belt(extra: Belt, lights: Spot[]): StandingBelt {
		const { tilt, near } = extra;
		const along = [Math.cos(tilt), Math.sin(tilt)] as const;
		// Over the point ahead: below it lies the viewer's own ship.
		const over = between(BELT_APART + 0.16, 0.72);
		const middle = [
			aheadX - along[1] * over,
			aheadY + along[0] * over,
		] as const;
		const wide = between(0.06, 0.1);
		const bell = () => random() + random() + random() - 1.5;
		const rocks: Rock[] = [];
		const kept: Spot[] = [];
		function rock(large: boolean) {
			const most = large ? 180 : 24;
			for (let tries = 0; tries < most; tries++) {
				const on = between(-1.25, 1.25) * aspect;
				const off = bell() * wide * (large ? 3.2 : 1.9);
				const x = middle[0] + along[0] * on - along[1] * off;
				const y = middle[1] + along[1] * on + along[0] * off;
				const r = large
					? between(0.055, 0.1) * Math.min(1, Math.max(0.6, aspect))
					: 0.0067 * 6 ** (random() ** 2.2);
				// So many seconds until the viewer is beside it.
				const first = large ? between(48, 115) : between(100, 330);
				if (Math.abs(x) - r < MIDDLE * aspect) continue;
				if (large && (!fits(x, y, r) || !clear(x, y, r, 0.06, kept))) continue;
				if (Math.abs(x) > aspect * 1.05 || y > 1.05) continue;
				if (!clear(x, y, r, 0.05, lights)) continue;
				// Rocks and facilities pass equally fast: apart at first, they never meet. Later one may
				// be seen before the other, where there is no room for better.
				const looked = tries < most * 0.6 ? moments : moments.slice(0, 2);
				const free = looked.every((seconds, i) => {
					const left = 1 - seconds / first;
					if (left < 0.1) return true;
					return clear(
						aheadX + (x - aheadX) / left,
						aheadY + (y - aheadY) / left,
						r / left,
						0.01,
						fleet[i]!,
					);
				});
				if (!free) continue;
				if (large) kept.push({ x, y, radius: r });
				const depth = first * BELT_PACE;
				rocks.push({
					near: large,
					at: fromView(camera, [
						(x * depth) / focal,
						(y * depth) / focal,
						depth,
					]),
					half: (r * depth) / focal,
					model: Math.floor(random() * 4),
					axis: unit([between(-1, 1), between(-1, 1), between(-1, 1)]),
					turn: between(0, Math.PI * 2),
					rate: either() * (large ? between(0.02, 0.06) : between(0.03, 0.12)),
					shade: [between(0.75, 1.15), between(-0.08, 0.1)],
				});
				return;
			}
		}
		// In a narrow area there is little room beside the figure: as many would lie in heaps.
		const share = Math.min(1, Math.max(0.4, aspect / 1.4));
		for (let i = 0; i < Math.round(near * share); i++) rock(true);
		for (let i = 0; i < Math.round(MIDDLING * share); i++) rock(false);
		return {
			extra,
			at: ray(camera, ...middle),
			wide,
			rocks,
			seed: Math.floor(random() * 2 ** 31),
		};
	}

	const placed: Extras = { belt: null, comet: null, companion: null };
	for (const extra of system.extras)
		if (extra.kind === "comet") placed.comet = comet(extra);
		else if (extra.kind === "companion") placed.companion = companion(extra);
	const some =
		Object.values(placed).some(Boolean) ||
		system.worlds.some((world) => world.broken);
	const own = system.extras.find((extra) => extra.kind === "belt");
	const lights = [placed.comet, placed.companion].flatMap((one) => {
		const spot = one && shown(camera, { at: one.at, radius: one.size });
		return spot ? [{ x: spot.x, y: spot.y, radius: spot.r }] : [];
	});
	if (starSpot) lights.push(starSpot);
	// The belt comes last: it finds room round the others.
	if (own || (!some && !system.showpiece && bare(system)))
		placed.belt = belt(own ?? beltOf(dice), lights);
	return placed;
}

/** Which way on the screen lies straight away from the star, from a place that is seen. */
export function tailWay(camera: SpaceCamera, at: Vec3, sun: Vec3) {
	const away = unit(minus(at, sun));
	const here = project(camera, at);
	const far = Math.hypot(...at);
	const there = project(camera, [
		at[0] + away[0] * far * 0.01,
		at[1] + away[1] * far * 0.01,
		at[2] + away[2] * far * 0.01,
	]);
	if (!here || !there) return [0, 1] as const;
	const [x, y] = [there.x - here.x, there.y - here.y];
	const long = Math.hypot(x, y) || 1;
	return [x / long, y / long] as const;
}
