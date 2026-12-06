import {
	dx,
	dy,
	H,
	MAX_DROP,
	STONE,
	W,
	fits,
	gravity,
	newGrid,
	stoneColumns,
	cell,
	setCell,
} from "./engine";
import type { Piece, Player } from "./match";

/** One side's hand: moving, turning, dropping and settling its pair, and taking the stones sent to it. */
const SOFT_MS = 32;
const LOCK_MS = 420;
const DAS_MS = 140;
const ARR_MS = 45;

export function touched(p: Player) {
	const c = p.piece as Piece;
	if (!fits(p.grid, c.x, c.y + 1, c.r) && p.resets < 15) {
		p.lockT = 0;
		p.resets++;
	}
}

export function move(p: Player, dx: number) {
	const c = p.piece as Piece;
	if (!fits(p.grid, c.x + dx, c.y, c.r)) return;
	c.x += dx;
	p.quickTurn = false;
	touched(p);
}

export function rotate(p: Player, d: number) {
	const c = p.piece as Piece;
	const nr = (c.r + d + 4) % 4;
	const kicks: [number, number][] = [
		[0, 0],
		[-dx(nr), -Math.max(0, dy(nr))],
	];
	// The first drop never goes above the hidden row (it would be lost when the pair locks).
	for (const [kx, ky] of kicks)
		if (c.y + ky >= 0 && fits(p.grid, c.x + kx, c.y + ky, nr)) {
			c.x += kx;
			c.y += ky;
			c.r = nr;
			p.quickTurn = false;
			touched(p);
			return;
		}
	// Between two walls a second press turns the pair over.
	if (p.quickTurn) {
		const flipped = (c.r + 2) % 4;
		for (const ky of [0, -1])
			if (c.y + ky >= 0 && fits(p.grid, c.x, c.y + ky, flipped)) {
				c.y += ky;
				c.r = flipped;
				p.quickTurn = false;
				touched(p);
				return;
			}
	}
	p.quickTurn = true;
}

export function settle(p: Player) {
	p.dist = newGrid();
	const most = gravity(p.grid, p.dist);
	p.state = "settle";
	p.dur = p.t = most ? 90 + 28 * most : 50;
}

export function lock(p: Player) {
	const c = p.piece as Piece;
	const cells: [number, number, number][] = [
		[c.x, c.y, c.a],
		[c.x + dx(c.r), c.y + dy(c.r), c.b],
	];
	for (const [x, y, v] of cells) if (y >= 0) setCell(p.grid, x, y, v);
	p.piece = null;
	settle(p);
}

export function hardDrop(p: Player) {
	const c = p.piece as Piece;
	while (fits(p.grid, c.x, c.y + 1, c.r)) c.y++;
	lock(p);
}

export function effectAt(p: Player, text: string, cells: [number, number][]) {
	let sx = 0;
	let sy = 0;
	for (const [x, y] of cells) {
		sx += x;
		sy += y;
	}
	p.effects.push({
		text,
		x: sx / cells.length + 0.5,
		y: sy / cells.length,
		t: 0,
	});
}

export function dropStones(p: Player, random: () => number) {
	const n = Math.min(p.pending, MAX_DROP);
	p.pending -= n;
	const per = stoneColumns(n, random);
	p.dist = newGrid();
	let most = 0;
	for (let x = 0; x < W; x++) {
		let y = H - 1;
		while (y >= 0 && cell(p.grid, x, y)) y--;
		for (let k = 0; k < (per[x] ?? 0) && y >= 0; k++, y--) {
			setCell(p.grid, x, y, STONE);
			setCell(p.dist, x, y, y + 2);
			most = Math.max(most, y + 2);
		}
	}
	p.state = "settle";
	p.dur = p.t = 140 + 24 * Math.min(most, 12);
}

export function fall(p: Player, dt: number, fallMs: number) {
	const c = p.piece as Piece;
	const I = p.input;
	for (const a of I.pressed) {
		if (a === "left" || a === "right") {
			move(p, a === "left" ? -1 : 1);
			I.das = 0;
			I.arr = 0;
		} else if (a === "cw") rotate(p, 1);
		else if (a === "ccw") rotate(p, -1);
		else if (a === "drop") {
			I.pressed.length = 0;
			hardDrop(p);
			return;
		}
	}
	I.pressed.length = 0;
	const dir = (I.held.right ? 1 : 0) - (I.held.left ? 1 : 0);
	if (dir) {
		I.das += dt;
		if (I.das >= DAS_MS) {
			I.arr += dt;
			while (I.arr >= ARR_MS) {
				I.arr -= ARR_MS;
				move(p, dir);
			}
		}
	} else {
		I.das = 0;
		I.arr = 0;
	}
	const interval = I.held.down ? SOFT_MS : fallMs;
	if (fits(p.grid, c.x, c.y + 1, c.r)) {
		p.lockT = 0;
		p.fallT += dt;
		while (p.fallT >= interval) {
			p.fallT -= interval;
			if (fits(p.grid, c.x, c.y + 1, c.r)) c.y++;
			else {
				p.fallT = 0;
				break;
			}
		}
		p.frac = fits(p.grid, c.x, c.y + 1, c.r) ? p.fallT / interval : 0;
	} else {
		p.fallT = 0;
		p.frac = 0;
		p.lockT += dt;
		if (p.lockT >= LOCK_MS || (I.held.down && p.lockT >= 70)) lock(p);
	}
}
