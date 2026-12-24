import { createRandom } from "../../parts/backdrop-gl";
import {
	add,
	ahead,
	fromView,
	minus,
	project,
	times,
	type SpaceCamera,
	type Vec3,
} from "./camera";
import {
	SWARM_STAR,
	coasting,
	eye,
	shown,
	type Layout,
	type Placed,
} from "./layout";
import { moor } from "./moorings";
import { landmarkTurn, type LandmarkKind, type StarSystem } from "./systems";
import type { SpaceFrame } from "./voyage";

const ships = ["Shuttle", "Freighter", "Courier", "Tug"] as const;
type Ship = (typeof ships)[number];
type Passing = Exclude<LandmarkKind, "Swarm">;

/** A facility parked far off: it comes nearer as slowly as its distance says. */
type Distant = {
	motion: "distant";
	kind: Passing;
	design: number;
	x: number;
	y: number;
	distance: number;
	side: number;
	bank: number;
	phase: number;
};
/** A station or colony in orbit round a world, moving along its orbit as the world turns. */
type Orbiting = {
	motion: "orbit";
	kind: "Station" | "Colony";
	design: number;
	/** Which of the system's worlds. */
	world: number;
	/**
	 * Its orbit's radius in the world's radii, how flat the orbit looks from here, and how far it
	 * is tilted from level: steep orbits keep it beside its world, away from the figure.
	 */
	reach: number;
	flat: number;
	tilt: number;
	angle: number;
	/** Radians a second along the orbit. */
	rate: number;
	/** Its size in the world's radii. */
	size: number;
	bank: number;
};
/**
 * A ship on a shipping lane on one side of the figure: it comes in past the edge of the area and
 * goes off into the distance, or comes out of the distance and passes out at the edge. It makes
 * one run after another, each on a route of its own, with a pause between them.
 */
type Lane = {
	motion: "lane";
	kind: Ship;
	design: number;
	side: number;
	inbound: boolean;
	/** Seconds of cruising when its first run begins (before the stay, for a run under way). */
	start: number;
	duration: number;
	pause: number;
	/** Its length near by, against that of a ship of its kind. */
	size: number;
	route: number;
};
export type Other = Distant | Orbiting | Lane;

/** Freighters are long and tugs short, as the ships beside a facility are. */
const shipSizes: Record<Ship, number> = {
	Shuttle: 0.9,
	Freighter: 1.35,
	Courier: 1,
	Tug: 0.75,
};
const distantKinds = ["Station", "Colony", "Cruiser", "Gate"] as const;

/**
 * Half the length of each facility in kilometres, how large it may show where the coasting begins
 * at its nearest (of the area's width, and in half heights), and the seconds it would then take
 * to reach the viewer. The cruiser is much smaller and passes nearer than the others.
 */
const approaches: Record<
	Passing,
	{ half: number; share: number; most: number; seconds: number }
> = {
	Station: { half: 10, share: 0.26, most: 0.46, seconds: 88 },
	Colony: { half: 15, share: 0.26, most: 0.46, seconds: 88 },
	Cruiser: { half: 1.5, share: 0.26, most: 0.46, seconds: 83 },
	Gate: { half: 9, share: 0.19, most: 0.31, seconds: 360 },
};
/** How large a facility shows at distance 1, in half heights from its middle. */
const nearSpan = (kind: Passing, aspect: number) =>
	Math.min(approaches[kind].most, approaches[kind].share * aspect);
/** The same for the small ships. */
const shipSpan = (aspect: number) => Math.min(0.082 * aspect, 0.128);
/** How far off a facility at distance 1 is (kilometres), for it to show that large. */
const nearDepth = (kind: Passing, { aspect, focal }: SpaceCamera) =>
	(approaches[kind].half * focal) / nearSpan(kind, aspect);

/** Local forward is -Z. Pitch, yaw and bank show the decks and leave the engines visible. */
const angles: Record<Passing, readonly [number, number, number]> = {
	Station: [0.39, 0.04, -0.09],
	Cruiser: [0.23, 1.14, 0.1],
	Colony: [0.08, 1.06, -0.21],
	Gate: [-0.18, 0.49, 0.21],
};

/** How much there is to see besides the facility the viewer passes, by how far life has come. */
const busy = {
	spacefaring: { distant: [0, 1], orbit: 0.35, lanes: [2, 3] },
	thriving: { distant: [1, 2], orbit: 0.8, lanes: [4, 6] },
} as const;
/** The same for a people that gathers its star's light: about twice what they had before, mostly facilities. */
const swarmBusy = {
	spacefaring: { distant: [3, 3], orbit: 0.6, lanes: [3, 4] },
	thriving: { distant: [5, 6], orbit: 0.9, lanes: [7, 9] },
} as const;
/** How far off the facilities stand; the first beside a swarm stands nearer, where there is room. */
const farOff = [2.5, 8.5] as const;
const nearSwarm = [1.6, 2.4] as const;

/** A disc of the area, in half heights. */
export type Spot = { x: number; y: number; radius: number };

/**
 * The rest of a people's activity in space, from its own sequence of numbers: facilities far off,
 * a station in orbit round a world, and ships on their lanes. None shows in the middle of the
 * area, where the figure is; no facility stands in front of the star.
 */
function activity(
	seed: number,
	system: StarSystem,
	layout: Layout,
	camera: SpaceCamera,
	taken: Spot[],
	near: LandmarkKind,
): Other[] {
	const { life } = system;
	if (life !== "spacefaring" && life !== "thriving") return [];
	const random = createRandom(
		(Math.imul(seed + 29, 3266489917) ^
			Math.imul(system.index + 13, 668265263)) >>>
			0,
	);
	// Where things stand has numbers of its own: finding room takes more or fewer of them in
	// another shape of the area, and what is built must not change with it.
	const where = createRandom(
		(Math.imul(seed + 31, 2654435761) ^
			Math.imul(system.index + 17, 3266489917)) >>>
			0,
	);
	for (let i = 0; i < 4; i++) {
		random();
		where();
	}
	const between = (from: number, to: number, next = random) =>
		from + (to - from) * next();
	const whole = ([from, to]: readonly [number, number]) =>
		Math.floor(between(from, to + 1 - 1e-9));
	const number = () => Math.floor(random() * 2 ** 31);
	const swarm = near === "Swarm";
	const amounts = (swarm ? swarmBusy : busy)[life];
	const { aspect } = camera;
	const others: Other[] = [];
	const clear = (x: number, y: number, radius: number) =>
		taken.every(
			(other) =>
				Math.hypot(x - other.x, y - other.y) > radius + other.radius + 0.05,
		);
	// Other kinds than the facility near by come first.
	const kinds = distantKinds.filter((kind) => kind !== near);
	const offset = Math.floor(random() * kinds.length);
	for (let i = 0, count = whole(amounts.distant); i < count; i++) {
		const kind = kinds[(offset + i) % kinds.length]!;
		const distances = [
			...(swarm && !i ? [between(...nearSwarm)] : []),
			between(...farOff),
		];
		const base = {
			motion: "distant" as const,
			kind,
			design: number(),
			bank: (random() - 0.5) * 0.32,
			phase: random() * Math.PI * 2,
		};
		for (let attempt = 0; attempt < 24 * distances.length; attempt++) {
			const distance = distances[Math.floor(attempt / 24)]!;
			const radius = nearSpan(kind, aspect) / distance;
			const side = where() < 0.5 ? -1 : 1;
			const x =
				side * between(0.44 * aspect + radius, 0.96 * aspect - radius, where);
			const y = between(-0.4 + radius, 0.85 - radius, where);
			if (!clear(x, y, radius)) continue;
			taken.push({ x, y, radius });
			others.push({ ...base, distance, x: x / aspect, y, side });
			break;
		}
	}
	// A station in orbit round a world that shows whole: most often round one where people live.
	const round = system.worlds
		.map((world, at) => ({
			world,
			at,
			spot: shown(camera, layout.worlds[at]!),
		}))
		.filter(({ spot }) => spot && spot.r >= 0.2 && spot.r < 1);
	const inOrbit = random() < amounts.orbit;
	const orbiter = {
		motion: "orbit" as const,
		kind: random() < 0.7 ? ("Station" as const) : ("Colony" as const),
		design: number(),
		angle: random() * Math.PI * 2,
		rate: between(0.005, 0.012) * (random() < 0.5 ? -1 : 1),
		size: between(0.07, 0.11),
		bank: (random() - 0.5) * 0.4,
	};
	if (round.length && inOrbit) {
		const chosen =
			round.find(({ world }) => world.towns) ??
			round[Math.floor(where() * round.length)]!;
		for (let attempt = 0; attempt < 24; attempt++) {
			const orbit: Orbiting = {
				...orbiter,
				world: chosen.at,
				reach: between(1.22, 1.55, where),
				flat: between(0.18, 0.4, where),
				tilt: (where() < 0.5 ? -1 : 1) * between(0.7, 1.4, where),
			};
			const body = layout.worlds[chosen.at]!;
			// Round the whole orbit it stays out of the figure's way.
			const passes = Array.from({ length: 32 }, (_, i) =>
				project(camera, onOrbit(orbit, body, camera, (i / 32) * Math.PI * 2)),
			).every(
				(at) =>
					at && Math.abs(at.x) - orbit.size * chosen.spot!.r > 0.42 * aspect,
			);
			if (!passes) continue;
			others.push(orbit);
			break;
		}
	}
	const firstShip = Math.floor(random() * ships.length);
	for (let i = 0, count = whole(amounts.lanes); i < count; i++) {
		const duration = between(18, 38);
		others.push({
			motion: "lane",
			kind: ships[(firstShip + i) % ships.length]!,
			design: number(),
			side: random() < 0.5 ? -1 : 1,
			inbound: random() < 0.5,
			// Some are already under way when the system is reached.
			start: between(-duration * 0.8, 40),
			duration,
			pause: between(6, 30),
			size: between(0.85, 1.15),
			route: number(),
		});
	}
	return others;
}

/**
 * What a system holds in space: where people are in space, one facility that the viewer passes
 * (with a ship of its own, except at the swarm) and more of their activity round it (`others`);
 * where nobody is in space, nothing. The facility and its ship advance through their kinds
 * together, from system to system. What is built, and from which number, does not depend on the
 * shape of the area; where it stands does, and whether there is room for more than the facility.
 */
export function traffic(
	seed: number,
	system: StarSystem,
	layout: Layout,
	camera: SpaceCamera,
) {
	const voyage = seed >>> 0;
	const visit = voyage + system.index;
	const turn = landmarkTurn(seed, system.index);
	// Where no swarm can gather a station passes by instead, with its ship.
	const landmark = turn === "Swarm" && !system.swarm ? "Station" : turn;
	const port = visit - Math.floor(visit / 5);
	const ship =
		landmark === "Swarm" ? null : ships[(voyage + port) % ships.length]!;
	const side = -layout.side;
	const random = createRandom(
		Math.imul(seed + 1, 2654435761) ^ Math.imul(system.index + 1, 2246822519),
	);
	const phase = random() * Math.PI * 2;
	const bank = (random() - 0.5) * 0.32;
	// Choose the encounter once. Most lie within a few times the near distance,
	// but the distant end has no cut-off or minimum apparent size.
	const across = random();
	const up = random();
	const u = random();
	const distance = 1 + u ** 4 / (1 - u);
	// Which facility and which ship of their kinds: each is built from its own number.
	const design = Math.floor(random() * 2 ** 31);
	const shipDesign = Math.floor(random() * 2 ** 31);
	const inSpace = system.life === "spacefaring" || system.life === "thriving";
	const { aspect } = camera;
	const bodies = [layout.sun, ...layout.worlds].flatMap((body, i) => {
		const spot = i || layout.sun.inFrame ? shown(camera, body) : null;
		if (!spot) return [];
		const own = !i && system.swarm ? spot.r / SWARM_STAR : spot.r;
		return [{ x: spot.x, y: spot.y, radius: own }];
	});
	let x = 0;
	let y = 0;
	const taken = [...bodies];
	if (landmark !== "Swarm") {
		const span = nearSpan(landmark, aspect) / distance;
		const wide = span / aspect;
		// Reserve the projected width of the facility and of the ship beside it.
		const inner = 0.42 + wide;
		const outer = Math.max(inner, 0.98 - wide * 1.05);
		x = side * (inner + (outer - inner) * across);
		// Its ship flies below it.
		const bottom = -0.42 + 0.5 / distance;
		let top = 0.92 - 0.7 * span;
		for (const body of bodies) {
			if (body.y < 0.1 || Math.abs(body.x - x * aspect) > span + body.radius)
				continue;
			top = Math.min(top, body.y - body.radius - 0.75 * span - 0.03);
		}
		y = bottom + up * Math.max(0.04, top - bottom);
		taken.push({ x: x * aspect, y: y - 0.1 / distance, radius: span + 0.12 });
	}
	const others = inSpace
		? activity(seed, system, layout, camera, taken, landmark)
		: [];
	// The small things lie round the facility near by; beside a swarm, round the nearest of the others.
	const round =
		landmark === "Swarm"
			? others.find(
					(other): other is Distant =>
						other.motion === "distant" && other.distance <= nearSwarm[1],
				)
			: { kind: landmark, x, y, distance, design };
	const far = others.flatMap((other) =>
		other.motion === "distant" && other !== round
			? [
					{
						x: other.x * aspect,
						y: other.y,
						radius: nearSpan(other.kind, aspect) / other.distance,
					},
				]
			: [],
	);
	const escorted = landmark !== "Swarm" && landmark !== "Gate";
	return {
		system,
		layout,
		camera,
		landmark: inSpace ? landmark : null,
		ship: inSpace ? ship : null,
		others,
		moorings:
			inSpace && round
				? moor(
						seed,
						system,
						aspect,
						round,
						nearSpan(round.kind, aspect) / round.distance,
						escorted,
						far,
					)
				: null,
		side,
		phase,
		bank,
		x,
		y,
		distance,
		design,
		shipDesign,
	};
}

export type Traffic = ReturnType<typeof traffic>;

/**
 * One craft in this moment: its middle in kilometres from the eye along the viewer's way, half its
 * length, and how it is turned for an eye that sees it in the direction `facing`: that direction
 * stays while the craft passes, so that its other sides come into view. `behind` is the world's
 * disc on the screen that hides it, where it goes round the back of one.
 */
export type Pose = {
	at: Vec3;
	half: number;
	facing: Vec3;
	pitch: number;
	yaw: number;
	roll: number;
	behind: { x: number; y: number; r: number } | null;
};

/** Smaller than this in half heights (three pixels in all) a craft is gone. */
export const SMALLEST = 0.0033;
/** Things as far as worlds are drawn on this shell, in front of nothing but the sky (kilometres). */
export const shell = 4000;

/** Where a craft shows and how large, in half heights; null behind the eye. */
export function spotOf(camera: SpaceCamera, pose: Pose) {
	const spot = project(camera, pose.at);
	return spot && { ...spot, span: (camera.focal * pose.half) / spot.depth };
}
/** Whether any of it can be in the area. */
function inView(camera: SpaceCamera, pose: Pose) {
	const spot = spotOf(camera, pose);
	return (
		!!spot &&
		spot.depth > pose.half * 1.1 &&
		spot.span > SMALLEST &&
		Math.abs(spot.x) - 1.4 * spot.span < camera.aspect &&
		Math.abs(spot.y) - 1.4 * spot.span < 1
	);
}

/**
 * How much nearer everything of the system's own size is because the viewer sets off or is still
 * braking, in units of a thing's own distance: the craft rush past before the worlds do.
 */
export const rushed = (frame: SpaceFrame) =>
	5 * frame.leaving - 40 * (1 - frame.arrival);
export const hidden = ({ tunnel, arrival, leaving }: SpaceFrame) =>
	tunnel > 0 || arrival <= 0 || leaving >= 1;

/** A facility on its straight way past the viewer, from where it stood when the coasting began. */
function approach(
	kind: Passing,
	x: number,
	y: number,
	distance: number,
	frame: SpaceFrame,
	camera: SpaceCamera,
) {
	const depth = nearDepth(kind, camera);
	const first = depth * distance;
	const at = fromView(camera, [
		(x * camera.aspect * first) / camera.focal,
		(y * first) / camera.focal,
		first,
	]);
	const passed = coasting(frame) / approaches[kind].seconds;
	return {
		at: minus(at, [0, 0, depth * (passed + rushed(frame) * distance)]),
		facing: at,
		/** One half height at its distance when the coasting began at distance 1. */
		unit: depth / camera.focal,
	};
}

/**
 * The facility the viewer passes and its ship, where they are in this moment; what is outside
 * `view`, the camera that really looks, is left out.
 */
export function passage(plan: Traffic, frame: SpaceFrame, view = plan.camera) {
	const { side, phase, bank, landmark, camera, layout } = plan;
	const { age } = frame;
	if (!landmark || hidden(frame)) return null;
	if (landmark === "Swarm") {
		// Round the star, however near or far it is in this moment of the voyage.
		const from = eye(layout, frame);
		const star = shown(camera, layout.sun, from);
		if (!star) return null;
		const way = minus(layout.sun.at, from);
		const at = times(way, shell / Math.hypot(...way));
		const depth = project(camera, at)!.depth;
		const main: Pose = {
			at,
			half: (star.r / SWARM_STAR / camera.focal) * depth,
			facing: layout.sun.at,
			pitch: 0.08,
			yaw: phase + age * 0.028,
			roll: bank + 0.23,
			behind: null,
		};
		return inView(view, main) ? { main, vessel: null } : null;
	}
	const { at, facing, unit } = approach(
		landmark,
		plan.x,
		plan.y,
		plan.distance,
		frame,
		camera,
	);
	const gate = landmark === "Gate";
	const drift = Math.sin(phase + age * 0.049);
	const [pitch, yaw, roll] = angles[landmark];
	const { half } = approaches[landmark];
	const main: Pose = {
		at,
		half,
		facing,
		pitch: pitch + 0.045 * drift,
		yaw: -side * yaw + (landmark === "Station" ? age * 0.028 : 0.11 * drift),
		roll: side * roll + bank,
		behind: null,
	};
	const vessel: Pose | null = plan.ship && {
		...escort(plan, frame, at, unit, gate, half),
		facing,
		pitch: 0.35,
		yaw: -side * 1.11,
		roll: bank - 0.14 * side,
		behind: null,
	};
	const shows = [main, vessel].map((pose) =>
		pose && inView(view, pose) ? pose : null,
	);
	return shows[0] || shows[1] ? { main: shows[0]!, vessel: shows[1]! } : null;
}

/** The ship beside a facility: from the inside lane outwards and away; at a gate, through its middle. */
function escort(
	plan: Traffic,
	frame: SpaceFrame,
	at: Vec3,
	unit: number,
	gate: boolean,
	half: number,
) {
	const { side, camera } = plan;
	const along = 1 - 2 * Math.exp(-coasting(frame) / 24);
	const span = nearSpan(plan.landmark as Passing, camera.aspect);
	const offset: Vec3 = gate
		? [side * along * 0.12 * camera.aspect, -0.06 * along, along * span * 1.6]
		: [
				side * along * 0.13 * camera.aspect,
				-(0.62 * span + 0.13 + 0.06 * along),
				along * span,
			];
	return {
		at: add(at, fromView(camera, times(offset, unit))),
		// It comes a little nearer than the facility: smaller by as much, it keeps its size on the way.
		half: gate ? half * 0.2 : 0.82 * shipSpan(camera.aspect) * unit,
	};
}

/**
 * What the facilities take up of the area after so many seconds of coasting, with room for a ship
 * or two beside them. One in orbit takes up all of the space round its world.
 */
export function fleetSpots(plan: Traffic, seconds: number): Spot[] {
	const { camera, layout, others, landmark, x, y, distance } = plan;
	const { aspect } = camera;
	const [aheadX, aheadY] = ahead(camera);
	const passing = others.filter((other) => other.motion === "distant");
	const list = [
		...(landmark && landmark !== "Swarm"
			? [{ kind: landmark, x, y, distance }]
			: []),
		...passing,
	];
	const spots = list.flatMap(({ kind, x, y, distance }) => {
		// Straight out of the point ahead, and as much larger as it is nearer.
		const left = 1 - seconds / (approaches[kind].seconds * distance);
		if (left <= 0.05) return [];
		return [
			{
				x: aheadX + (x * aspect - aheadX) / left,
				y: aheadY + (y - aheadY) / left,
				radius: (1.3 * nearSpan(kind, aspect)) / distance / left,
			},
		];
	});
	for (const other of others) {
		if (other.motion !== "orbit") continue;
		const spot = shown(camera, layout.worlds[other.world]!);
		if (spot) spots.push({ x: spot.x, y: spot.y, radius: spot.r * 1.6 });
	}
	return spots;
}

/** What lies moored round a facility, where it is in this moment: it passes as its facility does. */
export function mooringsInView(
	{ moorings, camera }: Traffic,
	frame: SpaceFrame,
	view = camera,
): Pose | null {
	if (!moorings || hidden(frame)) return null;
	const { kind, x, y, distance } = moorings.round;
	const { at, facing } = approach(kind, x, y, distance, frame, camera);
	const { half } = approaches[kind];
	const pose = { at, half, facing, pitch: 0, yaw: 0, roll: 0, behind: null };
	// They reach out to twice their facility's size.
	return inView(view, { ...pose, half: half * 1.5 }) ? pose : null;
}

/** A place on a station's orbit round its world, in kilometres as the world's own. */
function onOrbit(
	orbit: Orbiting,
	body: Placed,
	camera: SpaceCamera,
	turn: number,
): Vec3 {
	const along = Math.cos(turn) * orbit.reach * body.radius;
	const over = Math.sin(turn) * orbit.reach * body.radius;
	const c = Math.cos(orbit.tilt);
	const s = Math.sin(orbit.tilt);
	const rise = over * orbit.flat;
	return add(
		body.at,
		fromView(camera, [
			along * c - rise * s,
			along * s + rise * c,
			over * Math.sqrt(1 - orbit.flat ** 2),
		]),
	);
}

/** Where a lane's ships are nearest, and how many times further they fly before they are lost to sight. */
const laneDepth = 30;
const laneReach = 56;

/** One run of a ship on its lane: where it is, how large and which way it heads. */
function onLane(lane: Lane, elapsed: number, camera: SpaceCamera): Pose | null {
	const cycle = lane.duration + lane.pause;
	const since = elapsed - lane.start;
	if (since < 0) return null;
	const run = Math.floor(since / cycle);
	const part = (since - run * cycle) / lane.duration;
	if (part >= 1) return null;
	const route = createRandom(
		(Math.imul(lane.route, 2654435761) ^ Math.imul(run + 1, 40503)) >>> 0,
	);
	for (let i = 0; i < 3; i++) route();
	const { aspect, focal } = camera;
	// Near by it is just past the edge of the area; far off it is beside the figure.
	const near: Vec3 = [
		lane.side * (1.06 + 0.16 * route()) * aspect,
		-0.45 + 1.2 * route(),
		1,
	];
	const far: Vec3 = [
		lane.side * (0.5 + 0.3 * route()) * aspect * laneReach,
		(-0.12 + 0.8 * route()) * laneReach,
		laneReach,
	];
	// It gathers speed as it goes: as many times further in every second.
	const depth = laneReach ** (lane.inbound ? part : 1 - part);
	const share = (depth - 1) / (laneReach - 1);
	const spot = add(near, times(minus(far, near), share));
	const flat = laneDepth / focal;
	const place = (at: Vec3): Vec3 => [
		at[0] * flat,
		at[1] * flat,
		at[2] * laneDepth,
	];
	const heading = times(place(minus(far, near)), lane.inbound ? 1 : -1);
	return {
		at: fromView(camera, place(spot)),
		half: shipSpan(aspect) * shipSizes[lane.kind] * lane.size * flat,
		facing: fromView(camera, [0, 0, 1]),
		pitch:
			0.3 + 0.6 * Math.atan2(heading[1], Math.hypot(heading[0], heading[2])),
		yaw: Math.atan2(-heading[0], heading[2]),
		roll: (route() - 0.5) * 0.3,
		behind: null,
	};
}

/**
 * Where the rest of the system's activity shows in this moment, in the order of `plan.others`; null
 * for what is out of sight of `view`, the camera that really looks, and gone in the tunnel as
 * everything is.
 */
export function othersInView(
	plan: Traffic,
	frame: SpaceFrame,
	view = plan.camera,
): (Pose | null)[] {
	const { camera, layout } = plan;
	if (hidden(frame)) return plan.others.map(() => null);
	const { age } = frame;
	const elapsed = coasting(frame);
	return plan.others.map((other): Pose | null => {
		let pose: Pose | null;
		if (other.motion === "lane") {
			pose = onLane(other, elapsed, camera);
			if (pose) pose.at = minus(pose.at, [0, 0, laneDepth * 2 * rushed(frame)]);
		} else if (other.motion === "distant") {
			const drift = Math.sin(other.phase + age * 0.049);
			const [pitch, yaw, roll] = angles[other.kind];
			const { at, facing } = approach(
				other.kind,
				other.x,
				other.y,
				other.distance,
				frame,
				camera,
			);
			pose = {
				at,
				facing,
				half: approaches[other.kind].half,
				pitch: pitch + 0.045 * drift,
				yaw:
					-other.side * yaw +
					(other.kind === "Station" ? age * 0.028 : 0.11 * drift),
				roll: other.side * roll + other.bank,
				behind: null,
			};
		} else {
			const from = eye(layout, frame);
			const body = layout.worlds[other.world]!;
			const disc = shown(view, body, from);
			if (!disc) return null;
			const turn = other.angle + other.rate * age;
			const way = minus(onOrbit(other, body, camera, turn), from);
			const distance = Math.hypot(...way);
			const nearer = shell / distance;
			const [pitch, yaw, roll] = angles[other.kind];
			pose = {
				at: times(way, nearer),
				half: other.size * body.radius * nearer,
				facing: body.at,
				pitch,
				yaw: other.kind === "Station" ? age * 0.028 : yaw - turn,
				roll: roll + other.bank,
				// On the far half of its orbit the world hides what is behind its disc.
				behind: distance > Math.hypot(...minus(body.at, from)) ? disc : null,
			};
		}
		if (!pose || !inView(view, pose)) return null;
		// Whole behind the world's disc: nothing of it to draw.
		if (pose.behind) {
			const spot = spotOf(view, pose)!;
			const { x, y, r } = pose.behind;
			if (Math.hypot(spot.x - x, spot.y - y) + spot.span < r) return null;
		}
		return pose;
	});
}
