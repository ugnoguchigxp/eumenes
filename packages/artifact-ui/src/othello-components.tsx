import { OthelloBoard, type OthelloBoardProps } from "@eumenes/design-system";
import { useAction } from "./action";
import type { ArtifactRequest } from "./contracts";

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
			onStart={(userColor) =>
				void action.send("othello-start", { userColor, expectedRevision })
			}
		/>
	);
}
