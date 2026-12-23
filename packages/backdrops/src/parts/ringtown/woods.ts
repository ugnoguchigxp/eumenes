/** The wood that breathes for the ring: a path of earth between trees of every kind, under broad lamps. */
import { type Side, type Tint } from "../megacity/kinds";
import { scale } from "../megacity/writer";
import {
	ceiling,
	each,
	heap,
	house,
	ivy,
	pick,
	picking,
	sides,
	sprinklers,
	tones,
	wall,
	type Builder,
} from "./frame";
import { Kind, Plant, ceilings, skylights } from "./kinds";
import { avenues, type Sort } from "./planting";

const wood: Tint = [0.4, 0.31, 0.23];
const ferns: readonly Tint[] = [
	[0.3, 0.42, 0.2],
	[0.26, 0.38, 0.22],
	[0.38, 0.44, 0.22],
];
const climbing: readonly Tint[] = [
	[0.29, 0.39, 0.2],
	[0.35, 0.42, 0.22],
	[0.25, 0.36, 0.23],
];
export const woods: Builder = (d, area, from, to) => {
	const high = ceilings.woods;
	const [mid, long] = [(from + to) / 2, to - from];
	ceiling(d, from, to, high, 15, skylights.woods, tones.day);
	sprinklers(d, area, from, to);
	for (const side of sides) {
		wall(d, area, from, to, side * 13, high, { rail: false });
		d.box(
			mid,
			side * 10.6,
			high - 0.16,
			[long, 0.14, 0.4],
			Kind.lamp,
			tones.day,
			house,
		);
		// The pipes it is watered by.
		d.box(
			mid,
			side * 7.6,
			high - 0.7,
			[long, 0.26, 0.26],
			Kind.pipe,
			tones.blue,
		);
	}
	each(area, from, to, 6, (at, i) => {
		for (const side of sides) {
			const r = picking(d, at, side, 111);
			// Broad lamps, as light as a bright sky.
			if (i % 2 === 0)
				d.box(
					at + 6,
					side * 10.6,
					high - 0.1,
					[9.4, 0.1, 3.4],
					Kind.lamp,
					scale(tones.day, 0.86),
					house,
				);
			// What climbs up the walls, higher here than there.
			const green = ivy(pick(climbing, r()));
			for (const x of [1.4, 4.4])
				heap(
					d,
					at + x + r(),
					side * (12.72 - r() * 0.12),
					-0.1,
					[2.8 + r() * 1.8, 3 + r() * r() * 10, 0.36],
					green,
					0.85 + r() * 0.3,
				);
			d.box(at, side * 12.6, 0, [0.5, high, 0.8], Kind.metal, tones.white);
			// Ferns, more of them the further from the path.
			for (let k = 0; k < 9; k++) {
				const [s, u] = [at + r() * 6, 2.7 + 9.4 * Math.sqrt(r())];
				const [wide, tall] = [0.9 + r() * 0.9, 0.45 + r() * 0.5];
				const [tint, yaw] = [pick(ferns, r()), r() * Math.PI];
				for (const turn of [0, 1.7])
					d.box(s, side * u, -0.03, [wide, tall, 0.02], Kind.plant, tint, {
						flag: Plant.fern,
						yaw: yaw + turn,
					});
			}
			if ((i + (side > 0 ? 1 : 0)) % 2 === 0) {
				// A low lantern: what it throws on the ground is the floor's own (`woodland`, ./floor-glsl.ts).
				d.glow(side, at + 0.5, at + 2.5, 0.4, 1.6, tones.warm, 0.5);
				d.box(at + 1.5, side * 2.35, 0, [0.16, 0.86, 0.16], Kind.metal, wood);
				d.box(
					at + 1.5,
					side * 2.35,
					0.62,
					[0.18, 0.12, 0.18],
					Kind.lamp,
					tones.warm,
				);
				d.box(
					at + 1.5,
					side * 2.35,
					0.84,
					[0.26, 0.05, 0.26],
					Kind.metal,
					wood,
				);
			}
			// Posts along the path, with a rope from one to the next.
			if (at + 3 > area.to - 5 || at < area.from + 5) continue;
			for (const x of [0, 3]) {
				d.round(at + x, side * 2.1, 0, [0.12, 0.62, 0.12], Kind.metal, wood);
				d.box(
					at + x + 1.5,
					side * 2.1,
					0.48,
					[3, 0.03, 0.03],
					Kind.metal,
					[0.5, 0.45, 0.36],
				);
			}
		}
	});
	// Trees of all kinds, set as if they had come up by themselves: small ones near the path, tall ones behind.
	// (No more of them than make a wood: those close by are what takes the longest to draw.)
	each(area, from, to, 12, (at) => {
		for (const side of sides as readonly Side[]) {
			const r = picking(d, at, side, 113);
			const plant = (s: number, u: number, sorts: readonly Sort[]) => {
				const sort = pick(sorts, r());
				if (s > area.from + 4 && s < area.to - 4)
					d.plant(s, side * u, -0.04, sort);
			};
			// (Those on the one side stand between those on the other, and the tall between the small.)
			const [low, tall] = side > 0 ? [0.5, 6.5] : [6.5, 0.5];
			plant(at + low + r() * 5, 4.4 + r() * 1.6, avenues.woods.low);
			plant(at + tall + r() * 5, 7.6 + r() * 3, avenues.woods.tall);
		}
	});
};
