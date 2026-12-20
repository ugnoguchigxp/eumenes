import type { Database } from "bun:sqlite";
import type {
	Notice,
	ScreenObservation,
} from "../api/domains/dialogue/contracts";

/**
 * The host gives screens a conversation notice port. Game results stay in the owning app.
 */
export type AppDialogue = {
	notify(notice: Notice): Promise<unknown>;
	notifyInTransaction(db: Database, notice: Notice): unknown;
	screenOf(conversationId: string): ScreenObservation | undefined;
};
