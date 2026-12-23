/**
 * One house: its body, then its front cut into cells of about 1.6 by 1.7 m and filled from the
 * largest things down, each taking what is left. It depends on its place alone, so it is the same
 * house whenever it is made, near by or from afar.
 */
import {
	Kind,
	Sign,
	inks,
	sections,
	type ShopKind,
	type Side,
	type Stretch,
	type Tint,
} from "./kinds";
import { body, groundFloor, type Front } from "./ground";
import { frame, services } from "./dressing";
import { pipes, type Grid } from "./pipes";
import { groundOf, type Lot } from "./shops";
import { randomOf, scale, toneOf, type Draft } from "./writer";

const ROWS = 14;

export function house(
	draft: Draft,
	seg: Stretch,
	side: Side,
	lot: Lot,
	/** The last two shops along this side. */
	seen: ShopKind[],
) {
	const { road, coarse } = draft;
	// Across a wide road or water, a house shows no small things.
	const near = !(sections[seg.district].far && side === seg.open);
	const market = seg.district === "market";
	const random = randomOf(road.seed, Math.round(lot.from * 16), side, 6);
	const ground = groundOf(road, seg, side, lot);
	const { cols, wide, cell } = ground;
	const s = (lot.from + lot.to) / 2;
	const bend = seg.bend;
	const height = 26 + random() * random() * 46;
	let deep = 9 + random() * 6;
	// On the inside of a bend the house narrows towards the back.
	if (bend * side > 0)
		deep = Math.min(deep, 1 / Math.abs(bend) - Math.abs(lot.u) - 1);
	const back = near && !bend ? random() * 0.7 : 0;
	const u = lot.u + side * back;
	const tone = 0.82 + random() * 0.36;
	const wall = scale(random() < 0.6 ? inks.concrete : inks.dark, tone);
	/** A bent box's width is measured along its own middle line. */
	const across = (width: number, at: number) =>
		(width * (1 - bend * at)) / (1 - bend * u);
	draft.block.fronts.push({
		side,
		from: lot.from,
		to: lot.to,
		u,
		bend,
		width: wide,
	});
	if (random() < 0.6) {
		const at = u + side * (deep / 2 + 1.5);
		draft.box(
			s,
			at,
			height,
			[across(wide * 0.72, at), 8 + random() * 18, deep * 0.7],
			Kind.wall,
			scale(wall, 0.9),
			{ bend },
		);
	}
	for (let i = 0; i < 3; i++)
		if (random() < 0.5)
			draft.box(
				s + (random() - 0.5) * (lot.to - lot.from) * 0.8,
				u + side * 1.5,
				height,
				[0.14, 3 + random() * 5, 0.14],
				Kind.metal,
				inks.dark,
			);

	const used = new Uint8Array(cols * ROWS);
	const free = (col: number, row: number, across: number, up: number) => {
		if (col < 0 || row < 0 || col + across > cols || row + up > ROWS)
			return false;
		for (let i = col; i < col + across; i++)
			for (let j = row; j < row + up; j++) if (used[j * cols + i]) return false;
		return true;
	};
	const take = (col: number, row: number, across: number, up: number) => {
		for (let i = col; i < col + across; i++)
			for (let j = row; j < row + up; j++) used[j * cols + i] = 1;
	};
	const sAt = (col: number, across: number, off = 0) =>
		s + ((col + across / 2) * cell - wide / 2 + off) / lot.stretch;
	/** The ground floor is as high as this house has it. */
	const floor = 2.6 + random() * 1.5;
	const hAt = (row: number) => floor + 2.1 + (row - 3) * 1.7;
	const out = (from: number) => u - side * from;
	const half = (across: number) => (across * cell) / 2 / lot.stretch;
	/** What the market adds is drawn apart, so as not to move anything else. */
	const extra = randomOf(road.seed, Math.round(lot.from * 16), side, 9);
	const front: Front = {
		draft,
		side,
		lot,
		bend,
		u,
		floor,
		near,
		market,
		sAt,
		out,
		half,
		random,
	};
	if (market && near) services(front, ground, take, extra);

	body(front, ground, deep, height, wall);
	groundFloor(front, ground, wall, seen);
	// Large advertisements.
	for (let n = 0; n < 2; n++) {
		const across = Math.min(cols - 1, 4 + Math.floor(random() * 3));
		const up = Math.max(2, Math.round((across * cell) / 2 / 1.7));
		const col = Math.floor(random() * (cols - across));
		const row = 3 + Math.floor(random() * 6);
		const share = seg.district === "backstreet" ? 0.35 : 0.6;
		if (across >= 3 && random() < share && free(col, row, across, up)) {
			const at = sAt(col, across);
			const board = toneOf(random(), random());
			take(col, row, across, up);
			draft.box(
				at,
				out(0.45),
				hAt(row) + 0.1,
				[across * cell - 0.2, up * 1.7 - 0.2, 0.35],
				Kind.sign,
				board.colour,
				{ sign: Sign.wide, flag: board.flag, bend },
			);
			const reach = half(across);
			draft.glow(
				side,
				at - reach,
				at + reach,
				hAt(row),
				hAt(row + up),
				board.mean,
				0.8,
			);
			if (market && near)
				frame(front, at, across * cell, hAt(row), hAt(row + up), extra);
		}
	}
	// Upright signs, standing out from the wall.
	for (let n = 0; n < 2; n++) {
		const col = Math.floor(random() * cols);
		const row = 3 + Math.floor(random() * 3);
		if (random() < 0.62 && free(col, row, 1, 3)) {
			const at = sAt(col, 1);
			const board = toneOf(random(), random());
			take(col, row, 1, 3);
			draft.box(
				at,
				out(0.95),
				hAt(row),
				[0.28, 4.8, 1.25],
				Kind.sign,
				board.colour,
				{ sign: Sign.tall, flag: board.flag },
			);
			draft.glow(
				side,
				at - 0.8,
				at + 0.8,
				hAt(row),
				hAt(row) + 4.8,
				board.mean,
				1,
			);
			if (market && near)
				for (const h of [0.5, 4.2])
					draft.box(
						at,
						out(0.18),
						hAt(row) + h,
						[0.08, 0.08, 0.4],
						Kind.metal,
						inks.dark,
					);
		}
	}
	// A painted number.
	if (random() < 0.45 && cols > 3) {
		const col = Math.floor(random() * (cols - 2));
		const row = 4 + Math.floor(random() * 5);
		if (free(col, row, 2, 2)) {
			take(col, row, 2, 2);
			draft.box(
				sAt(col, 2),
				out(0.12),
				hAt(row),
				[3, 3.2, 0.24],
				Kind.sign,
				wall,
				{ sign: Sign.mark },
			);
		}
	}
	rooms();
	if (!near || coarse) return;
	// Air conditioners on the empty cells.
	for (let n = 0; n < cols; n++) {
		const col = Math.floor(random() * cols);
		const row = 3 + Math.floor(random() * 7);
		if (random() < 0.6 && free(col, row, 1, 1)) {
			take(col, row, 1, 1);
			const at = sAt(col, 1);
			const h = hAt(row) + 0.2;
			const tint = scale(inks.cream, 0.85);
			draft.prop("cooler", at, out(0.08), h, {
				loose: true,
				size: [1.14, 1.1, 1.15],
				tint,
				spare: () =>
					draft.box(at, out(0.4), h, [1.25, 1.05, 0.65], Kind.metal, tint),
			});
		}
	}
	const grid: Grid = { cols, rows: ROWS, cell, free, sAt, hAt, out };
	// A market has its stacks of pipes besides these.
	pipes(draft, grid, random, market ? 1 : 1.3);
	// A ledge over the shops, and a bundle of pipes along it.
	const brow = market ? 0.07 : 0.14;
	draft.box(
		s,
		out(0.42),
		hAt(3) - 0.2 - brow,
		[wide, brow, 0.5],
		Kind.metal,
		inks.dark,
		{ bend },
	);
	if (market && extra() < 0.45)
		draft.box(
			s + ((extra() - 0.5) * wide * 0.5) / lot.stretch,
			out(0.6),
			hAt(3) - 0.33,
			[wide * 0.3, 0.04, 0.07],
			Kind.lamp,
			extra() < 0.6 ? inks.warm : inks.cold,
			{ bend },
		);
	for (let i = 0; i < 3; i++)
		draft.box(
			s,
			out(0.34 + i * 0.16),
			hAt(3) - 0.16,
			[wide, 0.1 + 0.05 * (i % 2), 0.11],
			Kind.pipe,
			i === 1 ? inks.dark : inks.rust,
			{ bend },
		);

	/** Rooms built out from the wall, in clusters, with rails and lamps near by. */
	function rooms() {
		const dense = seg.district === "backstreet" ? 0.62 : 0.42;
		for (let row = 3; row < ROWS - 1; row += 2)
			for (let col = 0; col < cols - 1; col += 2) {
				const cluster = randomOf(
					road.seed,
					Math.round(lot.from * 4) + (col >> 1),
					row >> 2,
					side,
				)();
				const go = random();
				const deep = Math.max(0.78, Math.min(1.82, 0.7 + random() * 1.3));
				const shade = 0.72 + random() * 0.4;
				const roll = random();
				const on = random();
				if (!(cluster < dense && go < 0.8 && free(col, row, 2, 2))) continue;
				take(col, row, 2, 2);
				const at = sAt(col, 2);
				const h = hAt(row);
				const paint: Tint =
					roll < 0.6
						? inks.cream
						: roll < 0.75
							? [0.4, 0.3, 0.28]
							: roll < 0.9
								? [0.32, 0.38, 0.36]
								: [0.38, 0.33, 0.42];
				const tint = scale(paint, shade);
				const width = 2.3 + roll * 0.6;
				const box = () =>
					draft.box(at, out(deep / 2), h, [width, 2.5, deep], Kind.pod, tint);
				if (near && !coarse)
					draft.prop("pod", at, out(0), h, {
						size: [width / 2.6, 1, deep / 1.3],
						tint,
						spare: box,
					});
				else box();
				if (near) {
					if (on < 0.5)
						draft.box(
							at,
							out(deep * 0.6),
							h - 0.12,
							[1.1, 0.08, 0.14],
							Kind.lamp,
							inks.amber,
						);
					if (go < 0.4) {
						for (const rail of [0.45, 0.85])
							draft.box(
								at,
								out(deep + 0.35),
								h + rail - 0.4,
								[2.4, 0.05, 0.05],
								Kind.metal,
								inks.rail,
							);
						draft.box(
							at,
							out(deep + 0.18),
							h - 0.05,
							[2.4, 0.08, 0.4],
							Kind.metal,
							inks.dark,
						);
					}
				}
				if (on < 0.6)
					draft.glow(
						side,
						at - 0.8,
						at + 0.8,
						h + 0.7,
						h + 1.9,
						inks.warm,
						0.5,
					);
			}
	}
}
