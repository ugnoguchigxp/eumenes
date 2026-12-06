export const STAGE_WIDTH = 1920;
export const STAGE_HEIGHT = 1080;
export const CELL = 84;
export const COLS = 6;
export const ROWS = 10;
export const BW = CELL * COLS;
export const BH = CELL * ROWS;
export const BX = (STAGE_WIDTH - BW) / 2;
export const BY = 150;

export const CUES = {
	Opening: 0,
	Stack: 2.5,
	Chain: 6.0,
	Burst: 11.0,
	Title: 12.5,
} as const;
export const AUTHORED_TOTAL = 17.5;
export const SETTLED_TITLE_TIME = 15.5;

export type BlobColor = "R" | "G" | "B" | "Y";

export const COLORS: Record<BlobColor, readonly [string, string]> = {
	R: ["#ff4f6d", "#b8223f"],
	G: ["#3fd27a", "#1c8f4b"],
	B: ["#3d9bff", "#1d5fc4"],
	Y: ["#ffcc2e", "#c98f00"],
};
export const COLOR_KEYS: readonly BlobColor[] = ["R", "G", "B", "Y"];

export const FONT =
	"'Mochiy Pop One', 'Hiragino Maru Gothic ProN', 'Yu Maru Gothic', ui-rounded, sans-serif";

export const cl = (v: number, a: number, b: number) =>
	Math.max(a, Math.min(b, v));

export const rnd = (i: number) => {
	const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
	return s - Math.floor(s);
};

const Easing = {
	easeOutCubic: (t: number) => {
		const u = t - 1;
		return u * u * u + 1;
	},
	easeInQuad: (t: number) => t * t,
	easeOutBack: (t: number) => {
		const c1 = 1.70158;
		const c3 = c1 + 1;
		return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
	},
};

export const MOTION = {
	enter: (T: number, t0: number, t1: number, a: number, b: number) =>
		a + (b - a) * Easing.easeOutCubic(cl((T - t0) / (t1 - t0), 0, 1)),
	fall: (T: number, t0: number, t1: number, a: number, b: number) =>
		a + (b - a) * Easing.easeInQuad(cl((T - t0) / (t1 - t0), 0, 1)),
	pop: (T: number, t0: number, t1: number, a: number, b: number) =>
		a + (b - a) * Easing.easeOutBack(cl((T - t0) / (t1 - t0), 0, 1)),
};

export const squash = (dt: number, amp = 1): [number, number] => {
	if (dt < 0 || dt > 0.7) return [1, 1];
	const k = Math.exp(-dt * 7) * Math.cos(dt * 22) * 0.3 * amp;
	return [1 + k, 1 - k];
};

export type BlobDef = {
	id: number;
	color: BlobColor;
	col: number;
	row: number;
};

// Final stack; columns listed bottom->top. Designed to fire a 5-chain.
const LAYOUT = ["RRRGG", "RGGY", "YYYB", "BBBR", "RRR", "GYG"] as const;
export const BLOBS: BlobDef[] = [];
LAYOUT.forEach((s, c) => {
	[...s].forEach((ch, r) => {
		BLOBS.push({ id: BLOBS.length, color: ch as BlobColor, col: c, row: r });
	});
});

export const cellX = (c: number) => BX + c * CELL + CELL / 2;
export const cellY = (r: number) => BY + (ROWS - r) * CELL - 3;

export type ChainStep = {
	popped: number[];
	color: BlobColor;
	moves: Record<number, [number, number]>;
	cx: number;
	cy: number;
};

export const SIM = (() => {
	const pos: Record<number, { col: number; row: number }> = {};
	for (const b of BLOBS) pos[b.id] = { col: b.col, row: b.row };
	const chains: ChainStep[] = [];
	for (;;) {
		const grid: Record<string, number> = {};
		for (const key of Object.keys(pos)) {
			const id = Number(key);
			const p = pos[id]!;
			grid[`${p.col},${p.row}`] = id;
		}
		const seen = new Set<number>();
		const groups: number[][] = [];
		for (const key of Object.keys(pos)) {
			const id = Number(key);
			if (seen.has(id)) continue;
			const col = BLOBS[id]!.color;
			const stack = [id];
			const g: number[] = [];
			seen.add(id);
			while (stack.length) {
				const cur = stack.pop()!;
				g.push(cur);
				const p = pos[cur]!;
				for (const [dc, dr] of [
					[1, 0],
					[-1, 0],
					[0, 1],
					[0, -1],
				] as const) {
					const n = grid[`${p.col + dc},${p.row + dr}`];
					if (n !== undefined && !seen.has(n) && BLOBS[n]!.color === col) {
						seen.add(n);
						stack.push(n);
					}
				}
			}
			if (g.length >= 4) groups.push(g);
		}
		if (!groups.length) break;
		const popped = groups.flat();
		const cx =
			popped.reduce((s, id) => s + cellX(pos[id]!.col), 0) / popped.length;
		const cy =
			popped.reduce((s, id) => s + cellY(pos[id]!.row) - CELL / 2, 0) /
			popped.length;
		for (const id of popped) delete pos[id];
		const moves: Record<number, [number, number]> = {};
		for (let c = 0; c < COLS; c++) {
			Object.keys(pos)
				.map(Number)
				.filter((i) => pos[i]!.col === c)
				.sort((a, b) => pos[a]!.row - pos[b]!.row)
				.forEach((id, i) => {
					const p = pos[id]!;
					if (p.row !== i) {
						moves[id] = [p.row, i];
						p.row = i;
					}
				});
		}
		chains.push({
			popped,
			color: BLOBS[popped[0]!]!.color,
			moves,
			cx,
			cy,
		});
	}
	return { chains, survivors: Object.keys(pos).map(Number) };
})();

const DROP_ORDER = BLOBS.filter((b) => b.id !== 0)
	.sort(
		(a, b) => a.row - b.row || ((a.col * 7 + 3) % 6) - ((b.col * 7 + 3) % 6),
	)
	.map((b) => b.id);

export type TimelineSeg = { t0: number; t1: number; y0: number; y1: number };
export type BlobTimeline = {
	segs: TimelineSeg[];
	popT: number | null;
	x: number;
};

export const TIMELINES: BlobTimeline[] = BLOBS.map((b) => {
	const segs: TimelineSeg[] = [];
	const fallDur = b.id === 0 ? 0.7 : 0.45;
	const land0 =
		b.id === 0
			? CUES.Opening + 1.1
			: CUES.Stack + 0.2 + DROP_ORDER.indexOf(b.id) * 0.16;
	segs.push({ t0: land0 - fallDur, t1: land0, y0: -160, y1: cellY(b.row) });
	let popT: number | null = null;
	SIM.chains.forEach((ch, k) => {
		const ck = CUES.Chain + 0.5 + k * 0.9;
		if (ch.popped.includes(b.id)) popT = ck;
		const m = ch.moves[b.id];
		if (m) {
			const t0 = ck + 0.5;
			segs.push({
				t0,
				t1: t0 + 0.12 + 0.07 * (m[0] - m[1]),
				y0: cellY(m[0]),
				y1: cellY(m[1]),
			});
		}
	});
	return { segs, popT, x: cellX(b.col) };
});

export function lastY(tl: BlobTimeline, T: number) {
	let y = tl.segs[0]!.y0;
	for (const s of tl.segs) {
		if (T >= s.t1) y = s.y1;
		else if (T >= s.t0) {
			y = MOTION.fall(T, s.t0, s.t1, s.y0, s.y1);
			break;
		} else break;
	}
	return y;
}
