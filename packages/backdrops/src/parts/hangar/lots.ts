/** What lies along one side of a block of the scrapyard is a lot (./scrap.ts, ./smelter.ts); here is what several of them have. */
import type { Side } from "../megacity/kinds";
import { Kind, SCRAP, inks, type Hangar } from "./kinds";

const WIDE = SCRAP.half;
/** A bale: how long, wide and high; as many stand on one another at the wall. */
export const BALE = { long: 1.62, wide: 1.2, high: 1.08, most: 4 } as const;
/** Colours that drums and cases once had. */
const faded = [inks.ochre, inks.green, inks.blue, inks.rust, inks.pale];

/**
 * What may lie along one side of a block. `at`: from metres along the block. It answers where by the way it leaves
 * room for litter: how far along, and how large.
 */
export type Lot = (lot: {
	d: Hangar;
	at: (along: number) => number;
	side: Side;
	random: () => number;
}) => readonly (readonly [along: number, size: number])[];

export const heap = (
	{ d, at, side, random }: Parameters<Lot>[0],
	name: "heapa" | "heapb",
	along: number,
	off: number,
	size = 1,
) => {
	const by = size * (0.92 + random() * 0.16);
	d.prop(name, at(along), side * off, 0, {
		turn: random() < 0.5 ? Math.PI : 0,
		size: [by, by * (0.9 + random() * 0.25), by],
		tint: inks.own,
	});
};
export const lying = (
	{ d, at, side, random }: Parameters<Lot>[0],
	name: "wrecktorso" | "wreckhead" | "wreckarm" | "wreckleg",
	along: number,
	off: number,
	turn = 0,
	more = 0.5,
) =>
	d.prop(name, at(along), side * off, 0, {
		turn: turn + (random() - 0.5) * more,
		tint: inks.own,
	});
/** Oil drums that nobody has fetched, side by side. */
export function drums(
	{ d, at, side, random }: Parameters<Lot>[0],
	along: number,
	off: number,
	count: number,
) {
	for (let i = 0; i < count; i++) {
		const tint = faded[Math.floor(random() * faded.length)]!;
		const s = at(along + (i % 3) * 0.64 + (i > 2 ? 0.32 : 0));
		const u = side * (off + (i > 2 ? 0.56 : 0));
		d.round(s, u, 0, [0.58, 0.88, 0.58], Kind.pipe, tint);
		for (const h of [0.28, 0.58])
			d.round(s, u, h, [0.61, 0.03, 0.61], Kind.pipe, tint);
	}
}
/** Bales upon bales, fewer the nearer to the way: each stands on another one or on the floor. */
export function bales(
	{ d, at, side, random }: Parameters<Lot>[0],
	along: number,
	columns: number,
) {
	for (let row = 0; row < 3; row++)
		for (let i = 0; i < columns; i++) {
			const most = BALE.most - row - (i === 0 || i === columns - 1 ? 1 : 0);
			const high = Math.max(row ? 0 : 1, most - (random() < 0.4 ? 1 : 0));
			for (let k = 0; k < high; k++)
				d.prop(
					"bale",
					at(along + i * BALE.long),
					side * (WIDE - 1.1 - row * BALE.wide),
					k * BALE.high,
					{
						turn: (random() < 0.5 ? Math.PI : 0) + (random() - 0.5) * 0.08,
						tint: inks.own,
					},
				);
		}
}
