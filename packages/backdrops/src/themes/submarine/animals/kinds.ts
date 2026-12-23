import type { CreatureId } from "../../../parts/creatures/kinds";
import type { Build } from "../../../parts/creatures/poses";
import type { Rgb } from "../optics/kinds";

/** The larger animals of the sea: how large they are, how they swim and how one differs from the next. */
type AnimalKind = {
	/** Metres from end to end, the smallest and the largest. */
	length: readonly [number, number];
	/** Metres a second as it commonly swims: one round of its swimming takes `seconds` then. */
	cruise: number;
	/** How long one round of each of its motions takes (creatures/kinds.ts names them): swimming, and hanging in the water if it can. */
	seconds: readonly [number, number?];
	/** The most its body bends along its way, radians, and the most it leans into a turn, degrees. */
	bend: number;
	bank: number;
	/** What the colours it was painted in are taken times, for the lamps' warm light. */
	tone?: Rgb;
	/** The builds there are of it; a whale's calf is the last. */
	builds: readonly Build[];
	/** The most of them at once. */
	room: number;
	/** Clear as glass, its light of its own in this colour. */
	glass?: readonly [number, number, number];
	/** Stands or hangs upright in the water. */
	stands?: boolean;
};

const plain: readonly Build[] = [
	{},
	{ girth: 1.06 },
	{ girth: 0.94 },
	{ girth: 1.03 },
];

const table = {
	humpback: {
		length: [13, 15],
		cruise: 2,
		seconds: [4, 8],
		bend: 0.35,
		bank: 15,
		builds: [
			{},
			{ girth: 1.06, long: { flipperL1: 1.08, flipperR1: 1.08 } },
			{ girth: 0.94, all: { flukeL: 1.06, flukeR: 1.06 } },
			{ girth: 1.03, long: { flipperL1: 0.94, flipperR1: 0.94 } },
			{ all: { head: 1.12 }, long: { flipperL1: 1.1, flipperR1: 1.1 } },
		],
		room: 2,
	},
	sperm: {
		length: [14, 16],
		cruise: 2,
		seconds: [4, 9],
		bend: 0.35,
		bank: 15,
		tone: [0.45, 0.55, 0.65],
		builds: [
			...plain,
			{ all: { flukeL: 0.92, flukeR: 0.92, flipperL: 1.1, flipperR: 1.1 } },
		],
		room: 2,
	},
	whaleshark: {
		length: [10, 12],
		cruise: 0.9,
		seconds: [4.5],
		bend: 0.6,
		bank: 15,
		builds: plain,
		room: 1,
	},
	manta: {
		length: [2.5, 3.4],
		cruise: 1.5,
		seconds: [3.2, 6.4],
		bend: 0.2,
		bank: 35,
		builds: plain,
		room: 4,
	},
	turtle: {
		length: [1.1, 1.4],
		cruise: 0.8,
		seconds: [2.6, 5.2],
		bend: 0.1,
		bank: 35,
		builds: [{}, { girth: 1.05 }, { girth: 0.95 }, { all: { head: 1.06 } }],
		room: 3,
	},
	dolphin: {
		length: [2.1, 2.7],
		cruise: 6,
		seconds: [0.9],
		bend: 0.5,
		bank: 35,
		builds: plain,
		room: 14,
	},
	hammerhead: {
		length: [2.6, 3.4],
		cruise: 1.2,
		seconds: [1.6],
		bend: 0.6,
		bank: 35,
		builds: plain,
		room: 12,
	},
	sunfish: {
		length: [2.4, 3.2],
		cruise: 0.6,
		seconds: [2.4],
		bend: 0.2,
		bank: 25,
		builds: plain,
		room: 2,
	},
	oarfish: {
		length: [4.5, 6],
		cruise: 0.15,
		seconds: [3],
		bend: 1.2,
		bank: 0,
		builds: [{}, { girth: 1.05 }, { girth: 0.95 }],
		room: 1,
		stands: true,
	},
	squid: {
		length: [0.5, 0.7],
		cruise: 1.5,
		seconds: [2.4],
		bend: 0.8,
		bank: 20,
		builds: plain,
		room: 18,
	},
	giantsquid: {
		length: [6, 8],
		cruise: 0.5,
		seconds: [4.4, 7],
		bend: 0.8,
		bank: 15,
		builds: plain,
		room: 1,
	},
	jelly: {
		length: [0.4, 1],
		cruise: 0.1,
		seconds: [2.6],
		bend: 0,
		bank: 0,
		builds: [{}, { girth: 1.14 }, { girth: 0.88 }, { girth: 1.05 }],
		room: 28,
		glass: [0.32, 0.5, 0.62],
		stands: true,
	},
	siphonophore: {
		length: [7, 10],
		cruise: 0.1,
		seconds: [5],
		bend: 0.6,
		bank: 0,
		builds: [{}, { girth: 1.1 }, { girth: 0.92 }],
		room: 3,
		glass: [0.46, 0.6, 0.78],
	},
	angler: {
		length: [0.8, 1.2],
		cruise: 0.3,
		seconds: [1.8, 6],
		bend: 0.3,
		bank: 15,
		builds: [{}, { girth: 1.07 }, { girth: 0.93 }],
		room: 1,
	},
	gulper: {
		length: [1.5, 2.1],
		cruise: 0.3,
		seconds: [2.6],
		bend: 0.6,
		bank: 15,
		builds: [{}, { girth: 1.07 }, { girth: 0.93 }],
		room: 1,
	},
} as const satisfies Partial<Record<CreatureId, AnimalKind>>;
export type Animal = keyof typeof table;
export const animalKinds: Readonly<Record<Animal, AnimalKind>> = table;
export const animals = Object.keys(table) as Animal[];

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};
/** No tail beats faster: at 24 pictures a second it would seem to go backward. */
const FASTEST = 5;

/** How much of an animal's motion is its hanging still, 0 to 1, at so many metres a second. */
export const stillness = ({ seconds, cruise }: AnimalKind, speed: number) =>
	seconds[1] ? 1 - smooth(0.15, 0.5, speed / cruise) : 0;

/** Rounds of its motion a second at that speed. It hurries by beating faster, not farther. */
export function beating(kind: AnimalKind, speed: number) {
	const [swim, idle = swim] = kind.seconds;
	const still = stillness(kind, speed);
	const hurry = Math.min(2, Math.max(0.6, speed / kind.cruise));
	return Math.min(FASTEST, ((1 - still) * hurry) / swim + still / idle);
}
