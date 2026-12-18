import { createRandom } from "../backdrop-gl";
import { standsClear, type StarSystem } from "./systems";
import { jump, passing, type SpaceFrame } from "./voyage";

const landmarks = ["Station", "Cruiser", "Colony", "Gate", "Swarm"] as const;
const ships = ["Shuttle", "Freighter", "Courier", "Tug"] as const;
type Landmark = (typeof landmarks)[number];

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

/** The two sequences advance together except at the swarm, which has no shipping. */
export function traffic(seed: number, system: StarSystem) {
	const voyage = seed >>> 0;
	const visit = voyage + system.index;
	const landmark = landmarks[visit % landmarks.length]!;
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
		const size = "size" in body ? body.size : body.radius;
		if (body.y <= 0.15 || Math.abs(body.x - x) > radius + size + 0.05) continue;
		top = Math.min(top, body.y - size - radius - 0.04);
	}
	const y = bottom + up * Math.max(0.04, top - bottom);
	// Which facility and which ship of their kinds: each is built from its own number.
	const design = Math.floor(random() * 2 ** 31);
	const shipDesign = Math.floor(random() * 2 ** 31);
	return {
		system:
			landmark === "Swarm" ? withRoomForSwarm(system, side, random) : system,
		landmark,
		ship,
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
	if (tunnel > 0 || arrival <= 0 || leaving >= 1) return null;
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
