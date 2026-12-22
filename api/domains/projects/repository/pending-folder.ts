import type { Database } from "bun:sqlite";
import { z } from "zod";
import type { ProjectRequest } from "../contracts";
import { planningChoice } from "../preparation-contracts";
import { turnAction } from "./index";

const receipt = z.object({
	pendingFolder: planningChoice,
	guard: z.object({ contactGeneration: z.int().nonnegative() }),
});

export function pendingFolder(
	db: Database,
	owner: string,
	request: ProjectRequest,
) {
	if (request.versionId) return null;
	const saved = receipt.safeParse(turnAction(db, owner, request.inputId)).data;
	return saved?.guard.contactGeneration === request.contactGeneration
		? saved.pendingFolder
		: null;
}

export function clearPendingFolder(
	db: Database,
	owner: string,
	request: ProjectRequest,
) {
	db.run(
		"UPDATE project_turn_actions SET action=json_remove(action,'$.pendingFolder') WHERE owner=? AND intake_id=?",
		[owner, request.inputId],
	);
}
