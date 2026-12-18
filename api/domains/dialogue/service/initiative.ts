import type { DialogueDeps } from "./context";
import type {
	InitiativeOperation,
	InitiativeOutcome,
} from "../contracts/initiative";
import {
	readInitiativeControl,
	setInitiativeControl,
	unavailableControl,
} from "../repository/initiative";

export function createInitiativeService(deps: DialogueDeps) {
	return {
		readInitiativeControl(
			context: { conversationId?: string; interestId?: string } = {},
		) {
			try {
				return deps.store.read((db) =>
					readInitiativeControl(db, Date.now(), context),
				);
			} catch {
				return unavailableControl;
			}
		},
		async setInitiativeControl(
			input: InitiativeOperation,
		): Promise<InitiativeOutcome> {
			try {
				return await deps.store.write((db) =>
					setInitiativeControl(db, Date.now(), input),
				);
			} catch {
				return { status: "unavailable" };
			}
		},
	};
}
