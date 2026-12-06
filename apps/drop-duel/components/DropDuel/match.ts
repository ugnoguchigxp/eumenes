import { choosePlacement, type LevelParams } from "./decision";
import { dropStones, effectAt, fall, settle } from "./hand";
import {
	ATTACK_UNIT,
	type Clear,
	DEATH,
	type Grid,
	clearScore,
	createPairs,
	findClear,
	heights,
	newGrid,
	removeClear,
	cell,
} from "./engine";

/**
 * One game in real time: the user's side takes key presses, the agent's side takes the decision model's presses,
 * and both advance on the same clock. Chains send stones to the other side after cancelling the stones coming to
 * the sender; stones fall on a side once its piece settled. Notable moments are reported as `DuelMoment`s.
 */
export type DuelSide = "user" | "agent";
export type DuelAction = "left" | "right" | "down" | "drop" | "cw" | "ccw";
export type DuelMoment =
	| {
			kind: "chain";
			by: DuelSide;
			chain: number;
			/** Stones sent to the other side after cancelling. */
			sent: number;
			/** Stones of the other side's attack this chain cancelled. */
			cancelled: number;
	  }
	| { kind: "pinch"; side: DuelSide; height: number; incoming: number };

const FALL_MS = 520;
const CLEAR_MS = 420;
/** Chains this long, or attacks or cancels of this many stones, are moments. */
const MOMENT_CHAIN = 3;
const MOMENT_STONES = 12;
/** A moment within this long of the last one is dropped unless it is a chain of `BIG_CHAIN` or more. */
const MOMENT_GAP_MS = 8000;
const BIG_CHAIN = 5;
const PINCH_HEIGHT = 10;
const PINCH_INCOMING = 18;

export type Piece = { x: number; y: number; r: number; a: number; b: number };
export type Effect = { text: string; x: number; y: number; t: number };
type Input = {
	held: Partial<Record<DuelAction, boolean>>;
	pressed: DuelAction[];
	das: number;
	arr: number;
};
export type Player = {
	side: DuelSide;
	grid: Grid;
	/** How far each cell fell in the current settle (drawn as a fall). */
	dist: Grid;
	piece: Piece | null;
	state: "fall" | "settle" | "clear" | "dead";
	t: number;
	dur: number;
	fallT: number;
	/** How far the falling piece is between two rows (0..1), for drawing. */
	frac: number;
	lockT: number;
	resets: number;
	quickTurn: boolean;
	drawn: number;
	chain: number;
	carry: number;
	score: number;
	/** Stones waiting to fall on this side. */
	pending: number;
	/** Stones this side's running chain will send when it ends. */
	outgoing: number;
	cancelledThisChain: number;
	clear: Clear | null;
	effects: Effect[];
	stonesDropped: boolean;
	pinched: boolean;
	maxChain: number;
	input: Input;
	brain: {
		level: LevelParams;
		cooldown: number;
		target: { x: number; r: number } | null;
		tries: number;
	} | null;
};

const newInput = (): Input => ({ held: {}, pressed: [], das: 0, arr: 0 });

export type Match = ReturnType<typeof createMatch>;

export function createMatch(options: {
	seed: number;
	level: LevelParams;
	onMoment?: (moment: DuelMoment) => void;
	/** A side's falling pair touched down and locked (the screen plays the landing sound). */
	onLand?: (side: DuelSide) => void;
	/** A side's drops start to clear, as step `chain` of its chain (the screen plays the chain sound). */
	onClear?: (side: DuelSide, chain: number) => void;
	random?: () => number;
}) {
	const random = options.random ?? Math.random;
	const pairs = createPairs(options.seed);
	const player = (side: DuelSide): Player => ({
		side,
		grid: newGrid(),
		dist: newGrid(),
		piece: null,
		state: "fall",
		t: 0,
		dur: 1,
		fallT: 0,
		frac: 0,
		lockT: 0,
		resets: 0,
		quickTurn: false,
		drawn: 0,
		chain: 0,
		carry: 0,
		score: 0,
		pending: 0,
		outgoing: 0,
		cancelledThisChain: 0,
		clear: null,
		effects: [],
		stonesDropped: false,
		pinched: false,
		maxChain: 0,
		input: newInput(),
		brain:
			side === "agent"
				? { level: options.level, cooldown: 0, target: null, tries: 0 }
				: null,
	});
	const players: [Player, Player] = [player("user"), player("agent")];
	const other = (p: Player) => (p === players[0] ? players[1] : players[0]);
	let elapsed = 0;
	let lastMomentAt = -MOMENT_GAP_MS;

	function moment(m: DuelMoment, force: boolean) {
		if (!force && elapsed - lastMomentAt < MOMENT_GAP_MS) return;
		lastMomentAt = elapsed;
		options.onMoment?.(m);
	}
	const fallMs = () => Math.max(170, FALL_MS - (elapsed / 1000) * 2.5);

	function spawn(p: Player) {
		p.stonesDropped = false;
		const [a, b] = pairs.at(p.drawn++);
		p.piece = { x: 2, y: 1, r: 0, a, b };
		p.fallT = 0;
		p.lockT = 0;
		p.resets = 0;
		p.quickTurn = false;
		p.state = "fall";
		if (p.brain) {
			p.input = newInput();
			p.brain.target = null;
			p.brain.cooldown = p.brain.level.think;
			p.brain.tries = 0;
		}
	}
	/** Turn a clear's score into stones: cancel what is coming first, then what the other side is building. */
	function attack(p: Player, score: number) {
		const o = other(p);
		const total = score + p.carry;
		let units = Math.floor(total / ATTACK_UNIT);
		p.carry = total % ATTACK_UNIT;
		const fromPending = Math.min(units, p.pending);
		p.pending -= fromPending;
		units -= fromPending;
		const fromOutgoing = Math.min(units, o.outgoing);
		o.outgoing -= fromOutgoing;
		units -= fromOutgoing;
		p.outgoing += units;
		return fromPending + fromOutgoing;
	}
	function endChain(p: Player) {
		const o = other(p);
		const sent = p.outgoing;
		const big =
			p.chain >= MOMENT_CHAIN ||
			sent >= MOMENT_STONES ||
			p.cancelledThisChain >= MOMENT_STONES;
		if (big)
			moment(
				{
					kind: "chain",
					by: p.side,
					chain: p.chain,
					sent,
					cancelled: p.cancelledThisChain,
				},
				p.chain >= BIG_CHAIN,
			);
		o.pending += sent;
		p.outgoing = 0;
		p.chain = 0;
		p.cancelledThisChain = 0;
	}
	function resolve(p: Player) {
		const c = findClear(p.grid);
		if (c) {
			p.chain++;
			p.maxChain = Math.max(p.maxChain, p.chain);
			options.onClear?.(p.side, p.chain);
			const score = clearScore(c, p.chain);
			p.score += score;
			const cancelled = attack(p, score);
			p.cancelledThisChain += cancelled;
			p.clear = c;
			p.state = "clear";
			p.t = p.dur = CLEAR_MS;
			if (p.chain > 1) effectAt(p, `${p.chain}連鎖`, c.cells);
			if (cancelled) effectAt(p, "相殺", [[2.5, 4]]);
			return;
		}
		if (p.chain) endChain(p);
		if (p.pending > 0 && !p.stonesDropped) {
			// A heap of stones is a pinch before it falls (falling, it is no longer "coming").
			pinch(p);
			p.stonesDropped = true;
			dropStones(p, random);
			return;
		}
		p.grid[0]?.fill(0);
		if (cell(p.grid, DEATH.x, DEATH.y)) {
			p.state = "dead";
			return;
		}
		pinch(p);
		spawn(p);
	}
	/** Report a side in danger once a game: its losing column high, or many stones coming. */
	function pinch(p: Player) {
		if (p.pinched) return;
		const height = heights(p.grid)[DEATH.x] ?? 0;
		if (height < PINCH_HEIGHT && p.pending < PINCH_INCOMING) return;
		p.pinched = true;
		moment({ kind: "pinch", side: p.side, height, incoming: p.pending }, false);
	}
	/** The decision model's hand: turn, then slide, then drop toward the placement it chose. */
	function think(p: Player, dt: number) {
		const brain = p.brain;
		const c = p.piece;
		if (!brain || p.state !== "fall" || !c) return;
		brain.cooldown -= dt;
		if (brain.cooldown > 0) return;
		brain.cooldown = brain.level.speed;
		if (!brain.target)
			brain.target = choosePlacement(
				p.grid,
				c,
				{ incoming: p.pending + other(p).outgoing, colors: pairs.colors },
				brain.level,
				random,
			) ?? { x: c.x, r: c.r };
		const t = brain.target;
		if (brain.tries++ > 14) p.input.pressed.push("drop");
		else if (c.r !== t.r)
			p.input.pressed.push((t.r - c.r + 4) % 4 === 3 ? "ccw" : "cw");
		else if (c.x !== t.x) p.input.pressed.push(t.x < c.x ? "left" : "right");
		else if (brain.level.hardDrop) p.input.pressed.push("drop");
		else p.input.held.down = true;
	}
	function stepPlayer(p: Player, dt: number) {
		// A press while nothing falls is not kept for the next pair (it would drop it at once).
		if (p.state !== "fall") p.input.pressed.length = 0;
		if (p.state === "fall") {
			fall(p, dt, fallMs());
			if (p.state !== "fall") options.onLand?.(p.side);
		} else if (p.state === "settle") {
			p.t -= dt;
			if (p.t <= 0) resolve(p);
		} else if (p.state === "clear") {
			p.t -= dt;
			if (p.t <= 0) {
				if (p.clear) removeClear(p.grid, p.clear);
				p.clear = null;
				settle(p);
			}
		}
	}

	/** The side that won, "draw", or null while both play. */
	function result(): DuelSide | "draw" | null {
		const [u, a] = players;
		if (u.state === "dead" && a.state === "dead") return "draw";
		if (u.state === "dead") return "agent";
		if (a.state === "dead") return "user";
		return null;
	}

	for (const p of players) spawn(p);
	return {
		players,
		pairs,
		get elapsed() {
			return elapsed;
		},
		result,
		step(dt: number) {
			if (result()) return;
			elapsed += dt;
			for (const p of players) {
				think(p, dt);
				stepPlayer(p, dt);
			}
		},
		/** Age the floating texts (also while the game is over, so they fade). */
		age(dt: number) {
			for (const p of players) {
				for (const e of p.effects) e.t += dt;
				p.effects = p.effects.filter((e) => e.t < 900);
			}
		},
		press(action: DuelAction) {
			const u = players[0];
			if (result()) return;
			if (action !== "down") u.input.pressed.push(action);
			u.input.held[action] = true;
		},
		release(action: DuelAction) {
			players[0].input.held[action] = false;
		},
		releaseAll() {
			players[0].input.held = {};
		},
	};
}
