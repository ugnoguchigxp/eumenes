import { expect, test, vi } from "bun:test";
import type { VoiceTurn } from "../../../../../api/domains/voice-dialogue/contracts";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import { createStreamCapture } from "../hooks/stream-capture";

function fixture() {
	const input = {
		utteranceId: crypto.randomUUID(),
		sessionId: crypto.randomUUID(),
		generation: 1,
		sequence: 1,
	};
	const turn: VoiceTurn = {
		...input,
		status: "recognizing",
		revision: 0,
		text: null,
		runId: null,
		error: null,
	};
	const open = Promise.withResolvers<VoiceTurn | null>();
	const preview = vi.fn(),
		disconnected = vi.fn(),
		cancel = vi.fn(async () => {});
	const append = vi.fn<VoiceDialogueClient["voiceAppendCapture"]>(
		async () => {},
	);
	const events = Promise.withResolvers<void>();
	let receive!: (value: VoiceTurn) => void;
	const client = {
		voiceOpenCapture: () => open.promise,
		voiceAppendCapture: append,
		voiceCancel: cancel,
		watchVoiceInput: (
			_: string,
			_signal: AbortSignal,
			send: typeof receive,
		) => {
			receive = send;
			return events.promise;
		},
	} as unknown as VoiceDialogueClient;
	const capture = createStreamCapture(
		client,
		async () => input,
		preview,
		disconnected,
	);
	return {
		capture,
		open,
		turn,
		append,
		preview,
		disconnected,
		cancel,
		events,
		send: (update: Partial<VoiceTurn>) => receive({ ...turn, ...update }),
	};
}

test("an outstanding append, pre-roll and short tail reach the same capture once in sample order", async () => {
	const f = fixture();
	const upload = Promise.withResolvers<void>();
	f.append.mockImplementationOnce(() => upload.promise);
	f.capture.push(new Uint8Array(32128).fill(1));
	expect(f.append).not.toHaveBeenCalled();
	f.open.resolve(f.turn);
	expect(await f.capture.admitted()).toBe(true);
	f.send({ text: "途中", asrRevision: 1 });
	f.capture.push(new Uint8Array([2, 3]));
	const result = f.capture.finish(32130 + 44);
	expect(f.append).toHaveBeenCalledTimes(1);
	upload.resolve();
	expect((await result)?.text).toBe("途中");
	expect(f.append.mock.calls.map(([, at, pcm]) => [at, pcm?.length])).toEqual([
		[0, 32000],
		[16000, 130],
		[16065, undefined],
	]);
	expect(f.append.mock.calls[1]![2]!.slice(-2)).toEqual(new Uint8Array([2, 3]));
	f.send({ text: "古い結果" });
	expect(f.preview).toHaveBeenCalledTimes(1);
	expect(f.cancel).not.toHaveBeenCalled();
});

test("discard during admission retires a reserved id without sending buffered audio", async () => {
	const f = fixture();
	await Promise.resolve();
	f.capture.push(new Uint8Array(3200));
	const done = f.capture.discard();
	f.open.resolve(f.turn);
	await done;
	expect(await f.capture.admitted()).toBe(true);
	expect(f.cancel).toHaveBeenCalledWith(f.turn.utteranceId);
	expect(f.append).not.toHaveBeenCalled();
	await expect(f.capture.finish(3244)).rejects.toThrow("voice_input_stale");
});

test("only a positive WAV routing decision allows WAV, never an ambiguous transport failure or missing PCM", async () => {
	const wav = fixture();
	wav.open.resolve(null);
	expect(await wav.capture.finish(684)).toBeNull();
	const lost = fixture();
	lost.open.reject(new TypeError("offline"));
	await expect(lost.capture.finish(684)).rejects.toThrow("offline");
	expect(lost.cancel).toHaveBeenCalledOnce();
	const gap = fixture();
	gap.open.resolve(gap.turn);
	gap.capture.push(new Uint8Array(638));
	await expect(gap.capture.finish(684)).rejects.toThrow(
		"voice_pcm_out_of_order",
	);
	expect(gap.cancel).toHaveBeenCalledOnce();
});
test("disconnect holds the draft, failed ASR remains terminal and cannot trigger a WAV retry", async () => {
	const f = fixture();
	f.open.resolve(f.turn);
	await f.capture.admitted();
	f.events.reject(new Error("disconnected"));
	await Promise.resolve();
	expect(f.disconnected).toHaveBeenCalledOnce();
	const failed = fixture();
	failed.open.resolve(failed.turn);
	await failed.capture.admitted();
	failed.send({ status: "failed", error: "provider_failed", revision: 1 });
	expect((await failed.capture.finish(684))?.status).toBe("failed");
	expect(failed.append).not.toHaveBeenCalled();
});
