/** The walk before the stars. One side is glass from the floor up, and glass is let into the floor: they go by below. */
import { Shop, Sign, inks, type Side, type Tint } from "../megacity/kinds";
import { hash, scale } from "../megacity/writer";
import {
	bare,
	bed,
	bench,
	ceiling,
	each,
	flowers,
	heap,
	ivy,
	pick,
	picking,
	railing,
	sides,
	tones,
	type Builder,
	type Draft,
} from "./frame";
import {
	Kind,
	Plant,
	Shows,
	Tube,
	accents,
	ceilings,
	skylights,
	viewsBefore,
} from "./kinds";
import { shopFront } from "./living";
import { ringed } from "./machines";

const wood: Tint = [0.4, 0.345, 0.29];
/** What there is across from the windows. */
export const across = ["shops", "rest", "glasshouse", "exhibits"] as const;
export type Across = (typeof across)[number];
/** Which of them a view has that begins at `s`: each as often as the others, and one comes on another before the same again. */
export function acrossOf(s: number): Across {
	return across[viewsBefore(s) % across.length]!;
}

/** Six metres of it from `at` on; `side`: where it stands. */
type Bay = {
	d: Draft;
	at: number;
	i: number;
	side: Side;
	r: () => number;
};
/** The storey over it: lit rooms behind a gallery. */
function upstairs({ d, at, side, r }: Bay, lamp: Tint = tones.warm) {
	d.box(
		at + 3,
		side * 6.45,
		5,
		[5.1, 2.9, 0.16],
		Kind.pane,
		scale(lamp, 0.45 + 0.3 * r()),
		{ seed: hash(at, 3) % 997 },
	);
}
const bays: Record<Across, (bay: Bay) => void> = {
	shops(bay) {
		const { d, at, i, side, r } = bay;
		const kind =
			i % 4 === 3
				? undefined
				: ([Shop.cafe, Shop.eatery, Shop.boutique] as const)[
						hash(d.road.seed, at, 5) % 3
					]!;
		if (kind !== undefined)
			shopFront(d, at + 3, side * 6.4, 5.2, 3.1, kind, r());
		else {
			d.box(
				at + 3,
				side * 6.42,
				0.9,
				[4.6, 2.3, 0.2],
				Kind.sign,
				accents.view,
				{ sign: Sign.wide },
			);
			d.glow(side, at + 0.7, at + 5.3, 0.9, 3.2, accents.view, 0.4);
			bench(d, at + 3, side * 5.6, 2.4);
		}
		upstairs(bay);
		if (i % 2) bed(d, at + 3, side * 4.4, 2.6, 0.8, 0.42, pick(flowers, r()));
		else if (kind === Shop.cafe || kind === Shop.eatery)
			for (const x of [1.4, 4.4]) {
				d.prop("table", at + x, side * 4.4, 0);
				for (const y of [-0.62, 0.62])
					d.prop("stool", at + x + y, side * 4.4, 0, { loose: true });
			}
	},
	/** Seats in niches of wood under a low lamp, to sit across from the stars. */
	rest(bay) {
		const { d, at, i, side, r } = bay;
		const s = at + 3;
		d.box(s, side * 6.44, 0, [5.5, 3.9, 0.14], Kind.metal, wood);
		for (let x = -2.6; x <= 2.7; x += 0.4)
			d.box(
				s + x,
				side * 6.34,
				0.9,
				[0.1, 3, 0.1],
				Kind.metal,
				scale(wood, 1.18),
			);
		d.box(s, side * 5.9, 3.9, [5.5, 0.16, 1.3], Kind.metal, scale(wood, 0.8));
		d.box(s, side * 5.7, 3.84, [4.6, 0.06, 0.12], Kind.lamp, tones.warm);
		d.glow(side, at + 0.6, at + 5.4, 0.6, 3.8, tones.warm, 0.3);
		// The seat, its cushions, a low table.
		d.box(s, side * 5.95, 0, [5.2, 0.4, 0.9], Kind.metal, scale(wood, 0.9));
		const cushion: Tint = r() < 0.5 ? [0.4, 0.45, 0.5] : [0.5, 0.45, 0.4];
		for (let k = 0; k < 4; k++) {
			const x = s - 1.92 + k * 1.28;
			d.box(x, side * 5.9, 0.4, [1.2, 0.14, 0.8], Kind.metal, cushion);
			d.box(
				x,
				side * 6.22,
				0.5,
				[1.16, 0.46, 0.16],
				Kind.metal,
				scale(cushion, 0.9 + 0.3 * r()),
			);
		}
		for (const x of [-1.3, 1.3]) {
			d.round(s + x, side * 4.7, 0, [0.5, 0.04, 0.5], Kind.metal, tones.dark);
			d.round(s + x, side * 4.7, 0, [0.09, 0.4, 0.09], Kind.metal, tones.dark);
			d.round(s + x, side * 4.7, 0.4, [0.8, 0.05, 0.8], Kind.metal, wood);
		}
		if (i % 2) bed(d, at + 0.2, side * 4.5, 1.6, 0.8, 0.5, pick(flowers, r()));
		heap(d, s, side * 6.4, 4.06, [5, 0.5, 0.5], flowers[0]!);
		heap(d, s + r() - 0.5, side * 5.3, 3.1, [2.6, 1.1, 0.2], ivy(inks.leaf));
		upstairs(bay);
	},
	/** Green behind panes: what is grown there one may look at from close by. */
	glasshouse({ d, at, i, side, r }) {
		const s = at + 3;
		d.box(s, side * 6.05, 0, [5.5, 0.5, 1], Kind.metal, tones.white);
		for (const [h, tall] of [
			[0.5, 1.5],
			[2.5, 1.2],
		] as const) {
			if (h > 1)
				d.box(s, side * 6.2, h - 0.1, [5.5, 0.1, 0.7], Kind.metal, tones.white);
			const [flag, leaf] = pick<readonly [number, Tint]>(
				[
					[Plant.fern, [0.26, 0.34, 0.22]],
					[Plant.tomato, [0.24, 0.33, 0.21]],
					[Plant.bean, [0.28, 0.36, 0.23]],
				],
				r(),
			);
			heap(d, s, side * 6.3, h, [5.4, tall * 0.6, 0.4], ivy(leaf), 0.8);
			for (const off of [5.75, 6.1])
				d.box(s, side * off, h, [5.4, tall, 0.02], Kind.plant, leaf, {
					flag,
					seed: (hash(at, h * 10, off * 100) % 89) + 1,
				});
		}
		d.box(s, side * 5.9, 3.86, [5.5, 0.14, 1.2], Kind.metal, tones.white);
		d.box(s, side * 5.8, 3.8, [5, 0.06, 0.14], Kind.lamp, [0.88, 0.76, 0.82]);
		for (let k = 0; k < 4; k++)
			d.box(
				at + 0.3 + (k + 0.5) * 1.35,
				side * 5.5,
				0.5,
				[1.35, 3.3, 0.05],
				Kind.glass,
				tones.dark,
				{ flag: 1 },
			);
		d.glow(side, at + 0.6, at + 5.4, 0.8, 3.6, [0.84, 0.84, 0.76], 0.25);
		heap(d, s, side * 5.85, 4, [5.4, 0.45 + 0.3 * r(), 1], flowers[i % 2]!);
		for (const x of [-1.8, 0.2, 1.9])
			heap(
				d,
				s + x + 0.5 * r(),
				side * 5.28,
				3.95 - 1.1 * r(),
				[1.1, 1.2, 0.18],
				ivy(inks.leaf),
			);
		d.box(s, side * 6.45, 5, [5.1, 2.9, 0.16], Kind.pane, [0.52, 0.56, 0.47], {
			seed: hash(at, 3) % 997,
		});
		if (i % 3 === 1) bench(d, s, side * 4.8, 2.4);
	},
	/** How the ring was built, in models on their stands before dark boards. */
	exhibits(bay) {
		const { d, at, i, side, r } = bay;
		const [s, u] = [at + 3, side * 5.2];
		d.box(s, side * 6.44, 0, [5.5, 4.2, 0.14], Kind.metal, [0.17, 0.18, 0.21]);
		d.box(
			s,
			side * 6.34,
			1.1,
			[4.8, 2.4, 0.1],
			i % 3 === 1 ? Kind.screen : Kind.sign,
			i % 3 === 1 ? tones.dark : accents.view,
			// (The buoy's own picture is only taken while a lift's hall is near: ./three.ts.)
			i % 3 === 1 ? { flag: Shows.shaft } : { sign: Sign.wide },
		);
		d.glow(side, at + 0.6, at + 5.4, 1, 3.6, accents.view, 0.4);
		d.box(s, side * 5.6, 4.3, [5.5, 0.14, 0.2], Kind.metal, tones.dark);
		for (const x of [-1.6, 0, 1.6])
			d.round(s + x, side * 5.6, 4.1, [0.18, 0.2, 0.18], Kind.lamp, tones.warm);
		d.round(s, u, 0, [1.9, 0.8, 1.9], Kind.metal, tones.white);
		d.round(s, u, 0.8, [1.96, 0.05, 1.96], Kind.lamp, scale(tones.cool, 0.7));
		models[i % models.length]!(d, s, u);
		d.round(s, u, 0.85, [0.07, 0.5, 0.07], Kind.metal, tones.dark);
		for (const x of [-1.25, 1.25])
			d.round(
				s + x,
				u - side * 1.2,
				0,
				[0.07, 0.95, 0.07],
				Kind.metal,
				[0.6, 0.55, 0.42],
			);
		d.box(
			s,
			u - side * 1.2,
			0.9,
			[2.5, 0.05, 0.05],
			Kind.metal,
			[0.6, 0.55, 0.42],
		);
		if (r() < 0.6) upstairs(bay, tones.cool);
	},
};
/** What stands on the exhibits' stands, over 1.3 m. */
const models: readonly ((d: Draft, s: number, u: number) => void)[] = [
	/** The ring itself, with its spokes, its axis and its port. */
	(d, s, u) => {
		ringed(d, [s, u, 1.5], 0.78, 20, [0.13, 0.2], Kind.metal, tones.pale);
		ringed(d, [s, u, 1.54], 0.7, 20, [0.05, 0.05], Kind.lamp, tones.warm);
		d.box(s, u, 1.53, [1.5, 0.05, 0.06], Kind.metal, tones.grey);
		d.box(s, u, 1.53, [0.06, 0.05, 1.5], Kind.metal, tones.grey);
		d.round(s, u, 1.3, [0.2, 0.62, 0.2], Kind.metal, tones.pale);
		for (const h of [1.3, 1.86])
			d.round(s, u, h, [0.3, 0.07, 0.3], Kind.metal, tones.orange);
	},
	/** A ship that brought its parts. */
	(d, s, u) => {
		for (const [h, wide, high, tint] of [
			[1.3, 0.4, 0.16, tones.dark],
			[1.46, 0.5, 0.7, tones.white],
			[2.16, 0.5, 0.1, tones.orange],
			[2.26, 0.42, 0.34, tones.white],
			[2.6, 0.3, 0.16, tones.pale],
			[2.76, 0.16, 0.12, tones.grey],
		] as const)
			d.round(s, u, h, [wide, high, wide], Kind.metal, tint);
		for (const x of sides) {
			d.round(s + x * 0.36, u, 1.36, [0.2, 0.86, 0.2], Kind.metal, tones.pale);
			d.round(s + x * 0.36, u, 2.22, [0.12, 0.1, 0.12], Kind.metal, tones.dark);
		}
	},
	/** The buoy off the port that takes the screens' picture. */
	(d, s, u) => {
		d.box(s, u, 1.45, [0.5, 0.5, 0.5], Kind.metal, [0.62, 0.52, 0.34]);
		d.box(s, u, 1.42, [0.56, 0.05, 0.56], Kind.metal, tones.dark);
		for (const x of sides) {
			d.box(s + x * 0.4, u, 1.68, [0.3, 0.04, 0.04], Kind.metal, tones.grey);
			d.box(
				s + x * 0.86,
				u,
				1.46,
				[0.66, 0.48, 0.03],
				Kind.metal,
				[0.16, 0.2, 0.32],
			);
		}
		d.box(
			s,
			u - Math.sign(u) * 0.3,
			1.54,
			[0.32, 0.32, 0.14],
			Kind.pipe,
			tones.dark,
			{ flag: Tube.plain },
		);
		d.round(s, u, 1.95, [0.05, 0.4, 0.05], Kind.metal, tones.pale);
		d.round(s, u, 2.35, [0.4, 0.04, 0.4], Kind.metal, tones.white);
	},
];

/** The windows' frame at `at`: one stout rib with a brace, or two slim ones with a bar between. */
function rib(d: Draft, at: number, open: Side, high: number, slim: boolean) {
	const metal = (
		x: number,
		u: number,
		h: number,
		size: readonly [number, number, number],
		shear?: number,
	) =>
		d.box(
			at + x,
			open * u,
			h,
			size,
			Kind.metal,
			tones.grey,
			shear === undefined ? {} : { yaw: Math.PI / 2, shear },
		);
	if (!slim) {
		metal(0, 6.35, 0, [0.34, high, 0.7]);
		metal(0, 5.96, high - 1.5, [1.7, 0.32, 0.26], open * 0.75);
		return;
	}
	for (const x of [-0.42, 0.42]) {
		metal(x, 6.36, 0, [0.13, high, 0.5]);
		metal(x, 5.4, high - 0.36, [0.13, 0.36, 2.2]);
	}
	for (let h = 1.4; h < high - 1; h += 1.7) metal(0, 6.36, h, [0.84, 0.1, 0.3]);
	d.box(at, open * 6.16, 0.5, [0.05, high - 1.2, 0.05], Kind.lamp, tones.cool);
}
/** The windows in the floor over six metres: one broad one, or small ones by turns in two rows. */
function below(d: Draft, at: number, open: Side, small: boolean) {
	const pane = (s: number, u: number, long: number, deep: number) => {
		d.box(s, open * u, 0, [long, 0.03, deep], Kind.glass, tones.dark);
		for (const x of sides) {
			const edge = open * (u + x * (deep / 2 + 0.07));
			d.box(s, edge, 0, [long + 0.3, 0.06, 0.16], Kind.metal, tones.pale);
			d.box(s, edge, 0.05, [long, 0.03, 0.05], Kind.lamp, tones.cool);
			d.box(
				s + x * (long / 2 + 0.08),
				open * u,
				0,
				[0.16, 0.06, deep + 0.3],
				Kind.metal,
				tones.pale,
			);
		}
	};
	if (!small) return pane(at + 3, 3, 5, 2.5);
	for (const x of [1.5, 4.5]) pane(at + x, x < 3 ? 2.4 : 4.2, 2.3, 1.5);
}

export const view: Builder = (d, area, from, to) => {
	const { open } = area;
	const closed = -open as Side;
	const high = ceilings.view;
	const [mid, long] = [(from + to) / 2, to - from];
	const what = acrossOf(area.from);
	const own = viewsBefore(area.from);
	const [slim, small] = [own % 3 === 1, Math.floor(own / 2) % 2 === 1];
	ceiling(d, from, to, high, 8, skylights.view, tones.cool);
	d.box(
		mid,
		closed * 7.6,
		0,
		[long, high + 0.2, 2.2],
		Kind.wall,
		tones.pale,
		bare,
	);
	// The sill, wide enough to sit on, and the ribs between the panes.
	d.box(mid, open * 6.15, 0, [long, 0.46, 0.9], Kind.metal, tones.pale);
	d.box(mid, open * 5.72, 0.36, [long, 0.05, 0.06], Kind.lamp, tones.cool);
	d.box(mid, open * 6.5, high - 0.5, [long, 0.7, 0.6], Kind.metal, tones.grey);
	each(area, from, to, 6, (at, i) => {
		d.box(
			at + 3,
			open * 6.5,
			0.46,
			[6, high - 0.9, 0.08],
			Kind.glass,
			tones.dark,
		);
		rib(d, at, open, high, slim);
		// (None in the floor where the gates stand.)
		if (i > 0 && i < 15) below(d, at, open, small);
		bays[what]({ d, at, i, side: closed, r: picking(d, at, 61) });
		d.box(
			at,
			closed * 6.2,
			0,
			[0.44, high - 0.4, 0.6],
			Kind.metal,
			tones.white,
		);
		d.box(at + 3, closed * 5.95, 4.5, [6, 0.24, 1.2], Kind.metal, tones.pale);
	});
	d.box(mid, closed * 5.32, 4.58, [long, 0.08, 0.07], Kind.lamp, tones.warm);
	railing(d, area, from, to, closed * 5.4, 4.74);
};
