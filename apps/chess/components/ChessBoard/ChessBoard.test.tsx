import "../../../component-test-env";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "bun:test";
import { ChessBoard, type ChessBoardProps } from "./ChessBoard";

afterEach(cleanup);
/** A board from a FEN piece placement. */
function board(placement: string): ChessBoardProps["board"] {
	const squares: ChessBoardProps["board"][number][] = [];
	for (const ch of placement.replaceAll("/", ""))
		if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) squares.push(null);
		else squares.push(ch as ChessBoardProps["board"][number]);
	return squares;
}
const opening = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
const base: ChessBoardProps = {
	board: board(opening),
	userColor: "white",
	status: "playing",
	turn: "user",
	legalMoves: [
		{ uci: "e2e3", san: "e3" },
		{ uci: "e2e4", san: "e4" },
		{ uci: "g1f3", san: "Nf3" },
		{ uci: "g1h3", san: "Nh3" },
	],
};

it("selects a movable piece, shows where it can go and sends the move", () => {
	const move = vi.fn();
	render(<ChessBoard {...base} onMove={move} />);
	expect(screen.getByRole("status")).toHaveTextContent("あなたの番です");
	expect(screen.getByRole("button", { name: "e7 黒のポーン" })).toBeDisabled();
	expect(screen.getByRole("button", { name: "e4 空き" })).toBeDisabled();
	fireEvent.click(
		screen.getByRole("button", { name: "e2 白のポーン、動かせます" }),
	);
	expect(
		screen.getByRole("button", { name: "e2 白のポーン、動かせます" }),
	).toHaveAttribute("aria-pressed", "true");
	expect(
		screen
			.getAllByRole("button", { name: /ここへ動かせます$/ })
			.map((b) => b.getAttribute("data-square")),
	).toEqual(["e4", "e3"]);
	// Another movable piece takes over the selection.
	fireEvent.click(
		screen.getByRole("button", { name: "g1 白のナイト、動かせます" }),
	);
	fireEvent.click(
		screen.getByRole("button", { name: "f3 空き、ここへ動かせます" }),
	);
	expect(move).toHaveBeenCalledExactlyOnceWith("g1f3");
});

it("asks which piece a pawn becomes on the last rank", () => {
	const move = vi.fn();
	render(
		<ChessBoard
			{...base}
			board={board("4k3/1P6/8/8/8/8/8/4K3")}
			legalMoves={["q", "r", "b", "n"].map((p) => ({
				uci: `b7b8${p}`,
				san: `b8=${p.toUpperCase()}`,
			}))}
			onMove={move}
		/>,
	);
	fireEvent.click(
		screen.getByRole("button", { name: "b7 白のポーン、動かせます" }),
	);
	fireEvent.click(
		screen.getByRole("button", { name: "b8 空き、ここへ動かせます" }),
	);
	expect(move).not.toHaveBeenCalled();
	const choice = screen.getByRole("group", { name: "成る駒を選ぶ" });
	fireEvent.click(
		Array.from(choice.querySelectorAll("button")).find(
			(b) => b.textContent === "ナイト",
		)!,
	);
	expect(move).toHaveBeenCalledExactlyOnceWith("b7b8n");
});

it("turns the board for black, marks check and the last move, and locks it while the AI answers", () => {
	const { container, rerender } = render(
		<ChessBoard
			{...base}
			userColor="black"
			check
			lastMove={{ by: "ai", from: "d8", to: "h4", san: "Qh4+" }}
			recent={[
				{ by: "user", san: "f6" },
				{ by: "ai", san: "Qh4+" },
			]}
			moves={["e4", "f6", "Qh4+"]}
			legalMoves={[{ uci: "g7g6", san: "g6" }]}
			onMove={vi.fn()}
		/>,
	);
	const squares = container.querySelectorAll("[data-square]");
	expect(squares[0]?.getAttribute("data-square")).toBe("h1");
	expect(squares[63]?.getAttribute("data-square")).toBe("a8");
	expect(screen.getByRole("status")).toHaveTextContent(
		"チェックされています。あなたの番です",
	);
	expect(
		container.querySelector('[data-square][data-check="true"]'),
	).toHaveAttribute("data-square", "e8");
	expect(container.querySelector('[data-square="h4"]')).toHaveAttribute(
		"data-last",
		"true",
	);
	expect(screen.getByLabelText("直前の手")).toHaveTextContent(
		"あなた: f6 → AI: Qh4+",
	);
	expect(screen.getByRole("list", { name: "棋譜" })).toHaveTextContent(
		"1.e4f62.Qh4+",
	);
	rerender(<ChessBoard {...base} busy onMove={vi.fn()} onStart={vi.fn()} />);
	expect(screen.getByRole("status")).toHaveTextContent("AIが考えています…");
	expect(screen.getByRole("button", { name: "e2 白のポーン" })).toBeDisabled();
	expect(
		screen.getByRole("button", { name: "白（先手）で新しい対局" }),
	).toBeDisabled();
});

it("tells the result, the pieces taken, and starts a game against the chosen opponent", () => {
	const start = vi.fn();
	const retry = vi.fn();
	const { rerender } = render(
		<ChessBoard
			{...base}
			status="over"
			turn={null}
			legalMoves={[]}
			captured={{ user: ["q", "p"], ai: [] }}
			result={{ winner: "user", reason: "checkmate" }}
			agentName="光"
			onStart={start}
		/>,
	);
	expect(screen.getByRole("status")).toHaveTextContent(
		"チェックメイト。あなたの勝ちです",
	);
	expect(screen.getByLabelText("あなたが取った駒").children).toHaveLength(2);
	fireEvent.click(screen.getByRole("radio", { name: "光" }));
	fireEvent.click(
		screen.getByRole("button", { name: "黒（後手）で新しい対局" }),
	);
	expect(start).toHaveBeenCalledExactlyOnceWith("black", "conversation");
	rerender(
		<ChessBoard
			{...base}
			status="over"
			turn={null}
			legalMoves={[]}
			result={{ winner: "draw", reason: "stalemate" }}
		/>,
	);
	expect(screen.getByRole("status")).toHaveTextContent(
		"引き分けです（ステイルメイト）",
	);
	rerender(
		<ChessBoard
			{...base}
			turn="ai"
			legalMoves={[]}
			opponent="conversation"
			opponentState="stalled"
			onRetryOpponent={retry}
		/>,
	);
	expect(screen.getByRole("status")).toHaveTextContent(
		"Eumenesが手を決められませんでした",
	);
	fireEvent.click(screen.getByRole("button", { name: "もう一度考えてもらう" }));
	expect(retry).toHaveBeenCalledOnce();
});

it("drops a selection when a new board arrives, and marks an en passant square as a capture", () => {
	const { rerender } = render(<ChessBoard {...base} onMove={vi.fn()} />);
	fireEvent.click(
		screen.getByRole("button", { name: "e2 白のポーン、動かせます" }),
	);
	// The same squares hold the same pieces after a new game is started from the opening position.
	rerender(<ChessBoard {...base} moves={["e4", "e5"]} onMove={vi.fn()} />);
	expect(
		screen.getByRole("button", { name: "e2 白のポーン、動かせます" }),
	).toHaveAttribute("aria-pressed", "false");
	rerender(
		<ChessBoard
			{...base}
			board={board("4k3/8/8/3pP3/8/8/8/4K3")}
			legalMoves={[
				{ uci: "e5e6", san: "e6" },
				{ uci: "e5d6", san: "exd6" },
			]}
			onMove={vi.fn()}
		/>,
	);
	fireEvent.click(
		screen.getByRole("button", { name: "e5 白のポーン、動かせます" }),
	);
	const square = (name: string) =>
		screen.getByRole("button", { name: `${name} 空き、ここへ動かせます` });
	expect(square("d6")).toHaveAttribute("data-capture", "true");
	expect(square("e6")).toHaveAttribute("data-capture", "false");
});
