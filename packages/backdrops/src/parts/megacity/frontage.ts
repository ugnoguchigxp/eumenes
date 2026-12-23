/**
 * One house: its body, then its front cut into cells of about 1.6 by 1.7 m and filled from the
 * largest things down, each taking what is left. It depends on its place alone, so it is the same
 * house whenever it is made, near by or from afar.
 */
import {
	Kind,
	inks,
	liesOpen,
	sections,
	type ShopKind,
	type Side,
	type Stretch,
} from "./kinds";
import { overWater } from "./across";
import { body, groundFloor, type Front } from "./ground";
import { advertisements, numeral, uprights } from "./boards";
import { services } from "./dressing";
import { facingBoard } from "./landmark";
import { pipes, type Grid } from "./pipes";
import { between, facades, lightBoxes, neonTone, upstairs } from "./neon";
import { pods } from "./pods";
import { groundOf, type Lot } from "./shops";
import { randomOf, scale, toneOf, type Draft } from "./writer";

const ROWS = 14;

/** On a house across a wide road or water: air conditioners and pipes, as plain as they look from here. */
function overThere(front: Front, grid: Grid, random: () => number) {
	const { draft, bend, out } = front;
	const { cols, rows, free, take, sAt, hAt } = grid;
	for (let col = 0; col < cols; col++) {
		if (random() < 0.3 && free(col, 3, 1, 1)) {
			const up = 3 + Math.floor(random() * 7);
			let high = 1;
			while (high < up && free(col, 3 + high, 1, 1)) high++;
			for (const off of [-0.3, 0, 0.26])
				draft.box(
					sAt(col, 1, off),
					out(0.16),
					hAt(3),
					[0.13, high * 1.7, 0.16],
					Kind.pipe,
					off ? inks.rust : inks.concrete,
				);
			take(col, 3, 1, high);
			continue;
		}
		for (let row = 3; row < rows; row += 2) {
			if (random() < 0.55 || !free(col, row, 1, 1)) continue;
			take(col, row, 1, 1);
			draft.box(
				sAt(col, 1),
				out(0.3),
				hAt(row) + 0.3,
				[1.05, 0.85, 0.55],
				Kind.metal,
				scale(inks.cream, 0.7 + random() * 0.4),
				{ bend },
			);
		}
	}
}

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
	const near = !liesOpen(sections[seg.district], seg.open, side);
	const market = seg.district === "market";
	const neon = seg.district === "neon";
	const water = overWater(seg, side);
	const random = randomOf(road.seed, Math.round(lot.from * 16), side, 6);
	const ground = groundOf(road, seg, side, lot);
	const { cols, wide, cell, bays } = ground;
	const lane = bays.find((bay) => bay.as === "lane");
	/** Whether a place `at` metres along the wall from its middle is off the lane. */
	const walled = (at: number, by = 0) =>
		!lane ||
		at + by < lane.col * cell - wide / 2 ||
		at - by > (lane.col + lane.cols) * cell - wide / 2;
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
	const roll = random();
	const wall = scale(
		neon
			? facades[Math.floor(roll * facades.length)]!
			: roll < 0.6
				? inks.concrete
				: inks.dark,
		tone,
	);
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
	if (random() < 0.6 && !lane) {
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
	for (let i = 0; i < 3; i++) {
		const off = (random() - 0.5) * wide * 0.8;
		if (random() < 0.5 && walled(off, 0.1))
			draft.box(
				s + off / lot.stretch,
				u + side * 1.5,
				height,
				[0.14, 3 + random() * 5, 0.14],
				Kind.metal,
				inks.dark,
			);
	}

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
	const extra = randomOf(road.seed, Math.round(lot.from * 16), side, 9);
	const front: Front = {
		draft,
		side,
		lot,
		bend,
		u,
		floor,
		deep,
		near,
		market,
		neon,
		tone: neon ? neonTone : toneOf,
		sAt,
		out,
		half,
		random,
	};
	if (lane) take(lane.col, 0, lane.cols, ROWS);
	if (near && !neon) services(front, ground, take, extra);

	body(front, ground, height, wall);
	groundFloor(front, ground, wall, seen);
	if (neon) between(front, ground);
	const grid: Grid = { cols, rows: ROWS, cell, free, take, sAt, hAt, out };
	const narrow = seg.district === "backstreet";
	facingBoard(front, grid, extra);
	advertisements(
		front,
		grid,
		narrow || neon ? 0.35 : near || water ? 0.6 : 0.8,
		extra,
	);
	if (neon) {
		lightBoxes(front, grid);
		upstairs(front, grid);
	} else {
		// (Those are for people who pass below.)
		if (!water) uprights(front, grid);
		numeral(front, grid, wall);
	}
	pods(front, grid, narrow ? 0.78 : neon ? 0.12 : near ? 0.42 : 0.66);
	if (coarse) return;
	if (!near) return overThere(front, grid, extra);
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
	// A market has its stacks of pipes besides these.
	pipes(draft, grid, random, neon ? 0.5 : market ? 1 : 1.3);
	// A ledge over the shops, and a bundle of pipes along it.
	const cuts = lane
		? [0, lane.col * cell, (lane.col + lane.cols) * cell, wide]
		: [0, wide];
	for (let i = 0; i < cuts.length; i += 2) {
		const [from, to] = [cuts[i]!, cuts[i + 1]!];
		draft.box(
			s + ((from + to) / 2 - wide / 2) / lot.stretch,
			out(0.42),
			hAt(3) - 0.27,
			[to - from, 0.07, 0.5],
			Kind.metal,
			inks.dark,
			{ bend },
		);
	}
	const strip = extra() < 0.45 ? (extra() - 0.5) * wide * 0.5 : undefined;
	if (strip !== undefined && walled(strip, wide * 0.15))
		draft.box(
			s + strip / lot.stretch,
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
}
