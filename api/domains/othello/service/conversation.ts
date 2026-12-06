import type {
	Cell,
	Disc,
	OthelloBoardData,
	OthelloNotice,
	Side,
} from "../contracts";
import type { OpponentChoice } from "./game";

/** What the Web reported of the Othello screen when the user sent: its phase and the game revision it drew. */
export type OthelloScreenReport = {
	phase: "loading" | "ready" | "blocked" | "error";
	contentRevision?: number;
};

const columns = "abcdefgh";
const marks = { black: "●", white: "○" } as const;
const colourName = { black: "黒", white: "白" } as const;
/** The other side's name: the search AI, or the conversation itself (the reader of these lines). */
const sideNames = (data: Pick<OthelloBoardData, "opponent">) =>
	({
		user: "利用者",
		ai: data.opponent === "conversation" ? "あなた" : "AI",
	}) satisfies Record<Side, string>;
const corners = ["a1", "h1", "a8", "h8"] as const;

function cellAt(board: readonly Cell[], name: string): Cell {
	return board[(Number(name[1]) - 1) * 8 + columns.indexOf(name[0]!)] ?? null;
}

function notice(n: OthelloNotice, sideName: Record<Side, string>): string {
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

const NO_READ_LEGAL_MOVES =
	"利用者の置ける場所は画面に表示されているため、読み上げたり列挙したりしない。";

/** The board lines drawn by fixed rules from the saved game; `head` opens them. */
function boardLines(
	data: OthelloBoardData,
	head: string,
	options: { includeLegalMoves?: boolean } = {},
): string[] {
	const includeLegalMoves = options.includeLegalMoves ?? true;
	const ai = data.userColor === "black" ? "white" : "black";
	const sideName = sideNames(data);
	const legend =
		data.opponent === "conversation"
			? `${colourName[data.userColor]}${marks[data.userColor]}が利用者、${colourName[ai]}${marks[ai]}があなた（この対局の利用者の相手）`
			: `${colourName[data.userColor]}${marks[data.userColor]}が利用者、${colourName[ai]}${marks[ai]}がAI（オセロ画面の探索AI。会話のあなたは利用者の側で、頼まれたときだけ利用者の石を置く）`;
	const rows = Array.from(
		{ length: 8 },
		(_, row) =>
			`${row + 1}: ${data.board
				.slice(row * 8, row * 8 + 8)
				.map((cell) => (cell ? marks[cell] : "・"))
				.join(" ")}`,
	);
	const progress = `手数 ${data.moveCount}、石の数 利用者 ${data.counts.user}・${sideName.ai} ${data.counts.ai}`;
	const turn = data.result
		? `終局: ${
				data.result.winner === "draw"
					? "引き分け"
					: `${sideName[data.result.winner]}の勝ち`
			}（利用者 ${data.result.user}・${sideName.ai} ${data.result.ai}）`
		: data.opponentState === "thinking"
			? "あなたの番（手を選んでいるところ）"
			: data.opponentState === "stalled"
				? "あなたの番（前回は手を決められなかった。利用者が画面で頼み直すと、もう一度選ぶ）"
				: includeLegalMoves
					? `利用者の番。置ける場所 ${data.legalMoves.length}か所（${data.legalMoves.join(" ")}）。置ける場所は画面に表示済みのため、利用者に聞かれない限り読み上げない`
					: "利用者の番";
	const owner = (cell: Cell) =>
		cell === null ? "空" : cell === data.userColor ? "利用者" : sideName.ai;
	return [
		`オセロの盤面（${head} 版${data.revision}。列a–hは左から、行1–8は上から。${legend}、・は空き）`,
		"列: a b c d e f g h",
		...rows,
		`${progress}。${turn}`,
		data.recent.length
			? `直前の流れ: ${data.recent.map((n) => notice(n, sideName)).join(" → ")}`
			: "直前の流れ: まだ誰も置いていない",
		...(data.lastMove
			? [
					`最後の手: ${sideName[data.lastMove.by]}が ${data.lastMove.cell} に置き、返った石 ${data.flipped.length}枚（${data.flipped.join(" ")}）`,
				]
			: []),
		`角: ${corners.map((c) => `${c} ${owner(cellAt(data.board, c))}`).join("、")}`,
	];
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
	return boardLines(data, "送信時の画面と同じ保存済みの対局", {
		includeLegalMoves: true,
	});
}

/** What the user did on the screen, as the notice to the conversation that has the screen open names it. */
export type ScreenAction =
	{ kind: "moved"; cell: string } | { kind: "started"; userColor: Disc };

function screenNoticeInstruction(
	data: OthelloBoardData,
	action: ScreenAction,
): string {
	if (data.opponent === "conversation") {
		if (action.kind === "started") {
			return `この対局の相手はあなたです。利用者に、対局を始める挨拶を一、二文で伝えてください。${NO_READ_LEGAL_MOVES}この通知への返事では石を置かない。`;
		}
		if (data.result !== null) {
			return "この対局の相手はあなたです。利用者に、終局の結果について一、二文で伝えてください。この通知への返事では石を置かない。";
		}
		return `この対局の相手はあなたです。あなたに置ける場所がなくパスになったことと盤面について、利用者に一、二文で伝えてください。${NO_READ_LEGAL_MOVES}この通知への返事では石を置かない。`;
	}
	if (action.kind === "started") {
		return `利用者に、新しい対局の開始について一、二文で反応してください。${NO_READ_LEGAL_MOVES}この通知への返事では石を置かない。`;
	}
	if (data.result !== null) {
		return "利用者に、終局の結果について一、二文で反応してください。この通知への返事では石を置かない。";
	}
	return `利用者に、この手と盤面について一、二文で反応してください。${NO_READ_LEGAL_MOVES}この通知への返事では石を置かない。`;
}

/**
 * The notice the conversation gets when the user moved or started a game on the screen: what was done, the saved
 * board after the AI's replies, and how to answer it (no move of its own: a notice acts for no one present).
 */
export function screenNotice(
	data: OthelloBoardData,
	action: ScreenAction,
): string {
	const against = data.opponent === "conversation" ? "。相手はあなた" : "";
	const done =
		action.kind === "moved"
			? `利用者がオセロの画面で ${action.cell} に置いた`
			: `利用者がオセロの画面で新しい対局を始めた（利用者は${colourName[action.userColor]}${action.userColor === "black" ? "・先手" : "・後手"}${against}）`;
	return [
		`【通知】${done}（対局 版${data.revision}）。`,
		...boardLines(data, "保存済みの対局", { includeLegalMoves: false }),
		screenNoticeInstruction(data, action),
	].join("\n");
}

/** Why a move the conversation asked for was not made, in the words the conversation answers with. */
const refusals: Record<
	string,
	(input: { cell: string; revision: number }, data: OthelloBoardData) => string
> = {
	revision_conflict: (input, data) =>
		`盤面が版${input.revision}から版${data.revision}に進んでいる（利用者が画面で打ったか、新しい対局が始まったか、前に頼んだ手がもう置かれている）。置き直さず、最新の盤面で利用者に確かめる`,
	othello_illegal_move: (input) =>
		`${input.cell} には置けない（空きマスでないか、相手の石を挟めない）。置ける場所から選ぶ`,
	othello_not_user_turn: () => "今は利用者の番ではない",
	othello_game_over: () => "この対局は終わっている。新しい対局は画面で始める",
	othello_not_available_against_you: () =>
		"この対局の相手はあなた。相手のあなたが利用者の石を置くことはできない。利用者に画面で置いてもらう",
};

/** The codes a move the conversation asked for may be refused with; anything else is a failure. */
export const playRefusals: ReadonlySet<string> = new Set(Object.keys(refusals));

/**
 * The answer to a move the conversation made for the user: the move and the saved board after the AI's replies,
 * or why no disc was placed and the saved board as it is.
 */
export function playAnswer(
	input: { cell: string; revision: number },
	data: OthelloBoardData,
	refused?: string,
): string {
	const head = refused
		? `石を置いていない: ${refusals[refused]!(input, data)}。`
		: `利用者の石を ${input.cell} に置いた（版${input.revision}→版${data.revision}）。`;
	return [
		head,
		...boardLines(data, "保存済みの対局", { includeLegalMoves: false }),
		...(data.result === null ? [NO_READ_LEGAL_MOVES] : []),
	].join("\n");
}

/** The board as the conversation reads it on request: the saved game, which the screen may or may not show. */
export function boardAnswer(data: OthelloBoardData): string {
	return boardLines(data, "保存済みの対局（画面の表示とは限らない）", {
		includeLegalMoves: true,
	}).join("\n");
}

/**
 * What the conversation chooses its move from, when it plays the other side: the board from its side and each legal
 * move with the facts that follow from the rules. Its choice is one of `choices`.
 */
export function opponentTask(
	data: OthelloBoardData,
	choices: readonly OpponentChoice[],
): string {
	return [
		...boardLines(data, "保存済みの対局", { includeLegalMoves: false }),
		`あなたの置ける場所 ${choices.length}か所:`,
		...choices.map((c) => {
			const notes = [
				`返る石 ${c.flipped}枚`,
				...(c.corner ? ["角"] : []),
				...(c.adjacentToEmptyCorner ? ["空きの角の隣"] : []),
				`置いた後に利用者が置ける場所 ${c.userMoves}か所`,
				...(c.userCanTakeCorner ? ["次に利用者が角を取れる"] : []),
			];
			return `- ${c.cell}: ${notes.join("、")}`;
		}),
	].join("\n");
}

/**
 * The notice after the conversation's move: what the user did before it, the move it chose with the note it wrote
 * when choosing, and the saved board after it (and any passes).
 */
export function opponentNotice(data: OthelloBoardData, remark: string): string {
	const sideName = sideNames(data);
	const moves = data.recent.map((n) => notice(n, sideName)).join(" → ");
	const instruction =
		data.result !== null
			? "利用者に、あなたが置いた手と終局の結果を一、二文で伝えてください。この通知への返事では石を置かない。"
			: "利用者に、あなたが置いた手を一、二文で伝えてください。利用者の置ける場所は画面に表示されているため、利用者がどこに置けるかは読み上げたり列挙したりしない。この通知への返事では石を置かない。";
	return [
		`【通知】オセロの対局（相手はあなた）で、あなたの手が盤面に置かれた（対局 版${data.revision}）。流れ: ${moves}。`,
		`あなたが手を選んだときのメモ: ${remark}`,
		...boardLines(data, "保存済みの対局", { includeLegalMoves: false }),
		instruction,
	].join("\n");
}
