import type {
	ChessBoardData,
	ChessNotice,
	Color,
	Outcome,
	Piece,
	Side,
} from "../contracts";
import type { OpponentChoice } from "./game";

/** What the Web reported of the chess screen when the user sent: its phase and the game revision it drew. */
export type ChessScreenReport = {
	phase: "loading" | "ready" | "blocked" | "error";
	contentRevision?: number;
};

const colourName = { white: "白", black: "黒" } as const;
const pieceNames: Record<string, string> = {
	k: "キング",
	q: "クイーン",
	r: "ルーク",
	b: "ビショップ",
	n: "ナイト",
	p: "ポーン",
};
const reasons: Record<Exclude<Outcome["kind"], "checkmate">, string> = {
	stalemate: "ステイルメイト",
	insufficient: "どちらもチェックメイトできる駒が残っていない",
	fifty: "50手ルール（50手の間、駒取りもポーンの移動もない）",
	repetition: "同じ局面が3回現れた",
};
/** The other side's name: the search AI, or the conversation itself (the reader of these lines). */
const sideNames = (data: Pick<ChessBoardData, "opponent">) =>
	({
		user: "利用者",
		ai: data.opponent === "conversation" ? "あなた" : "AI",
	}) satisfies Record<Side, string>;

const pieceName = (piece: Piece) => pieceNames[piece.toLowerCase()]!;

function notice(n: ChessNotice, sideName: Record<Side, string>): string {
	return `${sideName[n.by]} ${n.san}`;
}

/** Why the board is not given: the screen did not draw the saved game the conversation would read. */
function unconfirmed(
	data: ChessBoardData,
	screen: ChessScreenReport,
): string | null {
	if (screen.phase === "loading") return "画面が盤面を読み込み中";
	if (screen.phase !== "ready") return "画面が盤面を表示できていない";
	if (screen.contentRevision === undefined)
		return "画面が表示中の盤面の版を送っていない（最新の盤面の読込に失敗した可能性）";
	if (screen.contentRevision !== data.revision)
		return `画面に表示中の盤面（版${screen.contentRevision}）と保存された対局（版${data.revision}）が一致しない。画面の更新中か古い表示`;
	return null;
}

/** The game record as numbered move pairs: `1. e4 e5 2. Nf3`. */
function record(moves: readonly string[]) {
	const pairs: string[] = [];
	for (let i = 0; i < moves.length; i += 2)
		pairs.push(
			`${i / 2 + 1}. ${moves[i]}${moves[i + 1] ? ` ${moves[i + 1]}` : ""}`,
		);
	return pairs.join(" ");
}

function resultLine(data: ChessBoardData, sideName: Record<Side, string>) {
	const result = data.result!;
	if (result.reason === "checkmate")
		return `終局: チェックメイトで${sideName[result.winner as Side]}の勝ち`;
	return `終局: 引き分け（${reasons[result.reason]}）`;
}

const NO_READ_LEGAL_MOVES =
	"利用者の指せる手は画面に表示されているため、読み上げたり列挙したりしない。";

/** The board lines drawn by fixed rules from the saved game; `head` opens them. */
function boardLines(
	data: ChessBoardData,
	head: string,
	options: { includeLegalMoves?: boolean } = {},
): string[] {
	const includeLegalMoves = options.includeLegalMoves ?? true;
	const ai: Color = data.userColor === "white" ? "black" : "white";
	const sideName = sideNames(data);
	const legend =
		data.opponent === "conversation"
			? `利用者が${colourName[data.userColor]}、あなた（この対局の利用者の相手）が${colourName[ai]}`
			: `利用者が${colourName[data.userColor]}、AI（チェス画面の探索AI。会話のあなたは利用者の側で、頼まれたときだけ利用者の手を指す）が${colourName[ai]}`;
	const rows = Array.from(
		{ length: 8 },
		(_, row) =>
			`${8 - row}: ${data.board
				.slice(row * 8, row * 8 + 8)
				.map((square) => square ?? "・")
				.join(" ")}`,
	);
	const taken = (pieces: readonly Piece[]) =>
		pieces.length ? pieces.map(pieceName).join("・") : "なし";
	const turn = data.result
		? resultLine(data, sideName)
		: data.opponentState === "thinking"
			? `あなたの番${data.check ? "（チェックされている）" : ""}（手を選んでいるところ）`
			: data.opponentState === "stalled"
				? "あなたの番（前回は手を決められなかった。利用者が画面で頼み直すと、もう一度選ぶ）"
				: includeLegalMoves
					? `利用者の番${data.check ? "（チェックされている）" : ""}。指せる手 ${data.legalMoves.length}通り（${data.legalMoves
							.map((m) => `${m.san}=${m.uci}`)
							.join(
								" ",
							)}）。指せる手は画面に表示済みのため、利用者に聞かれない限り読み上げない`
					: `利用者の番${data.check ? "（チェックされている）" : ""}`;
	return [
		`チェスの盤面（${head} 版${data.revision}。${legend}。大文字が白・小文字が黒の駒で、K キング・Q クイーン・R ルーク・B ビショップ・N ナイト・P ポーン、・は空き。上が8段目、列は左から a–h）`,
		...rows,
		"   a b c d e f g h",
		`FEN: ${data.fen}`,
		`手数 ${data.moveCount}。取った駒: 利用者 ${taken(data.captured.user)}、${sideName.ai} ${taken(data.captured.ai)}`,
		turn,
		data.moves.length
			? `棋譜: ${record(data.moves)}`
			: "棋譜: まだ誰も指していない",
		...(data.recent.length
			? [
					`直前の流れ: ${data.recent.map((n) => notice(n, sideName)).join(" → ")}`,
				]
			: []),
	];
}

/**
 * The game as the conversation may know it when the user sent: drawn by fixed rules from the saved game, and given
 * only when the screen drew that same revision. Otherwise one line says the board was not received and why, so the
 * agent never talks as if it saw a board it did not get.
 */
export function conversationFacts(
	data: ChessBoardData,
	screen: ChessScreenReport,
): string[] {
	const reason = unconfirmed(data, screen);
	if (reason)
		return [
			`チェスの盤面は受け取れていない（${reason}）。盤面・駒の配置・直前の手は分からない`,
		];
	return boardLines(data, "送信時の画面と同じ保存済みの対局", {
		includeLegalMoves: true,
	});
}

/** What the user did on the screen, as the notice to the conversation that has the screen open names it. */
export type ScreenAction =
	{ kind: "moved"; san: string } | { kind: "started"; userColor: Color };

function screenNoticeInstruction(
	data: ChessBoardData,
	action: ScreenAction,
): string {
	if (data.opponent === "conversation") {
		if (action.kind === "started") {
			return `この対局の相手はあなたです。利用者に、対局を始める挨拶を一、二文で伝えてください。${NO_READ_LEGAL_MOVES}この通知への返事では駒を動かさない。`;
		}
		if (data.result !== null) {
			return "この対局の相手はあなたです。利用者に、終局の結果について一、二文で伝えてください。この通知への返事では駒を動かさない。";
		}
		return `この対局の相手はあなたです。この手と盤面について、利用者に一、二文で反応してください。${NO_READ_LEGAL_MOVES}この通知への返事では駒を動かさない。`;
	}
	if (action.kind === "started") {
		return `利用者に、新しい対局の開始について一、二文で反応してください。${NO_READ_LEGAL_MOVES}この通知への返事では駒を動かさない。`;
	}
	if (data.result !== null) {
		return "利用者に、終局の結果について一、二文で反応してください。この通知への返事では駒を動かさない。";
	}
	return `利用者に、この手と盤面について一、二文で反応してください。${NO_READ_LEGAL_MOVES}この通知への返事では駒を動かさない。`;
}

/**
 * The notice the conversation gets when the user moved or started a game on the screen: what was done, the saved
 * board after the AI's replies, and how to answer it (no move of its own: a notice acts for no one present).
 */
export function screenNotice(
	data: ChessBoardData,
	action: ScreenAction,
): string {
	const against = data.opponent === "conversation" ? "。相手はあなた" : "";
	const done =
		action.kind === "moved"
			? `利用者がチェスの画面で ${action.san} と指した`
			: `利用者がチェスの画面で新しい対局を始めた（利用者は${colourName[action.userColor]}${action.userColor === "white" ? "・先手" : "・後手"}${against}）`;
	return [
		`【通知】${done}（対局 版${data.revision}）。`,
		...boardLines(data, "保存済みの対局", { includeLegalMoves: false }),
		screenNoticeInstruction(data, action),
	].join("\n");
}

/** Why a move the conversation asked for was not made, in the words the conversation answers with. */
const refusals: Record<
	string,
	(input: { move: string; revision: number }, data: ChessBoardData) => string
> = {
	revision_conflict: (input, data) =>
		`盤面が版${input.revision}から版${data.revision}に進んでいる（利用者が画面で指したか、新しい対局が始まったか、前に頼んだ手がもう指されている）。指し直さず、最新の盤面で利用者に確かめる`,
	chess_illegal_move: (input) =>
		`${input.move} は今の局面で指せない。指せる手から選ぶ`,
	chess_not_user_turn: () => "今は利用者の番ではない",
	chess_game_over: () => "この対局は終わっている。新しい対局は画面で始める",
	chess_not_available_against_you: () =>
		"この対局の相手はあなた。相手のあなたが利用者の駒を動かすことはできない。利用者に画面で指してもらう",
};

/** The codes a move the conversation asked for may be refused with; anything else is a failure. */
export const playRefusals: ReadonlySet<string> = new Set(Object.keys(refusals));

/**
 * The answer to a move the conversation made for the user: the move and the saved board after the AI's reply, or
 * why no piece moved and the saved board as it is.
 */
export function playAnswer(
	input: { move: string; revision: number },
	data: ChessBoardData,
	refused?: string,
): string {
	const head = refused
		? `指していない: ${refusals[refused]!(input, data)}。`
		: `利用者の手 ${input.move} を指した（版${input.revision}→版${data.revision}）。`;
	return [
		head,
		...boardLines(data, "保存済みの対局", { includeLegalMoves: false }),
		...(data.result === null ? [NO_READ_LEGAL_MOVES] : []),
	].join("\n");
}

/** The board as the conversation reads it on request: the saved game, which the screen may or may not show. */
export function boardAnswer(data: ChessBoardData): string {
	return boardLines(data, "保存済みの対局（画面の表示とは限らない）", {
		includeLegalMoves: true,
	}).join("\n");
}

/**
 * What the conversation chooses its move from, when it plays the other side: the board from its side and each legal
 * move with the facts that follow from the rules. Its choice is one of `choices`.
 */
export function opponentTask(
	data: ChessBoardData,
	choices: readonly OpponentChoice[],
): string {
	return [
		...boardLines(data, "保存済みの対局", { includeLegalMoves: false }),
		`あなたの指せる手 ${choices.length}通り（uci: 標準記法）:`,
		...choices.map((c) => {
			const facts = [
				...(c.takes ? [`${pieceName(c.takes)}を取る`] : []),
				...(c.mate ? ["チェックメイト"] : c.check ? ["チェック"] : []),
				...(c.attacked
					? [
							c.defended
								? "動かした駒は取られうるが守られている"
								: "動かした駒がただで取られうる",
						]
					: []),
			];
			return `- ${c.uci}: ${c.san}${facts.length ? `（${facts.join("、")}）` : ""}`;
		}),
	].join("\n");
}

/**
 * The notice after the conversation's move: what the user did before it, the move it chose with the note it wrote
 * when choosing, and the saved board after it.
 */
export function opponentNotice(data: ChessBoardData, remark: string): string {
	const sideName = sideNames(data);
	const moves = data.recent.map((n) => notice(n, sideName)).join(" → ");
	const instruction =
		data.result !== null
			? "利用者に、あなたが指した手と終局の結果を一、二文で伝えてください。この通知への返事では駒を動かさない。"
			: "利用者に、あなたが指した手を一、二文で伝えてください。利用者の指せる手は画面に表示されているため、利用者が何を指せるかは読み上げたり列挙したりしない。この通知への返事では駒を動かさない。";
	return [
		`【通知】チェスの対局（相手はあなた）で、あなたの手が盤面に指された（対局 版${data.revision}）。流れ: ${moves}。`,
		`あなたが手を選んだときのメモ: ${remark}`,
		...boardLines(data, "保存済みの対局", { includeLegalMoves: false }),
		instruction,
	].join("\n");
}
