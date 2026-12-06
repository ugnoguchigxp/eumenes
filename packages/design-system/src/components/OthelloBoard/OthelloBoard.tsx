import { cn } from "../../utils/cn";
import { Button } from "../Button";
import "./OthelloBoard.css";

export type OthelloDisc = "black" | "white";
export type OthelloSide = "user" | "ai";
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
	onMove?: (cell: string) => void;
	onStart?: (userColor: OthelloDisc) => void;
	className?: string;
};

const columns = "abcdefgh";
const colorName = (disc: OthelloDisc) => (disc === "black" ? "黒" : "白");
const other = (disc: OthelloDisc): OthelloDisc =>
	disc === "black" ? "white" : "black";

export function describeNotice(notice: OthelloNotice) {
	const who = notice.by === "user" ? "あなた" : "AI";
	return notice.kind === "pass"
		? `${who}は置ける場所がないため、パスしました`
		: `${who}が ${notice.cell} に置き、${notice.flipped}枚返しました`;
}

function statusText({
	status,
	result,
	busy,
	legalMoves,
}: Pick<OthelloBoardProps, "status" | "result" | "busy" | "legalMoves">) {
	if (status === "over" && result)
		return result.winner === "draw"
			? `引き分けです（${result.user}対${result.ai}）`
			: result.winner === "user"
				? `あなたの勝ちです（${result.user}対${result.ai}）`
				: `AIの勝ちです（${result.user}対${result.ai}）`;
	if (busy) return "AIが考えています…";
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
	onMove,
	onStart,
	className,
}: OthelloBoardProps) {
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
							AI（{colorName(other(userColor))}）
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
				{statusText({ status, result, busy, legalMoves })}
			</p>
			{recent.length > 0 && (
				<ul className="othello-board-recent" aria-label="直前の手">
					{recent.map((notice, i) => (
						<li key={i} data-by={notice.by} data-kind={notice.kind}>
							{describeNotice(notice)}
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
			{onStart && (
				<div className="othello-board-actions">
					<Button
						type="button"
						variant={status === "over" ? "default" : "outline"}
						disabled={busy}
						onClick={() => onStart("black")}
					>
						黒（先手）で新しい対局
					</Button>
					<Button
						type="button"
						variant="outline"
						disabled={busy}
						onClick={() => onStart("white")}
					>
						白（後手）で新しい対局
					</Button>
				</div>
			)}
		</section>
	);
}
