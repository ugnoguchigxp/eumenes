import type { Cell, OthelloBoardData, OthelloNotice } from "../contracts";

/** What the Web reported of the Othello screen when the user sent: its phase and the game revision it drew. */
export type OthelloScreenReport = {
	phase: "loading" | "ready" | "blocked" | "error";
	contentRevision?: number;
};

const columns = "abcdefgh";
const marks = { black: "●", white: "○" } as const;
const colourName = { black: "黒", white: "白" } as const;
const sideName = { user: "利用者", ai: "AI" } as const;
const corners = ["a1", "h1", "a8", "h8"] as const;

function cellAt(board: readonly Cell[], name: string): Cell {
	return board[(Number(name[1]) - 1) * 8 + columns.indexOf(name[0]!)] ?? null;
}

function notice(n: OthelloNotice): string {
	return n.kind === "pass"
		? `${sideName[n.by]}がパス`
		: `${sideName[n.by]}が ${n.cell} に置き${n.flipped}枚返した`;
}

/** Why the board is not given: the screen did not draw the saved game the conversation would read. */
function unconfirmed(
	data: OthelloBoardData,
	screen: OthelloScreenReport,
): string | null {
	if (screen.phase === "loading") return "画面が盤面を読み込み中";
	if (screen.phase !== "ready") return "画面が盤面を表示できていない";
	if (screen.contentRevision === undefined)
		return "画面が表示中の盤面の版を送っていない（最新の盤面の読込に失敗した可能性）";
	if (screen.contentRevision !== data.revision)
		return `画面に表示中の盤面（版${screen.contentRevision}）と保存された対局（版${data.revision}）が一致しない。画面の更新中か古い表示`;
	return null;
}

/**
 * The game as the conversation may know it when the user sent: drawn by fixed rules from the saved game, and given
 * only when the screen drew that same revision. Otherwise one line says the board was not received and why, so the
 * agent never talks as if it saw a board it did not get.
 */
export function conversationFacts(
	data: OthelloBoardData,
	screen: OthelloScreenReport,
): string[] {
	const reason = unconfirmed(data, screen);
	if (reason)
		return [
			`オセロの盤面は受け取れていない（${reason}）。盤面・石の数・直前の手は分からない`,
		];
	const ai = data.userColor === "black" ? "white" : "black";
	const legend = `${colourName[data.userColor]}${marks[data.userColor]}が利用者、${colourName[ai]}${marks[ai]}がAI（オセロ画面の探索AI。会話のあなたが打つのではない）`;
	const rows = Array.from(
		{ length: 8 },
		(_, row) =>
			`${row + 1}: ${data.board
				.slice(row * 8, row * 8 + 8)
				.map((cell) => (cell ? marks[cell] : "・"))
				.join(" ")}`,
	);
	const progress = `手数 ${data.moveCount}、石の数 利用者 ${data.counts.user}・AI ${data.counts.ai}`;
	const turn = data.result
		? `終局: ${
				data.result.winner === "draw"
					? "引き分け"
					: `${sideName[data.result.winner]}の勝ち`
			}（利用者 ${data.result.user}・AI ${data.result.ai}）`
		: `利用者の番。置ける場所 ${data.legalMoves.length}か所（${data.legalMoves.join(" ")}）`;
	const owner = (cell: Cell) =>
		cell === null ? "空" : cell === data.userColor ? "利用者" : "AI";
	return [
		`オセロの盤面（送信時の画面と同じ保存済みの対局 版${data.revision}。列a–hは左から、行1–8は上から。${legend}、・は空き）`,
		"列: a b c d e f g h",
		...rows,
		`${progress}。${turn}`,
		data.recent.length
			? `直前の流れ: ${data.recent.map(notice).join(" → ")}`
			: "直前の流れ: まだ誰も置いていない",
		...(data.lastMove
			? [
					`最後の手: ${sideName[data.lastMove.by]}が ${data.lastMove.cell} に置き、返った石 ${data.flipped.length}枚（${data.flipped.join(" ")}）`,
				]
			: []),
		`角: ${corners.map((c) => `${c} ${owner(cellAt(data.board, c))}`).join("、")}`,
	];
}
