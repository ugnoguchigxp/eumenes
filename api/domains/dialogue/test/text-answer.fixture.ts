import { join } from "node:path";
import { createDialogueService } from "..";
import { createContinuityService } from "../../continuity";
import { createConversationService } from "../../conversation";
import { createInference, dialogueInference } from "../../inference";
import type { LarmPort } from "../../larm";
import { createQueue, type QueueService } from "../../queue";
import { createSettings } from "../../settings";
import type { Migration, SqliteStore } from "../../../infrastructure/sqlite";
import { testConversationAgent } from "./conversation-agent.fixture";
import { openDialogueStore, removeDialogueStore } from "./store.fixture";

export const fixtureAnswer = "SQLite comparison fixture answer.";

/** Normal typed dialogue with real inference and queue ownership and a local provider stub. */
export async function textAnswerFixture(
	options: {
		answer?: LarmPort["answer"];
		voice?: Pick<LarmPort, "transcribe" | "speak">;
		migrations?: Migration[];
		wrapStore?: (store: SqliteStore) => SqliteStore;
		configureQueue?: (queue: QueueService) => void;
	} = {},
) {
	const { dir, store: database } = openDialogueStore(
		"eumenes-text-answer-",
		options.migrations,
	);
	const dbPath = join(dir, "db.sqlite3");
	const settings = await createSettings(database, { dbPath, env: {} });
	const store = options.wrapStore?.(database) ?? database;
	const inference = createInference(store, settings, {
		fetch: async () => {
			throw new Error("unexpected_fixture_fetch");
		},
		larmFactory: () => ({
			status: () => ({
				state: "ready",
				capabilities: options.voice ? ["llm", "asr", "tts"] : ["llm"],
			}),
			connect: async () => {},
			transcribe: async () => {
				throw new Error("unexpected_fixture_transcription");
			},
			speak: async () => {
				throw new Error("unexpected_fixture_speech");
			},
			close: async () => {},
			answer(messages, signal, callOptions) {
				if (callOptions?.jsonOutput)
					return Promise.resolve('{"choice":"none"}');
				return (
					options.answer?.(messages, signal, callOptions) ??
					Promise.resolve(fixtureAnswer)
				);
			},
			...options.voice,
		}),
	});
	const conversation = createConversationService(store);
	const queue = createQueue(store, { pollMs: 5 });
	options.configureQueue?.(queue);
	const model = dialogueInference(inference);
	const dialogue = createDialogueService({
		conversationAgent: testConversationAgent,
		store,
		conversation,
		continuity: createContinuityService(),
		larm: model,
		queue,
	});
	let closed = false;
	return {
		dir,
		dbPath,
		store,
		inference,
		model,
		queue,
		dialogue,
		settings,
		submit(text: string) {
			return dialogue.submit({
				conversationId: "main",
				requestId: crypto.randomUUID(),
				text,
			});
		},
		async close() {
			if (closed) return;
			closed = true;
			await queue.close();
			await dialogue.close();
			await inference.close();
			await store.close();
		},
		remove: () => removeDialogueStore(dir),
	};
}
