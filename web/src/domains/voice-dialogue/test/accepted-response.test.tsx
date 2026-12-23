import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, test, vi } from "bun:test";
import type { VoiceTurn } from "../../../../../api/domains/voice-dialogue/contracts";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import type { CreateAudio } from "../../audio";
import { audioState } from "./audio-state.fixture";
import { useVoiceDialogue } from "..";

for (const mode of ["single", "newer", "mute", "unmute", "interrupt"] as const)
	test(`playback of a delayed private receipt: ${mode}`, async () => {
		const newer = mode === "newer";
		const cache = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		const wrapper = ({ children }: PropsWithChildren) => (
			<QueryClientProvider client={cache}>{children}</QueryClientProvider>
		);
		const release = Promise.withResolvers<void>();
		const turns = new Map<string, VoiceTurn>();
		const screenId = crypto.randomUUID();
		let speech = () => {};
		let segment = (_wav: Uint8Array) => {};
		const played = vi.fn(async () => ({}));
		const cancel = vi.fn(async () => ({}));
		const subscribe = vi.fn();
		const play = vi.fn(async (_bytes: Uint8Array, ended?: () => void) => {
			ended?.();
		});
		const commit = vi.fn(async (id: string) => {
			await release.promise;
			const turn: VoiceTurn = {
				...turns.get(id)!,
				revision: 3,
				status: "responding",
				runId: id,
				text: null,
				audioChunks: [],
			};
			turns.set(id, turn);
			return turn;
		});
		const client = {
			identity: "accepted-playback",
			voiceStart: async () => {},
			voiceStop: async () => {},
			voiceSpeechStarted: async () => {},
			voiceSend: async (
				sessionId: string,
				generation: number,
				sequence: number,
				utteranceId: string,
			) => {
				const turn: VoiceTurn = {
					sessionId,
					generation,
					sequence,
					utteranceId,
					status: sequence === 1 ? "input_ready" : "recognizing",
					text: sequence === 1 ? "確定した文字" : null,
					runId: null,
					error: null,
					revision: 2,
				};
				turns.set(utteranceId, turn);
				return turn;
			},
			watchVoiceInput: async () => {},
			voiceTurn: async (id: string) => turns.get(id)!,
			voiceCommit: commit,
			voicePlayed: played,
			voiceCancel: cancel,
			voiceAudio: async () => new Uint8Array(44),
			watchVoiceResponse: ((id, owner, signal, send) => {
				subscribe(id, owner.screenId);
				turns.set(id, {
					...turns.get(id)!,
					revision: 4,
					status: "ready",
					audioGeneration: 1,
					audioChunks: [{ index: 0, text: "回答です。" }],
				});
				send({
					type: "snapshot",
					utteranceId: id,
					generation: 1,
					revision: 4,
					audioGeneration: 1,
					indices: [0],
					terminal: false,
				});
				return new Promise((resolve) =>
					signal.addEventListener("abort", () => resolve("stopped"), {
						once: true,
					}),
				);
			}) as VoiceDialogueClient["watchVoiceResponse"],
		} as unknown as VoiceDialogueClient;
		const audio: CreateAudio = (_state, begin, submit) => {
			speech = begin;
			segment = submit;
			return {
				start: async () => {},
				stop: async () => {},
				stopPlayback() {},
				play,
			};
		};
		const hook = renderHook(
			({ autoSpeak }) =>
				useVoiceDialogue(
					client,
					audioState().update,
					audio,
					{ autoSpeak, outputVolume: 1, bargeIn: true } as never,
					undefined,
					screenId,
				),
			{ wrapper, initialProps: { autoSpeak: true } },
		);
		try {
			await act(async () => hook.result.current.start());
			const record = () =>
				act(() => {
					speech();
					segment(new Uint8Array(44));
				});
			record();
			await waitFor(() =>
				expect(hook.result.current.inputStatus).toBe("sending"),
			);
			const first = hook.result.current.recognitionId!;
			expect(hook.result.current.transcription?.text).toBe("確定した文字");
			if (newer) {
				record();
				await waitFor(() => expect(hook.result.current.turn?.sequence).toBe(2));
			}
			if (mode === "mute" || mode === "unmute")
				hook.rerender({ autoSpeak: false });
			if (mode === "unmute") hook.rerender({ autoSpeak: true });
			if (mode === "interrupt") act(() => hook.result.current.interrupt());
			await act(async () => release.resolve());
			if (mode !== "single" && !newer) {
				await waitFor(() =>
					expect(hook.result.current.inputStatus).toBe("sent"),
				);
				expect(commit).toHaveBeenCalledTimes(1);
				expect(subscribe).not.toHaveBeenCalled();
				expect(play).not.toHaveBeenCalled();
				return;
			}
			await waitFor(() =>
				expect(subscribe).toHaveBeenCalledExactlyOnceWith(first, screenId),
			);
			await waitFor(() => expect(played).toHaveBeenCalledTimes(1));
			expect(play).toHaveBeenCalledTimes(1);
			expect(commit).toHaveBeenCalledTimes(1);
			expect(cancel).not.toHaveBeenCalled();
			expect(hook.result.current.inputStatus).toBe(
				newer ? "recognizing" : "sent",
			);
			if (newer) expect(hook.result.current.recognitionId).not.toBe(first);
		} finally {
			release.resolve();
			hook.unmount();
			cache.clear();
		}
	});
