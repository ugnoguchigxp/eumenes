import { createRandom } from "../backdrop-gl";
import { standsClear, type StarSystem, type World } from "./systems";
import { jump, passing, place, type SpaceFrame } from "./voyage";

const landmarks = ["Station", "Cruiser", "Colony", "Gate", "Swarm"] as const;
const ships = ["Shuttle", "Freighter", "Courier", "Tug"] as const;
type Landmark = (typeof landmarks)[number];
type Ship = (typeof ships)[number];

// The star's radius inside the swarm, whose farthest collector is 1 away: no collector is nearer
// than `SWARM_INNER` (craft/swarm.ts), so the star never cuts through one.
export const photosphereRadius = 0.78;
const closeSunRadius = 0.26 * photosphereRadius;

/** Keep the system's one sun and its light together, out of the figure's silhouette. */
function withRoomForSwarm(
	system: StarSystem,
	side: number,
	random: () => number,
): StarSystem {
	const { sun, worlds } = system;
	// A jump ends near the star. Opening directly in this system still shows it far away.
	const close = system.index > 0;
	const size = close ? closeSunRadius : sun.size;
	const top = close ? 0.68 : 0.8;
	// Sample the free area instead of snapping the star to a few repeated positions.
	const longitude = () =>
		side * (close ? 0.66 + 0.09 * random() : 0.61 + 0.19 * random());
	for (let attempt = 0; attempt < 32; attempt++) {
		const candidate = {
			...sun,
			x: longitude(),
			y: 0.3 + (top - 0.3) * random(),
			size,
		};
		if (standsClear(candidate, worlds)) return { ...system, sun: candidate };
	}
	// As in createSystem, leave out a small world if it would hide the star.
	const corner = { ...sun, x: longitude(), y: top - 0.08 * random(), size };
	return {
		...system,
		sun: corner,
		worlds: worlds.filter((world) => standsClear(corner, [world])),
	};
}

/** A facility parked far off: it comes nearer as slowly as its distance says. */
type Distant = {
	motion: "distant";
	kind: Exclude<Landmark, "Swarm">;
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
	world: World;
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
	/** Its length near by, in half heights, against the shortest side of the area. */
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

/** How much there is to see besides the facility the viewer passes, by how far life has come. */
const busy = {
	spacefaring: { distant: [0, 1], orbit: 0.35, lanes: [2, 3] },
	thriving: { distant: [1, 2], orbit: 0.8, lanes: [4, 6] },
} as const;

/**
 * The rest of a people's activity in space, from its own sequence of numbers: facilities far off,
 * a station in orbit round a world, and ships on their lanes. None shows in the middle of the
 * area, where the figure is; no facility stands in front of the star.
 */
function activity(
	seed: number,
	system: StarSystem,
	main: {
		landmark: Landmark;
		x: number;
		y: number;
		radius: number;
		side: number;
		design: number;
	},
): Other[] {
	if (system.life !== "spacefaring" && system.life !== "thriving") return [];
	const random = createRandom(
		(Math.imul(seed + 29, 3266489917) ^
			Math.imul(system.index + 13, 668265263)) >>>
			0,
	);
	for (let i = 0; i < 4; i++) random();
	const between = (from: number, to: number) => from + (to - from) * random();
	const whole = ([from, to]: readonly [number, number]) =>
		Math.floor(between(from, to + 1 - 1e-9));
	const number = () => Math.floor(random() * 2 ** 31);
	const amounts = busy[system.life];
	const others: Other[] = [];
	// What is taken already, across and up as a facility is placed, with its radius.
	const taken: { x: number; y: number; radius: number }[] = [];
	const { sun } = system;
	const swarm = main.landmark === "Swarm";
	taken.push({
		x: sun.x,
		y: sun.y,
		// A black hole is kept clear out to the edge of its disc, not only its shadow.
		radius: swarm
			? closeSunRadius / photosphereRadius
			: sun.size * (sun.kind === "black-hole" ? 3.4 : 2.5),
	});
	// The facility passed near by, with the ship below it.
	if (!swarm)
		taken.push({ x: main.x, y: main.y - 0.06, radius: main.radius + 0.1 });
	const clear = (x: number, y: number, radius: number) =>
		taken.every(
			(other) =>
				Math.hypot((x - other.x) * 1.5, y - other.y) >
				radius + other.radius + 0.05,
		);
	// Other kinds than the facility near by come first.
	const kinds = distantKinds.filter((kind) => kind !== main.landmark);
	const offset = Math.floor(random() * kinds.length);
	for (let i = 0, count = whole(amounts.distant); i < count; i++) {
		const kind = kinds[(offset + i) % kinds.length]!;
		const distance = between(2.5, 8.5);
		const radius = (kind === "Gate" ? 0.18 : 0.26) / distance;
		for (let attempt = 0; attempt < 24; attempt++) {
			const side = random() < 0.5 ? -1 : 1;
			const x = side * between(0.44 + radius, 0.96 - radius);
			const y = between(-0.75 + radius, 0.75 - radius);
			if (!clear(x, y, radius)) continue;
			taken.push({ x, y, radius });
			others.push({
				motion: "distant",
				kind,
				design: number(),
				x,
				y,
				distance,
				side,
				bank: (random() - 0.5) * 0.32,
				phase: random() * Math.PI * 2,
			});
			break;
		}
	}
	// A station in orbit round a world that shows whole: most often round one where people live.
	const worlds = system.worlds.filter(
		(world) => world.y > -1 && world.radius >= 0.2,
	);
	if (worlds.length && random() < amounts.orbit) {
		const world =
			worlds.find((candidate) => candidate.towns) ??
			worlds[Math.floor(random() * worlds.length)]!;
		others.push({
			motion: "orbit",
			kind: random() < 0.7 ? "Station" : "Colony",
			design: number(),
			world,
			reach: between(1.22, 1.55),
			flat: between(0.18, 0.4),
			tilt: (random() < 0.5 ? -1 : 1) * between(0.5, 1.2),
			angle: random() * Math.PI * 2,
			rate: between(0.005, 0.012) * (random() < 0.5 ? -1 : 1),
			size: between(0.07, 0.11),
			bank: (random() - 0.5) * 0.4,
		});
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
 * together, from system to system, except at the swarm.
 */
export function traffic(seed: number, system: StarSystem) {
	const voyage = seed >>> 0;
	const visit = voyage + system.index;
	// No swarm gathers round a neutron star or a black hole: their beams, radiation and tides
	// would tear collectors apart, and there is no steady photosphere for them to circle.
	// Such a system gets a station passing by instead, with its ship.
	const hostile =
		system.sun.kind === "neutron-star" || system.sun.kind === "black-hole";
	const picked = landmarks[visit % landmarks.length]!;
	const landmark = hostile && picked === "Swarm" ? "Station" : picked;
	const port = visit - Math.floor(visit / landmarks.length);
	const ship =
		landmark === "Swarm" ? null : ships[(voyage + port) % ships.length]!;
	const planet = system.worlds.reduce((a, b) => (a.radius > b.radius ? a : b));
	const side = planet.x < 0 ? 1 : -1;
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
	const scale = 1 / distance;
	const gate = landmark === "Gate";
	// Reserve the projected width of the object and the approaching ship.
	const inner = 0.42 + (gate ? 0.15 : 0.19) * scale;
	const outer = 0.96 - (gate ? 0.37 : 0.32) * scale;
	const x = side * (inner + (outer - inner) * across);
	const radius = (gate ? 0.18 : 0.26) * scale;
	const bottom = gate ? -0.7 + radius : -0.78 + 0.54 * scale;
	let top = (gate ? 0.7 : 0.78) - radius;
	for (const body of [system.sun, ...system.worlds]) {
		// The sun keeps its disc's reach; a world, its own radius.
		const size =
			"size" in body
				? body.size * (body.kind === "black-hole" ? 3.4 : 1)
				: body.radius;
		if (body.y <= 0.15 || Math.abs(body.x - x) > radius + size + 0.05) continue;
		top = Math.min(top, body.y - size - radius - 0.04);
	}
	const y = bottom + up * Math.max(0.04, top - bottom);
	// Which facility and which ship of their kinds: each is built from its own number.
	const design = Math.floor(random() * 2 ** 31);
	const shipDesign = Math.floor(random() * 2 ** 31);
	const inSpace = system.life === "spacefaring" || system.life === "thriving";
	const room =
		inSpace && landmark === "Swarm"
			? withRoomForSwarm(system, side, random)
			: system;
	const base = { landmark, x, y, radius, side, design };
	return {
		system: room,
		landmark: inSpace ? landmark : null,
		ship: inSpace ? ship : null,
		others: inSpace ? activity(seed, room, base) : [],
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

/** Fit the whole swarm on narrow screens. The sky and panels share this projected sun. */
export function systemForView(plan: Traffic, aspect: number): StarSystem {
	const { system } = plan;
	if (!plan.landmark) return system;
	if (plan.landmark !== "Swarm" || system.index === 0) return system;
	const size = Math.min(closeSunRadius, aspect * 0.22 * photosphereRadius);
	if (size === system.sun.size) return system;
	return { ...system, sun: { ...system.sun, size } };
}

/** Local forward is -Z. Pitch, yaw and bank show the decks and leave the engines visible. */
const angles: Record<
	Exclude<Landmark, "Swarm">,
	readonly [number, number, number]
> = {
	Station: [0.39, 0.04, -0.09],
	Cruiser: [0.23, 1.14, 0.1],
	Colony: [0.08, 1.06, -0.21],
	Gate: [-0.18, 0.49, 0.21],
};

// Length and nearest starting depth in kilometres, closing speed in km/s.
// The cruiser is much smaller and passes nearer than either inhabited structure.
const approaches = {
	Station: { length: 20, depth: 70, speed: 0.8 },
	Colony: { length: 30, depth: 110, speed: 1.25 },
	Cruiser: { length: 3, depth: 10, speed: 0.12 },
};
const halfView = Math.tan(Math.PI / 6); // Same 60 degree field of view as the stars.

/** Positions and half-spans are in half heights, as in place(). The clock never advances here. */
export function passage(plan: Traffic, frame: SpaceFrame, aspect: number) {
	const { side, phase, bank, landmark } = plan;
	const { age, arrival, leaving, tunnel } = frame;
	if (!landmark || tunnel > 0 || arrival <= 0 || leaving >= 1) return null;
	if (landmark === "Swarm") {
		// Match the sky's projection of this sun, including the two ends of a jump.
		const { sun } = frame.system;
		const scale = passing(frame);
		const x = sun.x * aspect * scale;
		const span = (sun.size * Math.min(2, scale)) / photosphereRadius;
		const clearance = (Math.abs(x) - span) / aspect - 0.4;
		if (clearance <= 0) return null;
		return {
			main: {
				x,
				y: sun.y * scale,
				z: 0,
				span,
				pitch: 0.08,
				yaw: phase + age * 0.028,
				roll: bank + 0.23,
			},
			vessel: null,
			opacity: 0.86 * arrival * (1 - leaving) * Math.min(1, clearance * 12),
		};
	}
	const drift = Math.sin(phase + age * 0.049);
	const outward = 1 + 1.15 * leaving * leaving;
	// The gate stays far off. The other objects pass us, with no loop or stop at the edge.
	const gate = landmark === "Gate";
	// The system clock includes the variable tunnel. Only cruising closes the distance.
	const elapsed = Math.max(
		0,
		age - (frame.jumps ? frame.through + jump.arrive : 0),
	);
	const profile = gate ? null : approaches[landmark];
	const time = profile ? profile.depth / profile.speed : 360;
	const remaining = plan.distance - elapsed / time;
	if (remaining <= 0) return null;
	const approach = plan.distance / remaining;
	const growth = (arrival * (1 + 0.36 * leaving)) / remaining;
	const x = plan.x * aspect * approach * outward;
	const y = plan.y * approach * outward;
	const span =
		growth *
		(profile
			? Math.min(
					0.176 * aspect,
					profile.length / (2 * halfView * profile.depth),
				)
			: Math.min(0.1275 * aspect, 0.18));
	// Allow for the projected corners of a banked model before dropping the whole group.
	if (Math.abs(x) - 1.4 * span > aspect) return null;
	const [pitch, yaw, roll] = angles[landmark];
	const main = {
		x,
		y,
		z: 0,
		span,
		pitch: pitch + 0.045 * drift,
		yaw: -side * yaw + (landmark === "Station" ? age * 0.028 : 0.11 * drift),
		roll: side * roll + bank,
	};
	// Approach from the inside lane and recede past the gate. No wrap or change of direction.
	const along = 1 - 2 * Math.exp(-elapsed / 24);
	const vessel = plan.ship && {
		x:
			x + (side * along * (gate ? 0.12 : 0.128) * aspect * outward) / remaining,
		y: gate
			? y - (0.06 * along) / remaining
			: y - span - (0.144 + 0.076 * along) / remaining,
		z: -along * 0.62,
		span: gate ? span * 0.18 : Math.min(0.0536 * aspect, 0.0824) * growth,
		pitch: 0.35,
		yaw: -side * 1.11,
		roll: bank - 0.14 * side,
	};
	return { main, vessel, opacity: 0.86 * arrival * (1 - leaving) };
}

export type OtherPose = Pose & { opacity: number };
type Pose = NonNullable<ReturnType<typeof passage>>["main"];

/** The area's middle stays clear for the figure: what nears it fades out first. */
function besideFigure(x: number, span: number, aspect: number) {
	return Math.min(1, Math.max(0, (Math.abs(x) - span - 0.4 * aspect) * 12));
}
const fadeIn = (part: number, length: number) =>
	Math.min(1, Math.max(0, part / length));

/** One run of a ship on its lane: where it is, how large and which way it heads. */
function onLane(lane: Lane, elapsed: number, aspect: number): OtherPose | null {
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
	// Near by it is just past the edge of the area; far off it is beside the figure.
	const near = {
		x: lane.side * (1.04 + 0.16 * route()) * aspect,
		y: -0.7 + 1.3 * route(),
		z: 1,
	};
	const depth = 5 + 7 * route();
	const far = {
		x: lane.side * (0.5 + 0.3 * route()) * aspect * depth,
		y: (-0.6 + 1.3 * route()) * depth,
		z: depth,
	};
	const [from, to] = lane.inbound ? [near, far] : [far, near];
	const at = {
		x: from.x + (to.x - from.x) * part,
		y: from.y + (to.y - from.y) * part,
		z: from.z + (to.z - from.z) * part,
	};
	// Across and up are in half heights at distance 1: the true way it heads is that much flatter.
	const ahead = {
		x: (to.x - from.x) * halfView,
		y: (to.y - from.y) * halfView,
		z: to.z - from.z,
	};
	const level = Math.hypot(ahead.x, ahead.z);
	const span =
		(Math.min(0.0536 * aspect, 0.0824) * shipSizes[lane.kind] * lane.size) /
		at.z;
	// Far off it fades as it comes out of the distance, or goes into it.
	const away = lane.inbound ? 1 - part : part;
	return {
		x: at.x / at.z,
		y: at.y / at.z,
		// Close by, nearer than everything else of the system; far off, it passes behind the
		// facility near by and in front of those further away.
		z: 3.4 - 0.45 * at.z,
		span,
		pitch: 0.3 + 0.6 * Math.atan2(ahead.y, level),
		yaw: Math.atan2(-ahead.x, ahead.z),
		roll: (route() - 0.5) * 0.3,
		opacity: fadeIn(away, 0.12),
	};
}

/**
 * Where the rest of the system's activity shows in this frame, in the order of `plan.others`; null
 * for what is out of sight. Measured as in `passage`, and gone in the tunnel as everything is.
 */
export function othersInView(
	plan: Traffic,
	frame: SpaceFrame,
	aspect: number,
): (OtherPose | null)[] {
	const { age, arrival, leaving, tunnel } = frame;
	if (tunnel > 0 || arrival <= 0 || leaving >= 1)
		return plan.others.map(() => null);
	const outward = 1 + 1.15 * leaving * leaving;
	const grows = arrival * (1 + 0.36 * leaving);
	const elapsed = Math.max(
		0,
		age - (frame.jumps ? frame.through + jump.arrive : 0),
	);
	const placed = [0, 0, 0, 0];
	return plan.others.map((other): OtherPose | null => {
		let pose: OtherPose | null;
		if (other.motion === "lane") {
			pose = onLane(other, elapsed, aspect);
			if (pose) {
				pose.x *= outward;
				pose.y *= outward;
				pose.span *= grows;
			}
		} else if (other.motion === "distant") {
			const profile = other.kind === "Gate" ? null : approaches[other.kind];
			const time = profile ? profile.depth / profile.speed : 360;
			const remaining = other.distance - elapsed / time;
			if (remaining <= 0) return null;
			const approach = other.distance / remaining;
			const drift = Math.sin(other.phase + age * 0.049);
			const [pitch, yaw, roll] = angles[other.kind];
			pose = {
				x: other.x * aspect * approach * outward,
				y: other.y * approach * outward,
				z: -2 - 0.3 * other.distance,
				span:
					(grows / remaining) *
					(profile
						? Math.min(
								0.176 * aspect,
								profile.length / (2 * halfView * profile.depth),
							)
						: Math.min(0.1275 * aspect, 0.18)),
				pitch: pitch + 0.045 * drift,
				yaw:
					-other.side * yaw +
					(other.kind === "Station" ? age * 0.028 : 0.11 * drift),
				roll: other.side * roll + other.bank,
				opacity: 1,
			};
		} else {
			// The world's own place in this frame: the station keeps to it through the whole stay.
			const [x, y, radius, shows] = place(other.world, frame, aspect, placed);
			const turn = other.angle + other.rate * age;
			const along = Math.cos(turn) * other.reach * radius!;
			const over = Math.sin(turn) * other.reach * radius! * other.flat;
			const c = Math.cos(other.tilt);
			const s = Math.sin(other.tilt);
			const across = along * c - over * s;
			const up = along * s + over * c;
			// The far half of the orbit passes behind the world.
			const behind =
				Math.sin(turn) > 0
					? Math.min(
							1,
							Math.max(0, (Math.hypot(across, up) / radius! - 1) * 25),
						)
					: 1;
			const [pitch, yaw, roll] = angles[other.kind];
			pose = {
				x: x! + across,
				y: y! + up,
				z: -6,
				span: other.size * radius!,
				pitch,
				yaw: other.kind === "Station" ? age * 0.028 : yaw - turn,
				roll: roll + other.bank,
				opacity: shows! * behind,
			};
		}
		if (!pose) return null;
		pose.opacity *= besideFigure(pose.x, pose.span, aspect);
		// Off the area altogether, or too small to be seen.
		if (Math.abs(pose.x) - 1.4 * pose.span > aspect) return null;
		if (Math.abs(pose.y) - 1.4 * pose.span > 1) return null;
		return pose.opacity > 0 ? pose : null;
	});
}
