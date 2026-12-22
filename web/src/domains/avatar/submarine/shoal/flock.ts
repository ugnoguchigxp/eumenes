import { random } from "../noise";

/** What the shoal does: goes its way; circles as one ball; idles about its place on a reef; or hangs over the floor, head to the current. */
export type Mood = "travel" | "ball" | "reef" | "hover";
/** What fish they are: silver ones of the open water, dark ones of the deep, bright ones of a reef; middling deep-bodied ones; the rat-tails of the deep floor. */
export const shoalFish = [
	"sardine",
	"lantern",
	"reef",
	"bream",
	"rattail",
] as const;
export type ShoalFish = (typeof shoalFish)[number];

export type ShoalPlan = {
	key: string;
	fish: ShoalFish;
	mood: Mood;
	count: number;
	seed: number;
	/** Its middle at the time `when`, and the way it goes, or heads as it hovers (a unit vector over the ground). */
	at: [number, number, number];
	when: number;
	course: [number, number];
	/** Half its length, height and width, and the way its length lies. */
	half: [number, number, number];
	axis: [number, number];
	/** A fish's length, and how far apart they keep, against a tight shoal's. */
	size: number;
	apart: number;
};

/** The floor under it, as heights on a square grid from the corner `from`. */
export type ShoalFloor = {
	from: [number, number];
	step: number;
	cells: number;
	heights: Float32Array;
};

/** Where the craft is and how it goes, metres and metres a second. */
export type Craft = {
	x: number;
	y: number;
	z: number;
	vx: number;
	vy: number;
	vz: number;
};

/** The rules' strengths by mood. Lengths are a tight shoal's, metres. */
const moods: Record<
	Mood,
	{
		align: number;
		close: number;
		part: number;
		near: number;
		home: number;
		stray: number;
		swirl: number;
		course: number;
		/** Body lengths a second. */
		pace: number;
	}
> = {
	travel: {
		align: 9,
		close: 1,
		part: 30,
		near: 0.32,
		home: 2,
		stray: 0.9,
		swirl: 0,
		course: 2.2,
		pace: 1.2,
	},
	ball: {
		align: 1.5,
		close: 1,
		part: 60,
		near: 0.4,
		home: 3,
		stray: 0.3,
		swirl: 0.5,
		course: 0,
		pace: 2.2,
	},
	reef: {
		align: 0.3,
		close: 0.5,
		part: 60,
		near: 0.4,
		home: 1.5,
		stray: 2.5,
		swirl: 0,
		course: 0,
		pace: 0.8,
	},
	// Those that hang over the floor follow no rules of a shoal: each holds its own post (hold).
	hover: {
		align: 0,
		close: 0,
		part: 0,
		near: 0,
		home: 0,
		stray: 0,
		swirl: 0,
		course: 0,
		pace: 0,
	},
};
/** How far a fish minds the others, in a tight shoal. */
const REACH = 0.6;
/** Of itself one at the edge starts every so many seconds. */
const STARTS = [6, 15] as const;
/** The cells of the grid the neighbours are found by, along a side. */
const G = 64;
/** Metres over the floor a hovering fish has its post, by kind; the others as the sea bream. */
const POSTS: Partial<Record<ShoalFish, readonly [number, number]>> = {
	rattail: [0.8, 1.6],
};
const POST = [0.9, 2.1] as const;
/** Put this far over the floor or farther, they hang over what stands there: a deck, a reef's top. */
const RAISED = 3;
const LEDGE = 1.2;
/** How much longer or shorter than its kind one may be, as a share. */
const SPREADS: Partial<Record<ShoalFish, number>> = { rattail: 0.56 };

/** The fish of a shoal as they stand, places counted from the plan's middle; at first in its shape. */
export function createFlock(plan: ShoalPlan, floor?: ShoalFloor) {
	const { count: n, half, axis, course, at, apart, size } = plan;
	const mood = moods[plan.mood];
	const next = random(plan.seed);
	const reach = REACH * apart;
	const near = mood.near * apart;
	const speed = mood.pace * size;
	const p = new Float32Array(n * 3);
	const h = new Float32Array(n * 3);
	const want = new Float32Array(n * 3);
	const alarm = new Float32Array(n);
	const copied = new Float32Array(n);
	const flee = new Float32Array(n * 3);
	const since = new Int32Array(n).fill(1e6);
	const own = new Float32Array(n);
	const phase = new Float32Array(n);
	const bend = new Float32Array(n);
	const head = new Int32Array(G * G * G);
	const link = new Int32Array(n);
	const cells = new Int32Array(n);
	const hovers = plan.mood === "hover";
	/** Where each hovering one holds: x, metres over the floor, z. */
	const post = new Float32Array(hovers ? n * 3 : 0);
	const spread = SPREADS[plan.fish] ?? 0.3;
	const pause = () => STARTS[0] + next() * (STARTS[1] - STARTS[0]);
	const starts = pause();
	const cell = (x: number, y: number, z: number) =>
		((Math.floor(x / reach) & (G - 1)) * G +
			(Math.floor(y / reach) & (G - 1))) *
			G +
		(Math.floor(z / reach) & (G - 1));
	/** The floor's height under a place counted from the plan's middle, itself so counted. */
	const under = (x: number, z: number) => {
		if (!floor) return -Infinity;
		const { from, step, cells: wide, heights } = floor;
		const u = Math.min(wide - 1.001, Math.max(0, (x + at[0] - from[0]) / step));
		const v = Math.min(wide - 1.001, Math.max(0, (z + at[2] - from[1]) / step));
		const i = Math.floor(u);
		const j = Math.floor(v);
		const get = (a: number, b: number) => heights[b * wide + a]!;
		const s = u - i;
		const t = v - j;
		return (
			(get(i, j) * (1 - s) + get(i + 1, j) * s) * (1 - t) +
			(get(i, j + 1) * (1 - s) + get(i + 1, j + 1) * s) * t -
			at[1]
		);
	};
	const REST = 0.5;
	/** How far out its bounds lie toward a place, against the plain shape's. */
	const [r1, r2, r3] = [next() * 6.3, next() * 6.3, next() * 6.3];
	const ragged = (x: number, y: number, z: number) => {
		const a = (x * axis[0] + z * axis[1]) / half[2];
		const b = (z * axis[0] - x * axis[1]) / half[2];
		const c = y / half[1];
		return (
			0.88 +
			0.2 * Math.sin(a * 1.9 + r1 + b * 0.8) +
			0.16 * Math.sin(c * 2.6 + r2 - a * 1.3) +
			0.12 * Math.sin(b * 3.1 + r3 + c * 1.7 + a * 2.3)
		);
	};
	/** What a hovering one keeps over, when the fish were put high above the floor. */
	const ledge = hovers && -under(0, 0) > RAISED ? -LEDGE : -Infinity;
	/** Places a hovering one's post, clear of those placed before it where there is room. */
	const settle = (i: number) => {
		const o = i * 3;
		let x = 0;
		let z = 0;
		for (let tries = 0; tries < 12; tries++) {
			const a = next() * Math.PI * 2;
			const r = Math.sqrt(next());
			const u = Math.cos(a) * r * half[0];
			const v = Math.sin(a) * r * half[2];
			x = u * axis[0] - v * axis[1];
			z = u * axis[1] + v * axis[0];
			let clear = true;
			for (let j = 0; j < i && clear; j++)
				clear = Math.hypot(x - post[j * 3]!, z - post[j * 3 + 2]!) > 3 * size;
			if (clear) break;
		}
		const [low, high] = POSTS[plan.fish] ?? POST;
		const up = low + (high - low) * next();
		post.set([x, up, z], o);
		p.set([x, Math.max(under(x, z), ledge) + up, z], o);
		own[i] = next();
		phase[i] = next() * Math.PI * 2;
		const a = Math.atan2(course[1], course[0]) + (own[i]! - 0.5) * 0.8;
		h.set([Math.cos(a), 0, Math.sin(a)], o);
	};
	for (let i = 0; i < n; i++) {
		if (hovers) {
			settle(i);
			continue;
		}
		let x: number;
		let y: number;
		let z: number;
		do {
			x = next() * 2 - 1;
			y = next() * 2 - 1;
			z = next() * 2 - 1;
		} while (x * x + y * y + z * z > 1);
		const o = i * 3;
		p[o] = x * half[0] * axis[0] - z * half[2] * axis[1];
		p[o + 1] = y * half[1];
		p[o + 2] = x * half[0] * axis[1] + z * half[2] * axis[0];
		if (plan.mood !== "ball") {
			const out = ragged(p[o]!, p[o + 1]!, p[o + 2]!);
			for (let k = 0; k < 3; k++) p[o + k]! *= out;
		}
		p[o + 1] = Math.max(p[o + 1]!, under(p[o]!, p[o + 2]!) + REST);
		const swirl = plan.mood === "ball";
		const a = swirl
			? Math.atan2(p[o]!, -p[o + 2]!)
			: plan.mood === "reef"
				? next() * Math.PI * 2
				: Math.atan2(course[1], course[0]) + (next() - 0.5) * 0.5;
		h[o] = Math.cos(a);
		h[o + 2] = Math.sin(a);
		own[i] = next();
		phase[i] = next() * Math.PI * 2;
	}
	return {
		plan,
		mood,
		n,
		next,
		reach,
		near,
		speed,
		/** Places, headings, and the way each would like to go. */
		p,
		h,
		want,
		/** Fright (0 to 1), the fright copied this step, the way off, and the steps since it began. */
		alarm,
		copied,
		flee,
		since,
		/** Each one's own number, its tail's phase and how it bends. */
		own,
		phase,
		bend,
		/** The grid the neighbours are found by. */
		head,
		link,
		cells,
		cell,
		under,
		ragged,
		post,
		ledge,
		/** A fish's own length. */
		length: (i: number) => size * (1 + spread * (own[i]! - 0.5)),
		/** Seconds until one at the edge starts of itself, and how long to the one after. */
		starts,
		pause,
	};
}
export type Flock = ReturnType<typeof createFlock>;
