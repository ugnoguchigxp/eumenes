import type { Database } from "bun:sqlite";
import {
	routeConversation,
	type DialogueService,
} from "../../domains/dialogue";
import type { DialogueInference } from "../../domains/inference";
import {
	createStewardService,
	type RunLookup,
	type StewardDeps,
	type StewardService,
} from "../../domains/steward";

type AssemblyDeps = Omit<
	StewardDeps,
	| "foregroundActive"
	| "runStateOf"
	| "clock"
	| "nowMs"
	| "newId"
	| "conversationTask"
	| "conversationOnLarm"
	| "localCurationForeground"
> & {
	/** The route judgement reads the saved settings, so the snapshot read is required here. */
	inference: StewardDeps["inference"] &
		Required<Pick<DialogueInference, "snapshotInTransaction">>;
	queue: StewardDeps["queue"] & {
		registerHandler(handler: StewardService["handler"]): void;
	};
};

type StewardDialogue = Pick<
	DialogueService,
	| "get"
	| "conversationHasActiveRunInTransaction"
	| "conversationsWithActiveRunInTransaction"
	| "conversationTaskInTransaction"
>;

/**
 * The steward with its handler registered. It reads run states and the conversation's prompt prefix through
 * dialogue, which the server assembles later (`attachDialogue`); until then no run is known as active and the steps
 * keep their own prompts.
 */
export function createStewardAssembly(deps: AssemblyDeps) {
	let dialogue: StewardDialogue | undefined;
	let voiceForeground: ((db: Database) => boolean) | undefined;
	const steward = createStewardService({
		...deps,
		foregroundActive: (db, conversationId) =>
			dialogue?.conversationHasActiveRunInTransaction(db, conversationId) ??
			false,
		localCurationForeground: (db) =>
			!dialogue ||
			(voiceForeground?.(db) ?? false) ||
			dialogue.conversationsWithActiveRunInTransaction(db).size > 0,
		conversationTask: () => dialogue?.conversationTaskInTransaction,
		// The conversation's own route judgement, on a copy (the same one the live bridge makes).
		conversationOnLarm: (db) => {
			const snapshot = structuredClone(
				deps.inference.snapshotInTransaction(db),
			);
			routeConversation(snapshot);
			return snapshot.routes.llm.mode !== "cloud-only";
		},
		runStateOf: (runId): RunLookup => {
			const run = dialogue?.get(runId);
			if (!run) return "stale";
			return run.status === "queued" || run.status === "running"
				? "active"
				: run.status;
		},
		clock: () => new Date().toISOString(),
		nowMs: () => Date.now(),
		newId: () => crypto.randomUUID(),
	});
	deps.queue.registerHandler(steward.handler);
	return {
		steward,
		attachDialogue(next: StewardDialogue) {
			dialogue = next;
		},
		attachVoiceForeground(read: (db: Database) => boolean) {
			voiceForeground = read;
		},
	};
}

/** Startup, after dialogue recovery (interrupted runs have ended) and before the queue starts. */
export function recoverSteward(steward: StewardService, db: Database) {
	steward.kickInTransaction(db);
}
