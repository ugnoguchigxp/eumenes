import { ChessBoard, type ChessBoardProps } from "../components/ChessBoard";
import { useAction } from "@eumenes/artifact-ui";
import type { ArtifactRequest } from "@eumenes/artifact-ui/contracts";

/** The saved game as the host reads it (`query:chess.game@1`). */
export type ChessBoardResource = Pick<
	ChessBoardProps,
	| "board"
	| "userColor"
	| "status"
	| "turn"
	| "check"
	| "legalMoves"
	| "lastMove"
	| "recent"
	| "moves"
	| "captured"
	| "result"
	| "opponent"
	| "agentName"
	| "opponentState"
> & {
	kind: "chess-board";
	revision: number;
	moveCount: number;
	fen: string;
	busy?: boolean;
	message?: string;
};

export function ChessBoardView({ request }: { request: ArtifactRequest }) {
	const action = useAction(request);
	const data = action.resource;
	if (data?.kind !== "chess-board") return null;
	const expectedRevision = String(data.revision);
	return (
		<ChessBoard
			{...data}
			title={request.title}
			busy={action.pending || data.busy}
			message={
				action.status === "rejected" ? action.message : data.message || ""
			}
			onMove={(move) =>
				void action.send("chess-move", { move, expectedRevision })
			}
			onStart={(userColor, opponent) =>
				void action.send("chess-start", {
					userColor,
					opponent,
					expectedRevision,
				})
			}
			onRetryOpponent={() =>
				void action.send("chess-retry-opponent", { expectedRevision })
			}
		/>
	);
}
