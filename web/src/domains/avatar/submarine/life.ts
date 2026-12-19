import type { Dive } from "./journey";
import { MIDDLE_END } from "./journey";
import { encounter } from "./encounters";
import { LIFE_STRIDE, write, type Herd } from "./herd";
import { mixSeed, random } from "./noise";
import type { Haunt } from "./sights";
import { muted, type Rgb } from "./water";

/**
 * The animals round the boat, moved on the processor every frame: schools of fish that keep
 * together and swerve from the boat, a pod of dolphins, a whale, jellyfish drifting, the odd
 * fish of the deep crossing the lamps. Each kind is drawn in one instanced draw; this fills its
 * numbers: where (and how large), which way it swims, its colour and how fast it beats its tail.
 */

export { LIFE_STRIDE, type Herd } from "./herd";

export const species = [
	"fish",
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
export const capacity: Record<Species, number> = {
	fish: 1200,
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
type School = {
	key: string;
	kind: "fish" | "tuna";
	members: Member[];
	x: number;
	y: number;
	z: number;
	vx: number;
	vz: number;
	/** Circles round its middle as one ball. */
	ball: boolean;
	/** Where it stays: round the boat, or at a sight. */
	home: Haunt | null;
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

const fishTints: Rgb[] = [
	[0.62, 0.66, 0.7],
	[0.56, 0.6, 0.64],
	[0.66, 0.64, 0.56],
];
const reefTints: Rgb[] = [
	[0.92, 0.7, 0.36],
	[0.42, 0.62, 0.86],
	[0.88, 0.54, 0.6],
	[0.86, 0.84, 0.46],
	[0.5, 0.76, 0.74],
	[0.74, 0.56, 0.84],
];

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

	function spawn(
		key: string,
		kind: "fish" | "tuna",
		count: number,
		eye: Eye,
		home: Haunt | null,
		reefy: boolean,
		inSight: boolean,
	) {
		const next = random(mixSeed(seed, made++ * 31 + 7));
		// The first schools of a voyage start in sight; later ones come in from the blue.
		const radius = kind === "tuna" ? 18 + next() * 10 : 12 + next() * 12;
		const away = home ? 0 : inSight ? radius : eye.visibility * 0.9;
		const a =
			eye.yaw +
			(next() < 0.5 ? -1 : 1) *
				(inSight ? 0.3 + next() * 0.4 : 0.6 + next() * 0.6);
		const cx = home ? home.at[0] : eye.x + Math.cos(a) * away;
		const cy = home ? home.at[1] : eye.y + (next() - 0.5) * 6;
		const cz = home ? home.at[2] : eye.z + Math.sin(a) * away;
		const ball = !home && kind === "fish" && next() < 0.3;
		const spread =
			kind === "tuna"
				? [6, 2, 4]
				: home
					? [home.radius, home.radius * 0.4, home.radius * 0.7]
					: ball
						? [3.2, 3.2, 3.2]
						: [7, 2.6, 4.5];
		const members: Member[] = [];
		const base =
			kind === "tuna"
				? 1 + next() * 0.6
				: reefy
					? 0.14 + next() * 0.1
					: 0.2 + next() * 0.12;
		const tints = reefy ? reefTints : fishTints;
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
			const tint = tints[reefy ? Math.floor(next() * tints.length) : 0]!;
			members.push({
				x: cx + ox * spread[0]!,
				y: cy + oy * spread[1]!,
				z: cz + oz * spread[2]!,
				vx: 0,
				vy: 0,
				vz: 0,
				ox: ox * spread[0]!,
				oy: oy * spread[1]!,
				oz: oz * spread[2]!,
				size: base * (0.85 + next() * 0.3),
				tint: muted(tint.map((c) => c * (0.9 + next() * 0.2)) as Rgb),
				phase: next() * 6.3,
			});
		}
		schools.set(key, {
			key,
			kind,
			members,
			x: cx,
			y: cy,
			z: cz,
			vx: 0,
			vz: 0,
			ball,
			home,
			angle: a,
			radius,
			lift: (next() - 0.5) * 6,
			leaving: false,
		});
	}

	return {
		herds,
		/** Moves every animal on by `dt` seconds (0: one still picture as it is). */
		update(
			dt: number,
			eye: Eye,
			dive: Dive,
			haunts: readonly Haunt[],
			near: boolean,
		) {
			const want = wanted(eye, dive, haunts, near);
			const keys = new Set(want.map((w) => w.key));
			const first = !started;
			started = true;
			for (const w of want)
				if (!schools.has(w.key))
					spawn(
						w.key,
						w.kind,
						Math.min(w.count, capacity.fish),
						eye,
						w.home,
						w.reef,
						first,
					);
			for (const school of schools.values()) {
				if (!keys.has(school.key)) school.leaving = true;
				if (
					school.leaving &&
					Math.hypot(school.x - eye.x, school.y - eye.y, school.z - eye.z) >
						eye.visibility * 1.6
				)
					schools.delete(school.key);
			}
			const step = Math.min(dt, 0.1);
			for (const kind of species) herds[kind].count = 0;
			// Schools staying are written first: should there be more fish than room, the ones
			// swimming off are the ones left out.
			const ordered = [...schools.values()].sort(
				(a, b) => Number(a.leaving) - Number(b.leaving),
			);
			for (const school of ordered) {
				if (step > 0) moveSchool(school, eye, step);
				const herd = school.kind === "tuna" ? herds.tuna : herds.fish;
				for (const m of school.members)
					write(
						herd,
						m.x,
						m.y,
						m.z,
						m.size,
						m.vx || 1,
						m.vy,
						m.vz,
						m.phase + eye.time * (school.kind === "tuna" ? 7 : 11),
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
		/** How many fish swim round the boat now, for tests. */
		get fish() {
			let count = 0;
			for (const school of schools.values()) count += school.members.length;
			return count;
		},
	};
}
export type Life = ReturnType<typeof createLife>;

const SHALLOW = 60;
const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** Which schools belong round the boat now. */
function wanted(eye: Eye, dive: Dive, haunts: readonly Haunt[], near: boolean) {
	const list: {
		key: string;
		kind: "fish" | "tuna";
		count: number;
		home: Haunt | null;
		reef: boolean;
	}[] = [];
	const n = dive.index;
	if (eye.depth > 1 && eye.depth < SHALLOW) {
		list.push({
			key: `a${n}`,
			kind: "fish",
			count: 220 + (n % 3) * 70,
			home: null,
			reef: false,
		});
		list.push({
			key: `b${n}`,
			kind: "fish",
			count: 130 + (n % 2) * 60,
			home: null,
			reef: false,
		});
	} else if (eye.depth >= SHALLOW && eye.depth < MIDDLE_END) {
		list.push({
			key: `m${n}`,
			kind: "fish",
			count: 180,
			home: null,
			reef: false,
		});
	}
	if (eye.depth > 3 && eye.depth < MIDDLE_END && n % 2 === 0)
		list.push({
			key: `t${n}`,
			kind: "tuna",
			count: 6 + (n % 4) * 4,
			home: null,
			reef: false,
		});
	if (near)
		haunts.forEach((home, i) => {
			if (home.count)
				list.push({
					key: `h${n}.${i}`,
					kind: "fish",
					count: home.count,
					home,
					reef: home.reef,
				});
		});
	return list;
}

function moveSchool(school: School, eye: Eye, dt: number) {
	const { home } = school;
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
	} else if (home) {
		tx =
			home.at[0] + Math.sin(eye.time * 0.13 + school.angle) * home.radius * 0.4;
		ty = home.at[1] + Math.sin(eye.time * 0.21) * 1.2;
		tz =
			home.at[2] + Math.cos(eye.time * 0.11 + school.angle) * home.radius * 0.4;
	} else {
		// Round the boat, slowly, so it crosses in front now and then.
		school.angle += dt * (school.kind === "tuna" ? 0.05 : 0.035);
		tx = eye.x + Math.cos(school.angle) * school.radius;
		tz = eye.z + Math.sin(school.angle) * school.radius;
		ty = eye.y + school.lift + Math.sin(eye.time * 0.07 + school.angle) * 2;
	}
	const pace = school.kind === "tuna" ? 3.2 : 2.4;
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
	const spin = eye.time * 0.5;
	const k = Math.min(1, dt * 2.2);
	const members = school.members;
	for (let i = 0; i < members.length; i++) {
		const m = members[i]!;
		// Where this fish wants to be in the school, turned with it (or round the ball).
		const turn = school.ball ? spin + m.phase * 0.1 : heading;
		const c = Math.cos(turn);
		const s = Math.sin(turn);
		const ox = m.ox * c - m.oz * s;
		const oz = m.ox * s + m.oz * c;
		let wx = (school.x + ox - m.x) * 0.9 + school.vx;
		let wy = (school.y + m.oy - m.y) * 0.9;
		let wz = (school.z + oz - m.z) * 0.9 + school.vz;
		if (school.ball) {
			wx += -oz * 0.6;
			wz += ox * 0.6;
		}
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
		// Keep apart from the next fish.
		const n = members[(i + 1) % members.length]!;
		const sx = m.x - n.x;
		const sy = m.y - n.y;
		const sz = m.z - n.z;
		const sd = sx * sx + sy * sy + sz * sz;
		if (sd < 0.16 && sd > 1e-6) {
			wx += sx * 3;
			wy += sy * 3;
			wz += sz * 3;
		}
		m.vx += (wx - m.vx) * k;
		m.vy += (wy - m.vy) * k;
		m.vz += (wz - m.vz) * k;
		const speed = Math.hypot(m.vx, m.vy, m.vz);
		const most = school.kind === "tuna" ? 6 : 5;
		const least = school.kind === "tuna" ? 1.2 : 0.5;
		const clamp =
			speed > most
				? most / speed
				: speed < least && speed > 1e-4
					? least / speed
					: 1;
		m.vx *= clamp;
		m.vy *= clamp * 0.6;
		m.vz *= clamp;
		m.x += m.vx * dt;
		m.y += m.vy * dt;
		m.z += m.vz * dt;
		// Fish stay in the water.
		if (m.y > -0.6) m.y = -0.6;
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
const twilightTint = muted([0.78, 0.74, 0.86]);
const abyssTint = muted([0.62, 0.58, 0.82]);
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
		const y = wrapped(
			jelly.base[1] + eye.time * JELLY_RISE,
			eye.y,
			JELLY_BOX[1],
		);
		const z = wrapped(
			jelly.base[2] + eye.time * jelly.drift[1],
			eye.z,
			JELLY_BOX[2],
		);
		// None drifts right across the window: close to the boat they fade away.
		const dx = x - eye.x;
		const dy = y - eye.y;
		const dz = z - eye.z;
		const size =
			jelly.size * smooth(3, 8, Math.sqrt(dx * dx + dy * dy + dz * dz));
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
