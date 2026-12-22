import type { Dive } from "./dive";
import { encounter } from "./encounters";
import { floorAt } from "./ground";
import { LIFE_STRIDE, write, type Herd } from "./herd";
import { mixSeed, random } from "./noise";
import type { Rgb } from "./optics/kinds";
import { MIDDLE_END } from "./order";

/**
 * The larger animals round the boat, moved every frame (the shoals of small fish have their own
 * thread, ../shoal): a school of tuna that swerves from the boat, a pod of dolphins, a whale, jellyfish drifting, the odd
 * fish of the deep crossing the lamps. Each kind is drawn in one instanced draw; this fills its
 * numbers: where (and how large), which way it swims, its colour and how fast it beats its tail.
 */

export { LIFE_STRIDE, type Herd } from "./herd";

export const species = [
	"tuna",
	"dolphin",
	"humpback",
	"sperm",
	"jelly",
	"angler",
	"gulper",
	"turtle",
	"manta",
	"whaleshark",
	"hammerhead",
	"squid",
	"giantsquid",
	"sunfish",
	"siphonophore",
	"oarfish",
] as const;
export type Species = (typeof species)[number];
/** Those with bodies of their own; the tuna are drawn with the fish of the shoals (./shoal/layer.ts). */
export type Bodied = Exclude<Species, "tuna">;
export const bodied = species.filter((kind) => kind !== "tuna");
export const capacity: Record<Species, number> = {
	tuna: 24,
	dolphin: 14,
	humpback: 2,
	sperm: 2,
	jelly: 28,
	angler: 3,
	gulper: 3,
	turtle: 3,
	manta: 4,
	whaleshark: 1,
	hammerhead: 12,
	squid: 18,
	giantsquid: 1,
	sunfish: 2,
	siphonophore: 3,
	oarfish: 1,
};

type Member = {
	x: number;
	y: number;
	z: number;
	vx: number;
	vy: number;
	vz: number;
	ox: number;
	oy: number;
	oz: number;
	size: number;
	tint: Rgb;
	phase: number;
};
/** A school of tuna, which hunts round the boat. */
type School = {
	key: string;
	members: Member[];
	x: number;
	y: number;
	z: number;
	vx: number;
	vz: number;
	angle: number;
	radius: number;
	lift: number;
	leaving: boolean;
};

export type Eye = {
	x: number;
	y: number;
	z: number;
	/** The direction looked in, and the depth. */
	yaw: number;
	depth: number;
	visibility: number;
	time: number;
};

const tunaTint: Rgb = [0.62, 0.66, 0.7];

export function createLife(seed: number) {
	const herds = Object.fromEntries(
		species.map((kind) => [
			kind,
			{ data: new Float32Array(capacity[kind] * LIFE_STRIDE), count: 0 },
		]),
	) as Record<Species, Herd>;
	const schools = new Map<string, School>();
	let made = 0;
	let started = false;

	function spawn(key: string, count: number, eye: Eye, inSight: boolean) {
		const next = random(mixSeed(seed, made++ * 31 + 7));
		// The first of a voyage starts in sight; later ones come in from the blue.
		const radius = 18 + next() * 10;
		const away = inSight ? radius : eye.visibility * 0.9;
		const a =
			eye.yaw +
			(next() < 0.5 ? -1 : 1) *
				(inSight ? 0.3 + next() * 0.4 : 0.6 + next() * 0.6);
		const cx = eye.x + Math.cos(a) * away;
		const cy = eye.y + (next() - 0.5) * 6;
		const cz = eye.z + Math.sin(a) * away;
		const members: Member[] = [];
		const base = 1 + next() * 0.6;
		for (let i = 0; i < count; i++) {
			// Points in a ball, then stretched into the school's shape.
			let ox = 0;
			let oy = 0;
			let oz = 0;
			do {
				ox = next() * 2 - 1;
				oy = next() * 2 - 1;
				oz = next() * 2 - 1;
			} while (ox * ox + oy * oy + oz * oz > 1);
			ox *= 6;
			oy *= 2;
			oz *= 4;
			members.push({
				x: cx + ox,
				y: cy + oy,
				z: cz + oz,
				vx: 0,
				vy: 0,
				vz: 0,
				ox,
				oy,
				oz,
				size: base * (0.85 + next() * 0.3),
				tint: tunaTint.map((c) => c * (0.9 + next() * 0.2)) as Rgb,
				phase: next() * 6.3,
			});
		}
		schools.set(key, {
			key,
			members,
			x: cx,
			y: cy,
			z: cz,
			vx: 0,
			vz: 0,
			angle: a,
			radius,
			lift: (next() - 0.5) * 6,
			leaving: false,
		});
	}

	let was: Dive | undefined;
	return {
		herds,
		/** Moves every animal on by `dt` seconds (0: one still picture as it is). */
		update(dt: number, eye: Eye, dive: Dive, near: boolean) {
			const first = !started;
			started = true;
			const n = dive.index;
			// Chosen anew before it was shown, the boat is somewhere else.
			if (was !== dive && was?.index === n) schools.clear();
			was = dive;
			const wanted =
				eye.depth > 3 && eye.depth < MIDDLE_END && n % 2 === 0 ? `t${n}` : "";
			if (wanted && !schools.has(wanted))
				spawn(wanted, 6 + (n % 4) * 4, eye, first);
			for (const school of schools.values()) {
				if (school.key !== wanted) school.leaving = true;
				if (
					school.leaving &&
					Math.hypot(school.x - eye.x, school.y - eye.y, school.z - eye.z) >
						eye.visibility * 1.6
				)
					schools.delete(school.key);
			}
			const step = Math.min(dt, 0.1);
			for (const kind of species) herds[kind].count = 0;
			for (const school of schools.values()) {
				if (step > 0)
					moveSchool(school, eye, step, (x, z) => floorAt(dive.floor, x, z));
				for (const m of school.members)
					write(
						herds.tuna,
						m.x,
						m.y,
						m.z,
						m.size,
						m.vx || 1,
						m.vy,
						m.vz,
						m.phase + eye.time * 7,
						m.tint,
						Math.min(2, 0.6 + Math.hypot(m.vx, m.vz) * 0.25),
					);
			}
			for (const e of dive.encounters)
				if (eye.time >= e.start && eye.time < e.end)
					encounter(herds, e, eye, dive);
			jellies(seed, herds, eye, near);
			return herds;
		},
	};
}
export type Life = ReturnType<typeof createLife>;

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** Tuna are faster than the boat: round it, overtaking it and crossing in front now and then. */
function moveSchool(
	school: School,
	eye: Eye,
	dt: number,
	floor: (x: number, z: number) => number,
) {
	let tx: number;
	let ty: number;
	let tz: number;
	if (school.leaving) {
		// Off into the blue, away from the boat.
		const dx = school.x - eye.x;
		const dz = school.z - eye.z;
		const d = Math.hypot(dx, dz) || 1;
		tx = school.x + (dx / d) * 10;
		tz = school.z + (dz / d) * 10;
		ty = school.y;
	} else {
		school.angle += dt * 0.05;
		tx = eye.x + Math.cos(school.angle) * school.radius;
		tz = eye.z + Math.sin(school.angle) * school.radius;
		ty = eye.y + school.lift + Math.sin(eye.time * 0.07 + school.angle) * 2;
	}
	const pace = 7.5;
	let dx = tx - school.x;
	let dy = ty - school.y;
	let dz = tz - school.z;
	const d = Math.hypot(dx, dy, dz);
	const step = Math.min(d, pace * dt);
	if (d > 1e-4) {
		dx /= d;
		dy /= d;
		dz /= d;
	}
	school.vx = dx * Math.min(pace, d);
	school.vz = dz * Math.min(pace, d);
	school.x += dx * step;
	school.y += dy * step;
	school.z += dz * step;
	const heading = Math.atan2(school.vz, school.vx);
	const c = Math.cos(heading);
	const s = Math.sin(heading);
	const k = Math.min(1, dt * 2.2);
	const members = school.members;
	for (let i = 0; i < members.length; i++) {
		const m = members[i]!;
		// Where this fish wants to be in the school, turned with it.
		const ox = m.ox * c - m.oz * s;
		const oz = m.ox * s + m.oz * c;
		let wx = (school.x + ox - m.x) * 0.9 + school.vx;
		let wy = (school.y + m.oy - m.y) * 0.9;
		let wz = (school.z + oz - m.z) * 0.9 + school.vz;
		// Swerve round the boat.
		const ex = m.x - eye.x;
		const ey = m.y - eye.y;
		const ez = m.z - eye.z;
		const e = Math.hypot(ex, ey, ez);
		if (e < 6 && e > 1e-3) {
			const push = (6 - e) * 2.6;
			wx += (ex / e) * push - (ez / e) * push * 0.6;
			wy += (ey / e) * push;
			wz += (ez / e) * push + (ex / e) * push * 0.6;
		}
		m.vx += (wx - m.vx) * k;
		m.vy += (wy - m.vy) * k;
		m.vz += (wz - m.vz) * k;
		const speed = Math.hypot(m.vx, m.vy, m.vz);
		const clamp =
			speed > 9 ? 9 / speed : speed < 1.2 && speed > 1e-4 ? 1.2 / speed : 1;
		m.vx *= clamp;
		m.vy *= clamp * 0.6;
		m.vz *= clamp;
		m.x += m.vx * dt;
		m.y += m.vy * dt;
		m.z += m.vz * dt;
		// Fish stay in the water, and over the floor.
		m.y = Math.min(-0.6, Math.max(m.y, floor(m.x, m.z) + 0.8));
	}
}

/** Each jellyfish's own numbers, the same for the whole voyage: made once a seed. */
type Jelly = {
	base: [number, number, number];
	drift: [number, number];
	size: number;
	phase: number;
	pulse: number;
	/** From a flat saucer with long tentacles (0) to a tall bell (1). */
	form: number;
};
const jellyKinds = new Map<number, Jelly[]>();
function jellyList(seed: number) {
	let list = jellyKinds.get(seed);
	if (!list) {
		list = Array.from({ length: DRIFTING_JELLIES }, (_, i) => {
			const next = random(mixSeed(seed, 9000 + i));
			return {
				base: [
					next() * JELLY_BOX[0],
					next() * JELLY_BOX[1],
					next() * JELLY_BOX[2],
				] as [number, number, number],
				drift: [0.08 * (next() - 0.5), 0.08 * (next() - 0.5)] as [
					number,
					number,
				],
				size: 0.35 + next() * 0.9,
				phase: next() * 6.3,
				// A beat every two and a half to four seconds.
				pulse: 1.6 + next() * 0.9,
				form: next(),
			};
		});
		jellyKinds.clear();
		jellyKinds.set(seed, list);
	}
	return list;
}
const JELLY_BOX = [50, 30, 50] as const;
/** How fast a jellyfish rises, in metres a second; it leans the way it drifts. */
const JELLY_RISE = 0.08;
const DRIFTING_JELLIES = 5;
const twilightTint: Rgb = [0.78, 0.74, 0.86];
const abyssTint: Rgb = [0.62, 0.58, 0.82];
/** The jellyfish's place in a box that wraps round the eye. */
const wrapped = (value: number, eye: number, box: number) =>
	eye + ((((value - eye + box / 2) % box) + box) % box) - box / 2;

function jellies(
	seed: number,
	herds: Record<Species, Herd>,
	eye: Eye,
	near: boolean,
) {
	// Only a few drift by on their own: most come as a bloom, one of the animals met. Most in
	// the twilight, fewer in the abyss, and fewer still where a sight is to be seen.
	const amount =
		smooth(60, 220, eye.depth) *
		(1 - 0.7 * smooth(900, 1600, eye.depth)) *
		(near ? 0.45 : 1);
	const count = Math.round(amount * DRIFTING_JELLIES);
	const list = jellyList(seed);
	const tint = eye.depth > MIDDLE_END ? abyssTint : twilightTint;
	for (let i = 0; i < count; i++) {
		const jelly = list[i]!;
		const x = wrapped(
			jelly.base[0] + eye.time * jelly.drift[0],
			eye.x,
			JELLY_BOX[0],
		);
		// Up and down they keep with the boat, rising slowly past it: held in the water, they
		// would rush past as the boat dives and climbs metres a second.
		const y =
			eye.y +
			((((jelly.base[1] + eye.time * JELLY_RISE) % JELLY_BOX[1]) +
				JELLY_BOX[1]) %
				JELLY_BOX[1]) -
			JELLY_BOX[1] / 2;
		const z = wrapped(
			jelly.base[2] + eye.time * jelly.drift[1],
			eye.z,
			JELLY_BOX[2],
		);
		// None drifts right across the view: close to the boat they fade away.
		const dx = x - eye.x;
		const dy = y - eye.y;
		const dz = z - eye.z;
		// Nor does one show where it goes round from the top of its box to the bottom.
		const size =
			jelly.size *
			smooth(3, 8, Math.sqrt(dx * dx + dy * dy + dz * dz)) *
			(1 - smooth(JELLY_BOX[1] / 2 - 4, JELLY_BOX[1] / 2, Math.abs(dy)));
		if (size < 0.02) continue;
		write(
			herds.jelly,
			x,
			y,
			z,
			size,
			jelly.drift[0],
			JELLY_RISE,
			jelly.drift[1],
			jelly.phase + eye.time * jelly.pulse,
			tint,
			jelly.form,
		);
	}
}
