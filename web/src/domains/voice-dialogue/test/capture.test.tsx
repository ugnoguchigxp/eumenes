import { inputClientFixture } from "./input-client.fixture";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, test, vi } from "bun:test";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import { ApiError } from "../../../../../client/transport";
import type { CreateAudio } from "../../audio";
import { audioState } from "./audio-state.fixture";
import { useVoiceDialogue } from "..";

function harness(send: (...args: unknown[]) => Promise<unknown>) {
	const cache = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const wrapper = ({ children }: PropsWithChildren) => (
		<QueryClientProvider client={cache}>{children}</QueryClientProvider>
	);
	const microphones: Array<(wav: Uint8Array) => void> = [];
	let connection: "connected" | "failed" | "connecting" = "connected";
	let notifyConnection: (() => void) | undefined;
	const voiceSessionActive = vi.fn(
		async (_id: string, _generation: number, _signal: AbortSignal) => true,
	);
	let notice: (reason: "recording_limit") => void = () => {};
	const start = vi.fn(async () => {}),
		stop = vi.fn(async () => {}),
		pauseInput = vi.fn(),
		voiceStart = vi.fn(async (_id: string, _generation: number) => ({})),
		voiceStop = vi.fn(async () => ({}));
	const createAudio: CreateAudio = (_state, _speech, segment, options) => {
		microphones.push(segment);
		notice = (reason) => options?.onNotice?.(reason);
		return {
			start,
			pauseInput,
			stop,
			stopPlayback() {},
			play: async () => {},
		};
	};
	const voiceSend = vi.fn(send);
	const client = inputClientFixture({
		identity: "capture-regression",
		voiceStart,
		voiceStop,
		voiceSend,
		voiceSessionActive,
		changesState: () => connection,
		subscribeChangesState: (listener: () => void) => {
			notifyConnection = listener;
			return () => {
				notifyConnection = undefined;
			};
		},
		voiceTurn: async (id: string) => ({
			utteranceId: id,
			status: "completed",
			text: "",
			error: null,
		}),
		voiceCancel: async () => ({}),
	} as unknown as VoiceDialogueClient);
	const audio = audioState();
	const hook = renderHook(
		() => useVoiceDialogue(client, audio.update, createAudio),
		{
			wrapper,
		},
	);
	return {
		audio,
		hook,
		start,
		stop,
		pauseInput,
		voiceStart,
		voiceStop,
		voiceSend,
		voiceSessionActive,
		connection: (next: typeof connection) => {
			connection = next;
			notifyConnection?.();
		},
		segment: () => microphones.at(-1)!(new Uint8Array(44)),
		notice: () => notice("recording_limit"),
		done: () => {
			hook.unmount();
			cache.clear();
		},
	};
}

test("preparation covers the session request and can be cancelled before it returns", async () => {
	const h = harness(async () => ({}));
	let release!: () => void;
	h.voiceStart.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				release = () => resolve({});
			}),
	);
	try {
		let starting!: Promise<void>;
		act(() => {
			starting = h.hook.result.current.start();
		});
		expect(h.audio.current().inputPhase).toBe("starting");
		expect(h.hook.result.current.active).toBe(true);
		await act(async () => h.hook.result.current.pause());
		expect(h.audio.current().inputPhase).toBe("idle");
		await act(async () => {
			release();
			await starting;
		});
		expect(h.start).not.toHaveBeenCalled();
		expect(h.audio.current().inputPhase).toBe("idle");
	} finally {
		h.done();
	}
});

test("session request failure clears preparation and allows retry", async () => {
	const h = harness(async () => ({}));
	h.voiceStart.mockRejectedValueOnce(new Error("unavailable"));
	try {
		await act(async () => h.hook.result.current.start());
		expect(h.audio.current().inputPhase).toBe("idle");
		expect(h.hook.result.current.active).toBe(false);
		expect(h.hook.result.current.error).toBeTruthy();
		await act(async () => h.hook.result.current.start());
		expect(h.voiceStart).toHaveBeenCalledTimes(2);
	} finally {
		h.done();
	}
});

test("a late resume failure cannot clear a new session's readiness", async () => {
	const h = harness(async () => ({}));
	let reject!: (error: Error) => void;
	try {
		await act(async () => h.hook.result.current.start());
		await act(async () => h.hook.result.current.pause());
		h.start.mockImplementationOnce(
			() =>
				new Promise((_resolve, fail) => {
					reject = fail;
				}),
		);
		let resuming!: Promise<void>;
		act(() => {
			resuming = h.hook.result.current.start();
		});
		await act(async () => h.hook.result.current.stop());
		await act(async () => h.hook.result.current.start());
		h.audio.update({ inputPhase: "ready" });
		await act(async () => {
			reject(new Error("old microphone failed"));
			await resuming;
		});
		expect(h.hook.result.current.active).toBe(true);
		expect(h.hook.result.current.error).toBeNull();
		expect(h.audio.current().inputPhase).toBe("ready");
	} finally {
		h.done();
	}
});

test("backpressure retains the final recording and pauses capture until all queued uploads can finish", async () => {
	let release!: () => void;
	const first = new Promise<void>((resolve) => {
		release = resolve;
	});
	let calls = 0;
	const h = harness(async () => {
		if (++calls === 1) await first;
		return {};
	});
	try {
		await act(async () => h.hook.result.current.start());
		act(() => {
			h.segment();
			h.segment();
			h.segment();
			h.segment(); // Frames delivered after the pause cannot grow the queue.
		});
		await waitFor(() => expect(h.voiceSend).toHaveBeenCalledTimes(1));
		expect(h.hook.result.current.active).toBe(false);
		expect(h.pauseInput).toHaveBeenCalledTimes(1);
		await act(async () => h.hook.result.current.start());
		expect(h.start).toHaveBeenCalledTimes(1);
		await act(async () => release());
		await waitFor(() => expect(h.voiceSend).toHaveBeenCalledTimes(3));
		expect(h.voiceSend.mock.calls.map((args) => args[2])).toEqual([1, 2, 3]);
		await act(async () => h.hook.result.current.start());
		expect(h.start).toHaveBeenCalledTimes(2);
		expect(h.voiceStart).toHaveBeenCalledTimes(1);
	} finally {
		h.done();
	}
});

test("the recording limit pauses the visible microphone and lets the same session resume", async () => {
	const h = harness(async () => ({}));
	try {
		await act(async () => h.hook.result.current.start());
		act(() => {
			h.segment();
			h.notice();
		});
		await waitFor(() => expect(h.voiceSend).toHaveBeenCalledTimes(1));
		expect(h.hook.result.current.active).toBe(false);
		expect(h.hook.result.current.error).toContain("60秒");
		await act(async () => h.hook.result.current.start());
		expect(h.hook.result.current.active).toBe(true);
		expect(h.hook.result.current.error).toBeNull();
		expect(h.voiceStart).toHaveBeenCalledTimes(1);
	} finally {
		h.done();
	}
});

test("a capture pause during startup cannot be overwritten by the late startup completion", async () => {
	const h = harness(async () => ({}));
	h.start.mockImplementationOnce(async () => {
		h.notice();
	});
	try {
		await act(async () => h.hook.result.current.start());
		expect(h.hook.result.current.active).toBe(false);
		await act(async () => h.hook.result.current.start());
		expect(h.hook.result.current.active).toBe(true);
		expect(h.start).toHaveBeenCalledTimes(2);
	} finally {
		h.done();
	}
});

test("an upload failure pauses the mic and an explicit restart opens a usable new session", async () => {
	let fail = true;
	const h = harness(async () => {
		if (fail) throw new Error("upload_rejected");
		return {};
	});
	try {
		await act(async () => h.hook.result.current.start());
		act(() => h.segment());
		await waitFor(() =>
			expect(h.hook.result.current.error).toContain("upload_rejected"),
		);
		expect(h.hook.result.current.active).toBe(false);
		fail = false;
		await act(async () => h.hook.result.current.start());
		expect(h.voiceStart).toHaveBeenCalledTimes(2);
		expect(h.voiceStop).toHaveBeenCalledTimes(1);
		act(() => h.segment());
		await waitFor(() => expect(h.voiceSend).toHaveBeenCalledTimes(2));
		expect(h.voiceSend.mock.calls[1]![2]).toBe(1);
		expect(h.voiceSend.mock.calls[1]![0]).not.toBe(
			h.voiceSend.mock.calls[0]![0],
		);
	} finally {
		h.done();
	}
});

test("a rejected session closes local capture and the next start uses a fresh session", async () => {
	const inactive = new ApiError(400, "voice_session_inactive", "request-id");
	const h = harness(async () => ({}));
	h.voiceSend.mockRejectedValueOnce(inactive);
	try {
		await act(async () => h.hook.result.current.start());
		act(() => {
			h.segment();
			h.segment();
		});
		await waitFor(() => expect(h.hook.result.current.active).toBe(false));
		expect(h.stop).toHaveBeenCalledTimes(1);
		expect(h.audio.current().phase).toBe("idle");
		expect(h.hook.result.current.inputStatus).toBe("idle");
		expect(h.hook.result.current.failure?.cause).toBe(inactive);
		expect(h.hook.result.current.error).toContain("「音声を開始」");
		expect(h.voiceSend).toHaveBeenCalledTimes(1);
		expect(h.voiceStop).not.toHaveBeenCalled();
		expect(h.voiceStart).toHaveBeenCalledTimes(1);

		await act(async () => h.hook.result.current.start());
		act(() => h.segment());
		await waitFor(() => expect(h.voiceSend).toHaveBeenCalledTimes(2));
		const [rejected, fresh] = h.voiceSend.mock.calls;
		expect(fresh![0]).not.toBe(rejected![0]);
		expect(fresh![2]).toBe(1);
		expect(h.hook.result.current.failure).toBeNull();
	} finally {
		h.done();
	}
});

test("reconnect detects an expired session before a recording is sent", async () => {
	const h = harness(async () => ({}));
	h.voiceSessionActive.mockResolvedValueOnce(false);
	try {
		await act(async () => h.hook.result.current.start());
		const oldId = h.voiceStart.mock.calls[0]?.[0];
		act(() => h.connection("failed"));
		expect(h.hook.result.current.active).toBe(false);
		expect(h.hook.result.current.checkingSession).toBe(true);
		expect(h.pauseInput).toHaveBeenCalledTimes(1);
		await act(async () => {
			await h.hook.result.current.start();
			h.segment();
		});
		expect(h.start).toHaveBeenCalledTimes(1);
		expect(h.voiceSend).not.toHaveBeenCalled();

		await act(async () => h.connection("connected"));
		expect(h.hook.result.current.checkingSession).toBe(false);
		expect(h.hook.result.current.notice).toContain(
			"音声セッションが終了しました",
		);
		expect(h.voiceSessionActive).toHaveBeenCalledWith(
			oldId,
			1,
			expect.any(AbortSignal),
		);
		expect(h.voiceStart).toHaveBeenCalledTimes(1);
		expect(h.voiceSend).not.toHaveBeenCalled();

		await act(async () => h.hook.result.current.start());
		expect(h.voiceStart).toHaveBeenCalledTimes(2);
		expect(h.hook.result.current.notice).toBeNull();
		act(() => h.segment());
		await waitFor(() => expect(h.voiceSend).toHaveBeenCalledTimes(1));
		expect(h.voiceSend.mock.calls[0]?.[0]).toBe(
			h.voiceStart.mock.calls[1]?.[0],
		);
		expect(h.voiceSend.mock.calls[0]?.[0]).not.toBe(oldId);
		expect(h.voiceSend.mock.calls[0]?.[2]).toBe(1);
		expect(h.voiceStop).not.toHaveBeenCalled();
	} finally {
		h.done();
	}
});

test("reconnecting to a live session keeps its identity, even if the first check failed", async () => {
	const h = harness(async () => ({}));
	h.voiceSessionActive.mockRejectedValueOnce(new TypeError("connection lost"));
	try {
		await act(async () => h.hook.result.current.start());
		act(() => h.connection("failed"));
		await act(async () => h.connection("connected"));
		expect(h.hook.result.current.notice).toContain("確認できませんでした");
		expect(h.hook.result.current.active).toBe(false);
		await act(async () => h.hook.result.current.start());
		expect(h.hook.result.current.active).toBe(true);
		expect(h.hook.result.current.notice).toBeNull();
		expect(h.voiceStart).toHaveBeenCalledTimes(1);
		expect(h.voiceSessionActive).toHaveBeenCalledTimes(2);
	} finally {
		h.done();
	}
});

test("a validity check finishing after stop cannot invalidate a new session", async () => {
	const h = harness(async () => ({}));
	const stale = Promise.withResolvers<boolean>();
	h.voiceSessionActive.mockReturnValueOnce(stale.promise);
	try {
		await act(async () => h.hook.result.current.start());
		act(() => h.connection("failed"));
		act(() => h.connection("connected"));
		await act(async () => h.hook.result.current.stop());
		await act(async () => h.hook.result.current.start());
		await act(async () => stale.resolve(false));
		expect(h.hook.result.current.active).toBe(true);
		expect(h.hook.result.current.notice).toBeNull();
		expect(h.voiceSessionActive.mock.calls[0]?.[2].aborted).toBe(true);
	} finally {
		h.done();
	}
});
