/**
 * The walk's way through a town: straight lengths and even bends by turns, and the districts one
 * after another. It goes on for as far as it is asked for, and the same seed makes the same way.
 */
import {
	liesOpen,
	sections,
	type District,
	type Plan,
	type Road,
	type RoadPoint,
	type Side,
	type Stretch,
} from "../../parts/megacity/kinds";
import { hallLong } from "../../parts/megacity/hall";
import { randomOf } from "../../parts/megacity/writer";

export type Street<D extends string = District> = Road<D> & {
	/** Lets go of what lies before `before`, long passed. */
	forget(before: number): void;
};
/** One of the two and then the other, either way round. */
const either = <T>(random: () => number, a: T, b: T) =>
	random() < 0.5 ? ([a, b] as const) : ([b, a] as const);
/** The share of rounds that have a hall, one of the two. */
const HALLS = 0.5;
/**
 * The megacity's: round by round in an order of their own, a neon street and one that lies open on a
 * side, then one closed in; the same again with the other two. One comes to the quay, or leaves it,
 * by a bridge. In some rounds the first neon street leads into a hall.
 */
const cityPlan: Plan = {
	sections,
	round(random) {
		const [wide, later] = either<District>(random, "avenue", "quay");
		const [narrow, last] = either<District>(random, "backstreet", "market");
		const round = [
			...either<District>(random, "neon", wide),
			narrow,
			...either<District>(random, "neon", later),
			last,
		];
		const quay = round.indexOf("quay");
		round.splice(round[quay + 1] === "neon" ? quay : quay + 1, 0, "bridge");
		const roll = random() / HALLS;
		if (roll < 1)
			round.splice(
				round.indexOf("neon") + 1,
				0,
				roll < 0.5 ? "arcade" : "station",
			);
		return round;
	},
	straight: (district, random) =>
		SHORT + random() * (sections[district].far ? 60 : 34),
	steep: (district, random) =>
		district === "backstreet" ? 0.03 + random() * 0.05 : 0,
	single(district, random) {
		if (sections[district].roof)
			return { long: hallLong(district, random()), rise: 0 };
		if (district !== "bridge") return;
		const long = 74 + Math.round(random() * 18);
		return { long, rise: long * 0.03 };
	},
};
/** Metres of a district, at the least and at the most: then comes another. (A hall or a bridge is as long as it is built.) */
const LONG = [85, 115] as const;
/** No straight length is shorter, and what is left of a district has to be so much for another one with its bend. */
const SHORT = 34;
const ANOTHER = 48;
/** The furthest the way turns from where it set out, so that it never comes back upon itself. */
const TURNED = 1.05;
/** How much the grade may change in a metre. */
const EASE = 0.006;
/** Metres kept behind what is let go: the far towers and a district's beginning still look back. */
const MEMORY = 500;

/** The way through the megacity; with `only`, through one of its districts from end to end, or some of them. */
export const createStreet = (
	seed: number,
	only?: District | readonly District[],
	past?: number,
) => createTownStreet(cityPlan, seed, only, past);
/**
 * The way through any town, as its `plan` has it; with `only`, through these districts over and over. With `past`
 * it goes as ever until it comes to the first of them more than so many metres along, and keeps to them from there.
 */
export function createTownStreet<D extends string>(
	plan: Plan<D>,
	seed: number,
	only?: D | readonly D[],
	past?: number,
): Street<D> {
	const random = randomOf(seed, 77);
	const kept = typeof only === "string" ? [only] : only;
	let keeps = !!kept && past === undefined;
	/** The districts still to come of this round. */
	let round: D[] = [];
	/** The district that begins at `s`. */
	const following = (s: number) => {
		const due = !keeps && !!kept && s > past!;
		if (!round.length) {
			const another = () => (keeps ? [...kept!] : plan.round(random));
			round = another();
			// (Not every round has a hall: where one is due, such a round is left out.)
			while (due && !round.includes(kept[0]!)) round = another();
		}
		const next = round.shift()!;
		if (due && next === kept[0]) {
			keeps = true;
			round = kept.slice(1);
		}
		return next;
	};
	let district = following(0);
	let open: Side = random() < 0.5 ? 1 : -1;
	/** Metres left of the district. */
	let left = 20 + random() * 50;
	let climb = random() < 0.5 ? 1 : -1;
	let begins = false;
	/** How the districts were dressed the last time, and from where on another rare sight is due. */
	const worn = new Map<D, number>();
	let due = 0;
	/** What the district has this time. It is drawn apart from the way, which stays as it is without. */
	let dress: Pick<Stretch<D>, "district" | "set" | "rare"> | undefined;
	const dressFrom = (s: number) => {
		const own = randomOf(seed, s, 311);
		const { rare } = plan;
		if (rare && dress?.rare) {
			const [least, most] = rare.every;
			due = s + least + own() * (most - least);
		}
		const sets = plan.sets?.(district, dress);
		dress = { district };
		if (sets) {
			const others = sets.filter((set) => set !== worn.get(district));
			dress.set = others[Math.floor(own() * others.length)]!;
			worn.set(district, dress.set);
		}
		if (rare?.in(district) && s >= due) dress.rare = true;
	};
	dressFrom(0);
	/** One point a metre; the first of them is at `s` = `base`. */
	let points: RoadPoint<D>[] = [
		{
			s: 0,
			x: 0,
			y: 0,
			z: 0,
			heading: 0,
			bend: 0,
			grade: 0,
			district,
			open,
		},
	];
	let base = 0;
	let made: Stretch<D>[] = [];
	const last = () => points[points.length - 1]!;

	const lay = (length: number, bend: number, grade: number, rise = 0) => {
		const first = last();
		/** A bridge's way up and down again, on top of the ground's own. */
		const lift = (i: number) => rise * Math.sin((Math.PI * i) / length) ** 2;
		let slope = first.grade;
		made.push({
			from: first.s,
			to: first.s + length,
			bend,
			district,
			open,
			begins,
			...dress,
		});
		begins = false;
		Object.assign(first, { bend, district, open });
		for (let i = 0; i < length; i++) {
			const p = last();
			slope += Math.max(-EASE, Math.min(EASE, grade - slope));
			const step = slope + lift(i + 1) - lift(i);
			const along = p.heading + bend / 2;
			points.push({
				s: p.s + 1,
				x: p.x + Math.cos(along),
				y: p.y + step,
				z: p.z + Math.sin(along),
				heading: p.heading + bend,
				bend,
				grade: step,
				district,
				open,
				lift: lift(i + 1),
			});
		}
		left -= length;
	};
	/** `by` radians to either side, but never too far from where it set out. */
	const turned = (heading: number, by: () => number) => {
		const turn = (random() < 0.5 ? -1 : 1) * by();
		if (heading + turn > TURNED) return -Math.abs(turn);
		if (heading + turn < -TURNED) return Math.abs(turn);
		return turn;
	};
	/** Another straight length and the bend after it. */
	const grow = () => {
		if (left <= 0) {
			const before = district;
			district = following(last().s);
			const side = random() < 0.5 ? 1 : -1;
			const again = district === before && plan.sections[district].far > 0;
			open = plan.closes && again ? (-open as Side) : side;
			left = LONG[0] + random() * (LONG[1] - LONG[0]);
			climb = random() < 0.5 ? 1 : -1;
			begins = true;
			dressFrom(last().s);
		}
		const section = plan.sections[district];
		const p = last();
		const single = plan.single?.(district, random);
		if (single?.bent) {
			const { over, by } = single.bent;
			const before = Math.round((single.long - over) / 2);
			lay(before, 0, 0);
			lay(over, turned(p.heading, () => by) / over, 0);
			lay(single.long - over - before, 0, 0);
			left = 0;
			return;
		}
		if (single) {
			lay(single.long, 0, 0, single.rise);
			// (It is the whole of its district.)
			left = 0;
			return;
		}
		// Past five metres up or down it turns back.
		if (p.y > 5) climb = -1;
		if (p.y < -5) climb = 1;
		const grade = climb * plan.steep(district, random);
		const straight = plan.straight(district, random);
		const turn = turned(p.heading, () => 0.35 + random() * 0.75);
		// Turning towards water or road, the houses over there must not come across the way.
		const radius = liesOpen(section, open, turn > 0 ? 1 : -1)
			? section.far + 22
			: 18 + random() * 9;
		const whole = Math.max(4, Math.round(Math.abs(turn) * radius));
		// The last of a district goes on to its end; a bend that would go on beyond it turns less far, as wide as ever.
		const ends = left - straight - whole < ANOTHER;
		const least = plan.least?.[district] ?? SHORT;
		const length = ends
			? Math.min(whole, Math.max(4, Math.round(left - least)))
			: whole;
		const long = ends ? Math.max(SHORT, left - length) : straight;
		lay(Math.round(long), 0, grade);
		lay(length, turn / whole, grade);
		if (ends) left = 0;
	};
	const reach = (s: number) => {
		while (last().s < s) grow();
	};
	/** The first of `list` for which `past` holds, where it holds for all after it. */
	const first = <T>(list: T[], past: (item: T) => boolean) => {
		let [lo, hi] = [0, list.length];
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (past(list[mid]!)) hi = mid;
			else lo = mid + 1;
		}
		return lo;
	};

	return {
		seed,
		sections: plan.sections,
		at(s) {
			reach(s + 2);
			const i = Math.max(0, Math.floor(s) - base);
			const a = points[i]!;
			const b = points[i + 1]!;
			const t = Math.min(1, Math.max(0, s - a.s));
			const mix = (u: number, v: number) => u + (v - u) * t;
			return {
				s,
				x: mix(a.x, b.x),
				y: mix(a.y, b.y),
				z: mix(a.z, b.z),
				heading: mix(a.heading, b.heading),
				bend: a.bend,
				grade: a.grade,
				district: a.district,
				open: a.open,
				lift: mix(a.lift ?? 0, b.lift ?? 0),
			};
		},
		stretches(from, to) {
			reach(to + 2);
			const found: Stretch<D>[] = [];
			for (let i = first(made, (g) => g.to > from); i < made.length; i++) {
				if (made[i]!.from >= to) break;
				found.push(made[i]!);
			}
			return found;
		},
		near(x, z, within) {
			// The way only ever goes on towards +x, so only what is level with the place counts.
			while (last().x < x + within) grow();
			const step = 6;
			let close = Infinity;
			let i = Math.max(0, first(points, (p) => p.x >= x - within) - step);
			for (; i < points.length - 1; i += step) {
				const a = points[i]!;
				const b = points[Math.min(points.length - 1, i + step)]!;
				const [dx, dz] = [b.x - a.x, b.z - a.z];
				const t = Math.max(
					0,
					Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)),
				);
				close = Math.min(close, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
				if (a.x > x + within) break;
			}
			return close > within ? Infinity : close;
		},
		forget(before) {
			const keep = Math.floor(before - MEMORY);
			if (keep < base + 64) return;
			reach(keep + 2);
			points = points.slice(keep - base);
			base = keep;
			made = made.slice(first(made, (g) => g.to > keep));
		},
	};
}
