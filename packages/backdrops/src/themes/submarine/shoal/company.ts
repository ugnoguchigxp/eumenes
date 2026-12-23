import type { ShoalPlan } from "../../../parts/shoal/flock";
import type { ShoalFish } from "../../../parts/shoal/kinds";
import { floorAt } from "../ground";
import { FOV, poseAt, type Pose } from "../journey";
import { mixSeed, random } from "../noise";
import type { Dive } from "../dive";
import type { Build } from "../sight-kit";

/**
 * The few fish that keep the craft company: small companies laid close by its way wherever nothing
 * that swims would else be in the picture for long. The great shoals and the animals it meets
 * (./plan.ts, ../meetings.ts) keep their times.
 */

/** No longer than this under water without a fish or an animal in the picture, seconds. */
export const EMPTY = 10;
/** The next comes into the picture by this long after the last has left it. */
const SOON = 7;
/** Sooner on a steep way up or down, where each is past in a moment. */
const SOON_STEEP = 3.5;
/** At either end of a dive the last has left, and the next comes, within half of that. */
const HANDOVER = 3.5;
/** A company is in the picture for this many seconds at least. */
const STAYS = 3;
/** Seconds from one look at the picture to the next, and how many places are tried for a company. */
const STEP = 0.5;
const TRIES = 60;
/** Half the width of a picture against its height: a narrow window's, so that a wide one shows more. */
const WIDE = 1.6;
const TOP = -1.2;
/** Below this it is the fish of the deep. */
const DARK = 180;
/** Metres over the floor from which its own fish are still met. */
const LOW = 12;
/** Metres a second up or down from which it goes by too fast to be seen from the side. */
const STEEP = 3;

const up = Math.tan((FOV * Math.PI) / 360);

/** Whether a place is in the picture from `eye`, and nearer than `far`. */
export function pictureFrom(eye: Pose) {
	const yaw = eye.heading + eye.look;
	const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
	const [cp, sp] = [Math.cos(eye.pitch), Math.sin(eye.pitch)];
	return (x: number, y: number, z: number, far: number) => {
		const [dx, dy, dz] = [x - eye.x, y - eye.y, z - eye.z];
		if (dx * dx + dy * dy + dz * dz > far * far) return false;
		const ahead = dx * cy + dz * sy;
		const f = ahead * cp + dy * sp;
		return (
			f > 1 &&
			Math.abs(dz * cy - dx * sy) < f * up * WIDE &&
			Math.abs(dy * cp - ahead * sp) < f * up
		);
	};
}

/** Of its own lengths, how far off one fish is still seen for a fish: some 15 dots of a full HD picture. */
const LENGTHS = 70;

/** From how far a shoal is seen: a great one as a whole, a few fish one by one. */
const seenFrom = ({ count, size }: ShoalPlan, depth: number) =>
	count > 400
		? depth < 40
			? 45
			: depth < DARK
				? 35
				: 28
		: Math.min(depth < DARK ? 24 : 20, size * LENGTHS);

type Sees = ReturnType<typeof pictureFrom>;

/** Whether some of a shoal are in the picture `sees` from `eye` at `time`. */
export function inPicture(
	plan: ShoalPlan,
	eye: Pose,
	time: number,
	sees: Sees = pictureFrom(eye),
) {
	const { at, half, axis, course, count, size, mood, when } = plan;
	const far = seenFrom(plan, -eye.y);
	const gone = mood === "travel" ? 1.2 * size * (time - when) : 0;
	const [x, z] = [at[0] + course[0] * gone, at[2] + course[1] * gone];
	if (Math.hypot(x - eye.x, z - eye.z) > far + half[0]) return false;
	if (Math.abs(at[1] - eye.y) > far + half[1]) return false;
	// (A tall one is looked at in more places, so that none of it passes between them.)
	const tiers = half[1] > 3 ? 4 : 1;
	let seen = 0;
	for (let i = -1; i <= 1; i++)
		for (let j = -1; j <= 1; j++)
			for (let k = -tiers; k <= tiers; k++) {
				const [u, v] = [i * 0.6 * half[0], j * 0.6 * half[2]];
				if (
					sees(
						x + axis[0] * u - axis[1] * v,
						at[1] + ((k * 0.6) / tiers) * half[1],
						z + axis[1] * u + axis[0] * v,
						far,
					)
				)
					seen++;
			}
	return (seen / (9 * (2 * tiers + 1))) * count >= Math.min(5, count / 3);
}

/** What keeps company at a depth, over the floor or far from it: which fish, how many, how long. */
const companies: Record<
	"light" | "dusk" | "deep" | "floor",
	readonly {
		fish: ShoalFish;
		mood: "travel" | "reef" | "hover";
		count: readonly [number, number];
		size: readonly [number, number];
		half: readonly [number, number, number];
		apart: number;
	}[]
> = {
	light: [
		{
			fish: "bream",
			mood: "travel",
			count: [9, 22],
			size: [0.32, 0.48],
			half: [3, 1, 1.6],
			apart: 2.4,
		},
		{
			fish: "reef",
			mood: "reef",
			count: [18, 40],
			size: [0.22, 0.3],
			half: [2.4, 1, 1.8],
			apart: 1.8,
		},
	],
	dusk: [
		{
			fish: "bream",
			mood: "travel",
			count: [8, 18],
			size: [0.34, 0.5],
			half: [3, 1, 1.6],
			apart: 2.6,
		},
	],
	deep: [
		{
			fish: "lantern",
			mood: "reef",
			count: [26, 54],
			size: [0.2, 0.28],
			half: [2.4, 1, 1.8],
			apart: 1.6,
		},
	],
	floor: [
		{
			fish: "rattail",
			mood: "hover",
			count: [3, 6],
			size: [0.5, 0.75],
			half: [3, 0.6, 2.2],
			apart: 1.6,
		},
		{
			fish: "lantern",
			mood: "reef",
			count: [22, 44],
			size: [0.2, 0.28],
			half: [2.4, 1, 1.8],
			apart: 1.6,
		},
	],
};

/** Whether anything built stands within `room` of a place. */
function built(parts: Build["parts"], at: readonly number[], room: number) {
	return parts.some(({ matrix: m }) => {
		const d = [0, 1, 2].map((k) => at[k]! - m[12 + k]!);
		return [0, 4, 8].every((c) => {
			const [a, b, e] = [m[c]!, m[c + 1]!, m[c + 2]!];
			const long = Math.hypot(a, b, e) || 1e-6;
			// Along that side of its box, in shares of it: some shapes stand on their middle, some on their foot.
			const share = (a * d[0]! + b * d[1]! + e * d[2]!) / long ** 2;
			const more = room / long;
			return share > -0.5 - more && share < (c === 4 ? 1 : 0.5) + more;
		});
	});
}

/**
 * One company beside the craft's way where it is at `level`, if there is room for it. Where the
 * craft goes steeply up or down it hangs before it instead, the taller the faster it goes by.
 */
function companyAt(
	dive: Dive,
	level: number,
	next: () => number,
	key: string,
): ShoalPlan | undefined {
	const between = ([a, b]: readonly [number, number]) => a + (b - a) * next();
	const here = poseAt(dive, level);
	const depth = -here.y;
	const [ux, uz] = [Math.cos(here.heading), Math.sin(here.heading)];
	const side = next() < 0.5 ? -1 : 1;
	const rise =
		poseAt(dive, level + 0.5).y -
		poseAt(dive, Math.max(dive.start, level - 0.5)).y;
	const steep = Math.abs(rise) > STEEP;
	const ahead = steep ? between([7, 12]) : 0;
	const out = side * between(steep ? [0, 5] : [3.4, 6]);
	const [x, z] = [
		here.x + ux * ahead - uz * out,
		here.z + uz * ahead + ux * out,
	];
	const ground = floorAt(dive.floor, x, z);
	const low = here.y - ground < LOW;
	const kinds =
		companies[
			depth < 40 ? "light" : depth < DARK ? "dusk" : low ? "floor" : "deep"
		];
	const kind = kinds[Math.floor(next() * kinds.length)]!;
	const [long, flat, wide] = kind.half;
	const tall = steep ? Math.min(24, flat + Math.abs(rise) * 0.7) : flat;
	const y =
		kind.mood === "hover"
			? ground + 1.2
			: Math.min(
					TOP - tall,
					Math.max(here.y + between([-1.2, 1.2]), ground + tall + 0.6),
				);
	// (Those over the floor are seen from farther off, ahead and below.)
	if (
		y < ground + 0.6 ||
		Math.abs(y - here.y) > (kind.mood === "hover" ? 10 : 6)
	)
		return undefined;
	const heading = here.heading + side * between([1.6, 2.5]);
	return {
		key,
		fish: kind.fish,
		mood: kind.mood,
		count: Math.round(between(kind.count) * (steep ? 1 + tall / 4 : 1)),
		seed: mixSeed(dive.seed, 9300 + Math.round(level * 8)),
		at: [x, y, z],
		when: level,
		course: [Math.cos(heading), Math.sin(heading)],
		half: [long, tall, wide],
		axis: [Math.cos(heading), Math.sin(heading)],
		size: between(kind.size),
		apart: kind.apart,
	};
}

/**
 * The companies of a dive in the order they are met, one at a time as they are worked out, given
 * the shoals there already and what is built at its sight.
 */
export function* companiesOf(
	dive: Dive,
	there: readonly ShoalPlan[],
	parts: Build["parts"],
): Generator<ShoalPlan, void> {
	const next = random(mixSeed(dive.seed, 9200));
	const surfaces = dive.breach < dive.end;
	const last = Math.min(dive.breach, dive.end);
	let found = 0;
	const count = Math.ceil((last - dive.start) / STEP);
	/** What the craft sees at each step of the dive, and whether one of the shoals is in it. */
	const views = Array.from({ length: count }, (_, i) => {
		const time = dive.start + i * STEP;
		const eye = poseAt(dive, time);
		return { time, eye, sees: pictureFrom(eye) };
	});
	const shows = (plan: ShoalPlan, i: number) => {
		const { time, eye, sees } = views[i]!;
		return inPicture(plan, eye, time, sees);
	};
	const glimpsed = views.map(
		({ eye }, i) => eye.y > -0.8 || there.some((plan) => shows(plan, i)),
	);
	// (What is there at one look and gone at the next is hardly seen.)
	const taken = glimpsed.map(
		(shown, i) => shown && (!!glimpsed[i - 1] || !!glimpsed[i + 1]),
	);
	const soon = SOON / STEP;
	const shared = HANDOVER / STEP;
	let since = -shared;
	for (let i = 0; i < count; i++) {
		if (taken[i]) {
			since = i;
			continue;
		}
		// The next dive, or the air, comes soon enough.
		if (since >= count - (surfaces ? soon : shared)) break;
		// What comes of itself in time needs no other before it.
		const rise = views[Math.min(i + 1, count - 1)]!.eye.y - views[i]!.eye.y;
		const wait = Math.abs(rise) > STEEP * STEP ? SOON_STEEP / STEP : soon;
		const by = Math.min(Math.max(since + wait, i + 2), count - 1);
		if (taken.slice(i, by + 1).includes(true)) continue;
		let best: { plan: ShoalPlan; shown: number[] } | undefined;
		for (let tries = 0; tries < TRIES; tries++) {
			const level = views[i]!.time + 1 + next() * (SOON + 5);
			const plan = companyAt(dive, level, next, `${dive.index}.few${found}`);
			if (!plan || level > last + 3) continue;
			const shown: number[] = [];
			const until = Math.min(
				count,
				i + Math.ceil((level + 6 - views[i]!.time) / STEP),
			);
			for (let k = i; k < until; k++) if (shows(plan, k)) shown.push(k);
			if (shown.length <= (best?.shown.length ?? 0) || shown[0]! > by) continue;
			// None goes out before the eye where one dive hands over to the next.
			if (!surfaces && shown.at(-1)! > count - 3) continue;
			if (built(parts, plan.at, 2)) continue;
			best = { plan, shown };
			if (shown.length >= STAYS / STEP) break;
		}
		if (!best || best.shown.length < 2) continue;
		found++;
		for (const k of best.shown) taken[k] = true;
		yield best.plan;
	}
}
