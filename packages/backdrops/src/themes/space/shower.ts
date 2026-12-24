import { along, ballAxes, minus, unit, type SpaceCamera } from "./camera";
import { MIDDLE, covers, shown, type Layout, type Mask } from "./layout";
import { diceFor } from "./sights";
import type { StarSystem } from "./systems";

/** One meteor of a shower. Its place is on the disc of its world, in the world's radii. */
export type Fall = {
	x: number;
	y: number;
	/** Where to, and how long its streak is in half heights of the area. */
	course: readonly [number, number];
	length: number;
	/** Seconds after the shower began, and how many it takes to go out. */
	start: number;
	fade: number;
	thick: number;
	light: number;
};
export const MOST_FALLS = 12;
/** Fewer than this are no shower. */
const least = 6;

/**
 * How bright a meteor is so many seconds after it began: it takes more than half a second to light up,
 * and as long or longer to go out, so that none of them flashes.
 */
export function meteorLight(since: number, fade: number) {
	const rise = 0.6;
	const smooth = (t: number) => {
		const at = Math.min(1, Math.max(0, t));
		return at * at * (3 - 2 * at);
	};
	return smooth(since / rise) * (1 - smooth((since - rise) / fade));
}

/**
 * The meteors that fall in the night of the system's own world, beside the figure and over the
 * viewer's own ship, as it stands after so many seconds of coasting; empty where there is no room
 * for a shower. They are chosen once: none appears or goes as the world grows.
 */
export function showerOf(
	seed: number,
	system: StarSystem,
	layout: Layout,
	camera: SpaceCamera,
	mask: Mask,
	seconds: number,
): Fall[] {
	const { between } = diceFor("shower", seed, system.index);
	const own = system.worlds.findIndex((world) => world.role === "main");
	const body = layout.worlds[own]!;
	const from = [0, 0, layout.speed * seconds] as const;
	const disc = shown(camera, body, from);
	if (!disc) return [];
	const sun = along(
		ballAxes(minus(body.at, from)),
		unit(minus(layout.sun.at, body.at)),
	);
	// All of them come from one side, as those of a real shower do.
	const way = between(0, Math.PI * 2);
	const course = [Math.cos(way), Math.sin(way)] as const;
	const falls: Fall[] = [];
	for (let tries = 0; tries < 160 && falls.length < MOST_FALLS; tries++) {
		const turn = between(0, Math.PI * 2);
		const out = Math.sqrt(between(0, 1)) * 0.96;
		const x = Math.cos(turn) * out;
		const y = Math.sin(turn) * out;
		const up = Math.sqrt(1 - out * out);
		if (x * sun[0] + y * sun[1] + up * sun[2] > -0.12) continue;
		const at = [disc.x + x * disc.r, disc.y + y * disc.r] as const;
		if (Math.abs(at[0]) < MIDDLE * camera.aspect) continue;
		if (Math.abs(at[0]) > camera.aspect * 0.98 || Math.abs(at[1]) > 0.98)
			continue;
		if (covers(mask, ...at)) continue;
		falls.push({
			x,
			y,
			course,
			length: between(0.04, 0.074),
			start: between(0.2, 8.4),
			fade: between(0.6, 1),
			thick: between(0.8, 1.3),
			light: between(0.75, 1),
		});
	}
	return falls.length < least ? [] : falls;
}
