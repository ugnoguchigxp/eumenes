import type { Cell, Disc } from "../contracts";
import { count, legalMoves, opponent, play } from "./rules";

/**
 * The AI opponent: a fixed-depth alpha-beta search over the legal moves. A position is scored
 * by where the discs stand (corners high, the cells that hand a corner over low), by how many
 * moves each side has, and at the end of the game by the final disc count alone.
 */
export const SEARCH_DEPTH = 4;

const weights = [
	100, -20, 10, 5, 5, 10, -20, 100, -20, -50, -2, -2, -2, -2, -50, -20, 10, -2,
	1, 1, 1, 1, -2, 10, 5, -2, 1, 0, 0, 1, -2, 5, 5, -2, 1, 0, 0, 1, -2, 5, 10,
	-2, 1, 1, 1, 1, -2, 10, -20, -50, -2, -2, -2, -2, -50, -20, 100, -20, 10, 5,
	5, 10, -20, 100,
];
/** Each corner with the cells next to it, whose penalty no longer applies once it is taken. */
const corners = [
	[0, [1, 8, 9]],
	[7, [6, 15, 14]],
	[56, [57, 48, 49]],
	[63, [62, 55, 54]],
] as const;
const WIN = 10_000;

function positional(board: readonly Cell[], disc: Disc) {
	const other = opponent(disc);
	let score = 0;
	for (let i = 0; i < 64; i++)
		if (board[i] === disc) score += weights[i]!;
		else if (board[i] === other) score -= weights[i]!;
	for (const [corner, near] of corners) {
		if (board[corner] === null) continue;
		for (const i of near)
			if (board[i] === disc) score -= weights[i]!;
			else if (board[i] === other) score += weights[i]!;
	}
	return score;
}

function final(board: readonly Cell[], disc: Disc) {
	const discs = count(board);
	const diff =
		disc === "black" ? discs.black - discs.white : discs.white - discs.black;
	return diff > 0 ? WIN + diff : diff < 0 ? -WIN + diff : 0;
}

/** The score of `board` for `disc`, which is to move. */
export function evaluate(board: readonly Cell[], disc: Disc) {
	const mine = legalMoves(board, disc).length;
	const theirs = legalMoves(board, opponent(disc)).length;
	if (!mine && !theirs) return final(board, disc);
	return positional(board, disc) + 5 * (mine - theirs);
}

const ordered = (moves: number[]) =>
	[...moves].sort((a, b) => weights[b]! - weights[a]! || a - b);

function negamax(
	board: readonly Cell[],
	disc: Disc,
	depth: number,
	alpha: number,
	beta: number,
): number {
	const moves = legalMoves(board, disc);
	if (!moves.length) {
		if (!legalMoves(board, opponent(disc)).length) return final(board, disc);
		// A forced pass hands the same position to the opponent.
		return -negamax(board, opponent(disc), depth, -beta, -alpha);
	}
	if (depth === 0) return evaluate(board, disc);
	let best = -Infinity;
	for (const move of ordered(moves)) {
		const score = -negamax(
			play(board, move, disc).board,
			opponent(disc),
			depth - 1,
			-beta,
			-alpha,
		);
		if (score > best) best = score;
		if (best > alpha) alpha = best;
		if (alpha >= beta) break;
	}
	return best;
}

/** The AI's move for `disc`, or null when it has none. Equal scores keep the first in move order. */
export function chooseMove(
	board: readonly Cell[],
	disc: Disc,
	depth = SEARCH_DEPTH,
): number | null {
	const moves = legalMoves(board, disc);
	if (!moves.length) return null;
	let bestMove = moves[0]!;
	let best = -Infinity;
	for (const move of ordered(moves)) {
		const score = -negamax(
			play(board, move, disc).board,
			opponent(disc),
			depth - 1,
			-Infinity,
			-best,
		);
		if (score > best) {
			best = score;
			bestMove = move;
		}
	}
	return bestMove;
}
