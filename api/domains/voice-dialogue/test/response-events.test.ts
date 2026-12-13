import { voiceDialogueClient } from "../../../../client/voice-dialogue";
import type { TurnPcm } from "../contracts";
import { expect, test } from "bun:test";
import { Hono } from "hono";
import { registerVoiceDialogue } from "..";
import { voiceResponseEventSchema } from "../contracts";
import {
	createSettingsVoiceFixture,
	until,
	wav,
} from "./settings-voice.fixture";

const { setup } = createSettingsVoiceFixture();

test("only the screen that commits the assembled voice turn can follow, fetch, and acknowledge its chunks", async () => {
	const h = await setup(undefined, {
		transcribe: async () => "数えてください",
		answer: async () => "一、二。",
		speak: async () => wav(),
	});
	const owner = {
		screenId: crypto.randomUUID(),
		sessionId: crypto.randomUUID(),
		generation: 1,
	};
	const competitor = { ...owner, screenId: crypto.randomUUID() };
	const fragment = crypto.randomUUID();
	const id = crypto.randomUUID();
	const wanted = (fields: object) =>
		new URLSearchParams(
			Object.entries(fields).map(([key, value]) => [key, String(value)]),
		);
	const app = new Hono();
	registerVoiceDialogue(app, h.voice);
	const subscribe = async (utteranceId: string, who: typeof owner = owner) => {
		const response = await app.request(
			`/api/voice/turns/${utteranceId}/response-events?${wanted(who)}`,
		);
		expect(response.headers.get("Content-Type")).toBe("text/event-stream");
		return response.body!.getReader();
	};
	const event = async (stream: Awaited<ReturnType<typeof subscribe>>) => {
		const frame = new TextDecoder().decode((await stream.read()).value);
		return voiceResponseEventSchema.parse(JSON.parse(frame.slice(6)));
	};
	h.inference.screenPresence(owner.screenId, 1, true, Date.now(), {
		voiceSession: true,
	});
	h.voice.start(owner.sessionId, owner.generation, owner.screenId);
	await h.voice.accept(owner.sessionId, 1, 1, fragment, wav());
	await until(() => h.voice.get(fragment)?.status === "input_ready");
	await h.voice.accept(owner.sessionId, 1, 2, id, wav());
	await until(() => h.voice.get(id)?.status === "input_ready");
	expect(h.voice.get(fragment)?.status).toBe("merged");
	expect(await event(await subscribe(id))).toEqual({ type: "revoked" });
	await expect(
		h.voice.commit(
			id,
			h.voice.get(id)!.revision,
			undefined,
			competitor.screenId,
		),
	).rejects.toThrow("not_playback_screen");
	await h.voice.commit(
		id,
		h.voice.get(id)!.revision,
		undefined,
		owner.screenId,
	);
	expect(await event(await subscribe(fragment))).toEqual({ type: "revoked" });
	expect(await event(await subscribe(id, competitor))).toEqual({
		type: "revoked",
	});
	const subscription = await subscribe(id);
	await until(() => h.voice.get(id)?.status === "ready");
	const snapshot = await event(await subscribe(id));
	expect(snapshot).toMatchObject({
		type: "snapshot",
		utteranceId: id,
		indices: [0, 1],
		terminal: false,
	});
	const audioOwner = {
		...owner,
		audioGeneration: h.voice.get(id)!.audioGeneration!,
	};
	expect(h.voice.takeAudio(id, 0)).toBeNull();
	expect(
		h.voice.takeAudio(id, 0, { ...audioOwner, audioGeneration: 99 }),
	).toBeNull();
	await expect(
		h.voice.played(id, 0, true, { ...audioOwner, audioGeneration: 99 }),
	).rejects.toThrow("voice_turn_inactive");
	const audio = await app.request(
		`/api/voice/turns/${id}/audio?${wanted({ ...audioOwner, index: 0 })}`,
	);
	expect(audio.status).toBe(200);
	await h.voice.played(id, 0, true, audioOwner);
	const resumed = await subscribe(id);
	expect(await event(resumed)).toMatchObject({
		type: "snapshot",
		indices: [1],
	});
	h.inference.screenPresence(owner.screenId, 2, false, Date.now(), {
		leaving: true,
	});
	h.inference.screenPresence(competitor.screenId, 1, true, Date.now(), {
		voiceSession: true,
	});
	expect(await event(resumed)).toEqual({ type: "revoked" });
	expect((await resumed.read()).done).toBe(true);
	expect(h.voice.takeAudio(id, 1, audioOwner)).toBeNull();
	await expect(h.voice.played(id, 1, true, audioOwner)).rejects.toThrow(
		"voice_turn_inactive",
	);
	await subscription.cancel();
});

test("fast microphone replies wait for the committing PCM reader, reject a second screen and cannot be fetched as WAV", async () => {
	const gate = Promise.withResolvers<void>();
	const sent: string[] = [];
	const h = await setup(undefined, {
		transcribe: async () => "質問",
		answer: async () => "最初。",
		speak: async (text, _signal, options) => {
			sent.push(text);
			if (!options?.pcm) throw new Error("missing_pcm");
			options.pcm.sent?.();
			options.pcm.write(Uint8Array.of(1, 2));
			await gate.promise;
			options.pcm.write(Uint8Array.of(3, 4));
			return new Uint8Array();
		},
	});
	const owner = {
		screenId: crypto.randomUUID(),
		sessionId: crypto.randomUUID(),
		generation: 1,
	};
	const id = crypto.randomUUID();
	h.inference.screenPresence(owner.screenId, 1, true, Date.now(), {
		voiceSession: true,
	});
	h.voice.start(owner.sessionId, 1, owner.screenId);
	await h.voice.accept(owner.sessionId, 1, 1, id, wav());
	await until(() => h.voice.get(id)?.status === "input_ready");
	const app = new Hono();
	registerVoiceDialogue(app, h.voice);
	const client = voiceDialogueClient({
		identity: "fixture",
		call: async (path, init) => app.request(path, init),
	});
	const abort = new AbortController();
	const packets: TurnPcm[] = [];
	try {
		await client.voiceCommit(
			id,
			h.voice.get(id)!.revision,
			undefined,
			undefined,
			owner.screenId,
			true,
		);
		await until(() => !!h.voice.get(id)?.runId);
		expect(sent).toEqual([]);
		const watch = client.watchVoiceResponse(
			id,
			owner,
			abort.signal,
			() => {},
			(v) => packets.push(v),
		);
		watch.catch(() => {});
		await until(() => packets.length === 1);
		expect(packets[0]?.frame.phase).toBe("begin");
		for (const screenId of [owner.screenId, crypto.randomUUID()]) {
			const events: string[] = [];
			await client.watchVoiceResponse(
				id,
				{ ...owner, screenId },
				abort.signal,
				(v) => events.push(v.type),
				() => events.push("pcm"),
			);
			expect(events).toEqual(["revoked"]);
		}
		const audioOwner = {
			...owner,
			audioGeneration: packets[0]!.audioGeneration,
		};
		expect(h.voice.takeAudio(id, 0, audioOwner)).toBeNull();
		await h.voice.played(id, 0, true, audioOwner);
		expect(h.voice.get(id)?.status).not.toBe("played");
		gate.resolve();
		await until(
			() => packets.length === 3 && h.voice.get(id)?.status === "ready",
		);
		expect(packets.map((p) => p.frame.phase)).toEqual(["begin", "data", "end"]);
		expect(h.voice.get(id)?.audioChunks).toEqual([]);
		expect(h.voice.takeAudio(id, 0, audioOwner)).toBeNull();
		expect(sent.length).toBe(1);
		await h.voice.played(id, 0, true, audioOwner);
		await watch;
		expect(h.voice.get(id)?.status).toBe("played");
	} finally {
		gate.resolve();
		abort.abort();
	}
});
