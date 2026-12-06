import type { Color, Piece, Square } from "../contracts";

/**
 * The rules of chess on a 64-square board, index = row * 8 + file, row 0 = rank 8 (the top from white's side). Moves
 * are legal when they follow the piece's movement and leave the mover's own king out of check; castling, en passant
 * and promotion follow the standard rules.
 */
export type Position = {
	board: Square[];
	turn: Color;
	castling: string;
	enPassant: string | null;
	halfmove: number;
};
export type Promotion = "q" | "r" | "b" | "n";
export type Move = { from: number; to: number; promotion?: Promotion };

const files = "abcdefgh";
export const squareName = (index: number) =>
	`${files[index % 8]}${8 - Math.floor(index / 8)}`;
export const squareIndex = (name: string) =>
	(8 - Number(name[1])) * 8 + files.indexOf(name[0]!);
export const other = (color: Color): Color =>
	color === "white" ? "black" : "white";
export const colorOf = (piece: Piece): Color =>
	piece === piece.toUpperCase() ? "white" : "black";
const kindOf = (piece: Piece) => piece.toLowerCase();
const pieceOf = (color: Color, kind: string) =>
	(color === "white" ? kind.toUpperCase() : kind) as Piece;

const knightSteps = [
	[-2, -1],
	[-2, 1],
	[-1, -2],
	[-1, 2],
	[1, -2],
	[1, 2],
	[2, -1],
	[2, 1],
] as const;
const diagonals = [
	[-1, -1],
	[-1, 1],
	[1, -1],
	[1, 1],
] as const;
const straights = [
	[-1, 0],
	[1, 0],
	[0, -1],
	[0, 1],
] as const;
const kingSteps = [...diagonals, ...straights];
const inside = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8;

export function initialPosition(): Position {
	const back = "rnbqkbnr";
	const board: Square[] = Array(64).fill(null);
	for (let c = 0; c < 8; c++) {
		board[c] = back[c] as Piece;
		board[8 + c] = "p";
		board[48 + c] = "P";
		board[56 + c] = back[c]!.toUpperCase() as Piece;
	}
	return {
		board,
		turn: "white",
		castling: "KQkq",
		enPassant: null,
		halfmove: 0,
	};
}

/** True when a piece of `by` attacks `index`. */
export function attacked(
	board: readonly Square[],
	index: number,
	by: Color,
): boolean {
	const r = Math.floor(index / 8);
	const c = index % 8;
	const pawnRow = by === "white" ? r + 1 : r - 1;
	for (const dc of [-1, 1])
		if (
			inside(pawnRow, c + dc) &&
			board[pawnRow * 8 + c + dc] === pieceOf(by, "p")
		)
			return true;
	for (const [dr, dc] of knightSteps)
		if (
			inside(r + dr, c + dc) &&
			board[(r + dr) * 8 + c + dc] === pieceOf(by, "n")
		)
			return true;
	for (const [dr, dc] of kingSteps)
		if (
			inside(r + dr, c + dc) &&
			board[(r + dr) * 8 + c + dc] === pieceOf(by, "k")
		)
			return true;
	const queen = pieceOf(by, "q");
	for (const [lines, slider] of [
		[diagonals, pieceOf(by, "b")],
		[straights, pieceOf(by, "r")],
	] as const)
		for (const [dr, dc] of lines) {
			let rr = r + dr;
			let cc = c + dc;
			while (inside(rr, cc)) {
				const piece = board[rr * 8 + cc];
				if (piece) {
					if (piece === slider || piece === queen) return true;
					break;
				}
				rr += dr;
				cc += dc;
			}
		}
	return false;
}

export function kingIndex(board: readonly Square[], color: Color) {
	return board.indexOf(pieceOf(color, "k"));
}

export const inCheck = (position: Position) =>
	attacked(
		position.board,
		kingIndex(position.board, position.turn),
		other(position.turn),
	);

/** Every move by the side to move that follows the pieces' movement, before checking its own king (no castling). */
function pseudoMoves(position: Position): Move[] {
	const { board, turn } = position;
	const moves: Move[] = [];
	const enemy = (i: number) => {
		const piece = board[i];
		return !!piece && colorOf(piece) !== turn;
	};
	const add = (from: number, to: number, pawn: boolean) => {
		const row = Math.floor(to / 8);
		if (pawn && (row === 0 || row === 7))
			for (const promotion of ["q", "r", "b", "n"] as const)
				moves.push({ from, to, promotion });
		else moves.push({ from, to });
	};
	for (let from = 0; from < 64; from++) {
		const piece = board[from];
		if (!piece || colorOf(piece) !== turn) continue;
		const r = Math.floor(from / 8);
		const c = from % 8;
		const kind = kindOf(piece);
		if (kind === "p") {
			const dir = turn === "white" ? -1 : 1;
			const one = (r + dir) * 8 + c;
			if (inside(r + dir, c) && !board[one]) {
				add(from, one, true);
				const start = turn === "white" ? 6 : 1;
				const two = (r + 2 * dir) * 8 + c;
				if (r === start && !board[two]) moves.push({ from, to: two });
			}
			for (const dc of [-1, 1]) {
				if (!inside(r + dir, c + dc)) continue;
				const to = (r + dir) * 8 + c + dc;
				if (enemy(to)) add(from, to, true);
				else if (position.enPassant === squareName(to))
					moves.push({ from, to });
			}
			continue;
		}
		if (kind === "n" || kind === "k") {
			for (const [dr, dc] of kind === "n" ? knightSteps : kingSteps) {
				if (!inside(r + dr, c + dc)) continue;
				const to = (r + dr) * 8 + c + dc;
				if (!board[to] || enemy(to)) moves.push({ from, to });
			}
			continue;
		}
		const lines =
			kind === "b" ? diagonals : kind === "r" ? straights : kingSteps;
		for (const [dr, dc] of lines) {
			let rr = r + dr;
			let cc = c + dc;
			while (inside(rr, cc)) {
				const to = rr * 8 + cc;
				if (board[to]) {
					if (enemy(to)) moves.push({ from, to });
					break;
				}
				moves.push({ from, to });
				rr += dr;
				cc += dc;
			}
		}
	}
	return moves;
}

/** The castling moves allowed now: the right kept, the squares between empty, and the king never passing a check. */
function castlingMoves(position: Position): Move[] {
	const { board, turn, castling } = position;
	const home = turn === "white" ? 60 : 4;
	const enemy = other(turn);
	if (board[home] !== pieceOf(turn, "k") || attacked(board, home, enemy))
		return [];
	const moves: Move[] = [];
	const sides = [
		{ right: "k", rook: home + 3, empty: [home + 1, home + 2], pass: [1, 2] },
		{
			right: "q",
			rook: home - 4,
			empty: [home - 1, home - 2, home - 3],
			pass: [-1, -2],
		},
	];
	for (const side of sides) {
		if (!castling.includes(pieceOf(turn, side.right))) continue;
		if (board[side.rook] !== pieceOf(turn, "r")) continue;
		if (side.empty.some((i) => board[i])) continue;
		if (side.pass.some((d) => attacked(board, home + d, enemy))) continue;
		moves.push({ from: home, to: home + side.pass[1]! });
	}
	return moves;
}

const cornerRights: Record<number, string> = {
	0: "q",
	7: "k",
	56: "Q",
	63: "K",
};

/** Make `move` (assumed legal): the next position and the piece it took, if any. */
export function makeMove(position: Position, move: Move) {
	const board = [...position.board];
	const piece = board[move.from]!;
	const mover = colorOf(piece);
	const kind = kindOf(piece);
	let captured = board[move.to] ?? null;
	if (kind === "p" && !captured && position.enPassant === squareName(move.to)) {
		const behind = move.to + (mover === "white" ? 8 : -8);
		captured = board[behind] ?? null;
		board[behind] = null;
	}
	board[move.to] = move.promotion ? pieceOf(mover, move.promotion) : piece;
	board[move.from] = null;
	if (kind === "k" && Math.abs(move.to - move.from) === 2) {
		const kingside = move.to > move.from;
		const rookFrom = kingside ? move.from + 3 : move.from - 4;
		const rookTo = kingside ? move.from + 1 : move.from - 1;
		board[rookTo] = board[rookFrom] ?? null;
		board[rookFrom] = null;
	}
	let castling = position.castling;
	if (kind === "k")
		castling = castling.replace(mover === "white" ? /[KQ]/g : /[kq]/g, "");
	for (const square of [move.from, move.to]) {
		const right = cornerRights[square];
		if (right) castling = castling.replace(right, "");
	}
	const double = kind === "p" && Math.abs(move.to - move.from) === 16;
	return {
		position: {
			board,
			turn: other(mover),
			castling,
			enPassant: double ? squareName((move.from + move.to) / 2) : null,
			halfmove: kind === "p" || captured ? 0 : position.halfmove + 1,
		} satisfies Position,
		captured,
	};
}

/** Every legal move of the side to move. */
export function legalMoves(position: Position): Move[] {
	const mover = position.turn;
	return [...pseudoMoves(position), ...castlingMoves(position)].filter(
		(move) => {
			const next = makeMove(position, move).position;
			return !attacked(next.board, kingIndex(next.board, mover), other(mover));
		},
	);
}

export const uciOf = (move: Move) =>
	`${squareName(move.from)}${squareName(move.to)}${move.promotion ?? ""}`;

/** The legal move written `uci`, or null. */
export function findMove(position: Position, uci: string): Move | null {
	return legalMoves(position).find((m) => uciOf(m) === uci) ?? null;
}

/** `move` (legal in `position`) in standard algebraic notation, with `+` for check and `#` for mate. */
export function sanOf(position: Position, move: Move, legal?: Move[]): string {
	const moves = legal ?? legalMoves(position);
	const piece = position.board[move.from]!;
	const kind = kindOf(piece);
	const to = squareName(move.to);
	let text: string;
	if (kind === "k" && Math.abs(move.to - move.from) === 2)
		text = move.to > move.from ? "O-O" : "O-O-O";
	else if (kind === "p") {
		const takes =
			move.from % 8 !== move.to % 8 ? `${files[move.from % 8]}x` : "";
		text = `${takes}${to}${move.promotion ? `=${move.promotion.toUpperCase()}` : ""}`;
	} else {
		const rivals = moves.filter(
			(m) =>
				m.to === move.to &&
				m.from !== move.from &&
				position.board[m.from] === piece,
		);
		let from = "";
		if (rivals.length) {
			const from_ = squareName(move.from);
			if (rivals.every((m) => m.from % 8 !== move.from % 8)) from = from_[0]!;
			else if (
				rivals.every(
					(m) => Math.floor(m.from / 8) !== Math.floor(move.from / 8),
				)
			)
				from = from_[1]!;
			else from = from_;
		}
		const takes = position.board[move.to] ? "x" : "";
		text = `${kind.toUpperCase()}${from}${takes}${to}`;
	}
	const next = makeMove(position, move).position;
	if (inCheck(next)) text += legalMoves(next).length ? "+" : "#";
	return text;
}

/**
 * The key two positions share when they repeat: the pieces, the side to move, the castling rights and the en passant
 * square (only when a pawn can take there).
 */
export function positionKey(position: Position, legal?: Move[]): string {
	const ep =
		position.enPassant &&
		(legal ?? legalMoves(position)).some(
			(m) =>
				squareName(m.to) === position.enPassant &&
				kindOf(position.board[m.from]!) === "p",
		)
			? position.enPassant
			: "-";
	return `${position.board.map((s) => s ?? ".").join("")} ${position.turn[0]} ${position.castling || "-"} ${ep}`;
}

/** Neither side can mate with what is left: kings only, one minor piece, or bishops all on one square colour. */
export function insufficientMaterial(board: readonly Square[]): boolean {
	const minors: Array<{ kind: string; shade: number }> = [];
	for (let i = 0; i < 64; i++) {
		const piece = board[i];
		if (!piece) continue;
		const kind = kindOf(piece);
		if (kind === "k") continue;
		if (kind === "p" || kind === "r" || kind === "q") return false;
		minors.push({ kind, shade: (Math.floor(i / 8) + (i % 8)) % 2 });
	}
	if (minors.length <= 1) return true;
	return (
		minors.every((m) => m.kind === "b") &&
		minors.every((m) => m.shade === minors[0]!.shade)
	);
}

/** The position in Forsyth–Edwards Notation. */
export function fenOf(position: Position, fullmove: number): string {
	const ranks: string[] = [];
	for (let r = 0; r < 8; r++) {
		let rank = "";
		let empty = 0;
		for (let c = 0; c < 8; c++) {
			const piece = position.board[r * 8 + c];
			if (!piece) {
				empty++;
				continue;
			}
			if (empty) rank += String(empty);
			empty = 0;
			rank += piece;
		}
		ranks.push(empty ? rank + String(empty) : rank);
	}
	return `${ranks.join("/")} ${position.turn[0]} ${position.castling || "-"} ${position.enPassant ?? "-"} ${position.halfmove} ${fullmove}`;
}
