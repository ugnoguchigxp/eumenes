import { randomOf } from "../../../parts/megacity/writer";
import { noise2 } from "../../../parts/value-noise";
import { clamp, mix, smooth } from "../../../parts/vector";
import { HANGING, scenes, type Call, type SceneName } from "./kinds";
import { createOrder, type Only } from "./order";

/** One place on the way's middle line, a metre from the next. Metres and radians, from +x towards +z. */
export type WayPoint = {
	s: number;
	x: number;
	y: number;
	z: number;
	heading: number;
	/** How much it turns to a metre (right positive), and how much it rises. */
	curve: number;
	grade: number;
};
/** One time that the way goes through a scene: `from` to `to` metres along it. */
export type Visit = Call & {
	index: number;
	from: number;
	to: number;
	/** The height the way keeps in its middle, and between which places. */
	level: number;
	flat: readonly [number, number];
	/** The way on the whole there. */
	heading: number;
};
/** Where a place lies by the way: metres along it, right of its middle, and from it; and the way there. */
export type Near = {
	s: number;
	u: number;
	away: number;
	y: number;
	heading: number;
};

/** Metres before and after the end of a scene over which the way turns into the next. */
const TURN = 14;
/** The furthest the way turns on the whole from where it set out. */
const MOST = 0.62;
/** Metres off its first line past which it heads back. */
const STRAY = 160;
/** What the way may rise or fall over a metre between two levels, on the whole. */
const STEEP = 0.147;
/** From 0 at `a` to 1 at `b`: an even slope but for its two ends, so that it is nowhere much steeper than on the whole. */
function slope(a: number, b: number, x: number) {
	const t = clamp((x - a) / (b - a));
	const end = 0.12;
	const past = (u: number) => (u < end ? (u * u) / (2 * end) : u - end / 2);
	return t < 0.5 ? past(t) / (1 - end) : 1 - past(1 - t) / (1 - end);
}
/** Metres kept behind what is let go. */
const MEMORY = 900;

/** The heights at which the way goes through a scene by the sea: the least and the most. */
const byTheSea: Partial<Record<SceneName, readonly [number, number]>> = {
	woods: [9, 16],
	stream: [9, 13],
	cutting: [10, 18],
	cliff: [20, 26],
	shore: [3.1, 3.3],
	flowers: [9, 16],
};
/** Inland it goes up or down by so much, and stays between these. */
const INLAND = [8, 36] as const;
const rises: Partial<Record<SceneName, readonly [number, number]>> = {
	ridge: [4, 9],
	rockPath: [0, 7],
	pass: [2, 9],
	pond: [-6, 1],
	stream: [-6, 1],
	waterfall: [-3, 4],
};

/** How the way winds of itself within a scene: radians off its heading, `l` metres into its `long`. */
function winding(
	{ scene, dress, unique, long }: Call,
	random: () => number,
): (l: number) => number {
	const phase = random() * Math.PI * 2;
	const sign = random() < 0.5 ? 1 : -1;
	const wave = (much: number, every: number) => (l: number) =>
		much * Math.sin((l / every) * Math.PI * 2 + phase);
	/** Straight for so many metres either side of its middle. */
	const straight = (own: (l: number) => number, half: number) => (l: number) =>
		own(l) * smooth(half, half + 14, Math.abs(l - long / 2));
	const own = {
		woods: () => wave(0.24, 62),
		stream: () => straight(wave(0.16, 56), 9),
		waterfall: () => straight(wave(0.16, 56), 8),
		cutting: () => (l: number) => sign * 0.46 * Math.sin((l / long) * Math.PI),
		cliff: () => wave(0.3, 84),
		shore: () => wave(0.22, 72),
		flowers: () => wave(0.3, 92),
		silverGrass: () => wave(0.32, 58),
		// Lengths of boards, each straight, at a small angle to the last.
		pond: () => (l: number) => {
			const k = Math.floor(l / 16);
			const turn = (n: number) => 0.2 * (n % 2 ? 1 : -1) * sign;
			return mix(turn(k), turn(k + 1), smooth(8, 16, l - k * 16));
		},
		rockPath: () =>
			unique === "hangingBridge"
				? straight(wave(0.34, 48), HANGING.reach + HANGING.held)
				: wave(0.34, 48),
		ridge: () => wave(0.26, 70),
		pass: () =>
			dress === "bends"
				? (l: number) => sign * 0.96 * Math.sin((l / long) * Math.PI * 3)
				: dress === "bridge"
					? straight(wave(0.3, 90), 30)
					: wave(0.14, 110),
	} satisfies Record<SceneName, () => (l: number) => number>;
	const wind = own[scene]();
	// (None at either end, where it turns into the next scene.)
	return (l) => wind(l) * smooth(9, 26, l) * smooth(9, 26, long - l);
}

/**
 * The way through open country: one scene after another (./order.ts), each with its own bends and level,
 * and between any two a bend that hides the next. It goes on for as far as it is asked for, always
 * on towards +x, and the same seed makes the same way.
 */
export function createRoute(seed: number, only?: Only) {
	const random = randomOf(seed, 77);
	const order = createOrder(seed, only);
	/** The scenes planned; the last of them is not laid until the one after it is planned. */
	let visits: (Visit & { wind(l: number): number })[] = [];
	let points: WayPoint[] = [];
	/** The place of the first point kept. */
	let base = 0;
	let laid = 0;
	let end = { x: 0, z: 0, heading: 0 };

	/** Which point lay abreast of the last place asked for. */
	let hint = 0;

	/** Metres over which the way can come from one level to that of the next scene. */
	const between = (
		last: Visit,
		{ scene, long }: { scene: SceneName; long: number },
	) => last.to - last.flat[1] + ((1 - scenes[scene].level) / 2) * long;
	function wish({ scene, view }: Call, last?: Visit) {
		if (view === "seaside") return byTheSea[scene] ?? [9, 16];
		const [a, b] = rises[scene] ?? [-6, 6];
		const from = last?.level ?? mix(...INLAND, 0.4 + 0.3 * random());
		return [clamp(from + a, ...INLAND), clamp(from + b, ...INLAND)] as const;
	}
	function plan() {
		const last = visits.at(-1);
		const from = last?.to ?? 0;
		/** Whether its height can be come to: down to the shore, or up onto the cliffs. */
		const fits = (scene: SceneName) => {
			const own = byTheSea[scene];
			if (!last || !own || (scene !== "shore" && scene !== "cliff"))
				return true;
			const free =
				STEEP * between(last, { scene, long: scenes[scene].long[0] });
			return last.level - free <= own[1] && last.level + free >= own[0] - 3;
		};
		const call = order.next(from, fits);
		const { long, scene } = call;
		const asked = mix(...wish(call, last), random());
		const free = last ? STEEP * between(last, call) : 0;
		const level = last
			? clamp(asked, last.level - free, last.level + free)
			: asked;
		// It swings from one side to the other, further on the side that brings it back.
		const before = last?.heading ?? (random() < 0.5 ? 0.3 : -0.3);
		const swing = before > 0 ? -1 : 1;
		const off = end.z * swing;
		const heading =
			call.dress === "bends"
				? 0.28 * swing
				: swing *
					(off > STRAY
						? 0.28 + 0.06 * random()
						: mix(0.34, MOST, off < -STRAY ? 1 : random()));
		const flat = (scenes[scene].level / 2) * long;
		visits.push({
			...call,
			index: (last?.index ?? -1) + 1,
			from,
			to: from + long,
			level,
			flat: [from + long / 2 - flat, from + long / 2 + flat],
			heading,
			wind: winding(call, random),
		});
	}
	/** Lays the last scene but one. */
	function lay() {
		while (visits.length < 2 || visits.at(-2)!.to <= laid) plan();
		const k = visits.length - 2;
		const [last, here, next] = [visits[k - 1], visits[k]!, visits[k + 1]!];
		for (; laid < here.to; laid++) {
			const l = laid - here.from;
			const heading =
				mix(
					mix(
						last?.heading ?? here.heading,
						here.heading,
						smooth(-TURN, TURN, l),
					),
					next.heading,
					smooth(-TURN, TURN, laid - here.to),
				) + here.wind(l);
			const y =
				laid < here.flat[0]
					? mix(
							last?.level ?? here.level,
							here.level,
							slope(last?.flat[1] ?? here.from, here.flat[0], laid),
						)
					: mix(
							here.level,
							next.level,
							slope(here.flat[1], next.flat[0], laid),
						);
			// The ground is never quite even, but where the way has to be level.
			const off = Math.max(0, here.flat[0] - laid, laid - here.flat[1]);
			const uneven = 0.4 * (noise2(laid / 19, 0.5, seed) - 0.5);
			const previous = points.at(-1);
			if (previous) {
				end.x += Math.cos((previous.heading + heading) / 2);
				end.z += Math.sin((previous.heading + heading) / 2);
				previous.curve = heading - previous.heading;
			}
			const height = y + uneven * smooth(2, 16, off);
			if (previous) previous.grade = height - previous.y;
			points.push({
				s: laid,
				x: end.x,
				y: height,
				z: end.z,
				heading,
				curve: previous?.curve ?? 0,
				grade: previous?.grade ?? 0,
			});
		}
		end.heading = here.heading;
		if (here.unique === "hangingBridge") hang((here.from + here.to) / 2);
	}
	/** Lets the way sag from one end of the bridge on ropes to the other. */
	function hang(mid: number) {
		const [a, b] = [mid - HANGING.reach, mid + HANGING.reach];
		const [low, high] = [at(a).y, at(b).y];
		const [first, last] = [Math.ceil(a) - base, Math.floor(b) - base];
		for (let i = first; i <= last; i++) {
			const t = (points[i]!.s - a) / (b - a);
			points[i]!.y = mix(low, high, t) - HANGING.sag * 4 * t * (1 - t);
		}
		for (let i = first - 1; i <= last; i++)
			points[i]!.grade = points[i + 1]!.y - points[i]!.y;
	}
	const last = () => points[points.length - 1]!;
	const reach = (s: number) => {
		while (!points.length || last().s < s) lay();
	};
	/** The first of the points for which `past` holds, where it holds for all after it. */
	const first = <T>(list: readonly T[], past: (item: T) => boolean) => {
		let [lo, hi] = [0, list.length];
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (past(list[mid]!)) hi = mid;
			else lo = mid + 1;
		}
		return lo;
	};
	function at(s: number): WayPoint {
		reach(s + 2);
		const from = Math.max(base, s);
		const i = Math.floor(from) - base;
		const a = points[i]!;
		const b = points[i + 1]!;
		const t = from - a.s;
		return {
			s: from,
			x: mix(a.x, b.x, t),
			y: mix(a.y, b.y, t),
			z: mix(a.z, b.z, t),
			heading: mix(a.heading, b.heading, t),
			curve: a.curve,
			grade: a.grade,
		};
	}
	/** The way at `x`, for it never turns back; before its beginning, its beginning. */
	function atX(x: number) {
		while (!points.length || last().x < x + 2) lay();
		const i = clamp(first(points, (p) => p.x > x) - 1, 0, points.length - 2);
		const a = points[i]!;
		const b = points[i + 1]!;
		return at(a.s + clamp((x - a.x) / (b.x - a.x || 1)));
	}
	return {
		seed,
		at,
		atX,
		/** The scene that the way goes through at `s`; before the first, the first. */
		visitAt(s: number): Visit {
			reach(s + 2);
			return visits[Math.max(0, first(visits, (v) => v.from > s) - 1)]!;
		},
		/** Every scene from `from` to `to` metres along. */
		between(from: number, to: number): Visit[] {
			reach(to + 2);
			return visits.filter((v) => v.to > from && v.from < to);
		},
		/** The nearest place on the way, if it is `within` so many metres. */
		near(x: number, z: number, within: number): Near | undefined {
			while (!points.length || last().x < x + within + 2) lay();
			// It is no further off than where the way passes abreast of the place. (Asked for place by
			// place, that is mostly where it was the last time.)
			let i = Math.min(hint, points.length - 1);
			if (Math.abs(points[i]!.x - x) > 40) i = first(points, (p) => p.x >= x);
			while (i > 0 && points[i]!.x > x) i--;
			while (i < points.length - 1 && points[i]!.x < x) i++;
			hint = i;
			const step = 6;
			const { x: px, z: pz } = points[i]!;
			let best = i;
			let close = (px - x) ** 2 + (pz - z) ** 2;
			const far = Math.min(within + step, Math.sqrt(close));
			for (const way of [-step, step])
				for (let k = i + way; k >= 0 && k < points.length; k += way) {
					const p = points[k]!;
					if (Math.abs(p.x - x) > far) break;
					const d = (p.x - x) ** 2 + (p.z - z) ** 2;
					if (d < close) [close, best] = [d, k];
				}
			if (close > (within + step) ** 2) return;
			const to = Math.min(points.length - 1, best + step);
			for (let i = Math.max(0, best - step); i <= to; i++) {
				const p = points[i]!;
				const d = (p.x - x) ** 2 + (p.z - z) ** 2;
				if (d < close) [close, best] = [d, i];
			}
			// Between that point and the one on the nearer side of it.
			const p = points[best]!;
			const [c, s] = [Math.cos(p.heading), Math.sin(p.heading)];
			const [dx, dz] = [x - p.x, z - p.z];
			const on = clamp(dx * c + dz * s, -0.75, 0.75);
			const u = dz * c - dx * s;
			const away = Math.hypot(u, dx * c + dz * s - on);
			if (away > within) return;
			return {
				s: p.s + on,
				u: u < 0 ? -away : away,
				away,
				y: p.y + p.grade * on,
				heading: p.heading + p.curve * on,
			};
		},
		/** Lets go of what lies long before `s`. */
		forget(s: number) {
			const cut = Math.floor(s - MEMORY) - base;
			if (cut < 400) return;
			points = points.slice(cut);
			base += cut;
			visits = visits.filter((v) => v.to > base);
		},
	};
}
export type Route = ReturnType<typeof createRoute>;
