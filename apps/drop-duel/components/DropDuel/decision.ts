import {
	DEATH,
	type Grid,
	H,
	W,
	cloneGrid,
	dropPair,
	groupsOf,
	heights,
	reachable,
	simulate,
	ATTACK_UNIT,
	cell,
	setCell,
} from "./engine";

/**
 * The decision model that plays the agent's side in real time. The conversation cannot act at the speed of falling
 * drops, so this fixed search does: for the pair in hand it tries every reachable placement, resolves the chains it
 * sets off, and scores the board left behind. It fires a chain once the chain is long enough for its level, when its
 * stack is in danger, or when enough stones are coming to be worth cancelling; otherwise it keeps colours together
 * and keeps chains ready (the longest chain one more pair could start). Its hand speed is part of the level.
 */
export type DecisionLevel = "easy" | "normal" | "hard";

export type LevelParams = {
	label: string;
	/** Milliseconds between two inputs. */
	speed: number;
	/** Milliseconds before the first input of a pair. */
	think: number;
	/** Shortest chain fired without a reason to hurry. */
	fire: number;
	/** Random spread added to each placement's value (a weaker player errs more). */
	noise: number;
	/** Whether it values chains ready to be set off. */
	lookahead: boolean;
	/** Whether it drops the pair at once when placed (otherwise it lets it fall fast). */
	hardDrop: boolean;
};

export const LEVELS: Record<DecisionLevel, LevelParams> = {
	easy: {
		label: "よわい",
		speed: 240,
		think: 500,
		fire: 1,
		noise: 80,
		lookahead: false,
		hardDrop: false,
	},
	normal: {
		label: "ふつう",
		speed: 115,
		think: 240,
		fire: 3,
		noise: 14,
		lookahead: true,
		hardDrop: true,
	},
	hard: {
		label: "つよい",
		speed: 55,
		think: 90,
		fire: 5,
		noise: 3,
		lookahead: true,
		hardDrop: true,
	},
};

export type Placement = { x: number; r: number };

/** The longest chain one vertical pair of a single colour dropped on any column would set off. */
export function readyChain(g: Grid, colors: readonly number[]): number {
	let most = 0;
	for (let x = 0; x < W; x++) {
		let y = H - 1;
		while (y >= 1 && cell(g, x, y)) y--;
		if (y < 3) continue;
		for (const c of colors) {
			const g2 = cloneGrid(g);
			setCell(g2, x, y, c);
			setCell(g2, x, y - 1, c);
			const { chain } = simulate(g2);
			if (chain > most) most = chain;
		}
	}
	return most;
}

/** The value of the board `g` left by a placement whose chain gave `result`. */
export function boardValue(
	g: Grid,
	result: { chain: number; score: number },
	context: { incoming: number; colors: readonly number[] },
	level: LevelParams,
): number {
	if (cell(g, DEATH.x, DEATH.y)) return -1e9;
	const h = heights(g);
	const at = (x: number) => h[x] ?? 0;
	const total = h.reduce((a, b) => a + b, 0);
	const danger = total >= 40 || at(2) >= 9 || at(1) >= 10 || at(3) >= 10;
	let value = 0;
	if (result.chain) {
		const attack = result.score / ATTACK_UNIT;
		const worthCancelling =
			context.incoming >= 6 && attack >= context.incoming * 0.6;
		if (result.chain >= level.fire || danger || worthCancelling)
			value += 2000 + attack * 40 + result.chain * 300;
		else value -= 150 * result.chain + 200;
	}
	for (const q of groupsOf(g)) {
		const n = q.cells.length;
		if (n < 4) value += n * n * 3;
	}
	if (level.lookahead) value += readyChain(g, context.colors) * 90;
	let bump = 0;
	for (let x = 1; x < W; x++) bump += Math.abs(at(x) - at(x - 1));
	return value - total * 2 - Math.max(0, at(2) - 7) * 60 - bump * 3;
}

/** Where to put the pair (`a` first drop, `b` second); null when no placement is reachable. */
export function choosePlacement(
	g: Grid,
	pair: { a: number; b: number },
	context: { incoming: number; colors: readonly number[] },
	level: LevelParams,
	random: () => number = Math.random,
): Placement | null {
	let best: (Placement & { value: number }) | null = null;
	for (let r = 0; r < 4; r++)
		for (let x = 0; x < W; x++) {
			if (pair.a === pair.b && r >= 2) continue;
			if (!reachable(g, x, r)) continue;
			const g2 = cloneGrid(g);
			dropPair(g2, x, r, pair.a, pair.b);
			const result = simulate(g2);
			const value =
				boardValue(g2, result, context, level) + random() * level.noise;
			if (!best || value > best.value) best = { x, r, value };
		}
	return best && { x: best.x, r: best.r };
}
