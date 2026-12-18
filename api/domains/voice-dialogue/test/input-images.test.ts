import { expect, test } from "bun:test";
import { Hono } from "hono";
import sharp from "sharp";
import { registerVoiceDialogue } from "../controller";
import {
	createSettingsVoiceFixture,
	ready,
	until,
	wav,
} from "./settings-voice.fixture";

const { setup } = createSettingsVoiceFixture();

async function spokenInput() {
	const h = await setup(undefined, {
		status: ready,
		transcribe: async () => "この写真を見て",
	});
	const app = new Hono();
	registerVoiceDialogue(app, h.voice);
	const session = crypto.randomUUID();
	const id = crypto.randomUUID();
	h.voice.start(session, 1);
	await h.voice.accept(session, 1, 1, id, wav());
	await until(() => h.voice.get(id)?.status === "input_ready");
	const revision = h.voice.get(id)!.revision;
	const commit = (fields: object) =>
		app.request(`/api/voice/turns/${id}/commit`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ revision, ...fields }),
		});
	const bytes = await sharp({
		create: { width: 12, height: 8, channels: 3, background: "blue" },
	})
		.png()
		.toBuffer();
	const save = (conversation: string) =>
		h.conversation.uploadAttachment(
			conversation,
			crypto.randomUUID(),
			new File([new Uint8Array(bytes)], "photo.png", { type: "image/png" }),
		);
	return { h, id, commit, save };
}

test("an image commit acknowledges the linked voice message once, in attachment order", async () => {
	const { h, id, save, commit } = await spokenInput();
	const a = await save("main");
	const b = await save("main");
	for (const fields of [
		{ attachmentIds: [a.id, a.id] },
		{ attachmentIds: ["malformed"] },
		{ attachmentIds: Array.from({ length: 9 }, () => crypto.randomUUID()) },
		{ fileIds: [b.id] },
	])
		expect((await commit(fields)).status).toBe(400);
	expect(h.dialogue.list("main")).toHaveLength(0);
	const fields = { attachmentIds: [b.id, a.id] };
	const response = await commit(fields);
	expect(response.status).toBe(202);
	expect(await response.json()).toMatchObject({
		utteranceId: id,
		runId: expect.any(String),
	});
	expect((await commit(fields)).status).toBe(202);
	expect(h.dialogue.list("main")).toHaveLength(1);
	expect(
		h.conversation.get("main").messages.filter((m) => m.role === "user"),
	).toMatchObject([
		{
			text: "この写真を見て",
			attachments: [b, a],
			runId: h.voice.get(id)!.runId,
		},
	]);
});

test("a voice commit with another conversation's image cannot accept the transcript alone", async () => {
	const { h, save, commit } = await spokenInput();
	const foreign = await save("other");
	const response = await commit({ attachmentIds: [foreign.id] });
	expect(await response.json()).toMatchObject({
		status: "failed",
		runId: null,
	});
	expect(h.dialogue.list("main")).toHaveLength(0);
	expect(h.conversation.get("main").messages).toHaveLength(0);
});
