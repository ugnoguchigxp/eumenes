import { createRandom } from "../../parts/backdrop-gl";
import { calm, tone, type Rgb } from "../../parts/colour";
import {
	FAR_GALAXIES,
	type Belt,
	type Extra,
	type FarThing,
	type ShowpieceForm,
	type ShowpieceKind,
	type StarSystem,
	type World,
} from "./system-types";

/**
 * What a system has besides its worlds, its star and its people. Each use has a sequence of
 * numbers of its own: none of them changes anything that was there before.
 */
const uses = {
	extras: [71, 43],
	form: [97, 61],
	things: [103, 67],
	night: [109, 73],
	happenings: [83, 51],
	places: [127, 89],
	ways: [131, 97],
	crossing: [137, 101],
	shower: [139, 107],
} as const;
export function diceFor(use: keyof typeof uses, seed: number, index: number) {
	const [voyage, place] = uses[use];
	const random = createRandom(
		(Math.imul(seed + voyage, 2246822519) ^
			Math.imul(index + place, 3266489917)) >>>
			0,
	);
	for (let i = 0; i < 4; i++) random();
	return {
		random,
		between: (from: number, to: number) => from + (to - from) * random(),
		either: () => (random() < 0.5 ? -1 : 1),
	};
}
export type Dice = ReturnType<typeof diceFor>;
const degrees = Math.PI / 180;

/** Whether nobody is there to be seen in space. */
export const unpeopled = ({ life }: Pick<StarSystem, "life">) =>
	life === "none" || life === "grounded";

type Bare = Omit<StarSystem, "extras" | "edge" | "crossing" | "things">;

/** A belt finds a place anywhere: it also stands in where nothing else has found one. */
export const beltOf = ({ random, between, either }: Dice): Belt => ({
	kind: "belt",
	tilt: either() * between(12, 35) * degrees,
	near: 3 + Math.floor(random() * 3),
});
const makers: Record<Extra["kind"], (dice: Dice, system: Bare) => Extra> = {
	belt: beltOf,
	comet: ({ random, between, either }) => ({
		kind: "comet",
		seed: random() * 64,
		head: between(0.011, 0.02),
		ion: between(0.67, 1.13),
		dust: between(0.42, 0.71),
		bend: either() * between(12, 25) * degrees,
	}),
	companion: ({ random, between }, { sun, lighting }) => {
		// Of the other family: a blue one beside a warm star, an orange one beside a pale star.
		const warm = sun.colour[0] > sun.colour[2] * 1.05;
		return {
			kind: "companion",
			seed: random() * 64,
			colour: calm(
				warm
					? random() < 0.6
						? "#a8c8ff"
						: "#e4ecff"
					: random() < 0.6
						? "#ffb48a"
						: "#ffd2a0",
			),
			size:
				lighting === "back"
					? sun.size * between(0.35, 0.7)
					: between(0.0067, 0.0133),
		};
	},
};
const shares = { belt: 0.2, comet: 0.16, companion: 0.16, broken: 0.2 };

/** The moon that may be a broken one: nobody lives on it, and it is not the large one of a pair. */
const breakable = ({ worlds, composition, swarm, index }: Bare) =>
	index > 0 && !swarm && composition !== "pair"
		? worlds.find((world) => world.role === "moon" && !world.towns)
		: undefined;

/** Where the star stands behind the worlds and nobody is about there would be little to see. */
export const bare = (system: Pick<StarSystem, "life" | "lighting">) =>
	system.lighting === "back" && unpeopled(system);

/** Up to two of them; in a bare system always one. */
function extrasOf(seed: number, system: Bare, edge: boolean): Extra[] {
	const dice = diceFor("extras", seed, system.index);
	const { random } = dice;
	const { index, swarm, sun } = system;
	const rolls = [random(), random(), random(), random()];
	const pick = random();
	const moon = breakable(system);
	const can = {
		belt: !swarm && index > 0,
		comet: true,
		companion: !swarm && sun.kind !== "neutron-star" && !edge,
		broken: !!moon,
	};
	let chosen = (Object.keys(shares) as (keyof typeof shares)[])
		.filter((kind, i) => can[kind] && rolls[i]! < shares[kind])
		.slice(0, 2);
	if (!chosen.length && bare(system))
		chosen = [
			pick < 0.45
				? "belt"
				: pick < 0.8 || !can.companion
					? "comet"
					: "companion",
		];
	const extras: Extra[] = [];
	for (const kind of chosen)
		if (kind === "broken") moon!.broken = true;
		else extras.push(makers[kind](dice, system));
	return extras;
}

/** What is seen of a world by night: the light round its poles, and thunderstorms in its clouds. */
function byNight(own: World, { random, between }: Dice) {
	const { kind, air } = own;
	const cloudy = kind === "gas" || kind === "haze";
	const [glows, storms] = [random() < 0.25, random() < 0.35];
	const colour: Rgb = cloudy
		? tone(between(268, 292), 0.4, 0.55)
		: tone(between(135, 165), 0.45, 0.55);
	const strength = between(0.7, 1);
	const flashes = between(0.7, 1);
	if (glows && air && (cloudy || kind === "terran" || kind === "ice"))
		own.aurora = { colour, strength };
	if (storms && kind === "gas") own.lightning = flashes;
}

/** What stands among the stars; where there is no gas to see, always something. */
function thingsOf(seed: number, { index, sky }: Bare, wide: boolean) {
	const { random, between } = diceFor("things", seed, index);
	const rolls = [random() < 0.25, random() < 0.25, random() < 0.2];
	if (!sky.clouds.length && !rolls.some(Boolean))
		rolls[Math.floor(random() * 3)] = true;
	const things: FarThing[] = [];
	const add = (kind: FarThing["kind"], reach: number, arms = false) =>
		things.push({ kind, reach, seed: random() * 64, arms });
	const [cluster, galaxy, dark] = rolls;
	if (cluster) add("cluster", between(0.06, wide ? 0.157 : 0.115));
	if (galaxy)
		for (
			let i = 0, count = 1 + Math.floor(random() * FAR_GALAXIES);
			i < count;
			i++
		)
			add(
				"galaxy",
				i ? between(0.034, 0.06) : between(0.06, 0.1),
				!i && random() < 0.6,
			);
	if (dark) add("dark-cloud", between(0.17, 0.46));
	return things;
}

/** Adds to a system all that is said above; its worlds are changed in place. */
export function enrich(seed: number, system: Bare, wide: boolean): StarSystem {
	const { index, composition, lighting, sun, swarm, worlds } = system;
	const own = worlds.find((world) => world.role === "main")!;
	const night = diceFor("night", seed, index);
	const roll = night.random();
	const behind =
		composition === "crescent" && sun.kind !== "neutron-star" && !swarm;
	const edge =
		behind && sun.kind === "star" && roll < 0.3
			? "sets"
			: // Best over a world with air: all of its edge is lit.
				behind && roll >= 0.3 && roll < (own.air ? 1 : 0.6)
				? "rises"
				: null;
	byNight(own, night);
	const extras = extrasOf(seed, system, !!edge);
	return {
		...system,
		extras,
		edge,
		crossing:
			diceFor("happenings", seed, index).random() < 0.6 &&
			index > 0 &&
			composition === "side-lit" &&
			lighting === "side" &&
			worlds.some((world) => world.role === "moon" && !world.broken),
		things: thingsOf(seed, system, wide),
	};
}

/** What makes a showpiece its own (see `ShowpieceForm`). */
export function formOf(
	seed: number,
	index: number,
	kind: ShowpieceKind,
): ShowpieceForm {
	const { random, between, either } = diceFor("form", seed, index);
	const pick = <T>(list: readonly T[]) =>
		list[Math.floor(random() * list.length)]!;
	const own = random() * 64;
	const forms: Record<ShowpieceKind, () => Omit<ShowpieceForm, "seed">> = {
		"black-hole": () => ({
			shape: [between(7, 10.5), either(), 0, 0],
			tints: pick([
				[tone(12, 0.75, 0.42), tone(28, 0.6, 0.72)],
				[tone(36, 0.6, 0.46), tone(46, 0.5, 0.76)],
				[tone(212, 0.35, 0.5), tone(205, 0.2, 0.78)],
			]),
		}),
		galaxy: () => ({
			shape: [
				pick([2, 2, 3, 4]),
				between(2.8, 5.4),
				random(),
				between(0.6, 1.5),
			],
			tints: pick([
				[tone(42, 0.45, 0.66), tone(214, 0.4, 0.68)],
				[tone(34, 0.5, 0.64), tone(190, 0.35, 0.66)],
				[tone(48, 0.35, 0.68), tone(236, 0.4, 0.7)],
			]),
		}),
		nebula: () => ({
			shape: [
				between(0.45, 0.85),
				either() * between(0.15, 1.1),
				between(0, 0.25),
				0,
			],
			tints: pick([
				[tone(198, 0.7, 0.5), tone(18, 0.75, 0.5)],
				[tone(168, 0.45, 0.5), tone(346, 0.3, 0.55)],
				[tone(222, 0.45, 0.56), tone(40, 0.5, 0.5)],
			]),
		}),
		"ring-nebula": () => ({
			shape: [
				between(0.14, 0.24),
				between(0.62, 0.95),
				between(0.55, 0.8),
				random() < 0.6 ? between(0.4, 1) : 0,
			],
			tints: pick([
				[tone(176, 0.5, 0.5), tone(16, 0.6, 0.48)],
				[tone(196, 0.5, 0.52), tone(352, 0.45, 0.5)],
			]),
		}),
		remnant: () => ({
			shape: [between(0.2, 0.75), between(0.8, 1.35), between(0.25, 1), 0],
			tints: pick([
				[tone(198, 0.45, 0.54), tone(14, 0.6, 0.5)],
				[tone(178, 0.35, 0.52), tone(342, 0.35, 0.54)],
				[tone(218, 0.4, 0.58), tone(38, 0.45, 0.52)],
			]),
		}),
		globular: () => ({
			shape: [between(0.17, 0.3), between(0.82, 1), between(0.3, 0.7), 0],
			tints: [tone(214, 0.35, 0.7), tone(30, 0.7, 0.58)],
		}),
	};
	return { seed: own, ...forms[kind]() };
}
