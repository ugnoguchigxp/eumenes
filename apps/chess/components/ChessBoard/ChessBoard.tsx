import { cn, Button, RadioButtonGroup } from "@eumenes/design-system";
import { useState } from "react";
import "./ChessBoard.css";

export type ChessColor = "white" | "black";
/** A piece in FEN letters: upper case white, lower case black. */
export type ChessPiece =
	"K" | "Q" | "R" | "B" | "N" | "P" | "k" | "q" | "r" | "b" | "n" | "p";
export type ChessSide = "user" | "ai";
/** Who plays the other side: the search AI or the conversation. */
export type ChessOpponent = "search" | "conversation";
export type ChessNotice = { by: ChessSide; san: string };
export type ChessEnd =
	"checkmate" | "stalemate" | "insufficient" | "fifty" | "repetition";

export type ChessBoardProps = {
	title?: string;
	/** 64 squares, a8 (top left from white's side) first, h1 last. */
	board: readonly (ChessPiece | null)[];
	userColor: ChessColor;
	status: "playing" | "over";
	/** The side to move (null once the game is over). */
	turn?: ChessSide | null;
	/** The side to move is in check. */
	check?: boolean;
	/** The user's legal moves (empty unless it is the user's turn). */
	legalMoves: readonly { uci: string; san: string }[];
	lastMove?: { by: ChessSide; from: string; to: string; san: string } | null;
	/** What happened since the user's last move, oldest first. */
	recent?: readonly ChessNotice[];
	/** Every move of the game in standard algebraic notation, white's first. */
	moves?: readonly string[];
	/** The pieces each side has taken. */
	captured?: { user: readonly ChessPiece[]; ai: readonly ChessPiece[] };
	result?: { winner: ChessSide | "draw"; reason: ChessEnd } | null;
	/** The host is waiting for the move (and the AI's answer) to be saved. */
	busy?: boolean;
	message?: string;
	/** Who plays the other side of this game (default: the search AI). */
	opponent?: ChessOpponent;
	/** Display name for the conversation opponent (default: "Eumenes"). */
	agentName?: string;
	/** The conversation's turn: it is choosing, or its last attempt chose no move. */
	opponentState?: "thinking" | "stalled" | null;
	/** A move in UCI (`e2e4`, `e7e8q`). */
	onMove?: (uci: string) => void;
	onStart?: (userColor: ChessColor, opponent: ChessOpponent) => void;
	/** Ask the conversation again for the move it could not choose. */
	onRetryOpponent?: () => void;
	className?: string;
};

const DEFAULT_AGENT_NAME = "Eumenes";

function opponentLabel(opponent: ChessOpponent = "search", agentName?: string) {
	return opponent === "conversation"
		? agentName?.trim() || DEFAULT_AGENT_NAME
		: "AI";
}
const files = "abcdefgh";
const colorName = (color: ChessColor) => (color === "white" ? "白" : "黒");
const other = (color: ChessColor): ChessColor =>
	color === "white" ? "black" : "white";
const pieceColor = (piece: ChessPiece): ChessColor =>
	piece === piece.toUpperCase() ? "white" : "black";
const pieceNames: Record<string, string> = {
	k: "キング",
	q: "クイーン",
	r: "ルーク",
	b: "ビショップ",
	n: "ナイト",
	p: "ポーン",
};
// The solid glyphs for both colours (coloured by CSS), shown as text rather than emoji.
const glyphs: Record<string, string> = {
	k: "♚︎",
	q: "♛︎",
	r: "♜︎",
	b: "♝︎",
	n: "♞︎",
	p: "♟︎",
};
const endNames: Record<Exclude<ChessEnd, "checkmate">, string> = {
	stalemate: "ステイルメイト",
	insufficient: "駒不足",
	fifty: "50手ルール",
	repetition: "同一局面3回",
};
const squareName = (index: number) =>
	`${files[index % 8]}${8 - Math.floor(index / 8)}`;
const promotions = [
	{ piece: "q", name: "クイーン" },
	{ piece: "r", name: "ルーク" },
	{ piece: "b", name: "ビショップ" },
	{ piece: "n", name: "ナイト" },
] as const;

export function describeNotice(
	notice: ChessNotice,
	opponent: ChessOpponent = "search",
	agentName?: string,
) {
	const who =
		notice.by === "user" ? "あなた" : opponentLabel(opponent, agentName);
	return `${who}: ${notice.san}`;
}

function statusText({
	status,
	result,
	busy,
	check,
	opponent = "search",
	opponentState,
	agentName,
}: Pick<
	ChessBoardProps,
	| "status"
	| "result"
	| "busy"
	| "check"
	| "opponent"
	| "opponentState"
	| "agentName"
>) {
	const name = opponentLabel(opponent, agentName);
	if (status === "over" && result) {
		if (result.reason === "checkmate")
			return result.winner === "user"
				? "チェックメイト。あなたの勝ちです"
				: `チェックメイト。${name}の勝ちです`;
		return `引き分けです（${endNames[result.reason]}）`;
	}
	if (opponentState === "stalled") return `${name}が手を決められませんでした`;
	if (opponentState === "thinking") return `${name}が考えています…`;
	// Against the conversation, a write in flight is only the user's own move or request.
	if (busy)
		return opponent === "search" ? "AIが考えています…" : "送っています…";
	return check ? "チェックされています。あなたの番です" : "あなたの番です";
}

function Piece({ piece }: { piece: ChessPiece }) {
	return (
		<span className="chess-piece" data-color={pieceColor(piece)} aria-hidden>
			{glyphs[piece.toLowerCase()]}
		</span>
	);
}

const squareIndexOf = (square: string) =>
	(8 - Number(square[1])) * 8 + files.indexOf(square[0]!);

function MoveList({ moves }: { moves: readonly string[] }) {
	const rows: Array<{ n: number; white: string; black?: string }> = [];
	for (let i = 0; i < moves.length; i += 2)
		rows.push({ n: i / 2 + 1, white: moves[i]!, black: moves[i + 1] });
	return (
		<ol className="chess-board-moves" aria-label="棋譜">
			{rows.map((row) => (
				<li key={row.n}>
					<span className="chess-board-move-number">{row.n}.</span>
					<span>{row.white}</span>
					<span>{row.black ?? ""}</span>
				</li>
			))}
		</ol>
	);
}

export function ChessBoard({
	title = "チェス",
	board,
	userColor,
	status,
	turn = null,
	check = false,
	legalMoves,
	lastMove,
	recent = [],
	moves = [],
	captured = { user: [], ai: [] },
	result,
	busy = false,
	message,
	opponent = "search",
	agentName,
	opponentState = null,
	onMove,
	onStart,
	onRetryOpponent,
	className,
}: ChessBoardProps) {
	const [nextOpponent, setNextOpponent] = useState<ChessOpponent>(opponent);
	const [selected, setSelected] = useState<string | null>(null);
	const [promotion, setPromotion] = useState<string | null>(null);
	// A new board (a move made, a new game) drops the selection and promotion choice made on the earlier one.
	const boardKey = `${status}:${moves.length}:${board.join(",")}`;
	const [shownBoard, setShownBoard] = useState(boardKey);
	if (shownBoard !== boardKey) {
		setShownBoard(boardKey);
		setSelected(null);
		setPromotion(null);
	}
	const playable = status === "playing" && !busy && !!onMove;
	const movable = new Set(legalMoves.map((m) => m.uci.slice(0, 2)));
	const targets = new Set(
		selected && playable
			? legalMoves
					.filter((m) => m.uci.startsWith(selected))
					.map((m) => m.uci.slice(2, 4))
			: [],
	);
	// A selection or promotion choice left from an earlier board no longer applies.
	const active =
		selected && playable && movable.has(selected) ? selected : null;
	// A pawn moving to another file always takes, also onto the empty square of an en passant capture.
	const activePawn =
		!!active && board[squareIndexOf(active)]?.toLowerCase() === "p";
	// The king in check belongs to the side to move (the mated side once the game is over).
	const checkedSide: ChessSide | null =
		turn ??
		(result?.reason === "checkmate"
			? result.winner === "user"
				? "ai"
				: "user"
			: null);
	const checkedColor =
		checkedSide === "user" ? userColor : checkedSide ? other(userColor) : null;
	const checkedKing =
		check && checkedColor
			? board.indexOf(checkedColor === "white" ? "K" : "k")
			: -1;
	// The user's side at the bottom: black sees the board turned round.
	const order = Array.from({ length: 64 }, (_, i) =>
		userColor === "white" ? i : 63 - i,
	);
	function choose(square: string) {
		if (!playable) return;
		const piece = board[squareIndexOf(square)];
		if (active && targets.has(square)) {
			const uci = `${active}${square}`;
			const options = legalMoves.filter((m) => m.uci.startsWith(uci));
			if (options.length > 1) {
				setPromotion(uci);
				return;
			}
			setSelected(null);
			onMove?.(options[0]!.uci);
			return;
		}
		setPromotion(null);
		setSelected(
			piece && movable.has(square) && square !== active ? square : null,
		);
	}
	function label(index: number) {
		const square = squareName(index);
		const piece = board[index];
		const name = piece
			? `${colorName(pieceColor(piece))}の${pieceNames[piece.toLowerCase()]}`
			: "空き";
		if (active && targets.has(square))
			return `${square} ${name}、ここへ動かせます`;
		if (playable && movable.has(square)) return `${square} ${name}、動かせます`;
		return `${square} ${name}`;
	}
	const fileLabels = userColor === "white" ? [...files] : [...files].reverse();
	const rankLabels = Array.from({ length: 8 }, (_, r) =>
		userColor === "white" ? 8 - r : r + 1,
	);
	return (
		<section
			className={cn("chess-board", className)}
			aria-label={title}
			aria-busy={busy}
			data-status={status}
		>
			<header className="chess-board-header">
				<h2>{title}</h2>
				<dl className="chess-board-players">
					<div>
						<dt>あなた（{colorName(userColor)}）</dt>
						<dd aria-label="あなたが取った駒">
							{captured.user.map((p, i) => (
								<Piece key={i} piece={p} />
							))}
						</dd>
					</div>
					<div>
						<dt>
							{opponentLabel(opponent, agentName)}（
							{colorName(other(userColor))}）
						</dt>
						<dd aria-label={`${opponentLabel(opponent, agentName)}が取った駒`}>
							{captured.ai.map((p, i) => (
								<Piece key={i} piece={p} />
							))}
						</dd>
					</div>
				</dl>
			</header>
			<p
				className="chess-board-status"
				role="status"
				data-winner={result?.winner}
				data-check={check && status === "playing"}
			>
				{statusText({
					status,
					result,
					busy,
					check,
					opponent,
					opponentState,
					agentName,
				})}
			</p>
			{recent.length > 0 && (
				<p className="chess-board-recent" aria-label="直前の手">
					{recent
						.map((n) => describeNotice(n, opponent, agentName))
						.join(" → ")}
				</p>
			)}
			<div className="chess-board-body">
				<div className="chess-board-frame">
					<div className="chess-board-files" aria-hidden="true">
						{fileLabels.map((f) => (
							<span key={f}>{f}</span>
						))}
					</div>
					<div className="chess-board-ranks" aria-hidden="true">
						{rankLabels.map((r) => (
							<span key={r}>{r}</span>
						))}
					</div>
					<div className="chess-board-grid" role="group" aria-label="盤面">
						{order.map((index) => {
							const square = squareName(index);
							const piece = board[index];
							const dark = (Math.floor(index / 8) + (index % 8)) % 2 === 1;
							const target = !!active && targets.has(square);
							return (
								<button
									key={square}
									type="button"
									className="chess-square"
									aria-label={label(index)}
									aria-pressed={active === square}
									data-square={square}
									data-dark={dark}
									data-target={target}
									data-capture={
										target &&
										(!!piece || (activePawn && square[0] !== active![0]))
									}
									data-last={
										lastMove?.from === square || lastMove?.to === square
									}
									data-check={index === checkedKing}
									disabled={!playable || (!target && !movable.has(square))}
									onClick={() => choose(square)}
								>
									{piece && <Piece piece={piece} />}
								</button>
							);
						})}
					</div>
				</div>
				{moves.length > 0 && <MoveList moves={moves} />}
			</div>
			{promotion && active && (
				<div
					className="chess-board-promotion"
					role="group"
					aria-label="成る駒を選ぶ"
				>
					{promotions.map((p) => (
						<Button
							key={p.piece}
							type="button"
							variant="outline"
							onClick={() => {
								setPromotion(null);
								setSelected(null);
								onMove?.(`${promotion}${p.piece}`);
							}}
						>
							{p.name}
						</Button>
					))}
					<Button
						type="button"
						variant="ghost"
						onClick={() => setPromotion(null)}
					>
						やめる
					</Button>
				</div>
			)}
			{message && (
				<output className="chess-board-message" aria-live="polite">
					{message}
				</output>
			)}
			{opponentState === "stalled" && onRetryOpponent && (
				<div className="chess-board-actions">
					<Button type="button" disabled={busy} onClick={onRetryOpponent}>
						もう一度考えてもらう
					</Button>
				</div>
			)}
			{onStart && (
				<div className="chess-board-start">
					<RadioButtonGroup
						label="新しい対局の相手"
						options={[
							{ value: "search", label: "AI（探索）" },
							{
								value: "conversation",
								label: opponentLabel("conversation", agentName),
							},
						]}
						value={nextOpponent}
						onValueChange={(value) => setNextOpponent(value as ChessOpponent)}
						disabled={busy}
					/>
					<div className="chess-board-actions">
						<Button
							type="button"
							variant={status === "over" ? "default" : "outline"}
							disabled={busy}
							onClick={() => onStart("white", nextOpponent)}
						>
							白（先手）で新しい対局
						</Button>
						<Button
							type="button"
							variant="outline"
							disabled={busy}
							onClick={() => onStart("black", nextOpponent)}
						>
							黒（後手）で新しい対局
						</Button>
					</div>
				</div>
			)}
		</section>
	);
}
