import type { Square } from "../contracts";
import {
	colorOf,
	inCheck,
	legalMoves,
	makeMove,
	positionKey,
	type Move,
	type Position,
} from "./rules";

/**
 * The AI opponent: a fixed-depth alpha-beta search over the legal moves, followed by captures only until the position
 * is quiet. A position is scored by material and by where each piece stands (piece-square tables); a mate scores
 * above any material, sooner mates higher. A move into a position seen twice before scores as the draw it makes.
 */
export const SEARCH_DEPTH = 3;
const QUIESCENCE_DEPTH = 4;
const MATE = 100_000;

const values: Record<string, number> = {
	p: 100,
	n: 320,
	b: 330,
	r: 500,
	q: 900,
	k: 0,
};

/** Piece-square tables from white's side, index 0 = a8. Black reads them mirrored. */
const tables: Record<string, readonly number[]> = {
	p: [
		0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30,
		20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5,
		-10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0,
		0,
	],
	n: [
		-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30,
		0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20,
		20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20,
		-40, -50, -40, -30, -30, -30, -30, -40, -50,
	],
	b: [
		-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0,
		5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10,
		0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20,
		-10, -10, -10, -10, -10, -10, -20,
	],
	r: [
		0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0,
		-5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0,
		0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0,
	],
	q: [
		-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5,
		5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5,
		5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10,
		-10, -20,
	],
	k: [
		-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40,
		-30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40,
		-40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20,
		-20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20,
	],
};

/** The score of `board` for the side `position.turn`. */
export function evaluate(board: readonly Square[], turn: Position["turn"]) {
	let score = 0;
	for (let i = 0; i < 64; i++) {
		const piece = board[i];
		if (!piece) continue;
		const kind = piece.toLowerCase();
		const white = colorOf(piece) === "white";
		const square = white ? i : (7 - Math.floor(i / 8)) * 8 + (i % 8);
		const worth = values[kind]! + tables[kind]![square]!;
		score += white ? worth : -worth;
	}
	return turn === "white" ? score : -score;
}

/** Promotions and captures first (the most valuable victim by the least valuable attacker), then board order. */
function ordered(position: Position, moves: Move[]) {
	const weight = (m: Move) => {
		const victim = position.board[m.to];
		const promotion = m.promotion ? values[m.promotion]! : 0;
		if (!victim) return promotion;
		return (
			promotion +
			10 * values[victim.toLowerCase()]! -
			values[position.board[m.from]!.toLowerCase()]! +
			1000
		);
	};
	return moves
		.map((move, i) => ({ move, i, w: weight(move) }))
		.sort((a, b) => b.w - a.w || a.i - b.i)
		.map((e) => e.move);
}

function quiesce(
	position: Position,
	alpha: number,
	beta: number,
	depth: number,
): number {
	const stand = evaluate(position.board, position.turn);
	if (depth === 0 || stand >= beta) return stand;
	if (stand > alpha) alpha = stand;
	const captures = legalMoves(position).filter(
		(m) => position.board[m.to] || m.promotion,
	);
	for (const move of ordered(position, captures)) {
		const score = -quiesce(
			makeMove(position, move).position,
			-beta,
			-alpha,
			depth - 1,
		);
		if (score >= beta) return score;
		if (score > alpha) alpha = score;
	}
	return alpha;
}

function negamax(
	position: Position,
	depth: number,
	alpha: number,
	beta: number,
	ply: number,
): number {
	const moves = legalMoves(position);
	if (!moves.length) return inCheck(position) ? -MATE + ply : 0;
	if (position.halfmove >= 100) return 0;
	if (depth === 0) return quiesce(position, alpha, beta, QUIESCENCE_DEPTH);
	let best = -Infinity;
	for (const move of ordered(position, moves)) {
		const score = -negamax(
			makeMove(position, move).position,
			depth - 1,
			-beta,
			-alpha,
			ply + 1,
		);
		if (score > best) best = score;
		if (best > alpha) alpha = best;
		if (alpha >= beta) break;
	}
	return best;
}

/**
 * The AI's move in `position`, or null when it has none. `history` holds the repetition keys of the positions reached
 * so far: a move into a position seen twice already scores as a draw. Equal scores keep the first in move order, so
 * the same position always gets the same move.
 */
export function chooseMove(
	position: Position,
	history: readonly string[] = [],
	depth = SEARCH_DEPTH,
): Move | null {
	const moves = legalMoves(position);
	if (!moves.length) return null;
	let bestMove = moves[0]!;
	let best = -Infinity;
	for (const move of ordered(position, moves)) {
		const next = makeMove(position, move).position;
		const key = positionKey(next);
		const score =
			history.filter((k) => k === key).length >= 2
				? 0
				: -negamax(next, depth - 1, -Infinity, -best, 1);
		if (score > best) {
			best = score;
			bestMove = move;
		}
	}
	return bestMove;
}
