import { queryRoots } from "../../../queryKeys";
import { inputClientFixture } from "./input-client.fixture";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, test, vi } from "bun:test";
import type { VoiceTurn } from "../../../../../api/domains/voice-dialogue/contracts";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import type { CreateAudio } from "../../audio";
import { audioState } from "./audio-state.fixture";
import { useVoiceDialogue } from "..";

function setup(draft?: Parameters<typeof useVoiceDialogue>[7]) {
	const cache = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const wrapper = ({ children }: PropsWithChildren) => (
		<QueryClientProvider client={cache}>{children}</QueryClientProvider>
	);
	let speech = () => {},
		segment = (_wav: Uint8Array) => {};
	let sessionId = "",
		busy = false;
	const turns = new Map<string, VoiceTurn>();
	const ids: string[] = [];
	const listeners = new Map<string, (turn: VoiceTurn) => void>();
	const disconnects = new Map<string, (error: Error) => void>();
	const voiceCancel = vi.fn(async () => {});
	const stopPlayback = vi.fn();
	const voiceCommit = vi.fn(async (id: string) => {
		const turn = turns.get(id)!;
		turn.status = "responding";
		turn.runId = "accepted-run";
		return turn;
	});
	const reads = vi.fn(async (id: string) => ({ ...turns.get(id)! }));
	const client = inputClientFixture({
		identity: "correction-test",
		watchVoiceInput: (
			id: string,
			signal: AbortSignal,
			receive: (turn: VoiceTurn) => void,
		) =>
			new Promise<void>((resolve, reject) => {
				disconnects.set(id, reject);
				listeners.set(id, receive);
				signal.addEventListener(
					"abort",
					() => {
						listeners.delete(id);
						resolve();
					},
					{ once: true },
				);
			}),
		voiceStart: async (id: string) => {
			sessionId = id;
		},
		voiceStop: async () => {},
		voiceCancel,
		voiceSend: async (
			_s: string,
			generation: number,
			sequence: number,
			id: string,
		) => {
			ids.push(id);
			turns.set(id, {
				utteranceId: id,
				sessionId,
				generation,
				sequence,
				revision: 0,
				status: "recognizing",
				text: null,
				runId: null,
				error: null,
			});
			return turns.get(id)!;
		},
		voiceTurn: reads,
		voiceCommit,
	} as unknown as VoiceDialogueClient);
	const createAudio: CreateAudio = (_state, onSpeech, onSegment) => {
		speech = () => {
			busy = true;
			onSpeech();
		};
		segment = (wav) => {
			busy = false;
			onSegment(wav);
		};
		return {
			start: async () => {},
			stop: async () => {},
			pauseInput() {},
			stopPlayback,
			play: async () => {},
			isInputBusy: () => busy,
		};
	};
	const hook = renderHook(
		() =>
			useVoiceDialogue(
				client,
				audioState().update,
				createAudio,
				undefined,
				undefined,
				undefined,
				undefined,
				draft,
			),
		{ wrapper },
	);
	return {
		hook,
		ids,
		voiceCommit,
		voiceCancel,
		stopPlayback,
		reads,
		cached: (index: number) =>
			cache.getQueryData<VoiceTurn>([
				queryRoots.voiceDialogue,
				client.identity,
				ids[index],
			]),
		refresh: () => cache.invalidateQueries(),
		disconnect: async (index: number, patch: Partial<VoiceTurn>) => {
			await waitFor(() => expect(disconnects.has(ids[index]!)).toBe(true));
			Object.assign(turns.get(ids[index]!)!, patch);
			await act(async () =>
				disconnects.get(ids[index]!)!(new Error("disconnected")),
			);
		},
		speech: () => act(() => speech()),
		segment: () => act(() => segment(new Uint8Array(44))),
		update: async (index: number, patch: Partial<VoiceTurn>) => {
			const id = ids[index]!;
			await waitFor(() => expect(listeners.has(id)).toBe(true));
			Object.assign(turns.get(id)!, patch);
			await act(async () => listeners.get(id)!({ ...turns.get(id)! }));
		},
		done: () => {
			hook.unmount();
			cache.clear();
		},
	};
}

test("resumed speech keeps the accepted pending input and commits the combined result once", async () => {
	const h = setup();
	try {
		await act(async () => h.hook.result.current.start());
		h.speech();
		h.segment();
		await waitFor(() => expect(h.ids).toHaveLength(1));
		// The speaker resumes before the first transcript arrives, so it is not sent yet.
		h.speech();
		await h.update(0, {
			text: "明日の予定を",
			status: "input_ready",
			revision: 2,
		});
		await waitFor(() =>
			expect(h.hook.result.current.transcription?.text).toBe("明日の予定を"),
		);
		const expected = "明日の予定を\nいえ、来週の予定を教えて";
		h.segment();
		await waitFor(() => expect(h.ids).toHaveLength(2));
		expect(h.hook.result.current.transcription?.text).toBe("明日の予定を");
		expect(h.voiceCommit).not.toHaveBeenCalled();
		await h.update(1, { text: expected, status: "input_ready", revision: 2 });
		await waitFor(() =>
			expect(h.voiceCommit).toHaveBeenCalledExactlyOnceWith(
				h.ids[1],
				2,
				undefined,
				undefined,
			),
		);
		expect(h.hook.result.current.transcription?.text).toBe(expected);
		h.speech();
		expect(h.hook.result.current.inputStatus).toBe("capturing");
		expect(h.hook.result.current.transcription).toBeNull();
	} finally {
		h.done();
	}
});

test("a failed transcription reports its error and is never committed", async () => {
	const h = setup();
	try {
		await act(async () => h.hook.result.current.start());
		h.speech();
		h.segment();
		await waitFor(() => expect(h.ids).toHaveLength(1));
		await h.update(0, {
			status: "failed",
			error: "voice_input_capacity",
			revision: 2,
		});
		await waitFor(() =>
			expect(h.hook.result.current.error).toContain("文字起こしが長く"),
		);
		expect(h.voiceCommit).not.toHaveBeenCalled();
	} finally {
		h.done();
	}
});

test("editing takes the input away from automatic send without interrupting output", async () => {
	const h = setup();
	try {
		await act(async () => h.hook.result.current.start());
		h.speech();
		h.segment();
		await waitFor(() => expect(h.ids).toHaveLength(1));
		await act(async () => h.hook.result.current.takeInputOwnership());
		await h.update(0, {
			status: "input_ready",
			text: "編集前の認識",
			revision: 2,
		});
		expect(h.voiceCommit).not.toHaveBeenCalled();
		expect(h.hook.result.current.transcription).toBeNull();
		expect(h.hook.result.current.active).toBe(false);
		expect(h.hook.result.current.inputHold).toBe("edited");
		expect(h.stopPlayback).not.toHaveBeenCalled();
		expect(h.voiceCancel).toHaveBeenCalledWith(h.ids[0]);
	} finally {
		h.done();
	}
});

test("editing an unsubmitted recording does not request a nonexistent turn", async () => {
	const h = setup();
	try {
		await act(async () => h.hook.result.current.start());
		h.speech();
		await act(async () => h.hook.result.current.takeInputOwnership());
		expect(h.ids).toHaveLength(0);
		expect(h.reads).not.toHaveBeenCalled();
		expect(h.voiceCancel).not.toHaveBeenCalled();
		expect(h.hook.result.current.error).toBeNull();
		expect(h.hook.result.current.inputHold).toBe("edited");
	} finally {
		h.done();
	}
});

test("recognition bypasses global refetches and delivers accepted text directly", async () => {
	const h = setup();
	try {
		await act(async () => h.hook.result.current.start());
		h.speech();
		h.segment();
		await waitFor(() => expect(h.ids).toHaveLength(1));
		act(() => h.hook.result.current.pause());
		await act(async () => h.refresh());
		await h.update(0, {
			status: "input_ready",
			text: "通知から届いた入力",
			revision: 2,
		});
		await waitFor(() =>
			expect(h.hook.result.current.transcription?.text).toBe(
				"通知から届いた入力",
			),
		);
		expect(h.reads).not.toHaveBeenCalled();
		expect(h.hook.result.current.inputStatus).toBe("ready");
		expect(h.voiceCommit).not.toHaveBeenCalled();
	} finally {
		h.done();
	}
});

test("a result recovered after disconnection is a draft, never an automatic message", async () => {
	const h = setup();
	try {
		await act(async () => h.hook.result.current.start());
		h.speech();
		h.segment();
		await waitFor(() => expect(h.ids).toHaveLength(1));
		await h.disconnect(0, {
			status: "input_ready",
			text: "復旧後の入力",
			revision: 2,
		});
		await waitFor(() =>
			expect(h.hook.result.current.transcription?.text).toBe("復旧後の入力"),
		);
		expect(h.hook.result.current.inputHold).toBe("disconnected");
		expect(h.voiceCommit).not.toHaveBeenCalled();
	} finally {
		h.done();
	}
});

test("late recognition stays visible without a surprise automatic send", async () => {
	let now = 0;
	const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
	const h = setup();
	try {
		await act(async () => h.hook.result.current.start());
		h.speech();
		h.segment();
		await waitFor(() => expect(h.ids).toHaveLength(1));
		now = 10_001;
		await h.update(0, {
			status: "input_ready",
			text: "遅れて届いた入力",
			revision: 2,
		});
		await waitFor(() =>
			expect(h.hook.result.current.transcription?.text).toBe(
				"遅れて届いた入力",
			),
		);
		expect(h.hook.result.current.inputHold).toBe("delayed");
		expect(h.hook.result.current.inputStatus).toBe("ready");
		expect(h.voiceCommit).not.toHaveBeenCalled();
	} finally {
		h.done();
		clock.mockRestore();
	}
});

const readyInput = {
	text: "ここを見て",
	status: "input_ready",
	revision: 2,
} as const;
async function speak(h: ReturnType<typeof setup>) {
	await act(async () => h.hook.result.current.start());
	h.speech();
	h.segment();
	await waitFor(() => expect(h.ids).toHaveLength(1));
	await h.update(0, readyInput);
}

test("voice waits for image readiness and commits only the combined utterance after resumed speech", async () => {
	const upload = Promise.withResolvers<string[]>();
	const draft = {
		busy: true,
		viewing: vi.fn(() => undefined),
		sendImages: vi.fn(
			async (commit: (ids: string[]) => Promise<VoiceTurn | undefined>) =>
				commit(await upload.promise),
		),
	};
	const h = setup(draft);
	try {
		await speak(h);
		await waitFor(() =>
			expect(h.hook.result.current.inputStatus).toBe("ready"),
		);
		expect(draft.sendImages).not.toHaveBeenCalled();
		draft.busy = false;
		h.hook.rerender();
		await waitFor(() => expect(draft.sendImages).toHaveBeenCalledOnce());
		expect(h.hook.result.current.inputStatus).toBe("sending");
		h.speech();
		await act(async () => upload.resolve(["photo"]));
		expect(h.voiceCommit).not.toHaveBeenCalled();
		h.segment();
		await waitFor(() => expect(h.ids).toHaveLength(2));
		await h.update(1, { ...readyInput, text: "ここを見て\n何色ですか" });
		await waitFor(() =>
			expect(h.voiceCommit).toHaveBeenCalledExactlyOnceWith(
				h.ids[1],
				2,
				undefined,
				undefined,
				undefined,
				undefined,
				["photo"],
			),
		);
	} finally {
		h.done();
	}
});

for (const action of ["pause", "takeInputOwnership", "stop"] as const)
	test(`a late image upload after ${action} cannot commit the old transcript`, async () => {
		const upload = Promise.withResolvers<string[]>();
		const started = vi.fn();
		const h = setup({
			busy: false,
			viewing: () => undefined,
			sendImages: async (commit) => {
				started();
				return commit(await upload.promise);
			},
		});
		try {
			await speak(h);
			await waitFor(() => expect(started).toHaveBeenCalledOnce());
			await act(async () => {
				await h.hook.result.current[action]();
			});
			await act(async () => upload.resolve(["photo"]));
			expect(h.voiceCommit).not.toHaveBeenCalled();
		} finally {
			h.done();
		}
	});

for (const reason of ["rejected", "upload"] as const)
	test(`a failed image selection or upload keeps the transcript for manual input (${reason})`, async () => {
		const h = setup({
			busy: false,
			viewing: () => undefined,
			rejected: reason === "rejected" ? "画像を減らしてください" : undefined,
			sendImages:
				reason === "upload"
					? async () => {
							throw new Error("image_not_supported");
						}
					: undefined,
		});
		try {
			await speak(h);
			await waitFor(() => expect(h.hook.result.current.active).toBe(false));
			expect(h.hook.result.current.transcription?.text).toBe(readyInput.text);
			expect(h.voiceCommit).not.toHaveBeenCalled();
		} finally {
			h.done();
		}
	});

for (const missing of ["reservation", "ids"] as const)
	test(
		"a lost picture cannot resubmit the recognition as text only: " + missing,
		async () => {
			const h = setup({
				busy: false,
				viewing: () => undefined,
				sendImages: async (commit) =>
					missing === "ids" ? commit([]) : undefined,
			});
			try {
				await speak(h);
				await waitFor(() => expect(h.hook.result.current.active).toBe(false));
				h.hook.rerender();
				expect(h.voiceCommit).not.toHaveBeenCalled();
				expect(h.hook.result.current.transcription?.text).toBe(readyInput.text);
			} finally {
				h.done();
			}
		},
	);

for (const reason of ["mismatch", "stopped", "oldRevision"] as const)
	test(`a stale receipt cannot clear a reserved picture: ${reason}`, async () => {
		const cleared = vi.fn();
		const pending = Promise.withResolvers<void>();
		const h = setup({
			busy: false,
			viewing: () => undefined,
			sendImages: async (commit) => {
				const receipt = await commit(["photo"]);
				if (receipt?.runId) cleared();
				return receipt;
			},
		});
		h.voiceCommit.mockImplementationOnce(async (id) => {
			const turn = await h.reads(id);
			await pending.promise;
			return {
				...turn,
				status: "responding",
				runId: "wrong",
				sessionId: reason === "mismatch" ? "other" : turn.sessionId,
				revision: reason === "oldRevision" ? 1 : 3,
			};
		});
		try {
			await speak(h);
			await waitFor(() => expect(h.voiceCommit).toHaveBeenCalledOnce());
			if (reason === "stopped")
				await act(async () => h.hook.result.current.stop());
			await act(async () => pending.resolve());
			expect(cleared).not.toHaveBeenCalled();
			await waitFor(() => expect(h.hook.result.current.active).toBe(false));
			if (reason !== "stopped")
				expect(h.hook.result.current.transcription?.text).toBe(readyInput.text);
		} finally {
			pending.resolve();
			h.done();
		}
	});

for (const reason of ["rejected", "failed"] as const)
	test(`an unaccepted automatic send leaves a usable draft: ${reason}`, async () => {
		const h = setup();
		if (reason === "rejected")
			h.voiceCommit.mockRejectedValueOnce(new Error("disconnected"));
		else
			h.voiceCommit.mockImplementationOnce(async (id) => ({
				...(await h.reads(id)),
				status: "failed",
				text: null,
				error: "voice_input_not_ready",
				runId: null,
			}));
		try {
			await speak(h);
			await waitFor(() => expect(h.voiceCommit).toHaveBeenCalledOnce());
			await waitFor(() => expect(h.hook.result.current.active).toBe(false));
			h.hook.rerender();
			expect(h.hook.result.current.transcription?.text).toBe(readyInput.text);
			expect(h.voiceCommit).toHaveBeenCalledOnce();
		} finally {
			h.done();
		}
	});

test("an empty ready event cannot submit an image without an actual transcript", async () => {
	const upload = vi.fn(async () => undefined);
	const h = setup({
		busy: false,
		viewing: () => undefined,
		sendImages: upload,
	});
	try {
		await act(async () => h.hook.result.current.start());
		h.speech();
		h.segment();
		await waitFor(() => expect(h.ids).toHaveLength(1));
		await h.update(0, { ...readyInput, text: null });
		await waitFor(() => expect(h.hook.result.current.active).toBe(false));
		expect(upload).not.toHaveBeenCalled();
		expect(h.voiceCommit).not.toHaveBeenCalled();
	} finally {
		h.done();
	}
});

test("a result from a different sequence cannot replace the admitted segment", async () => {
	const h = setup();
	try {
		await act(async () => h.hook.result.current.start());
		h.speech();
		h.segment();
		await waitFor(() => expect(h.ids).toHaveLength(1));
		await h.update(0, { ...readyInput, sequence: 2, revision: 9 });
		expect(h.voiceCommit).not.toHaveBeenCalled();
		expect(h.cached(0)?.sequence).toBe(1);
		await h.update(0, { ...readyInput, sequence: 1 });
		await waitFor(() => expect(h.voiceCommit).toHaveBeenCalledOnce());
	} finally {
		h.done();
	}
});

test("a lost receipt cannot reuse captured pixels for the next utterance", async () => {
	const drafts: unknown[] = [];
	const h = setup({
		busy: false,
		viewing: () => undefined,
		sendImages: async (commit, _files, draft) => {
			drafts.push(draft);
			return commit(["photo"]);
		},
	});
	h.voiceCommit.mockRejectedValueOnce(new TypeError("api_connection_failed"));
	try {
		await speak(h);
		await waitFor(() => expect(h.hook.result.current.active).toBe(false));
		await act(async () => h.hook.result.current.start());
		h.speech();
		h.segment();
		await waitFor(() => expect(h.ids).toHaveLength(2));
		await h.update(1, readyInput);
		await waitFor(() => expect(h.voiceCommit).toHaveBeenCalledTimes(2));
		expect(drafts[1]).not.toBe(drafts[0]);
	} finally {
		h.done();
	}
});
