import { CRUISE } from "../course";
import type { Encounter } from "../meetings";
import { random } from "../noise";
import type { Rgb } from "../optics/kinds";
import { animalKinds, beating, type Animal } from "./kinds";

/**
 * Who takes part in a meeting and the way each of them swims, told from where the boat is level
 * with them (../encounters.ts puts them into the sea). All but the dolphins swim the boat's own way
 * and slower: it comes up on them from behind, goes along beside them and leaves them behind.
 */

/** Metres out to the side they are on, ahead, and above the boat's height. */
export type Local = readonly [out: number, ahead: number, up: number];
export type Swimmer = {
	kind: Animal;
	size: number;
	build: number;
	tint: Rgb;
	/** Where it is, so many seconds into the meeting. */
	at: (time: number) => Local;
	/** The way it points, where that is not the way it goes. */
	points?: Local;
	/** Turned about its own length, radians; `"broadside"`: its flat side to the boat. */
	turned?: number | "broadside";
	/** Rounds its motion has gone, every `TICK` seconds of the meeting. */
	rounds: Float32Array;
};
export type Company = {
	/** Which side of the boat: 1 right, -1 left. */
	beside: 1 | -1;
	/** They keep up with the boat: their places go along with it. */
	along: boolean;
	swimmers: Swimmer[];
	/** Their middle, for the eye to turn to; none where they are all round. */
	middle?: (time: number) => Local;
};

/** The boat has come level with what it meets after this share of the meeting: most of it lies ahead. */
export const LEVEL = 0.72;
const TICK = 0.5;

/** How each kind that swims beside the boat's way goes by. */
type Passing = {
	animal: Animal;
	count: readonly [number, number];
	/** How far out it is and how high when the boat comes level with it: as large as it can be seen whole. */
	out: readonly [number, number];
	up: readonly [number, number];
	/** Metres a second. */
	swim: number;
	/** How far apart they swim: out, along, up. */
	spread: Local;
};
const passing: Partial<Record<Encounter["kind"], Passing>> = {
	turtle: {
		animal: "turtle",
		count: [1, 2.4],
		out: [2.3, 3.2],
		up: [-0.4, 0.8],
		swim: 0.8,
		spread: [1.2, 5, 0.8],
	},
	whaleshark: {
		animal: "whaleshark",
		count: [1, 1],
		out: [7.5, 9.5],
		up: [0.5, 2],
		swim: 0.9,
		spread: [0, 0, 0],
	},
	hammerheads: {
		animal: "hammerhead",
		count: [7, 12.9],
		out: [2, 5],
		up: [3.6, 5.6],
		swim: 1.2,
		spread: [5.5, 8, 1.8],
	},
	sunfish: {
		animal: "sunfish",
		count: [1, 2.3],
		out: [2.5, 3.2],
		up: [-0.3, 0.8],
		swim: 0.6,
		spread: [1.4, 6, 1.2],
	},
	squid: {
		animal: "squid",
		count: [14, 18.9],
		out: [2.6, 3.4],
		up: [-0.4, 0.8],
		swim: 1.5,
		spread: [5.5, 8, 2],
	},
	giantsquid: {
		animal: "giantsquid",
		count: [1, 1],
		out: [5.5, 7],
		up: [-0.5, 1],
		swim: 0.5,
		spread: [0, 0, 0],
	},
};

const smooth = (t: number) => {
	const u = Math.min(1, Math.max(0, t));
	return u * u * (3 - 2 * u);
};
const within = (next: () => number, [a, b]: readonly [number, number]) =>
	a + next() * (b - a);
/** Nothing until 0 and then as much as t, with a soft bend `w` wide between. */
const after = (t: number, w: number) =>
	t > 20 * w ? t : w * Math.log1p(Math.exp(t / w));

/** Rounds of the motion over a meeting `length` seconds long; `drift`: metres a second its frame goes ahead. */
function roundsOf(
	kind: Animal,
	at: Swimmer["at"],
	length: number,
	drift: number,
	own: number,
	first: number,
) {
	const rounds = new Float32Array(Math.ceil(length / TICK) + 2);
	rounds[0] = first;
	for (let i = 1; i < rounds.length; i++) {
		const [a, b] = [at((i - 1) * TICK), at(i * TICK)];
		const speed =
			Math.hypot(b[0] - a[0], b[1] - a[1] + drift * TICK, b[2] - a[2]) / TICK;
		rounds[i] = rounds[i - 1]! + own * beating(animalKinds[kind], speed) * TICK;
	}
	return rounds;
}
/** Rounds its motion has gone, `time` seconds into the meeting. */
export function roundAt({ rounds }: Swimmer, time: number) {
	const at = Math.min(rounds.length - 1.001, Math.max(0, time / TICK));
	const i = Math.floor(at);
	return rounds[i]! + (rounds[i + 1]! - rounds[i]!) * (at - i);
}

/** Lighter or darker than most, and a little to one colour. */
export function tintOf(next: () => number, tone: Rgb = [1, 1, 1]): Rgb {
	const light = 0.9 + next() * 0.2;
	return tone.map((c) => c * light * (0.97 + next() * 0.06)) as Rgb;
}

type Made = Pick<Swimmer, "at"> & Partial<Swimmer>;

/** Everyone in a meeting: the same each time it is asked. */
function gather(e: Encounter): Company {
	const next = random(e.seed);
	const beside = e.seed % 2 ? 1 : -1;
	const length = e.end - e.start;
	const level = length * LEVEL;
	const swimmers: Swimmer[] = [];
	const along = e.kind === "dolphins";
	/** Whales' calves have the last build to themselves. */
	const add = (kind: Animal, made: Made, share = 1) => {
		const { length: sizes, builds, tone } = animalKinds[kind];
		const grown = kind === "humpback" || kind === "sperm" ? 1 : 0;
		const size = made.size ?? within(next, sizes) * share;
		const build =
			made.build ?? Math.floor(next() * (builds.length - grown) * 0.9999);
		const tint = tintOf(next, tone);
		const own = 0.9 + next() * 0.2;
		swimmers.push({
			kind,
			size,
			build,
			tint,
			rounds: roundsOf(kind, made.at, length, along ? CRUISE : 0, own, next()),
			...made,
		});
	};
	const company = (middle?: Company["middle"]): Company => ({
		beside,
		along,
		swimmers,
		middle,
	});
	if (e.kind === "dolphins") return dolphins(e, length, next, add, company);
	if (e.kind === "whale") return whale(e, level, next, add, company);
	if (e.kind === "jellies") {
		// Scattered all about the way, and none right on it: the boat goes through between them.
		for (let i = 16 + Math.floor(next() * 9); i > 0; i--) {
			const out = (next() < 0.5 ? -1 : 1) * (1.9 + next() * 6.5);
			const ahead = (next() - 0.5) * 26;
			const up = (next() - 0.45) * 7;
			const [lean, turn] = [(next() - 0.5) * 0.9, next() * Math.PI * 2];
			const sway = next() * 6.3;
			add("jelly", {
				at: (time) => [
					out,
					ahead,
					up + Math.sin(time * 0.3 + sway) * 0.4 + (time - level) * 0.06,
				],
				points: [Math.cos(turn) * lean, Math.sin(turn) * lean, 1],
				turned: turn,
			});
		}
		return company();
	}
	if (e.kind === "manta") {
		// Across the way ahead, round into it, and back over the boat's head.
		const out = within(next, [2, 3.2]);
		const up = within(next, [2.6, 3.8]);
		const swim = 1.5;
		/** The turn is over by the time the boat is close. */
		const round = -6;
		const way = (time: number): Local => {
			const t = time - level - round;
			return [
				out + swim * after(-t, 1.3),
				swim * (after(t, 1.3) + round),
				up + Math.sin(time * 0.4) * 0.3,
			];
		};
		for (let i = 1 + Math.floor(next() * 2.6); i > 0; i--) {
			const [late, by, over] = [next() * 2 - 1, next() * 3, next() * 1.6];
			const first = swimmers.length === 0;
			add("manta", {
				at: (time) => {
					const [o, a, u] = way(first ? time : time + late * 1.6);
					return first ? [o, a, u] : [o + 2 + by, a - 3 * late, u + over];
				},
			});
		}
		return company(way);
	}
	if (e.kind === "oarfish") {
		// It hangs upright, its flat side to whoever comes by.
		const out = within(next, [4.5, 6]);
		const up = (next() - 0.3) * 1.5;
		const way = (time: number): Local => [
			out + Math.sin(time * 0.3) * 0.2,
			0,
			up + 0.12 * (time - level),
		];
		add("oarfish", {
			at: way,
			points: [(next() - 0.5) * 0.3, (next() - 0.5) * 0.4, 1],
			turned: "broadside",
		});
		return company(way);
	}
	if (e.kind === "siphonophore") {
		const out = within(next, [7, 9]);
		const way = (time: number): Local => [out, 0.1 * (time - level), 0.3];
		for (let i = 1 + Math.floor(next() * 1.8); i > 0; i--) {
			const first = swimmers.length === 0;
			const [by, on, over] = first
				? [0, 0, 0]
				: [2 + next() * 4, (next() - 0.5) * 12, (next() - 0.5) * 5];
			const aim = (next() - 0.5) * 1.1 + (next() < 0.5 ? Math.PI : 0);
			add("siphonophore", {
				at: (time) => {
					const [o, a, u] = way(time);
					return [o + by, a + on, u + over + Math.sin(time * 0.25 + by) * 0.3];
				},
				points: [Math.sin(aim), Math.cos(aim), (next() - 0.5) * 0.5],
			});
		}
		return company(way);
	}
	if (e.kind === "deepfish") {
		const kind = e.variant === 0 ? "angler" : "gulper";
		const out = within(next, e.variant === 0 ? [2.3, 3] : [3, 3.9]);
		const way = (time: number): Local => [
			out + Math.sin(time * 0.35) * 0.25,
			0.3 * (time - level),
			Math.sin(time * 0.3) * 0.25,
		];
		add(kind, { at: way });
		return company(way);
	}
	const c = passing[e.kind]!;
	const out = within(next, c.out);
	const up = within(next, c.up);
	const way = (time: number): Local => [out, c.swim * (time - level), up];
	for (let i = Math.floor(within(next, c.count)); i > 0; i--) {
		// The first one of a few goes where the eye does.
		const alone = swimmers.length === 0 ? 0 : 1;
		const [by, on, over] = c.spread.map(
			(far) => alone * (next() - 0.5) * 2 * far,
		) as [number, number, number];
		const [sway, slowly] = [next() * 6.3, 0.25 + next() * 0.2];
		add(c.animal, {
			at: (time) => {
				const t = time - level;
				// The squid slip aside as the boat comes up to them.
				const aside =
					c.animal === "squid" ? 1.4 * smooth((t + 3) / 4) : Math.abs(by) * 0.5;
				return [
					out +
						(alone ? Math.abs(by) + aside : aside) +
						Math.sin(time * slowly + sway) * 0.35,
					c.swim * t + on,
					up + over + Math.sin(time * 0.5 + sway) * 0.25,
				];
			},
		});
	}
	return company(way);
}

type Add = (kind: Animal, made: Made, share?: number) => void;
type Finish = (middle?: Company["middle"]) => Company;

/** A pod that rides beside the bow, or rings the boat. */
function dolphins(
	e: Encounter,
	length: number,
	next: () => number,
	add: Add,
	company: Finish,
) {
	/** Up from behind, a while beside the bow, and off ahead. */
	const riding = (time: number) =>
		-22 + 29 * smooth(time / 8) + 44 * smooth((time - length + 8) / 8);
	const count = 5 + Math.floor(next() * 9);
	for (let i = 0; i < count; i++) {
		const [ox, oy, oz] = [next() - 0.5, next() - 0.5, next() - 0.5];
		const phase = next() * 6.3;
		const bob = (time: number) => Math.sin(time * 1.3 + phase) * 0.8;
		add("dolphin", {
			at: (time) => {
				if (e.over) {
					const reach =
						38 - 31.5 * Math.max(0, Math.min(1, time / 8, (length - time) / 8));
					const a = -2.5 + (time / length) * Math.PI * 2 + ox * 1.15;
					const r = reach + oz * 3;
					return [Math.cos(a) * r, Math.sin(a) * r, oy * 4 + bob(time)];
				}
				const off = smooth((time - length + 8) / 8);
				return [
					5.2 + oz * 4,
					riding(time) + ox * 7,
					oy * 3 + bob(time) + 6 * off,
				];
			},
		});
	}
	return company(e.over ? undefined : (time) => [5.2, riding(time), 0]);
}

/** A whale beside the boat, or across its way overhead; a calf may swim with it. */
function whale(
	e: Encounter,
	level: number,
	next: () => number,
	add: Add,
	company: Finish,
) {
	const kind = e.variant === 0 ? "humpback" : "sperm";
	const out = within(next, [9.5, 11.5]);
	const up = (next() - 0.4) * 3;
	const side = next() < 0.5 ? 1 : -1;
	const way = (time: number): Local => {
		const t = time - level;
		const sway = Math.sin(time * 0.15) * 1.2;
		// Across ahead and above, so that it is seen whole against the light.
		if (e.over) return [side * 1.6 * (t + 2.5), 11 + sway, 7];
		return [out + sway * 0.5, 2 * t, up + Math.sin(time * 0.18) * 0.8];
	};
	add(kind, { at: way });
	if (e.calf) {
		const mother = animalKinds[kind].length[0];
		const late = next();
		add(kind, {
			// Close by her flank, on the boat's side of her.
			at: (time) => {
				const [o, a, u] = way(time - 0.8 - late);
				return e.over
					? [o, a - 3.4, u - 1.8]
					: [o - 3.2, a + 1.5, u - 1.2 + Math.sin(time * 0.5) * 0.3];
			},
			size: mother * 0.38,
			build: animalKinds[kind].builds.length - 1,
		});
	}
	return company(way);
}

const known = new WeakMap<Encounter, Company>();
/** Who is met, worked out once. */
export function companyOf(e: Encounter) {
	let company = known.get(e);
	if (!company) known.set(e, (company = gather(e)));
	return company;
}
