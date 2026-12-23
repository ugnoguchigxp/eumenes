import { afterEach, expect, expectTypeOf, test } from "bun:test";
import { waitFor } from "../../../infrastructure/wait-for";
import {
	voiceInference,
	type AsrInference,
	type InferenceService,
	type SpeechPcm,
	type TtsInference,
	type VoiceInferenceSource,
} from "..";
import { cleanup, freshSignal, setup, wav } from "./inference.fixture";
import { asrInference, ttsInference } from "../service/voice-inference";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test("ASR and TTS can be supplied independently without access to answers, screens or shutdown", async () => {
	expectTypeOf<InferenceService>().toExtend<Required<VoiceInferenceSource>>();
	expectTypeOf<keyof AsrInference>().toEqualTypeOf<
		| "transcribe"
		| "executeAsrStream"
		| "requestFor"
		| "executeRequest"
		| "acceptInTransaction"
		| "bindAnswerAuthorityInTransaction"
		| "prepareAnswerAdoptionInTransaction"
	>();
	expectTypeOf<keyof TtsInference>().toEqualTypeOf<
		| "speak"
		| "speakWithDelivery"
		| "captureSpeechChunkInTransaction"
		| "executeRequest"
		| "acceptInTransaction"
	>();
	type Recognize = NonNullable<AsrInference["executeRequest"]>;
	type Synthesize = NonNullable<TtsInference["executeRequest"]>;
	expectTypeOf<Parameters<Recognize>>().toEqualTypeOf<
		[string, Uint8Array, AbortSignal]
	>();
	expectTypeOf<Parameters<Synthesize>[1]>().toEqualTypeOf<string>();
	expectTypeOf<Parameters<Synthesize>[4]>().toEqualTypeOf<
		SpeechPcm | undefined
	>();

	const asr = asrInference({
		transcribe: async (input) => String(input.length),
	});
	const tts = ttsInference({ speak: async () => wav() });
	expect(await asr.transcribe(wav(), freshSignal())).toBe(String(wav().length));
	expect(await tts.speak("試聴", freshSignal())).toEqual(wav());
	expect(asr.executeRequest).toBeUndefined();
	expect(tts.executeRequest).toBeUndefined();
	expect(tts.speakWithDelivery).toBeUndefined();
});

test("turn recognition uses its captured request and cannot adopt after cancellation", async () => {
	const h = await setup({ localTranscribe: async () => "認識結果" });
	const { asr, tts, turns } = voiceInference(h.inference);
	for (const view of [asr, tts, turns]) {
		expect(view).not.toHaveProperty("close");
		expect(view).not.toHaveProperty("answer");
		expect(view).not.toHaveProperty("connect");
	}
	expect(asr).not.toHaveProperty("speak");
	expect(tts).not.toHaveProperty("transcribe");
	expect(tts).not.toHaveProperty("isPlaybackScreen");
	expect(turns).not.toHaveProperty("executeRequest");
	const subject = crypto.randomUUID();
	const id = await h.store.write((db) => {
		const deadline = Date.now() + 10000;
		turns.captureInTransaction!(db, subject, "tts", deadline);
		return turns.captureInTransaction!(db, subject, "asr", deadline);
	});
	expect(h.store.read((db) => asr.requestFor!(db, subject))).toBe(id);
	const receipt = await asr.executeRequest!(id, wav(), freshSignal());
	expect(receipt).toMatchObject({ requestId: id, value: "認識結果" });
	await turns.cancelSubject!(subject);
	expect(
		await h.store.write((db) => asr.acceptInTransaction!(db, receipt)),
	).toBe(false);
	expect(turns.validRequest!(id)).toBe(false);
	expect(await asr.transcribe(wav(), freshSignal())).toBe("認識結果");
});

test("turn PCM arrives before completion and shares the synthesis lane with independent WAV callers", async () => {
	const finish = Promise.withResolvers<void>();
	const calls: string[] = [];
	const h = await setup({
		localSpeech: async (_text, _signal, options) => {
			const pcm = options?.pcm;
			calls.push(pcm?.transport ?? "wav");
			if (!pcm) return wav();
			pcm.sent?.();
			pcm.write(Uint8Array.of(1, 2));
			await finish.promise;
			pcm.write(Uint8Array.of(3, 4));
			return new Uint8Array();
		},
	});
	const { tts, turns } = voiceInference(h.inference);
	const preview = ttsInference(h.inference);
	const subject = crypto.randomUUID();
	const id = await h.store.write((db) => {
		turns.captureInTransaction!(db, subject, "tts", Date.now() + 10000);
		return tts.captureSpeechChunkInTransaction!(db, subject, 0);
	});
	const output: number[] = [];
	const pending = tts.executeRequest!(
		id,
		"最初の句、",
		freshSignal(),
		{},
		(actual, bytes) => {
			expect(actual).toBe(id);
			output.push(...bytes);
		},
	);
	try {
		await waitFor(() => output.length > 0);
		expect(output).toEqual([1, 2]);
		expect(turns.validRequest!(id)).toBe(false);
		const sample = preview.speak("試聴", freshSignal());
		const joined = tts.speak("試聴", freshSignal());
		await Bun.sleep(10);
		expect(calls).toEqual(["websocket"]);
		finish.resolve();
		const receipt = await pending;
		expect(output).toEqual([1, 2, 3, 4]);
		expect(turns.validRequest!(id)).toBe(false);
		expect(
			await h.store.write((db) => tts.acceptInTransaction!(db, receipt)),
		).toBe(true);
		expect(turns.validRequest!(id)).toBe(true);
		expect(await Promise.all([sample, joined])).toEqual([wav(), wav()]);
		expect(calls).toEqual(["websocket", "wav"]);
	} finally {
		finish.resolve();
	}
});
