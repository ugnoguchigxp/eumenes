import { afterEach, expect, test } from "bun:test";
import { readActionOriginInTransaction } from "../service/action-origin";
import { setup, type Harness } from "./generation.fixture";

let h: Harness | undefined;
afterEach(async () => {
	await h?.close();
	h = undefined;
});

test("only a live, saved human input can authorize a local action", async () => {
	h = await setup({ autoStart: false });
	const run = await h.dialogue.submit({
		requestId: crypto.randomUUID(),
		conversationId: "main",
		text: "開いて",
	});
	expect(
		h.store.read((db) => readActionOriginInTransaction(db, run.id)),
	).toMatchObject({
		conversationId: "main",
		messageId: run.inputMessageId,
		runId: run.id,
	});
	expect(
		h.store.read((db) => readActionOriginInTransaction(db, "absent")),
	).toBeNull();
});
