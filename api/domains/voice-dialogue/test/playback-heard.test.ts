import { commitReportInTransaction } from "../../dialogue";
import { expect, test } from "bun:test";
import { createContinuityService } from "../../continuity";
import {
	createSettingsVoiceFixture,
	say,
	until,
	wav,
} from "./settings-voice.fixture";
const { setup } = createSettingsVoiceFixture();

/** How far a spoken answer reached the user is logged as its `delivered` event (the ContextWindow spec, 8.1). */
/** The `delivered` events the host logged for the main conversation, as the fields it wrote. */
function deliveredFields(h: Awaited<ReturnType<typeof setup>>) {
	return h.store
		.read((db) => createContinuityService().events.logInTransaction(db, "main"))
		.filter((event) => event.type === "delivered")
		.map((event) => JSON.parse(event.text ?? "{}") as Record<string, unknown>);
}

test("an answer played to its end is recorded as heard in full", async () => {
	const h = await setup(undefined, {
		transcribe: async () => "数えてください",
		answer: async () => "一、二、三。",
		speak: async () => wav(),
	});
	const id = crypto.randomUUID();
	h.voice.start("heard-full", 1);
	await say(h, "heard-full", id);
	await until(() => h.voice.get(id)?.status === "ready");
	const chunks = h.voice.get(id)!.audioChunks;
	expect(chunks).toHaveLength(3);
	for (const chunk of chunks) await h.voice.played(id, chunk.index);
	expect(h.voice.get(id)?.status).toBe("played");
	expect(deliveredFields(h)).toEqual([
		expect.objectContaining({ heard: "full" }),
	]);
	expect(deliveredFields(h)[0]).not.toHaveProperty("deliveredText");
});

test("an answer stopped after its first clause is recorded as heard in part, with the clause that reached the user", async () => {
	const h = await setup(undefined, {
		transcribe: async () => "数えてください",
		answer: async () => "一、二、三。",
		speak: async () => wav(),
	});
	const id = crypto.randomUUID();
	h.voice.start("heard-partial", 1);
	await say(h, "heard-partial", id);
	await until(() => h.voice.get(id)?.status === "ready");
	const [first] = h.voice.get(id)!.audioChunks;
	await h.voice.played(id, first!.index);
	await h.voice.cancel(id);
	expect(h.voice.get(id)?.status).toBe("cancelled");
	expect(deliveredFields(h)).toEqual([
		expect.objectContaining({ heard: "partial", deliveredText: "一、" }),
	]);
});

test("a playback report queued before cancellation is included in the heard part", async () => {
	const h = await setup(undefined, {
		transcribe: async () => "数えてください",
		answer: async () => "一、二、三。",
		speak: async () => wav(),
	});
	const id = crypto.randomUUID();
	h.voice.start("heard-concurrent", 1);
	await say(h, "heard-concurrent", id);
	await until(() => h.voice.get(id)?.status === "ready");
	await Promise.all([h.voice.played(id, 0), h.voice.cancel(id)]);
	expect(h.voice.get(id)?.status).toBe("cancelled");
	expect(h.voice.get(id)?.audioChunks).toEqual([]);
	expect(deliveredFields(h)).toEqual([
		expect.objectContaining({ heard: "partial", deliveredText: "一、" }),
	]);
});

test("out-of-order playback reports keep the heard words in playback order", async () => {
	const h = await setup(undefined, {
		transcribe: async () => "数えてください",
		answer: async () => "一、二、三。",
		speak: async () => wav(),
	});
	const id = crypto.randomUUID();
	h.voice.start("heard-reordered", 1);
	await say(h, "heard-reordered", id);
	await until(() => h.voice.get(id)?.status === "ready");
	await h.voice.played(id, 1);
	await h.voice.played(id, 0);
	await h.voice.cancel(id);
	expect(deliveredFields(h)).toEqual([
		expect.objectContaining({ heard: "partial", deliveredText: "一、二、" }),
	]);
});

test.each(["played", "cancelled"] as const)(
	"the %s writer wins when the last playback report races cancellation",
	async (winner) => {
		const h = await setup(undefined, {
			transcribe: async () => "話してください",
			answer: async () => "一。",
			speak: async () => wav(),
		});
		const id = crypto.randomUUID();
		h.voice.start("heard-final-race", 1);
		await say(h, "heard-final-race", id);
		await until(() => h.voice.get(id)?.status === "ready");
		await Promise.all(
			winner === "played"
				? [h.voice.played(id, 0), h.voice.cancel(id)]
				: [h.voice.cancel(id), h.voice.played(id, 0)],
		);
		expect(h.voice.get(id)?.status).toBe(winner);
		expect(deliveredFields(h)).toEqual([
			expect.objectContaining({ heard: winner === "played" ? "full" : "none" }),
		]);
	},
);

test.each(["statement", "commit"] as const)(
	"a failed playback receipt %s preserves the chunk so acknowledgement can be retried",
	async (stage) => {
		const h = await setup(undefined, {
			transcribe: async () => "数えてください",
			answer: async () => "一。",
			speak: async () => wav(),
		});
		const id = crypto.randomUUID();
		h.voice.start("heard-retry", 1);
		await say(h, "heard-retry", id);
		await until(() => h.voice.get(id)?.status === "ready");
		if (stage === "commit")
			await h.store.write((db) =>
				db.exec(`
		CREATE TABLE playback_write_parent(id INTEGER PRIMARY KEY);
		CREATE TABLE playback_write_child(parent INTEGER REFERENCES playback_write_parent(id) DEFERRABLE INITIALLY DEFERRED);
	`),
			);
		const record = h.dialogue.recordHeardInTransaction;
		h.dialogue.recordHeardInTransaction = (...args) => {
			if (stage === "statement") throw new Error("receipt_write_failed");
			args[0].exec("INSERT INTO playback_write_child(parent) VALUES (42)");
			return record(...args);
		};
		await expect(h.voice.played(id, 0)).rejects.toThrow(
			stage === "statement"
				? "receipt_write_failed"
				: "FOREIGN KEY constraint failed",
		);
		expect(h.voice.get(id)?.audioChunks).toEqual([
			expect.objectContaining({ index: 0, text: "一。" }),
		]);
		expect(deliveredFields(h)).toEqual([]);
		h.dialogue.recordHeardInTransaction = record;
		await h.voice.played(id, 0);
		expect(h.voice.get(id)?.status).toBe("played");
		expect(deliveredFields(h)).toEqual([
			expect.objectContaining({ heard: "full" }),
		]);
	},
);

test("a muted chunk acknowledgement releases the voice queue without claiming it was heard", async () => {
	const h = await setup(undefined, {
		transcribe: async () => "数えてください",
		answer: async () => "一。",
		speak: async () => wav(),
	});
	const id = crypto.randomUUID();
	h.voice.start("muted", 1);
	await say(h, "muted", id);
	await until(() => h.voice.get(id)?.status === "ready");
	await h.voice.played(id, 0, false);
	expect(h.voice.get(id)?.status).toBe("played");
	expect(deliveredFields(h)).toEqual([
		expect.objectContaining({ heard: "none" }),
	]);
});

test("an earlier muted clause prevents a later audible last clause from confirming the whole answer", async () => {
	const h = await setup(undefined, {
		transcribe: async () => "数えてください",
		answer: async () => "一、二。",
		speak: async () => wav(),
	});
	const id = crypto.randomUUID();
	h.voice.start("mixed-volume", 1);
	await say(h, "mixed-volume", id);
	await until(() => h.voice.get(id)?.status === "ready");
	expect(h.voice.get(id)?.audioChunks).toHaveLength(2);
	await h.voice.played(id, 0, false);
	await h.voice.played(id, 1, true);
	expect(deliveredFields(h)).toEqual([
		expect.objectContaining({ heard: "partial", deliveredText: "二。" }),
	]);
});

test.each(["complete", "cancel", "muted", "gap"] as const)(
	"a voice report only acknowledges a continuous audible prefix after adoption (%s)",
	async (mode) => {
		const h = await setup(undefined, {
			transcribe: async () => "教えてください",
			answer: async () => "一、二、三。",
			speak: async () => wav(),
		});
		const id = crypto.randomUUID(),
			dest = crypto.randomUUID();
		h.voice.start(dest, 1);
		await say(h, dest, id);
		await until(() => h.voice.get(id)?.status === "ready");
		const turn = h.voice.get(id)!;
		const answer = h.dialogue.get(turn.runId!)!.answerMessageId!;
		expect(answer).toBeTruthy();
		await h.store.write((db) =>
			commitReportInTransaction(
				db,
				{
					conversationId: "main",
					scope: "scope",
					ref: { requestId: "ask", resultRef: "note:a", resultRevision: "2" },
				},
				answer,
			),
		);
		const status = () => h.dialogue.reportStatus("main", answer, dest);
		expect(status()?.audio).toBe("unconfirmed");
		await h.voice.played(id, 0, mode !== "muted");
		expect(status()?.audio).toBe("unconfirmed");
		if (mode === "cancel") await h.voice.cancel(id);
		else {
			await h.voice.played(id, 1, mode !== "muted" && mode !== "gap");
			await h.voice.played(id, 2, mode !== "muted");
		}
		expect(status()).toMatchObject(
			mode === "complete"
				? { audio: "ended", position: 3 }
				: mode === "muted"
					? { audio: "unconfirmed", position: 0 }
					: { audio: "interrupted", position: 1 },
		);
		expect(
			h.dialogue.reportStatus("main", answer, crypto.randomUUID())?.audio,
		).toBe("unconfirmed");
	},
);
