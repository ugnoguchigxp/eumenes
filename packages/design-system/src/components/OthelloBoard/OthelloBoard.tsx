import { useState } from "react";
import { cn } from "../../utils/cn";
import { Button } from "../Button";
import { RadioButtonGroup } from "../RadioButtonGroup";
import "./OthelloBoard.css";

export type OthelloDisc = "black" | "white";
export type OthelloSide = "user" | "ai";
/** Who plays the other side: the search AI or the conversation. */
export type OthelloOpponent = "search" | "conversation";
export type OthelloNotice =
	| { by: OthelloSide; kind: "move"; cell: string; flipped: number }
	| { by: OthelloSide; kind: "pass" };

export type OthelloBoardProps = {
	title?: string;
	/** 64 cells, row 1 (top) first, columns a–h left to right. */
	board: readonly (OthelloDisc | null)[];
	userColor: OthelloDisc;
	status: "playing" | "over";
	/** Cells the user may place on now (empty unless it is the user's turn). */
	legalMoves: readonly string[];
	lastMove?: { by: OthelloSide; cell: string } | null;
	/** Discs turned by the last move. */
	flipped?: readonly string[];
	counts: { user: number; ai: number };
	/** What happened since the user's last action, oldest first. */
	recent?: readonly OthelloNotice[];
	result?: { winner: OthelloSide | "draw"; user: number; ai: number } | null;
	/** The host is waiting for the move (and the AI's answer) to be saved. */
	busy?: boolean;
	message?: string;
	/** Who plays the other side of this game (default: the search AI). */
	opponent?: OthelloOpponent;
	/** Display name for the conversation opponent (default: "Eumenes"). */
	agentName?: string;
	/** The conversation's turn: it is choosing, or its last attempt chose no move. */
	opponentState?: "thinking" | "stalled" | null;
	onMove?: (cell: string) => void;
	onStart?: (userColor: OthelloDisc, opponent: OthelloOpponent) => void;
	/** Ask the conversation again for the move it could not choose. */
	onRetryOpponent?: () => void;
	className?: string;
};

const DEFAULT_AGENT_NAME = "Eumenes";

function opponentLabel(
	opponent: OthelloOpponent = "search",
	agentName?: string,
) {
	return opponent === "conversation"
		? agentName?.trim() || DEFAULT_AGENT_NAME
		: "AI";
}

const columns = "abcdefgh";
const colorName = (disc: OthelloDisc) => (disc === "black" ? "黒" : "白");
const other = (disc: OthelloDisc): OthelloDisc =>
	disc === "black" ? "white" : "black";

export function describeNotice(
	notice: OthelloNotice,
	opponent: OthelloOpponent = "search",
	agentName?: string,
) {
	const who =
		notice.by === "user" ? "あなた" : opponentLabel(opponent, agentName);
	return notice.kind === "pass"
		? `${who}は置ける場所がないため、パスしました`
		: `${who}が ${notice.cell} に置き、${notice.flipped}枚返しました`;
}

function statusText({
	status,
	result,
	busy,
	legalMoves,
	opponent = "search",
	opponentState,
	agentName,
}: Pick<
	OthelloBoardProps,
	| "status"
	| "result"
	| "busy"
	| "legalMoves"
	| "opponent"
	| "opponentState"
	| "agentName"
>) {
	const name = opponentLabel(opponent, agentName);
	if (status === "over" && result)
		return result.winner === "draw"
			? `引き分けです（${result.user}対${result.ai}）`
			: result.winner === "user"
				? `あなたの勝ちです（${result.user}対${result.ai}）`
				: `${name}の勝ちです（${result.user}対${result.ai}）`;
	if (opponentState === "stalled") return `${name}が手を決められませんでした`;
	if (opponentState === "thinking") return `${name}が考えています…`;
	// Against the conversation, a write in flight is only the user's own move or request.
	if (busy)
		return opponent === "search" ? "AIが考えています…" : "送っています…";
	return `あなたの番です。置ける場所は${legalMoves.length}か所です`;
}

export function OthelloBoard({
	title = "オセロ",
	board,
	userColor,
	status,
	legalMoves,
	lastMove,
	flipped = [],
	counts,
	recent = [],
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
}: OthelloBoardProps) {
	const [nextOpponent, setNextOpponent] = useState<OthelloOpponent>(opponent);
	const legal = new Set(legalMoves);
	const turned = new Set(flipped);
	const playable = status === "playing" && !busy && !!onMove;
	return (
		<section
			className={cn("othello-board", className)}
			aria-label={title}
			aria-busy={busy}
			data-status={status}
		>
			<header className="othello-board-header">
				<h2>{title}</h2>
				<dl className="othello-board-score">
					<div>
						<dt>
							<span className="othello-disc" data-color={userColor} />
							あなた（{colorName(userColor)}）
						</dt>
						<dd>{counts.user}</dd>
					</div>
					<div>
						<dt>
							<span className="othello-disc" data-color={other(userColor)} />
							{opponentLabel(opponent, agentName)}（
							{colorName(other(userColor))}）
						</dt>
						<dd>{counts.ai}</dd>
					</div>
				</dl>
			</header>
			<p
				className="othello-board-status"
				role="status"
				data-winner={result?.winner}
			>
				{statusText({
					status,
					result,
					busy,
					legalMoves,
					opponent,
					opponentState,
					agentName,
				})}
			</p>
			{recent.length > 0 && (
				<ul className="othello-board-recent" aria-label="直前の手">
					{recent.map((notice, i) => (
						<li key={i} data-by={notice.by} data-kind={notice.kind}>
							{describeNotice(notice, opponent, agentName)}
						</li>
					))}
				</ul>
			)}
			<div className="othello-board-frame">
				<div className="othello-board-columns" aria-hidden="true">
					{[...columns].map((c) => (
						<span key={c}>{c}</span>
					))}
				</div>
				<div className="othello-board-rows" aria-hidden="true">
					{Array.from({ length: 8 }, (_, r) => (
						<span key={r}>{r + 1}</span>
					))}
				</div>
				<div className="othello-board-grid" role="group" aria-label="盤面">
					{board.map((disc, i) => {
						const cell = `${columns[i % 8]}${Math.floor(i / 8) + 1}`;
						const canPlace = legal.has(cell);
						const label = disc
							? `${cell} ${colorName(disc)}`
							: canPlace
								? `${cell} 置けます`
								: `${cell} 空き`;
						return (
							<button
								key={cell}
								type="button"
								className="othello-cell"
								aria-label={label}
								data-cell={cell}
								data-legal={canPlace && status === "playing"}
								data-last={lastMove?.cell === cell}
								data-flipped={turned.has(cell)}
								disabled={!playable || !canPlace}
								onClick={() => onMove?.(cell)}
							>
								{disc && <span className="othello-disc" data-color={disc} />}
							</button>
						);
					})}
				</div>
			</div>
			{message && (
				<output className="othello-board-message" aria-live="polite">
					{message}
				</output>
			)}
			{opponentState === "stalled" && onRetryOpponent && (
				<div className="othello-board-actions">
					<Button type="button" disabled={busy} onClick={onRetryOpponent}>
						もう一度考えてもらう
					</Button>
				</div>
			)}
			{onStart && (
				<div className="othello-board-start">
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
						onValueChange={(value) => setNextOpponent(value as OthelloOpponent)}
						disabled={busy}
					/>
					<div className="othello-board-actions">
						<Button
							type="button"
							variant={status === "over" ? "default" : "outline"}
							disabled={busy}
							onClick={() => onStart("black", nextOpponent)}
						>
							黒（先手）で新しい対局
						</Button>
						<Button
							type="button"
							variant="outline"
							disabled={busy}
							onClick={() => onStart("white", nextOpponent)}
						>
							白（後手）で新しい対局
						</Button>
					</div>
				</div>
			)}
		</section>
	);
}
