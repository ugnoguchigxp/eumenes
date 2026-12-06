import {
	OthelloBoard,
	type OthelloBoardProps,
} from "../components/OthelloBoard";
import { useAction } from "@eumenes/artifact-ui";
import type { ArtifactRequest } from "@eumenes/artifact-ui/contracts";

/** The saved game as the host reads it (`query:othello.game@1`). */
export type OthelloBoardResource = Pick<
	OthelloBoardProps,
	| "board"
	| "userColor"
	| "status"
	| "legalMoves"
	| "lastMove"
	| "flipped"
	| "counts"
	| "recent"
	| "result"
	| "opponent"
	| "agentName"
	| "opponentState"
> & {
	kind: "othello-board";
	revision: number;
	moveCount: number;
	busy?: boolean;
	message?: string;
};

export function OthelloBoardView({ request }: { request: ArtifactRequest }) {
	const action = useAction(request);
	const data = action.resource;
	if (data?.kind !== "othello-board") return null;
	const expectedRevision = String(data.revision);
	return (
		<OthelloBoard
			{...data}
			title={request.title}
			busy={action.pending || data.busy}
			message={
				action.status === "rejected" ? action.message : data.message || ""
			}
			onMove={(cell) =>
				void action.send("othello-move", { cell, expectedRevision })
			}
			onStart={(userColor, opponent) =>
				void action.send("othello-start", {
					userColor,
					opponent,
					expectedRevision,
				})
			}
			onRetryOpponent={() =>
				void action.send("othello-retry-opponent", { expectedRevision })
			}
		/>
	);
}
