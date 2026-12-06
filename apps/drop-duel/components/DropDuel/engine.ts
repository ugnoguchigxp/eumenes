/**
 * Rules of the falling-drop duel: a 6×13 grid (row 0 is hidden above the top), pairs of coloured drops, groups of
 * four or more of one colour clear, clears that make other drops fall and clear again are a chain, and the score of
 * each clear is turned into grey stones sent to the other side. Pure functions only; the match drives time.
 */
export const W = 6;
export const H = 13;
export const VISIBLE = 12;
/** A grey stone (garbage). Colours are 1..5; 0 is empty. */
export const STONE = 9;
/** Score per stone sent. */
export const ATTACK_UNIT = 70;
/** At most this many stones fall at once. */
export const MAX_DROP = 30;
/** The cell whose filling loses the game (third column, top visible row). */
export const DEATH = { x: 2, y: 1 } as const;

export type Grid = number[][];
/** Offset of the second drop of a pair for rotations 0 (above), 1 (right), 2 (below), 3 (left). */
export const dx = (r: number) => (r === 1 ? 1 : r === 3 ? -1 : 0);
export const dy = (r: number) => (r === 0 ? -1 : r === 2 ? 1 : 0);
/** The value at column x, row y (0 outside the grid). */
export const cell = (g: Grid, x: number, y: number) => g[y]?.[x] ?? 0;
export function setCell(g: Grid, x: number, y: number, v: number) {
	const row = g[y];
	if (row && x >= 0 && x < W) row[x] = v;
}

const CHAIN_POWER = [
	0, 0, 8, 16, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416,
	448, 480, 512,
];
const COLOR_BONUS = [0, 0, 3, 6, 12, 24];
const groupBonus = (n: number) => (n <= 4 ? 0 : n >= 11 ? 10 : n - 3);

export const newGrid = (): Grid =>
	Array.from({ length: H }, () => Array<number>(W).fill(0));
export const cloneGrid = (g: Grid): Grid => g.map((r) => r.slice());

/** Let every drop fall; `dist` (when given) receives how far each landed cell fell. Returns the longest fall. */
export function gravity(g: Grid, dist?: Grid): number {
	let most = 0;
	for (let x = 0; x < W; x++) {
		let w = H - 1;
		for (let y = H - 1; y >= 0; y--) {
			const v = cell(g, x, y);
			if (!v) continue;
			if (w !== y) {
				setCell(g, x, w, v);
				setCell(g, x, y, 0);
				if (dist) setCell(dist, x, w, w - y);
				most = Math.max(most, w - y);
			}
			w--;
		}
	}
	return most;
}

export type Group = { color: number; cells: [number, number][] };

/** Connected same-colour groups in the visible rows (stones and the hidden row never join). */
export function groupsOf(g: Grid): Group[] {
	const seen = newGrid();
	const out: Group[] = [];
	for (let y = 1; y < H; y++)
		for (let x = 0; x < W; x++) {
			const color = cell(g, x, y);
			if (!color || color === STONE || cell(seen, x, y)) continue;
			const stack: [number, number][] = [[x, y]];
			const cells: [number, number][] = [];
			setCell(seen, x, y, 1);
			while (stack.length) {
				const [cx, cy] = stack.pop() as [number, number];
				cells.push([cx, cy]);
				for (let d = 0; d < 4; d++) {
					const nx = cx + dx(d);
					const ny = cy + dy(d);
					if (nx < 0 || nx >= W || ny < 1 || ny >= H) continue;
					if (cell(seen, nx, ny) || cell(g, nx, ny) !== color) continue;
					setCell(seen, nx, ny, 1);
					stack.push([nx, ny]);
				}
			}
			out.push({ color, cells });
		}
	return out;
}

export type Clear = {
	groups: Group[];
	cells: [number, number][];
	/** Stones next to a cleared drop, cleared with it. */
	stones: [number, number][];
	count: number;
	colors: number;
};

export function findClear(g: Grid): Clear | null {
	const groups = groupsOf(g).filter((q) => q.cells.length >= 4);
	if (!groups.length) return null;
	const cells = groups.flatMap((q) => q.cells);
	const stones: [number, number][] = [];
	const marked = newGrid();
	for (const [x, y] of cells)
		for (let d = 0; d < 4; d++) {
			const nx = x + dx(d);
			const ny = y + dy(d);
			if (nx < 0 || nx >= W || ny < 1 || ny >= H) continue;
			if (cell(g, nx, ny) !== STONE || cell(marked, nx, ny)) continue;
			setCell(marked, nx, ny, 1);
			stones.push([nx, ny]);
		}
	return {
		groups,
		cells,
		stones,
		count: cells.length,
		colors: new Set(groups.map((q) => q.color)).size,
	};
}

/** The score of one clear at chain step `chain` (1-based). */
export function clearScore(c: Clear, chain: number): number {
	const bonus =
		(CHAIN_POWER[Math.min(chain, CHAIN_POWER.length - 1)] ?? 0) +
		(COLOR_BONUS[c.colors] ?? 0) +
		c.groups.reduce((s, q) => s + groupBonus(q.cells.length), 0);
	return 10 * c.count * Math.max(1, Math.min(999, bonus));
}

export function removeClear(g: Grid, c: Clear) {
	for (const [x, y] of c.cells) setCell(g, x, y, 0);
	for (const [x, y] of c.stones) setCell(g, x, y, 0);
}

/** Resolve every chain on `g` (changed in place). */
export function simulate(g: Grid): { chain: number; score: number } {
	let chain = 0;
	let score = 0;
	for (;;) {
		gravity(g);
		const c = findClear(g);
		if (!c) break;
		chain++;
		score += clearScore(c, chain);
		removeClear(g, c);
	}
	return { chain, score };
}

const free = (g: Grid, x: number, y: number) =>
	x >= 0 && x < W && y < H && (y < 0 || !cell(g, x, y));
/** Whether a pair with its first drop at (x, y) and rotation r fits. */
export const fits = (g: Grid, x: number, y: number, r: number) =>
	free(g, x, y) && free(g, x + dx(r), y + dy(r));

/** Stack height of each column (0..13). */
export function heights(g: Grid): number[] {
	return Array.from({ length: W }, (_, x) => {
		let y = 0;
		while (y < H && !cell(g, x, y)) y++;
		return H - y;
	});
}

/** Place a pair as a hard drop from the spawn row (the caller lets it settle). */
export function dropPair(g: Grid, x: number, r: number, a: number, b: number) {
	let y = 1;
	while (fits(g, x, y + 1, r)) y++;
	setCell(g, x, y, a);
	const cy = y + dy(r);
	if (cy >= 0) setCell(g, x + dx(r), cy, b);
}

/** Whether a pair can be turned to `r` at the spawn and moved along the top row to column `x`. */
export function reachable(g: Grid, x: number, r: number) {
	if (!fits(g, 2, 1, r)) return false;
	const s = Math.sign(x - 2);
	for (let i = 2; i !== x; i += s) if (!fits(g, i + s, 1, r)) return false;
	return true;
}

/** Stones to place for `n`, spread as whole rows plus the remainder on random distinct columns. */
export function stoneColumns(n: number, random: () => number): number[] {
	const per = Array<number>(W).fill(Math.floor(n / W));
	const order = [0, 1, 2, 3, 4, 5];
	for (let i = W - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		const swap = order[i] ?? 0;
		order[i] = order[j] ?? 0;
		order[j] = swap;
	}
	for (let i = 0; i < n % W; i++) {
		const x = order[i] ?? 0;
		per[x] = (per[x] ?? 0) + 1;
	}
	return per;
}

export function seededRandom(seed: number): () => number {
	let s = seed | 0;
	return () => {
		s = (s + 0x6d2b79f5) | 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** The pairs both sides draw in the same order: four of the five colours, chosen per game. */
export function createPairs(seed: number) {
	const random = seededRandom(seed);
	const all = [1, 2, 3, 4, 5];
	all.splice(Math.floor(random() * 5), 1);
	const list: [number, number][] = [];
	return {
		colors: all,
		at(i: number): [number, number] {
			while (list.length <= i)
				list.push([
					all[Math.floor(random() * 4)] ?? 1,
					all[Math.floor(random() * 4)] ?? 1,
				]);
			return list[i] ?? [1, 1];
		},
	};
}
