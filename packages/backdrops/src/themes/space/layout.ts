import { createRandom } from "../../parts/backdrop-gl";
import {
	add,
	ahead,
	axisOf,
	ballAxes,
	cross,
	dot,
	fromView,
	minus,
	outOf,
	project,
	ray,
	shownRadius,
	times,
	trueRadius,
	unit,
	type SpaceCamera,
	type Vec3,
} from "./camera";
import {
	WIDE,
	type Lighting,
	type ShowpieceKind,
	type StarEdge,
	type StarSystem,
	type World,
	type WorldKind,
} from "./systems";
import { jump, type SpaceFrame } from "./voyage";

/** A ball in space: kilometres from where the viewer begins to coast, and its radius. */
export type Placed = { at: Vec3; radius: number };
export type Layout = {
	lighting: Lighting;
	sun: Placed & { inFrame: boolean };
	/** In the order of the system's worlds. */
	worlds: Placed[];
	/** Where the star stands at its world's very edge: whether it goes behind it or comes out. */
	edge: StarEdge | null;
	/** The way of a moon across the face of its world: which of the worlds it is, and how far it goes (see `layoutAt`). */
	crossing: { world: number; by: Vec3 } | null;
	/** Which way the things among the stars lie, in the order of the system's. */
	things: Vec3[];
	/** The square a showpiece is drawn in: `half` is half its side in half heights. */
	showpiece: (Placed & { half: number }) | null;
	/** Which side of the figure the largest thing stands on: -1 left, 1 right. */
	side: number;
	/** How far the largest thing is, and how fast the viewer nears it (kilometres a second). */
	reach: number;
	speed: number;
};
/** Part of the screen that the viewer's own ship hides, corner after corner, in half heights. */
export type Mask = readonly (readonly [number, number])[];

/** About as large as the worlds each kind follows (kilometres). */
const trueSizes: Record<WorldKind, number> = {
	terran: 6000,
	desert: 3400,
	volcanic: 1800,
	ice: 1500,
	barren: 1700,
	gas: 60000,
	haze: 25000,
};
/** The figure stands in this share of the area's width: no small thing shows behind it. */
export const MIDDLE = 0.4;
/**
 * The viewer's way passes every world this many of its radii from its middle: setting off, the
 * viewer flies past it and never into it.
 */
export const CLEARANCE = 1.3;
/** The way passes the middle of a showpiece's square at least this much of half its side away. */
export const SHOWPIECE_CLEARANCE = 0.8;
/** The star in sight keeps this far from every world's edge. */
export const SUN_MARGIN = 0.14;
/** Of an eclipse: the gap between the star and the edge as the coasting begins, and the seconds until its middle is behind it. */
export const ECLIPSE_GAP = 0.012;
export const ECLIPSE_SECONDS = 45;
/** Of a star that rises: how far its middle is behind the edge at first, and the least and most that comes out in as many seconds, in its own radii. */
export const DAWN_DEPTH = 0.5;
export const DAWN_RISE = [0.55, 1.9] as const;
/** Its rays reach far: it stands so much farther from the figure than another star. */
const dawnRoom = 0.08;
/** The star of a swarm is seen from near by. `SWARM_STAR` is its radius inside a swarm of radius 1. */
export const SWARM_STAR = 0.78;
const swarmSize = 0.26;
/** The star's own radius for a swarm: the whole of it fits beside the figure in any area. */
export const swarmSun = (aspect: number) =>
	Math.min(swarmSize, 0.22 * aspect) * SWARM_STAR;
const degrees = Math.PI / 180;

type Shown = { x: number; y: number; r: number };

export function covers(mask: Mask, x: number, y: number) {
	let inside = false;
	for (let i = 0, j = mask.length - 1; i < mask.length; j = i++) {
		const [ax, ay] = mask[i]!;
		const [bx, by] = mask[j]!;
		if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
			inside = !inside;
	}
	return inside;
}
const around = Array.from({ length: 24 }, (_, i) => {
	const a = (i / 24) * Math.PI * 2;
	return [Math.cos(a), Math.sin(a)] as const;
});

/** Where a ball shows from here: its middle, and its radius as if it stood in the middle of the view. */
export function shown(
	camera: SpaceCamera,
	body: Placed,
	from: Vec3 = [0, 0, 0],
): Shown | null {
	const way = minus(body.at, from);
	const spot = project(camera, way);
	if (!spot) return null;
	return {
		x: spot.x,
		y: spot.y,
		r: shownRadius(camera.focal, body.radius, Math.hypot(...way)),
	};
}

/** Whether the viewer's way, straight ahead from the start, keeps clear of a ball. */
const clearOfWay = ({ at, radius }: Placed) =>
	Math.hypot(at[0], at[1]) >= radius * CLEARANCE;

/** Beyond this share of the way to its world a system has faded out: what is there is not met. */
const metUntil = 0.9;
/** Whether the viewer's way goes through a world's ring, while the system still shows. */
export function crossesRing({ at }: Placed, radius: number, world: World) {
	const { ring, lean } = world;
	if (!ring) return false;
	const pole = outOf(ballAxes(at), axisOf(lean, ring.open));
	const met = dot(at, pole) / pole[2];
	if (met <= 0 || met >= Math.hypot(...at) * metUntil) return false;
	const out = Math.hypot(...minus([0, 0, met], at)) / radius;
	return out > ring.inner * 0.9 && out < ring.outer * 1.1;
}

/** How much of a ball's face, as seen from `eye`, the star lights: 0 none, 1 all. */
export function lit(body: Vec3, sun: Vec3, eye: Vec3) {
	return (1 + dot(unit(minus(eye, body)), unit(minus(sun, body)))) / 2;
}

/**
 * Where everything of a system stands for this shape of the area, the same each time. The numbers
 * are drawn until the picture keeps its rules: nothing in the way ahead, nothing small behind the
 * figure or behind the viewer's own ship, the star clear of every world's edge.
 */
export function compose(
	seed: number,
	system: StarSystem,
	camera: SpaceCamera,
	mask: Mask,
): Layout {
	const random = createRandom(
		(Math.imul(seed + 61, 2654435761) ^
			Math.imul(system.index + 37, 3266489917)) >>>
			0,
	);
	for (let i = 0; i < 4; i++) random();
	let best: Layout | undefined;
	let least = Infinity;
	const side = random() < 0.5 ? -1 : 1;
	for (
		let tries = 0;
		tries < (system.showpiece ? 72 : 60) && least > 0;
		tries++
	) {
		const { layout, wrong } = system.showpiece
			? // Where it finds no room at its own size it is made smaller.
				alone(system, camera, side, random, 0.9 ** Math.max(0, tries - 59))
			: attempt(system, camera, mask, side, random);
		if (wrong >= least) continue;
		least = wrong;
		best = layout;
	}
	return best!;
}

/** Half the side of the square each showpiece is drawn in, in half heights. */
const showpieceSizes: Record<ShowpieceKind, readonly [number, number]> = {
	"black-hole": [0.65, 0.8],
	galaxy: [0.7, 0.85],
	nebula: [0.62, 0.75],
	"ring-nebula": [0.55, 0.7],
	remnant: [0.62, 0.78],
	globular: [0.5, 0.65],
};
/** In an area narrower than this for its height a showpiece finds no room beside the way ahead. */
const roomy = 1.45;
/** A showpiece stands large to one side of the figure, in the upper part of the area. */
function alone(
	system: StarSystem,
	camera: SpaceCamera,
	side: number,
	random: () => number,
	shrunk: number,
) {
	const between = (from: number, to: number) => from + (to - from) * random();
	const { kind } = system.showpiece!;
	const { aspect } = camera;
	const half =
		shrunk *
		between(...showpieceSizes[kind]) *
		Math.min(1, Math.max(0.6, aspect));
	const x =
		side *
		Math.min(between(0.42, 0.6) * aspect, Math.max(0, aspect - half * 0.7));
	// Where the area is narrow it stands higher, over the way ahead and not in it.
	const y =
		aspect < roomy
			? between(0.25, 0.52)
			: kind === "nebula"
				? between(0.15, 0.3)
				: between(0.2, 0.38);
	const [aheadX, aheadY] = ahead(camera);
	let wrong = 0;
	if (Math.hypot(x - aheadX, y - aheadY) < SHOWPIECE_CLEARANCE * half)
		wrong += 10;
	if (y + 0.8 * half > 0.98) wrong++;
	const reach = 1e9;
	const at = times(ray(camera, x, y), reach);
	const radius = trueRadius(camera.focal, half, reach);
	const layout: Layout = {
		lighting: "back",
		sun: { at, radius, inFrame: true },
		worlds: [],
		edge: null,
		crossing: null,
		things: [],
		showpiece: { at, radius, half },
		side,
		reach,
		speed: (reach * 0.02) / 60,
	};
	return { layout, wrong };
}

/** Where the system's own world shows and how large, by the kind of the composition. */
function mainSpot(
	{ composition }: StarSystem,
	own: World,
	side: number,
	aspect: number,
	narrow: number,
	between: (from: number, to: number) => number,
): Shown {
	if (composition === "ringed") {
		// The whole ring stays inside the area.
		const outer = own.ring!.outer * Math.cos(own.lean);
		const r = Math.min(
			aspect >= WIDE ? between(0.3, 0.5) : between(0.2, 0.32),
			(aspect * 0.97) / outer,
		);
		const room = Math.max(0, aspect * 0.98 - r * outer);
		return {
			x: side * Math.min(room, between(0.42, 0.7) * aspect),
			y: between(0.12, 0.42),
			r,
		};
	}
	if (composition === "far") {
		const r = between(0.09, 0.14) * narrow;
		return {
			x: side * between(MIDDLE * aspect + r, aspect * 0.94 - r),
			y: between(0, 0.7),
			r,
		};
	}
	const r =
		(composition === "pair" ? between(0.4, 0.6) : between(0.45, 0.85)) * narrow;
	return {
		x: side * between(composition === "pair" ? 0.6 : 0.5, 0.85) * aspect,
		// In a tall area it stands beside the way ahead only where it stands above it as well.
		y: aspect < WIDE ? between(0.12, 0.55) : between(-0.05, 0.42),
		r,
	};
}

/** A ball of a given radius, as far off as it has to be to show so large. */
function standing(camera: SpaceCamera, { x, y, r }: Shown, radius: number) {
	const distance = (radius * Math.hypot(r, camera.focal)) / r;
	return { at: times(ray(camera, x, y), distance), radius };
}

/** How far the viewer comes straight on until this body shows at so large a radius. */
function wayToGrow(camera: SpaceCamera, body: Placed, r: number) {
	let near = 0;
	let far = Math.hypot(...body.at) * 0.5;
	for (let i = 0; i < 24; i++) {
		const middle = (near + far) / 2;
		const grown = shown(camera, body, [0, 0, middle]);
		if (grown && grown.r < r) near = middle;
		else far = middle;
	}
	return near;
}

/**
 * Whether a star that began at the edge of a world is where it should be once that world has grown:
 * behind it, or a little way out. It grows away from the point ahead: it comes to cover a star
 * beyond it, and one on the nearer side comes out.
 */
function hasPassed(edge: StarEdge, star: Shown, world: Shown) {
	const out = Math.hypot(star.x - world.x, star.y - world.y) - world.r;
	if (edge === "sets") return out < -0.02 * world.r;
	const risen = out / star.r + DAWN_DEPTH;
	return risen > DAWN_RISE[0] && risen < DAWN_RISE[1];
}

/** The share of the edge that is in the area and lies behind the viewer's own ship. */
function edgeCovered({ x, y, r }: Shown, aspect: number, mask: Mask) {
	const edge = around
		.map(([c, s]) => [x + c * r, y + s * r] as const)
		.filter(([x, y]) => Math.abs(x) < aspect && Math.abs(y) < 1);
	return edge.length
		? edge.filter(([x, y]) => covers(mask, x, y)).length / edge.length
		: 0;
}

function attempt(
	system: StarSystem,
	camera: SpaceCamera,
	mask: Mask,
	side: number,
	random: () => number,
) {
	const between = (from: number, to: number) => from + (to - from) * random();
	const { aspect, focal } = camera;
	const { composition, lighting } = system;
	// Narrow areas show smaller worlds, so that one does not fill the area.
	const narrow = Math.min(1, Math.max(0.6, aspect));
	let wrong = 0;
	const own = system.worlds.find((world) => world.role === "main")!;
	const size = trueSizes[own.kind];
	const main = mainSpot(system, own, side, aspect, narrow, between);
	const centre = standing(camera, main, size);
	const reach = Math.hypot(...centre.at);
	// Before every other rule: nothing the viewer would fly into.
	if (!clearOfWay(centre)) wrong += 10;
	if (crossesRing(centre, size, own)) wrong += 10;
	// Coasting for a minute, the world grows by about a tenth; far off it hardly changes.
	const growth =
		composition === "far" ? between(0.02, 0.03) : between(0.09, 0.13);
	/** How far the viewer comes in that minute. */
	const minute = wayToGrow(camera, centre, main.r * (1 + growth));
	const later: Vec3 = [0, 0, minute];
	const after = shown(camera, centre, later)!;

	const inside = ({ x, y, r }: Shown) =>
		Math.abs(x) + r * 0.6 < aspect && Math.abs(y) + r < 0.98;
	const hidden = ({ x, y, r }: Shown) =>
		covers(mask, x, y) ||
		around.some(([c, s]) => covers(mask, x + c * r, y + s * r));
	const beside = ({ x, r }: Shown) => Math.abs(x) - r > MIDDLE * aspect;
	const taken: Shown[] = [main];
	const clear = (spot: Shown, margin: number) =>
		taken.every(
			(other) =>
				Math.hypot(spot.x - other.x, spot.y - other.y) >
				spot.r + other.r + margin,
		);

	if (edgeCovered(main, aspect, mask) > 0.3) wrong++;

	/** The star beside the area: opposite the world and above, so that it lights its near face. */
	function fromTheSide(): Placed & { inFrame: boolean } {
		const towards = unit(centre.at);
		const line = fromView(camera, [0, 0, 1]);
		let sun: Vec3 = towards;
		for (let tries = 0; tries < 80; tries++) {
			const apart = between(73.5, 119) * degrees;
			const rise = between(5, 55) * degrees;
			const across = unit(
				minus([-side, 0, 0], times(towards, dot([-side, 0, 0], towards))),
			);
			const up = cross(towards, across);
			const upward = times(up, up[1] < 0 ? -1 : 1);
			sun = add(
				times(towards, Math.cos(apart)),
				times(
					add(times(across, Math.cos(rise)), times(upward, Math.sin(rise))),
					Math.sin(apart),
				),
			);
			const off = Math.acos(Math.min(1, Math.max(-1, dot(sun, line))));
			if (off > 55 * degrees && off < 105 * degrees) break;
			if (tries === 79) wrong++;
		}
		const distance = reach * between(70, 110);
		return {
			at: times(sun, distance),
			radius: trueRadius(focal, system.sun.size, distance),
			inFrame: false,
		};
	}

	const beyond = lighting === "side" ? fromTheSide() : undefined;

	/** A moon near the world: beside it on the screen, a few of its radii away in space. */
	function moonOf(moon: World, nth: number): Placed {
		const large = composition === "pair";
		const r = large
			? between(0.12, 0.22) * narrow
			: (moon.broken
					? // Beside a world far off it stays the smaller of the two.
						Math.min(between(0.07, 0.11), (0.7 * main.r) / narrow)
					: between(0.035, composition === "far" ? 0.05 : 0.08)) * narrow;
		// The pieces of a broken one lie round it.
		const room = moon.broken ? r * 1.6 : r;
		const ring = own.ring;
		const lean = own.lean;
		let kept: Placed | undefined;
		for (let tries = 0; tries < 90; tries++) {
			let at: Vec3;
			if (large && beyond && tries < 60) {
				// Between the world and the star, nearly in line: its shadow falls on the world.
				const line = unit(minus(beyond.at, centre.at));
				const away = unit([between(-1, 1), between(-1, 1), between(-1, 1)]);
				at = add(
					centre.at,
					add(
						times(line, size * between(1.6, 3)),
						times(away, size * between(0, 0.6)),
					),
				);
			} else if (composition === "ringed" && ring && tries < 60) {
				// The moons of a ringed world go round in the plane of its ring.
				const turn = between(0, Math.PI * 2);
				const far = size * between(Math.max(2.5, ring.outer * 1.15), 6);
				const axis = axisOf(lean, ring.open);
				const level: Vec3 = [Math.cos(lean), Math.sin(lean), 0];
				at = add(
					centre.at,
					outOf(
						ballAxes(centre.at),
						add(
							times(level, Math.cos(turn) * far),
							times(cross(axis, level), Math.sin(turn) * far),
						),
					),
				);
			} else {
				const x =
					(random() < 0.8 ? side : -side) *
					between(
						MIDDLE * aspect + room,
						Math.max(MIDDLE * aspect, aspect - room),
					);
				const near = 1 + between(-6, 6) * (size / reach);
				at = times(ray(camera, x, between(-0.4, 0.86)), reach * near);
			}
			const distance = Math.hypot(...at);
			const made = { at, radius: trueRadius(focal, r, distance) };
			const spot = shown(camera, made);
			kept ??= made;
			if (!spot || distance < reach * 0.35 || !clearOfWay(made)) continue;
			const apart = Math.hypot(...minus(at, centre.at)) / size;
			// As near and as far as such a moon goes; a little beyond where it finds no place there.
			const [least, most] = large ? [1.6, 3] : [2.5, 6];
			const ease = tries < 60 ? 0 : tries < 78 ? 0.1 : 1;
			if (apart < least - ease || apart > most + ease) continue;
			const whole = { ...spot, r: room };
			if (!inside(whole) || hidden(whole)) continue;
			// A large moon may reach towards the figure; a small one stays beside it.
			if (large ? Math.abs(spot.x) < 0.3 * aspect : !beside(whole)) continue;
			// One that passes in front of the world is seen whole on its face.
			const over = Math.hypot(spot.x - main.x, spot.y - main.y);
			// Coasting, it is seen to move against the world: that is what shows the depth.
			const moved = shown(camera, made, later);
			if (
				composition !== "far" &&
				moved &&
				Math.hypot(
					moved.x - spot.x - after.x + main.x,
					moved.y - spot.y - after.y + main.y,
				) < 0.015
			)
				continue;
			const crossing = over < main.r + room + 0.02;
			if (crossing && (distance > reach || large || over > main.r - room))
				continue;
			if (
				!taken
					.slice(1)
					.every(
						(other) =>
							Math.hypot(spot.x - other.x, spot.y - other.y) >
							room + other.r + 0.08,
					)
			)
				continue;
			taken.push(whole);
			return made;
		}
		wrong += 1 + nth;
		return kept!;
	}

	function farWorld(): Placed {
		const r = between(0.05, composition === "far" ? 0.09 : 0.13) * narrow;
		let spot: Shown = { x: 0, y: 0, r };
		for (let tries = 0; tries < 60; tries++) {
			spot = {
				x:
					-side *
					between(MIDDLE * aspect + r, Math.max(MIDDLE * aspect, aspect - r)),
				y: between(-0.1, 0.85),
				r,
			};
			if (inside(spot) && !hidden(spot) && clear(spot, 0.05)) break;
			if (tries === 59) wrong++;
		}
		taken.push(spot);
		const distance = reach * between(4, 12);
		return {
			at: times(ray(camera, spot.x, spot.y), distance),
			radius: trueRadius(focal, r, distance),
		};
	}

	let moons = 0;
	const worlds = system.worlds.map((world) =>
		world.role === "main"
			? centre
			: world.role === "moon"
				? moonOf(world, moons++)
				: farWorld(),
	);

	/** The star at the edge of the world that is to cover it or lets it out; null where it finds no such place. */
	function atTheEdge(r: number, edge: StarEdge): Shown | null {
		const rises = edge === "rises";
		const gap = rises ? -DAWN_DEPTH * r : r + ECLIPSE_GAP;
		const room = rises ? dawnRoom * aspect : 0;
		const then = shown(camera, centre, times(later, ECLIPSE_SECONDS / 60))!;
		const first = random() * Math.PI * 2;
		for (let i = 0; i < 90; i++) {
			const turn = first + (i / 90) * Math.PI * 2;
			const far = main.r + gap;
			const spot = {
				x: main.x + Math.cos(turn) * far,
				y: main.y + Math.sin(turn) * far,
				r,
			};
			if (
				beside({ ...spot, r: r + room }) &&
				spot.y > -0.1 &&
				Math.abs(spot.x) + r < aspect * 0.98 &&
				Math.abs(spot.y) + r < 0.97 &&
				!hidden(spot) &&
				hasPassed(edge, spot, then) &&
				taken
					.slice(1)
					.every(
						(other) =>
							Math.hypot(spot.x - other.x, spot.y - other.y) >
							r + other.r + SUN_MARGIN,
					)
			)
				return spot;
		}
		return null;
	}

	/** The star in sight: across from the world where there is room, in the upper part of the area. */
	function inSight(): Placed & { inFrame: boolean; edge?: StarEdge | null } {
		const r = system.swarm
			? swarmSun(aspect)
			: system.sun.size * Math.max(0.8, narrow);
		// A swarm needs the room of its farthest collector.
		const room = system.swarm ? r / SWARM_STAR : r;
		const edge = system.edge && atTheEdge(r, system.edge);
		// Where the world stands badly for it, it is worth another try.
		if (system.edge === "rises" && !edge) wrong += 0.5;
		let spot: Shown = edge ?? { x: -side * 0.7 * aspect, y: 0.7, r };
		let found = !!edge;
		for (let tries = 0; tries < 120 && !found; tries++) {
			const across =
				(tries < 60 || tries % 2 ? -side : side) *
				between(
					MIDDLE * aspect + room,
					Math.max(MIDDLE * aspect + room, aspect * 0.97 - room),
				);
			const y = between(0.12, 0.92 - room);
			spot = { x: across, y, r };
			const whole = { x: across, y, r: room };
			found =
				y + room < 0.97 &&
				Math.abs(across) + room <= aspect * 0.98 &&
				!hidden(whole) &&
				clear(whole, SUN_MARGIN);
		}
		if (!found) wrong += 2;
		const distance = reach * between(70, 110);
		return {
			at: times(ray(camera, spot.x, spot.y), distance),
			radius: trueRadius(focal, r, distance),
			inFrame: true,
			edge: edge && system.edge,
		};
	}

	const sun: ReturnType<typeof inSight> = beyond ?? inSight();
	const layout: Layout = {
		lighting,
		sun: { at: sun.at, radius: sun.radius, inFrame: sun.inFrame },
		worlds,
		edge: sun.edge ?? null,
		crossing: null,
		things: [],
		showpiece: null,
		side,
		reach,
		speed: minute / 60,
	};
	return { layout, wrong };
}

/** Seconds of coasting in this system: the clock of the stay includes the tunnel before it. */
export function coasting(frame: Pick<SpaceFrame, "age" | "jumps" | "through">) {
	return Math.max(
		0,
		frame.age - (frame.jumps ? frame.through + jump.arrive : 0),
	);
}

/** How far ahead of a system the viewer drops out of the tunnel, in distances to its world. */
const drop = 60;
/** How much of the way to the world is gone when the next tunnel takes over. */
const dash = 0.8;

/** Where the viewer is: coasting, setting off for the next system, or braking into this one. */
export function eye(layout: Layout, frame: SpaceFrame): Vec3 {
	return [
		0,
		0,
		layout.speed * coasting(frame) +
			layout.reach * (dash * frame.leaving - drop * (1 - frame.arrival)),
	];
}
