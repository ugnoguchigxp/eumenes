import type { Cell, Disc } from "../contracts";

/**
 * The rules of Othello on a 64-cell board, index = row * 8 + column, row 0 at the top.
 * A move is legal when it lands on an empty cell and closes at least one straight line of
 * opponent discs with one of the mover's own; every closed line turns over.
 */
const directions = [
	[-1, -1],
	[-1, 0],
	[-1, 1],
	[0, -1],
	[0, 1],
	[1, -1],
	[1, 0],
	[1, 1],
] as const;

export const opponent = (disc: Disc): Disc =>
	disc === "black" ? "white" : "black";

export const cellName = (index: number) =>
	`${"abcdefgh"[index % 8]}${Math.floor(index / 8) + 1}`;
export const cellIndex = (name: string) =>
	(Number(name[1]) - 1) * 8 + "abcdefgh".indexOf(name[0]!);

export function initialBoard(): Cell[] {
	const board: Cell[] = Array(64).fill(null);
	board[cellIndex("d4")] = "white";
	board[cellIndex("e5")] = "white";
	board[cellIndex("e4")] = "black";
	board[cellIndex("d5")] = "black";
	return board;
}

/** The opponent discs that placing `disc` at `index` turns over; empty when the move is illegal. */
export function flips(
	board: readonly Cell[],
	index: number,
	disc: Disc,
): number[] {
	if (board[index] !== null) return [];
	const row = Math.floor(index / 8);
	const col = index % 8;
	const other = opponent(disc);
	const turned: number[] = [];
	for (const [dr, dc] of directions) {
		const line: number[] = [];
		let r = row + dr;
		let c = col + dc;
		while (r >= 0 && r < 8 && c >= 0 && c < 8 && board[r * 8 + c] === other) {
			line.push(r * 8 + c);
			r += dr;
			c += dc;
		}
		if (
			line.length &&
			r >= 0 &&
			r < 8 &&
			c >= 0 &&
			c < 8 &&
			board[r * 8 + c] === disc
		)
			turned.push(...line);
	}
	return turned;
}

export function legalMoves(board: readonly Cell[], disc: Disc): number[] {
	const moves: number[] = [];
	for (let i = 0; i < 64; i++) if (flips(board, i, disc).length) moves.push(i);
	return moves;
}

/** Place `disc` at `index`. Throws `othello_illegal_move` when it turns nothing. */
export function play(board: readonly Cell[], index: number, disc: Disc) {
	const turned = flips(board, index, disc);
	if (!turned.length) throw new Error("othello_illegal_move");
	const next = [...board];
	next[index] = disc;
	for (const i of turned) next[i] = disc;
	return { board: next, flipped: turned };
}

export function count(board: readonly Cell[]) {
	let black = 0;
	let white = 0;
	for (const cell of board)
		if (cell === "black") black++;
		else if (cell === "white") white++;
	return { black, white };
}
