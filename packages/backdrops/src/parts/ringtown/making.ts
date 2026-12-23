/** What keeps the ring going: the factory, the engine rooms, the farm and the water works. */
import { Sign, inks, type Side, type Tint } from "../megacity/kinds";
import { hash, scale } from "../megacity/writer";
import {
	ceiling,
	each,
	house,
	pick,
	picking,
	railing,
	sides,
	sprinklers,
	tones,
	wall,
	type Builder,
	type Draft,
} from "./frame";
import { aside } from "./falling";
import {
	FALL,
	Kind,
	LAKE,
	Plant,
	SHEER,
	SPRAY,
	VAT,
	accents,
	ceilings,
	skylights,
} from "./kinds";
import { arm, cabinet, handwheel } from "./machines";
import { CLUMP, MODELLED, crops } from "./props";

const cases: readonly Tint[] = [
	[0.36, 0.47, 0.5],
	[0.6, 0.44, 0.25],
	[0.46, 0.48, 0.46],
	[0.42, 0.5, 0.38],
	[0.52, 0.34, 0.28],
];
/** The factory: a line of work on either side, arms over it, cases in stacks, a crane overhead, and the furnace that takes back what is worn out. */
export const works: Builder = (d, area, from, to) => {
	const high = ceilings.works;
	const [mid, long] = [(from + to) / 2, to - from];
	ceiling(d, from, to, high, 15, skylights.works, tones.day);
	for (const side of sides) {
		wall(d, area, from, to, side * 13, high, { rail: false });
		railing(d, area, from, to, side * 3.6, 0, accents.works);
		// The belt, its rollers' frame and its lamp.
		d.box(mid, side * 5.6, 0.72, [long, 0.14, 1.3], Kind.metal, tones.dark);
		for (const u of [4.92, 6.28])
			d.box(mid, side * u, 0.66, [long, 0.28, 0.08], Kind.metal, tones.pale);
		d.box(
			mid,
			side * 4.86,
			0.62,
			[long, 0.05, 0.05],
			Kind.lamp,
			scale(accents.works, 0.8),
		);
		// The crane's rails, and pipes along the wall.
		d.box(mid, side * 11.6, 12.6, [long, 0.7, 0.5], Kind.metal, tones.grey);
		d.box(mid, side * 12.4, 9.4, [long, 0.7, 0.7], Kind.pipe, tones.pale);
		d.box(mid, side * 12.5, 8.5, [long, 0.4, 0.4], Kind.pipe, tones.orange);
		d.box(mid, side * 12.1, 4.9, [long, 0.18, 1.7], Kind.metal, tones.grey);
		railing(d, area, from, to, side * 11.3, 5.08);
		d.box(
			mid,
			side * 11.3,
			4.86,
			[long, 0.06, 0.07],
			Kind.lamp,
			scale(accents.works, 0.8),
		);
	}
	each(area, from, to, 4, (at, i) => {
		for (const side of sides) {
			const r = picking(d, at, side, 91);
			d.box(at + 1, side * 5.6, 0, [0.14, 0.7, 1.2], Kind.metal, tones.grey);
			// What is on the belt.
			const kind = Math.floor(i / 6) % 2;
			if (r() < 0.85) {
				const s = at + 1.2 + r() * 0.8;
				if (kind)
					d.box(
						s,
						side * 5.6,
						0.86,
						[1, 0.62, 0.8],
						Kind.crate,
						pick(cases, r()),
					);
				else
					d.prop("workpiece", s, side * 5.6, 0.86, { turn: (r() - 0.5) * 1.2 });
			}
			if (i % 2 === 0) arm(d, at + 2.6, side * 7.4, side > 0 ? 1 : -1, r());
			// A gate over the belt that looks each thing over.
			if (i % 3 === 1) d.prop("scanner", at, side * 5.6, 0);
		}
	});
	each(area, from, to, 12, (at, i) => {
		for (const side of sides) {
			const r = picking(d, at, side, 93);
			d.box(at, side * 12.6, 0, [0.7, high, 0.9], Kind.metal, tones.hull);
			const s = at + 6;
			const what = (i + (side > 0 ? 2 : 0)) % 4;
			if (what === 1) {
				// The furnace: its mouth glows.
				d.box(s, side * 11, 0, [6.4, 4.4, 3.2], Kind.metal, tones.grey);
				for (const x of [-3, -2.1, 2.1, 3])
					d.box(
						s + x,
						side * 9.34,
						0,
						[0.2, 4.4, 0.24],
						Kind.metal,
						scale(tones.grey, 1.25),
					);
				for (const h of [0.3, 3.3, 4.3])
					d.box(
						s,
						side * 9.36,
						h,
						[6.5, 0.16, 0.2],
						Kind.metal,
						scale(tones.grey, 0.7),
					);
				d.box(s, side * 9.1, 2.72, [4, 0.5, 0.7], Kind.metal, tones.hull);
				for (const x of [-2.5, 2.5])
					handwheel(d, s + x, side * 9, 1.4, 0.5, 0.5, tones.orange);
				d.box(
					s,
					side * 9.36,
					0.9,
					[3.2, 1.5, 0.1],
					Kind.lamp,
					[0.95, 0.42, 0.14],
				);
				for (let k = 0; k < 5; k++)
					d.box(
						s - 1.3 + k * 0.65,
						side * 9.28,
						0.9,
						[0.12, 1.5, 0.08],
						Kind.metal,
						tones.dark,
					);
				d.box(s, side * 9.3, 2.5, [3.8, 0.24, 0.3], Kind.metal, tones.orange);
				d.round(
					s + 1.8,
					side * 11,
					4.4,
					[1.1, high - 4.4, 1.1],
					Kind.pipe,
					tones.pale,
				);
				d.glow(side, s - 1.8, s + 1.8, 0.6, 2.6, [0.95, 0.42, 0.14], 1);
				d.vent(s + 0.5, side * 10, 4.4, 2.4);
			} else if (what === 3) {
				d.box(
					s,
					side * 12.9,
					1.2,
					[7, 2.5, 0.2],
					Kind.pane,
					scale(tones.warm, 0.7),
					{ seed: hash(at, side) % 997 },
				);
				cabinet(d, s - 2.4, side * 10.6, 1.9, 2.3, tones.hull, inks.amber);
				cabinet(d, s + 0.2, side * 10.6, 1.9, 2.3, tones.pale, tones.cool);
				d.glow(side, s - 3, s + 3, 1, 3.4, tones.warm, 0.5);
			} else {
				// Cases, two or three high.
				for (let k = 0; k < 4; k++)
					for (let h = 0; h < 1 + Math.floor(r() * 3); h++)
						d.box(
							s - 3.3 + k * 2.1,
							side * (10.6 + r() * 0.3),
							h * 1.42,
							[1.9, 1.38, 1.7],
							Kind.crate,
							pick(cases, r()),
						);
			}
			d.box(
				s,
				side * 8,
				high - 4.6,
				[3.4, 0.14, 0.5],
				Kind.lamp,
				tones.day,
				house,
			);
			for (const x of [-1.4, 1.4])
				d.box(
					s + x,
					side * 8,
					high - 4.5,
					[0.04, 4.4, 0.04],
					Kind.metal,
					tones.dark,
				);
		}
	});
	each(area, from, to, 48, (at) => {
		// The crane across it all, a case on its hook.
		const s = at + 28;
		for (const x of [-0.7, 0.7])
			d.box(s + x, 0, 13.3, [0.5, 1, 23.6], Kind.metal, [0.68, 0.5, 0.22]);
		d.box(s, 5.6, 12.9, [2.2, 0.8, 1.8], Kind.metal, tones.dark);
		d.box(s, 5.6, 8.2, [0.06, 4.8, 0.06], Kind.metal, tones.dark);
		d.box(
			s,
			5.6,
			6.8,
			[2.6, 1.42, 1.8],
			Kind.crate,
			pick(cases, picking(d, at, 95)()),
		);
		d.box(s, 0, 13.2, [0.12, 0.1, 22], Kind.lamp, accents.works);
	});
};

/** The engine rooms: reactors in rings of light, pipes as thick as a man is high, and walks to look after them. */
export const engine: Builder = (d, area, from, to) => {
	const high = ceilings.engine;
	const [mid, long] = [(from + to) / 2, to - from];
	ceiling(d, from, to, high, 16, skylights.engine, [0.95, 0.84, 0.66]);
	const pipes: readonly (readonly [number, number, number, Tint])[] = [
		[4.5, 0.2, 0.7, tones.pale],
		[5.3, 0.15, 0.5, tones.orange],
		[11.7, 3, 1.5, tones.hull],
		[11.7, 6, 1.5, tones.pale],
		[10.6, 16, 2.2, tones.orange],
		[6.4, 19.4, 1.3, tones.hull],
		[4.7, 20.3, 0.7, tones.blue],
	];
	for (const side of sides) {
		wall(d, area, from, to, side * 13, high, { tint: tones.hull, rail: false });
		for (const [u, h, thick, tint] of pipes)
			d.box(mid, side * u, h, [long, thick, thick], Kind.pipe, tint);
		railing(d, area, from, to, side * 3.6, 0, accents.engine);
		d.box(mid, side * 9.9, 8.6, [long, 0.2, 1.7], Kind.metal, tones.grey);
		railing(d, area, from, to, side * 9.05, 8.8);
		d.box(
			mid,
			side * 9.02,
			8.55,
			[long, 0.08, 0.08],
			Kind.lamp,
			accents.engine,
		);
	}
	each(area, from, to, 24, (at, i) => {
		const side: Side = i % 2 ? 1 : -1;
		const other = -side as Side;
		const s = at + 12;
		const u = side * 8.1;
		// The reactor: five rings with light between them.
		for (let k = 0; k < 5; k++) {
			const wide = 6.4 - Math.abs(k - 2) * 0.5;
			d.round(
				s,
				u,
				0.3 + k * 1.5,
				[wide, 1.15, wide],
				Kind.metal,
				k % 2 ? tones.orange : tones.pale,
			);
			if (k < 4)
				d.round(
					s,
					u,
					1.45 + k * 1.5,
					[5.7, 0.36, 5.7],
					Kind.lamp,
					[0.4, 0.64, 0.8],
				);
		}
		for (let k = 0; k < 10; k++) {
			const a = ((k + 0.5) * Math.PI) / 5;
			d.round(
				s + Math.cos(a) * 3.4,
				u + Math.sin(a) * 3.4,
				0,
				[0.2, 7.9, 0.2],
				Kind.pipe,
				tones.pale,
			);
		}
		for (const x of [-1.5, 1.5])
			d.box(s + x, side * 11.8, 5.4, [0.6, 0.6, 3], Kind.pipe, tones.orange);
		d.round(s, u, 7.8, [2.2, 11, 2.2], Kind.pipe, tones.hull);
		d.round(s, u, 7.4, [3.4, 0.5, 3.4], Kind.metal, tones.dark);
		d.glow(side, s - 3, s + 3, 1, 7, tones.cool, 0.8);
		for (const x of [-7, 7]) {
			d.round(s + x, side * 7.4, 0, [2.4, 5.4, 2.4], Kind.metal, tones.hull);
			d.round(
				s + x,
				side * 7.4,
				3.6,
				[2.5, 0.16, 2.5],
				Kind.lamp,
				scale(accents.engine, 0.8),
			);
			d.round(s + x, side * 7.4, 5.4, [0.5, 14, 0.5], Kind.pipe, tones.orange);
			d.box(
				s + x,
				side * 6.1,
				1.6,
				[1.1, 1.1, 0.2],
				Kind.sign,
				accents.engine,
				{ sign: Sign.mark },
			);
		}
		for (let k = 0; k < 6; k++)
			cabinet(
				d,
				s - 8 + k * 3.2,
				other * 7.4,
				2.7,
				2.6 + (hash(at, k) % 14) / 10,
				k % 3 ? tones.hull : tones.pale,
				k % 2 ? inks.amber : inks.teal,
			);
		d.glow(other, s - 9, s + 9, 1.2, 2.2, inks.amber, 0.45);
		// The walk across, from side to side.
		if (at + 23 < area.to - 4) {
			const x = at + 23;
			d.box(x, 0, 8.6, [1.8, 0.24, 19], Kind.metal, tones.grey);
			for (const edge of [-0.9, 0.9])
				for (const h of [9.3, 9.8])
					d.box(x + edge, 0, h, [0.06, 0.05, 18], Kind.metal, tones.pale);
			d.box(x, 0, 8.52, [0.16, 0.1, 17], Kind.lamp, accents.engine);
		}
		d.box(s, 0, 21.4, [1.2, 1.2, 27], Kind.metal, tones.grey);
		d.vent(s + 3.6, side * 6, 1, 3);
	});
};

/** What grows on the shelves: its colour, how high it stands, and what it is. */
export const planted: readonly { leaf: Tint; high: number; plant: number }[] = [
	{ leaf: [0.36, 0.47, 0.22], high: 0.36, plant: Plant.lettuce },
	{ leaf: [0.44, 0.48, 0.24], high: 0.92, plant: Plant.grain },
	{ leaf: [0.35, 0.29, 0.25], high: 0.38, plant: Plant.beet },
	{ leaf: [0.27, 0.4, 0.23], high: 1.08, plant: Plant.tomato },
	{ leaf: [0.32, 0.44, 0.25], high: 0.94, plant: Plant.bean },
];
/** The farm: shelves six high on both sides, a pale rose light under each. */
export const farm: Builder = (d, area, from, to) => {
	const high = ceilings.farm;
	const [mid, long] = [(from + to) / 2, to - from];
	const grow: Tint = [0.88, 0.7, 0.82];
	ceiling(d, from, to, high, 14, skylights.farm, tones.day);
	sprinklers(d, area, from, to);
	for (const side of sides) {
		wall(d, area, from, to, side * 12, high, { rail: false });
		d.box(mid, side * 2.5, high - 2, [long, 0.3, 0.3], Kind.pipe, tones.pale);
		d.box(mid, side * 3, high - 1.4, [long, 0.3, 0.3], Kind.pipe, tones.blue);
		// The gutter their water runs off by.
		d.box(mid, side * 2.75, 0, [long, 0.16, 0.34], Kind.metal, tones.grey);
	}
	each(area, from, to, 8, (at, i) => {
		const s = at + 4;
		for (const side of sides)
			for (const [row, u] of [3.75, 6.5, 9.25].entries()) {
				const crop = pick(
					planted,
					(hash(d.road.seed, area.from, Math.floor(i / 3), side, row) % 97) /
						97,
				);
				const r = picking(d, at, side, row);
				for (const x of [-3.5, 3.5])
					for (const off of [-0.66, 0.66])
						d.box(
							s + x,
							side * (u + off),
							0,
							[0.1, 9.2, 0.08],
							Kind.metal,
							tones.white,
						);
				for (let k = 0; k < 6; k++) {
					const y = 0.35 + k * 1.45;
					// Its trough, with a lip, and in it row behind row; between them one sees only green.
					d.box(s, side * u, y, [7, 0.1, 1.4], Kind.metal, tones.white);
					d.box(
						s,
						side * (u - 0.68),
						y - 0.03,
						[7, 0.2, 0.05],
						Kind.metal,
						tones.pale,
					);
					const model = !row && k < 3 && crops.get(crop.plant);
					// (Of the lowest shelf one sees the whole depth: it is modelled to its back.)
					if (!model || k)
						d.box(
							s,
							side * (u + (model ? 0.32 : 0.12)),
							y + 0.08,
							[6.8, crop.high * 0.5, model ? 0.66 : 1.06],
							Kind.crop,
							scale(crop.leaf, 0.7),
						);
					// (Behind two rows, and high over one's head, one sees no more of it than that.)
					for (const off of row > 1 || (row && k > 3)
						? []
						: row || k > 3
							? [-0.5]
							: [-0.56, -0.2])
						d.box(
							s,
							side * (u + off),
							y + 0.09,
							[6.8, crop.high, 0.02],
							Kind.plant,
							crop.leaf,
							{
								flag: crop.plant + (model ? MODELLED : 0),
								seed: (hash(at, side, row, k, off * 10) % 89) + 1,
							},
						);
					if (model)
						for (const off of k ? [-0.34] : [-0.34, 0.33])
							for (let n = 0; n < 7; n++) {
								const light = 0.88 + 0.24 * r();
								d.prop(model, s + (n - 3) * CLUMP, side * (u + off), y + 0.1, {
									size: [1, 0.9 + 0.16 * r(), 1],
									tint: [light * (0.97 + 0.08 * r()), light, light * 0.97],
								});
							}
					d.box(
						s,
						side * (u - 0.35),
						y + 1.37,
						[6.7, 0.05, 0.2],
						Kind.lamp,
						grow,
					);
					if (row) continue;
					// What it drinks from, and its label.
					d.box(
						s,
						side * (u - 0.6),
						y + 0.11,
						[7, 0.035, 0.035],
						Kind.metal,
						tones.dark,
					);
					if (k < 3)
						d.box(
							s - 2.9 + 0.4 * r(),
							side * (u - 0.72),
							y - 0.04,
							[0.5, 0.2, 0.03],
							Kind.sign,
							accents.farm,
							{ sign: Sign.mark },
						);
					d.glow(side, s - 3.4, s + 3.4, y + 0.7, y + 1.4, grow, 0.42);
				}
			}
		// Every third: a cart left between the shelves, or a basin where cuttings root.
		if (i % 3 === 1) {
			const side: Side = (i / 3) & 1 ? 1 : -1;
			d.prop("cart", at, side * 2.2, 0);
			d.box(
				at,
				side * 2.2,
				0.25,
				[1.26, 0.46, 0.58],
				Kind.crate,
				[0.42, 0.5, 0.38],
			);
			d.box(
				at,
				side * 2.2,
				0.71,
				[1.18, 0.22, 0.5],
				Kind.crop,
				pick(planted, (hash(at) % 97) / 97).leaf,
			);
			d.foot(at, side * 2.2, [1.5, 0.7, 0.9], tones.grey);
		}
	});
};

/** One of the lake's tanks, `u` from the middle: courses of steel on a ring of feet, its ladder in a cage, its gauge, its number, and the pipes that lead into it. */
function tankAt(d: Draft, s: number, u: number, side: Side) {
	const front = (metres: number) => u - side * (4.7 + metres);
	d.round(s, u, 0.9, [9.4, 9.7, 9.4], Kind.vessel, tones.pale);
	for (const [h, high, wide, tint] of [
		[0.3, 0.6, 10, tones.grey],
		[8.35, 0.9, 9.46, tones.blue],
		[10.6, 0.3, 9.8, tones.grey],
		[10.9, 0.5, 8.2, tones.hull],
		[11.4, 0.4, 5, tones.hull],
	] as const)
		d.round(s, u, h, [wide, high, wide], Kind.vessel, tint);
	// The ladder: two strings, its rungs, and hoops round it.
	const ladder = s - 1.3;
	for (const x of [-0.24, 0.24])
		d.box(
			ladder + x,
			front(0.2),
			0.5,
			[0.05, 11, 0.05],
			Kind.metal,
			tones.dark,
		);
	for (let h = 0.8; h < 11; h += 0.36)
		d.box(ladder, front(0.2), h, [0.48, 0.035, 0.035], Kind.metal, tones.dark);
	for (let h = 2.9; h < 11.5; h += 1.1) {
		for (const x of [-0.4, 0.4])
			d.box(
				ladder + x,
				front(0.5),
				h,
				[0.035, 0.05, 0.72],
				Kind.metal,
				tones.orange,
			);
		d.box(
			ladder,
			front(0.86),
			h,
			[0.82, 0.05, 0.035],
			Kind.metal,
			tones.orange,
		);
	}
	for (const x of [-0.4, 0, 0.4])
		d.box(
			ladder + x,
			front(0.86),
			2.9,
			[0.03, 8.3, 0.03],
			Kind.metal,
			tones.orange,
		);
	// How full it is: a glass beside it, with marks.
	const gauge = s + 1.2;
	d.box(gauge, front(0.12), 1.6, [0.5, 6.2, 0.08], Kind.metal, tones.dark);
	d.round(
		gauge,
		front(0.26),
		1.8,
		[0.16, 5.8, 0.16],
		Kind.lamp,
		scale(accents.water, 0.42),
	);
	d.round(
		gauge,
		front(0.26),
		1.8,
		[0.18, 3.1 + (hash(s) % 20) / 10, 0.18],
		Kind.lamp,
		scale(accents.water, 1.05),
	);
	for (let h = 0; h <= 10; h++)
		d.box(
			gauge + 0.2,
			front(0.18),
			1.8 + h * 0.58,
			[h % 5 ? 0.1 : 0.2, 0.03, 0.03],
			Kind.metal,
			tones.white,
		);
	d.box(s, front(0.3), 5.2, [1.5, 1.7, 0.1], Kind.sign, accents.water, {
		sign: Sign.mark,
	});
	// In at its foot by two pipes with their flanges and valves, that come up out of the lake.
	for (const [x, tint] of [
		[-3.1, tones.blue],
		[2.9, tones.orange],
	] as const) {
		const [pipe, h] = [s + x, 1.5];
		d.box(pipe, front(1), h, [0.62, 0.62, 5.4], Kind.pipe, tint);
		for (const m of [-0.9, 0.5, 1.9, 3.6])
			d.box(
				pipe,
				front(m),
				h - 0.12,
				[0.86, 0.86, 0.13],
				Kind.pipe,
				tones.hull,
			);
		handwheel(d, pipe, front(1.2), h + 1.2, 0.9, 0.7, tones.orange);
		d.round(pipe, front(3.4), 0, [0.62, h + 0.6, 0.62], Kind.pipe, tint);
	}
}

/** The water works: pipes of green water that breathe for the ring, and over the rail its lake, with tanks and falls that do not fall straight. */
export const water: Builder = (d, area, from, to) => {
	const { open } = area;
	const closed = -open as Side;
	const high = ceilings.water;
	const [mid, long] = [(from + to) / 2, to - from];
	ceiling(d, from, to, high, 23, skylights.water, tones.day, open);
	for (const u of [22, 26])
		d.box(
			mid,
			open * u,
			high - 0.12,
			[long, 0.12, 0.5],
			Kind.lamp,
			tones.day,
			house,
		);
	wall(d, area, from, to, closed * 6, high, { rail: false });
	wall(d, area, from, to, open * 27, high, { rail: false, tint: tones.white });
	// The lake behind its rim.
	d.box(mid, open * 3.6, 0, [long, 0.62, 0.5], Kind.metal, tones.pale);
	d.box(
		mid,
		open * 3.33,
		0.52,
		[long, 0.05, 0.06],
		Kind.lamp,
		scale(accents.water, 1.1),
	);
	railing(d, area, from, to, open * 3.6, 0.6);
	d.box(mid, open * 15.4, 0, [long, LAKE.up, 23.2], Kind.pond, tones.blue);
	each(area, from, to, 3, (at, i) => {
		const s = at + 1.5;
		const u = closed * 4.9;
		if (i % 8 === 7) {
			// The pump that keeps it going round, and the case with what drives it.
			d.box(s - 1, closed * 5.5, 0, [1.5, 2.3, 0.9], Kind.metal, tones.pale);
			d.box(s - 1, closed * 5, 1, [1, 0.8, 0.08], Kind.sign, accents.water, {
				sign: Sign.head,
			});
			// (Before the gate there is no room for it.)
			if (s + 2.5 > area.to) return;
			d.prop("circulator", s + 0.75, closed * 5.2, 0);
			d.foot(s + 0.75, closed * 5.2, [1.4, 0.6, 0.6], tones.grey);
			return;
		}
		// Each was sown at a time of its own: the older the greener.
		const age = (hash(i, area.from, 3) % 100) / 100;
		const tint = [
			0.4 - 0.11 * age,
			0.5 - 0.09 * age,
			0.33 + 0.02 * age,
		] as const;
		d.round(s, u, 0.7, [1.1, 6.2, 1.1], Kind.algae, tint);
		d.prop("reactor", s, u, 0);
		d.foot(s, u, [1.36, 1.36, 0.7], tones.grey);
		d.round(s, u, 7.6, [0.26, high - 7.6, 0.26], Kind.pipe, tones.pale);
		d.glow(closed, s - 0.7, s + 0.7, 0.7, 6.8, tint, 0.5);
	});
	for (const [h, tint] of [
		[8.4, tones.pale],
		[9.4, tones.orange],
		[10.3, tones.blue],
	] as const)
		d.box(mid, closed * 5.2, h, [long, 0.5, 0.5], Kind.pipe, tint);
	each(area, from, to, 24, (at, i) => {
		const tank = open * VAT.aside;
		const s = at + VAT.from;
		tankAt(d, s, tank, open);
		for (const h of [3.4, 7])
			d.round(
				s,
				tank,
				h,
				[9.55, 0.3, 9.55],
				Kind.lamp,
				scale(accents.water, 0.8),
			);
		d.round(s, tank, 11.2, [1.5, high - 11.2, 1.5], Kind.pipe, tones.orange);
		d.glow(open, s - 5, s + 5, 3, 5, accents.water, 0.35);
		if (i % 2) return;
		// It falls from the spout, ever further behind the turn.
		const { top } = FALL;
		const spout = at + FALL.from;
		// (Three sheets behind each other, whichever side one looks from.)
		for (const n of [0, 1, 2])
			for (let h = 0.4; h < top; h += 1) {
				const tall = Math.min(1, top - h);
				const how = { flag: SHEER, seed: 31 * (n + 1) };
				const [off, wide] = [n - 1, [3, 2.5, 2.8][n]!];
				d.box(
					spout + off * 0.3,
					open * FALL.aside,
					h,
					[0.02, tall, wide],
					Kind.fall,
					tones.cool,
					how,
				);
				d.box(
					spout,
					open * (FALL.aside + off * 0.8),
					h,
					[1.1, tall, 0.02],
					Kind.fall,
					tones.cool,
					how,
				);
			}
		const foot = spout - aside(top, 0.4);
		for (const [n, x] of [-0.7, 0, 0.7].entries())
			d.box(
				foot + x,
				open * 11,
				0.44,
				[0.04, 1.5 - 0.4 * Math.abs(x), 4.6],
				Kind.fall,
				tones.cool,
				{ flag: SPRAY, seed: 7 * (n + 1) },
			);
		d.box(spout, open * 11, top, [1.7, 0.9, 3.5], Kind.metal, tones.white);
		d.box(spout, open * 19, top + 0.1, [0.8, 0.8, 16], Kind.pipe, tones.pale);
		d.vent(spout - aside(top, 0), open * 11, 0.5, 2.2);
		d.glow(open, spout - 2, spout + 2, 1, 12, tones.cool, 0.25);
	});
};
