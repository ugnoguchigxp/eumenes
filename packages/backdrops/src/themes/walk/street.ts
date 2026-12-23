/**
 * The walk's way through the city: straight lengths and even bends by turns, and the districts one
 * after another. It goes on for as far as it is asked for, and the same seed makes the same way.
 */
import {
	districts,
	sections,
	type District,
	type Road,
	type RoadPoint,
	type Side,
	type Stretch,
} from "../../parts/megacity/kinds";
import { randomOf } from "../../parts/megacity/writer";

export type Street = Road & {
	/** Lets go of what lies before `before`, long passed. */
	forget(before: number): void;
};
/** The furthest the way turns from where it set out, so that it never comes back upon itself. */
const TURNED = 1.05;
/** How much the grade may change in a metre. */
const EASE = 0.006;
/** Metres kept behind what is let go: the far towers and a district's beginning still look back. */
const MEMORY = 500;

export function createStreet(seed: number, only?: District): Street {
	const random = randomOf(seed, 77);
	let district = only ?? districts[Math.floor(random() * districts.length)]!;
	let open: Side = random() < 0.5 ? 1 : -1;
	/** Metres left of the district. */
	let left = 150 + random() * 120;
	let climb = random() < 0.5 ? 1 : -1;
	let begins = false;
	/** One point a metre; the first of them is at `s` = `base`. */
	let points: RoadPoint[] = [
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
	let made: Stretch[] = [];
	const last = () => points[points.length - 1]!;

	const lay = (length: number, bend: number, grade: number) => {
		const first = last();
		made.push({
			from: first.s,
			to: first.s + length,
			bend,
			district,
			open,
			begins,
		});
		begins = false;
		Object.assign(first, { bend, district, open });
		for (let i = 0; i < length; i++) {
			const p = last();
			const rise = p.grade + Math.max(-EASE, Math.min(EASE, grade - p.grade));
			const along = p.heading + bend / 2;
			points.push({
				s: p.s + 1,
				x: p.x + Math.cos(along),
				y: p.y + rise,
				z: p.z + Math.sin(along),
				heading: p.heading + bend,
				bend,
				grade: rise,
				district,
				open,
			});
		}
		left -= length;
	};
	/** Another straight length and the bend after it. */
	const grow = () => {
		if (left < 0) {
			const next =
				(districts.indexOf(district) + 1 + Math.floor(random() * 3)) %
				districts.length;
			district = only ?? districts[next]!;
			open = random() < 0.5 ? 1 : -1;
			left = 150 + random() * 150;
			climb = random() < 0.5 ? 1 : -1;
			begins = true;
		}
		const section = sections[district];
		const p = last();
		// Past five metres up or down it turns back.
		if (p.y > 5) climb = -1;
		if (p.y < -5) climb = 1;
		const grade =
			district === "backstreet" ? climb * (0.03 + random() * 0.05) : 0;
		lay(Math.round(34 + random() * (section.far ? 60 : 34)), 0, grade);
		let turn = (random() < 0.5 ? -1 : 1) * (0.35 + random() * 0.75);
		if (p.heading + turn > TURNED) turn = -Math.abs(turn);
		if (p.heading + turn < -TURNED) turn = Math.abs(turn);
		// Turning towards water or road, the houses over there must not come across the way.
		const radius =
			section.far && Math.sign(turn) === open
				? section.far + 22
				: 15 + random() * 8;
		const length = Math.max(4, Math.round(Math.abs(turn) * radius));
		lay(length, turn / length, grade);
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
			};
		},
		stretches(from, to) {
			reach(to + 2);
			const found: Stretch[] = [];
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
