import type { Database } from "bun:sqlite";
import type {
	Notice,
	ScreenObservation,
} from "../api/domains/dialogue/contracts";
import type { ObservedResult } from "../api/domains/memory";

/**
 * What an app on Eumenes receives from the host: the conversation's notice input, and memory's record of a result
 * its screen observed. Apps import only this from outside their own directory (besides the host's public entries).
 */
export type ModelArchive = ReturnType<
	typeof import("../api/domains/parametric3d").createModelArchive
>;
export type AppDialogue = {
	notify(notice: Notice): Promise<unknown>;
	notifyInTransaction(db: Database, notice: Notice): unknown;
	screenOf(conversationId: string): ScreenObservation | undefined;
	recordScreenOutcomeInTransaction?(
		db: Database,
		conversationId: string,
		screen: Pick<ScreenObservation, "artifactRevisionId" | "sessionId">,
		title: string,
		outcome: string,
	): void;
};

/** Memory keeps a result the screen observed (a game's end) in the transaction that finished it. */
export type RecordObservedResult = (
	db: Database,
	result: ObservedResult,
) => void;
