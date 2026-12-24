import { smooth } from "../../parts/vector";

/**
 * Rice terraces: here and there among the mountains, where a hill's foot rises gently behind level ground,
 * its lowest slopes are cut into paddies, and the valley before them is all fields, so that they are seen from
 * the line. Everywhere else fields lie on level ground alone.
 */
/** Terraces may stand once in so many metres of line, in the middle of that. */
const SLOT = 2500;
const SPARE = 500;
/** The line is looked over at every so many metres, and a slope across it at these. */
const EVERY = 20;
const DEEP = 10;
/** How far back from the line they lie, how high, how steep the slope is, how wide they are and how deep at least. */
export const TERRACED = {
	back: [330, 500],
	high: [5, 60],
	steep: [0.1, 0.35],
	wide: [120, 250],
	deep: 70,
} as const;
/** The valley's fields reach this much further than the terraces either side. */
const BESIDE = 40;
/** A few farmhouses before them: metres back from the line, and how far they spread. */
export const FARMS = { back: 286, deep: 24, wide: 50 } as const;

/** One hill's terraces: from what x on, and at every step from there how far off the line they begin and end. */
export type Terraces = {
	from: number;
	to: number;
	rows: readonly (readonly [near: number, far: number])[];
	/** The middle of the farms, along the line. */
	farms: number;
};
type Ground = {
	/** The ground's height at so many metres back from the line at x, one after another; null where none may stand. */
	profile(x: number): ((back: number) => number) | null;
	/** Whether the mountains stand yet: without them every slope is level. */
	raised(): boolean;
};

/** Where a slope suits, between its nearest and furthest metre back from the line. */
function suits(
	height: (back: number) => number,
): readonly [number, number] | null {
	const { back, high, steep, deep } = TERRACED;
	// The valley before them is level, right to their foot.
	for (let at = 60; at < back[0]; at += 30) if (height(at) > 1) return null;
	let near = 0;
	let before = height(back[0]);
	if (before > 1.2) return null;
	for (let at = back[0] + DEEP; at <= back[1]; at += DEEP) {
		const h = height(at);
		const slope = (h - before) / DEEP;
		before = h;
		if (!near) {
			if (h > 1) near = at - DEEP;
			continue;
		}
		// (The foot itself is gentler than the slope above it, and any slope has a steeper step here and there.)
		const ends =
			h > high[1] ||
			slope > steep[1] * 1.25 ||
			(h > high[0] && slope < steep[0] * 0.5);
		if (ends || at + DEEP > back[1]) {
			const far = ends ? at - DEEP : at;
			return far - near >= deep && height(far) > high[0] * 2
				? [near, far]
				: null;
		}
	}
	return null;
}

export function terracesOf(ground: Ground) {
	const kept = new Map<number, Terraces | null>();
	function look(slot: number): Terraces | null {
		const { wide } = TERRACED;
		const found: { from: number; rows: (readonly [number, number])[] }[] = [];
		let run: (typeof found)[number] | undefined;
		for (
			let x = slot * SLOT + SPARE;
			x <= (slot + 1) * SLOT - SPARE;
			x += EVERY
		) {
			const height = ground.profile(x);
			const row = height && suits(height);
			if (!row) run = undefined;
			else if (run) run.rows.push(row);
			else found.push((run = { from: x, rows: [row] }));
		}
		// The one with the most to see: its width by how deep it lies.
		const size = ({ rows }: (typeof found)[number]) =>
			rows.length < wide[0] / EVERY + 1
				? 0
				: rows.reduce((sum, [near, far]) => sum + far - near, 0);
		const most = found.reduce((a, b) => (size(b) > size(a) ? b : a), {
			from: 0,
			rows: [],
		});
		if ((most.rows.length - 1) * EVERY < wide[0]) return null;
		// No wider than they may be: the middle of the slope.
		const count = Math.min(most.rows.length, wide[1] / EVERY + 1);
		const first = Math.floor((most.rows.length - count) / 2);
		const from = most.from + first * EVERY;
		const to = from + (count - 1) * EVERY;
		const rows = most.rows.slice(first, first + count);
		// Farms stand off to one side, where they hide the least.
		const side = slot % 2 ? 1 : -1;
		return {
			from,
			to,
			rows: rows.map((_, i) => {
				// (Their ends are drawn smooth over a few steps.)
				const around = rows.slice(Math.max(0, i - 2), i + 3);
				const mean = (k: 0 | 1) =>
					around.reduce((sum, row) => sum + row[k], 0) / around.length;
				return [Math.max(TERRACED.back[0], mean(0)), mean(1)] as const;
			}),
			farms: (from + to) / 2 + side * ((to - from) / 2 - 24),
		};
	}
	function of(x: number) {
		const slot = Math.floor(x / SLOT);
		let own = kept.get(slot);
		if (own === undefined) {
			if (!ground.raised()) return null;
			if (kept.size > 256) kept.clear();
			own = look(slot);
			kept.set(slot, own);
		}
		return own;
	}
	return {
		of,
		/**
		 * At `back` metres from the line at x: how much of the ground is terraces, how much the fields of the valley
		 * before them, and how much the farms' yards, each 0 to 1. Null where none are near.
		 */
		at(x: number, back: number) {
			const own = of(x);
			if (!own || x < own.from - BESIDE - 20 || x > own.to + BESIDE + 20)
				return null;
			const k = Math.min(
				own.rows.length - 1,
				Math.max(0, (x - own.from) / EVERY),
			);
			const i = Math.min(own.rows.length - 2, Math.floor(k));
			const [a, b] = [own.rows[i]!, own.rows[i + 1]!];
			const near = a[0] + (b[0] - a[0]) * (k - i);
			const far = a[1] + (b[1] - a[1]) * (k - i);
			const inside = Math.min(x - own.from, own.to - x);
			return {
				steps:
					smooth(-4, 14, inside) *
					smooth(near, near + 12, back) *
					(1 - smooth(far - 14, far, back)),
				valley:
					smooth(-BESIDE - 20, -BESIDE, inside) *
					(1 - smooth(near, near + 12, back)),
				yards:
					1 -
					smooth(
						0.75,
						1.1,
						Math.hypot(
							(x - own.farms) / FARMS.wide,
							(back - FARMS.back) / FARMS.deep,
						),
					),
			};
		},
	};
}
