import { createRandom } from "../../parts/backdrop-gl";
import {
	add,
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
/** The star in sight keeps this far from every world's edge. */
export const SUN_MARGIN = 0.14;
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

/** How much of a ball's face, as seen from `eye`, the star lights: 0 none, 1 all. */
export function lit(body: Vec3, sun: Vec3, eye: Vec3) {
	return (1 + dot(unit(minus(eye, body)), unit(minus(sun, body)))) / 2;
}

/**
 * Where everything of a system stands for this shape of the area, the same each time. The numbers
 * are drawn until the picture keeps its rules: nothing small behind the figure or behind the
 * viewer's own ship, the star clear of every world's edge.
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
	for (let tries = 0; tries < 60 && least > 0; tries++) {
		const { layout, wrong } = system.showpiece
			? alone(system, camera, side, random)
			: attempt(system, camera, mask, side, random);
		if (wrong >= least) continue;
		least = wrong;
		best = layout;
	}
	return best!;
}

/** A showpiece stands large to one side of the figure, in the upper part of the area. */
function alone(
	system: StarSystem,
	camera: SpaceCamera,
	side: number,
	random: () => number,
) {
	const between = (from: number, to: number) => from + (to - from) * random();
	const { kind } = system.showpiece!;
	const { aspect } = camera;
	const half =
		(kind === "galaxy"
			? between(0.7, 0.85)
			: kind === "nebula"
				? between(0.62, 0.75)
				: between(0.65, 0.8)) * Math.min(1, Math.max(0.6, aspect));
	const x =
		side *
		Math.min(between(0.42, 0.6) * aspect, Math.max(0, aspect - half * 0.7));
	const y = kind === "nebula" ? between(0.15, 0.3) : between(0.2, 0.38);
	const reach = 1e9;
	const at = times(ray(camera, x, y), reach);
	const radius = trueRadius(camera.focal, half, reach);
	const layout: Layout = {
		lighting: "back",
		sun: { at, radius, inFrame: true },
		worlds: [],
		showpiece: { at, radius, half },
		side,
		reach,
		speed: (reach * 0.02) / 60,
	};
	return { layout, wrong: 0 };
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
	if (composition === "horizon") {
		// The edge rises from the lower corner on one side to about half way up the other.
		const low = -1 - between(0, 0.15);
		const high = -1 + 2 * between(0.45, 0.7);
		const chord = Math.hypot(2 * aspect, high - low);
		const r = Math.max(between(1.6, 2.6) * narrow, chord * 0.54);
		const drop = Math.sqrt(r * r - (chord / 2) ** 2);
		const slope = (high - low) / chord;
		return {
			x: side * slope * drop,
			y: (low + high) / 2 - ((2 * aspect) / chord) * drop,
			r,
		};
	}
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
		y: between(-0.05, 0.42),
		r,
	};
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
	const put = (x: number, y: number, r: number, radius: number): Placed => {
		// The radius is given and the distance follows from how large it shows.
		const distance = (radius * Math.hypot(r, focal)) / r;
		return { at: times(ray(camera, x, y), distance), radius };
	};

	const main = mainSpot(system, own, side, aspect, narrow, between);
	const centre = put(main.x, main.y, main.r, size);
	const reach = Math.hypot(...centre.at);
	// Coasting for a minute, the world grows by about a tenth; far off it hardly changes.
	const growth =
		composition === "far" ? between(0.02, 0.03) : between(0.09, 0.13);
	/** How far the viewer comes in that minute. */
	const minute = ((): number => {
		let near = 0;
		let far = reach * 0.5;
		for (let i = 0; i < 24; i++) {
			const middle = (near + far) / 2;
			const grown = shown(camera, centre, [0, 0, middle]);
			if (grown && grown.r < main.r * (1 + growth)) near = middle;
			else far = middle;
		}
		return near;
	})();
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

	// No more than three tenths of the edge that is in the area lie behind the viewer's own ship.
	if (composition !== "horizon") {
		const edge = around
			.map(([c, s]) => [main.x + c * main.r, main.y + s * main.r] as const)
			.filter(([x, y]) => Math.abs(x) < aspect && Math.abs(y) < 1);
		const under = edge.filter(([x, y]) => covers(mask, x, y)).length;
		if (under > edge.length * 0.3) wrong++;
	}

	/** The star beside the area: opposite the world and above, so that it lights its near face. */
	function fromTheSide(): Placed & { inFrame: boolean } {
		const towards = unit(centre.at);
		const line = fromView(camera, [0, 0, 1]);
		let sun: Vec3 = towards;
		for (let tries = 0; tries < 80; tries++) {
			// Over a horizon it stands low and to one side: night begins in the picture, and every
			// height throws a shadow. From behind the viewer the ground would be flat and pale.
			const low = composition === "horizon";
			// Air and cloud spread the edge of the night: there it stands a little further back.
			const [least, most] = !low
				? [73.5, 119]
				: own.kind === "gas" || own.kind === "haze"
					? [102, 119]
					: own.kind === "barren" || own.kind === "volcanic"
						? [73.5, 97]
						: [88, 112];
			const apart = between(least!, most!) * degrees;
			const rise = (low ? between(8, 50) : between(5, 55)) * degrees;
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
			: between(0.035, composition === "far" ? 0.05 : 0.08) * narrow;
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
					between(MIDDLE * aspect + r, Math.max(MIDDLE * aspect, aspect - r));
				const near =
					composition === "horizon"
						? between(0.6, 1.8)
						: 1 + between(-6, 6) * (size / reach);
				at = times(ray(camera, x, between(-0.4, 0.86)), reach * near);
			}
			const distance = Math.hypot(...at);
			const made = { at, radius: trueRadius(focal, r, distance) };
			const spot = shown(camera, made);
			kept ??= made;
			if (!spot || distance < reach * 0.35) continue;
			const apart = Math.hypot(...minus(at, centre.at)) / size;
			// As near and as far as such a moon goes; a little beyond where it finds no place there.
			const [least, most] = large
				? [1.6, 3]
				: composition === "horizon"
					? [1.5, 7]
					: [2.5, 6];
			const ease = tries < 60 ? 0 : tries < 78 ? 0.1 : 1;
			if (apart < least - ease || apart > most + ease) continue;
			if (!inside(spot) || hidden(spot)) continue;
			// A large moon may reach towards the figure; a small one stays beside it.
			if (large ? Math.abs(spot.x) < 0.3 * aspect : !beside(spot)) continue;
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
			const crossing = over < main.r + r + 0.02;
			if (crossing && (distance > reach || large || over > main.r - r))
				continue;
			if (
				!taken
					.slice(1)
					.every(
						(other) =>
							Math.hypot(spot.x - other.x, spot.y - other.y) >
							r + other.r + 0.08,
					)
			)
				continue;
			taken.push(spot);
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

	/** The star in sight: across from the world where there is room, in the upper part of the area. */
	function inSight(): Placed & { inFrame: boolean } {
		const r = system.swarm
			? swarmSun(aspect)
			: system.sun.size * Math.max(0.8, narrow);
		// A swarm needs the room of its farthest collector.
		const room = system.swarm ? r / SWARM_STAR : r;
		let spot: Shown = { x: -side * 0.7 * aspect, y: 0.7, r };
		let found = false;
		for (let tries = 0; tries < 120 && !found; tries++) {
			const across =
				(tries < 60 || tries % 2 ? -side : side) *
				between(
					MIDDLE * aspect + room,
					Math.max(MIDDLE * aspect + room, aspect * 0.97 - room),
				);
			let y = between(0.12, 0.92 - room);
			if (composition === "horizon" && Math.abs(across - main.x) < main.r)
				// Close over the edge, where it lights the air from behind.
				y =
					main.y +
					Math.sqrt(
						(main.r + room + SUN_MARGIN) ** 2 - (across - main.x) ** 2,
					) +
					between(0.01, 0.22);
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
		};
	}

	const sun = beyond ?? inSight();
	const layout: Layout = {
		lighting,
		sun,
		worlds,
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
