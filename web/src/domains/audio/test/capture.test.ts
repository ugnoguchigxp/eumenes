import { afterEach, expect, test, vi } from "bun:test";
import { createAudioController, VoiceDetectorError } from "..";
import { createSpeechClassifier } from "../controller/speech-classifier";
import { post, stubWorkletNode, workletModule } from "./worklet-fake";

afterEach(() => vi.unstubAllGlobals());

/** A square wave well inside the speech band (resampling to 16 kHz keeps it). */
const tone = (i: number, value: number) =>
	Math.floor(i / 8) % 2 ? value : -value;

function recorder(sampleRate = 16000) {
	const resume = vi.fn(async () => {});
	const stop = vi.fn();
	const nodes = stubWorkletNode();
	vi.stubGlobal("navigator", {
		mediaDevices: {
			getUserMedia: async () => ({ getTracks: () => [{ stop }] }),
		},
	});
	class Context {
		sampleRate = sampleRate;
		audioWorklet = workletModule;
		destination = {};
		resume = resume;
		async close() {}
		createMediaStreamSource() {
			return { connect() {}, disconnect() {} };
		}
	}
	vi.stubGlobal("AudioContext", Context);
	return {
		stop,
		resume,
		tail() {
			post(
				nodes.at(-1),
				Float32Array.from({ length: 128 }, (_, i) => tone(i, 0.02)),
			);
		},
		/** `count` tenths of a second, delivered in the worklet's 128-sample blocks. */
		feed(voiced: boolean, count: number) {
			for (let block = 0; block < (count * sampleRate) / 1280; block++)
				post(
					nodes.at(-1),
					Float32Array.from({ length: 128 }, (_, i) =>
						voiced ? tone(i, 0.02) : 0,
					),
				);
		},
	};
}

test("capture stays preparing until its first frame, including after resume", async () => {
	const mic = recorder();
	const state = vi.fn();
	const audio = createAudioController(
		state,
		() => {},
		() => {},
	);
	try {
		const starting = audio.start();
		expect(state.mock.lastCall?.[0].inputPhase).toBe("starting");
		await starting;
		expect(state.mock.lastCall?.[0].inputPhase).toBe("starting");
		mic.feed(false, 2);
		expect(state.mock.lastCall?.[0].inputPhase).toBe("ready");
		audio.pauseInput();
		expect(state.mock.lastCall?.[0].inputPhase).toBe("idle");
		await audio.start();
		expect(state.mock.lastCall?.[0].inputPhase).toBe("starting");
		mic.feed(false, 2);
		expect(state.mock.lastCall?.[0].inputPhase).toBe("ready");
	} finally {
		await audio.stop();
	}
	expect(state.mock.lastCall?.[0].inputPhase).toBe("idle");
});

test("cancelled microphone permission cannot make capture ready", async () => {
	const mic = recorder();
	let allow!: (stream: {
		getTracks: () => { stop: typeof mic.stop }[];
	}) => void;
	vi.stubGlobal("navigator", {
		mediaDevices: {
			getUserMedia: () =>
				new Promise((resolve) => {
					allow = resolve;
				}),
		},
	});
	const state = vi.fn();
	const audio = createAudioController(
		state,
		() => {},
		() => {},
	);
	const starting = audio.start();
	audio.pauseInput();
	allow({ getTracks: () => [{ stop: mic.stop }] });
	await starting;
	expect(state.mock.lastCall?.[0].inputPhase).toBe("idle");
	expect(mic.stop).toHaveBeenCalledTimes(1);
	await audio.stop();
});

test("the voice model loads while microphone permission is pending", async () => {
	const mic = recorder();
	const created = vi.mocked(createSpeechClassifier);
	created.mockClear();
	let allow!: (stream: {
		getTracks: () => { stop: typeof mic.stop }[];
	}) => void;
	vi.stubGlobal("navigator", {
		mediaDevices: {
			getUserMedia: () =>
				new Promise((resolve) => {
					allow = resolve;
				}),
		},
	});
	const audio = createAudioController(
		() => {},
		() => {},
		() => {},
	);
	try {
		const starting = audio.start();
		expect(created).toHaveBeenCalledTimes(1);
		allow({ getTracks: () => [{ stop: mic.stop }] });
		await starting;
		expect(created).toHaveBeenCalledTimes(1);
	} finally {
		await audio.stop();
	}
});

test("a failed model load before the microphone opens is loaded again on the next start", async () => {
	const mic = recorder();
	const created = vi.mocked(createSpeechClassifier);
	created.mockClear();
	created.mockImplementationOnce(async () => {
		throw new Error("voice_detector_unavailable");
	});
	let deny!: (error: Error) => void;
	vi.stubGlobal("navigator", {
		mediaDevices: {
			getUserMedia: () =>
				new Promise((_resolve, reject) => {
					deny = reject;
				}),
		},
	});
	const audio = createAudioController(
		() => {},
		() => {},
		() => {},
	);
	try {
		const first = audio.start();
		await new Promise((resolve) => setTimeout(resolve, 0));
		deny(new Error("denied"));
		await expect(first).rejects.toThrow("denied");
		vi.stubGlobal("navigator", {
			mediaDevices: {
				getUserMedia: async () => ({ getTracks: () => [{ stop: mic.stop }] }),
			},
		});
		await audio.start();
		expect(created).toHaveBeenCalledTimes(2);
	} finally {
		await audio.stop();
	}
});

test("a voice model that cannot even be created fails the start through the error state", async () => {
	const mic = recorder();
	const created = vi.mocked(createSpeechClassifier);
	created.mockClear();
	created.mockImplementationOnce(() => {
		throw new Error("worker_blocked");
	});
	const states = vi.fn();
	const audio = createAudioController(
		states,
		() => {},
		() => {},
	);
	try {
		await expect(audio.start()).rejects.toThrow("worker_blocked");
		expect(states.mock.lastCall?.[0]).toMatchObject({
			phase: "error",
			error: "worker_blocked",
			inputPhase: "idle",
		});
		expect(mic.stop).not.toHaveBeenCalled();
		await audio.start();
		expect(created).toHaveBeenCalledTimes(2);
	} finally {
		await audio.stop();
	}
});

test("a second stop while the first is closing still releases the voice model", async () => {
	recorder();
	const created = vi.mocked(createSpeechClassifier);
	created.mockClear();
	const close = vi.fn();
	created.mockImplementationOnce(async () => ({
		classify: () => 0,
		reset() {},
		close,
	}));
	let closes = 0;
	vi.stubGlobal(
		"AudioContext",
		class {
			sampleRate = 16000;
			audioWorklet = workletModule;
			destination = {};
			async resume() {}
			async close() {
				// A context closes once; closing it again is an InvalidStateError.
				if (closes++) throw new Error("InvalidStateError");
				await new Promise((resolve) => setTimeout(resolve, 0));
			}
			createMediaStreamSource() {
				return { connect() {}, disconnect() {} };
			}
		},
	);
	const audio = createAudioController(
		() => {},
		() => {},
		() => {},
	);
	await audio.start();
	await Promise.all([audio.stop(), audio.stop()]);
	expect(close).toHaveBeenCalled();
});

test("microphone failure clears capture preparation", async () => {
	recorder();
	vi.stubGlobal("navigator", {
		mediaDevices: {
			getUserMedia: async () => {
				throw new Error("denied");
			},
		},
	});
	const state = vi.fn();
	const audio = createAudioController(
		state,
		() => {},
		() => {},
	);
	await expect(audio.start()).rejects.toThrow("denied");
	expect(state.mock.lastCall?.[0]).toMatchObject({
		phase: "error",
		inputPhase: "idle",
	});
	await audio.stop();
});

test("a continuous 12-second question stays intact until its final silence", async () => {
	const mic = recorder(),
		segment = vi.fn(),
		speech = vi.fn();
	const audio = createAudioController(() => {}, speech, segment, {
		silenceMs: 700,
	});
	try {
		await audio.start();
		mic.feed(true, 120);
		expect(segment).not.toHaveBeenCalled();
		mic.feed(false, 8);
		expect(segment).toHaveBeenCalledTimes(1);
		expect(speech).toHaveBeenCalledTimes(1);
		const bytes = segment.mock.calls[0]![0] as Uint8Array;
		expect(new DataView(bytes.buffer).getUint32(40, true)).toBe(128 * 1600 * 2);
	} finally {
		await audio.stop();
	}
});

test("worklet capture retains a long question and downsamples its complete audio", async () => {
	const mic = recorder(48000),
		segment = vi.fn();
	const audio = createAudioController(
		() => {},
		() => {},
		segment,
		{ silenceMs: 700 },
	);
	try {
		await audio.start();
		mic.feed(true, 120);
		expect(segment).not.toHaveBeenCalled();
		mic.feed(false, 8);
		expect(segment).toHaveBeenCalledTimes(1);
		const header = new DataView(
			(segment.mock.calls[0]![0] as Uint8Array).buffer,
		);
		expect(header.getUint32(24, true)).toBe(16000);
		// 12 s of speech plus the silence up to the 2048-sample frame that ends the question.
		expect(header.getUint32(40, true)).toBe(406868);
	} finally {
		await audio.stop();
	}
});

test("a failed microphone resume releases its stream so another start can recover", async () => {
	const mic = recorder(),
		segment = vi.fn();
	const audio = createAudioController(
		() => {},
		() => {},
		segment,
		{ silenceMs: 700 },
	);
	try {
		await audio.start();
		audio.pauseInput();
		mic.resume.mockRejectedValueOnce(new Error("resume_failed"));
		await expect(audio.start()).rejects.toThrow("resume_failed");
		expect(mic.stop).toHaveBeenCalledTimes(2);
		await audio.start();
		mic.feed(true, 10);
		mic.feed(false, 8);
		expect(segment).toHaveBeenCalledTimes(1);
	} finally {
		await audio.stop();
	}
});

test("pausing from the final segment callback cannot resend the same recording", async () => {
	const mic = recorder();
	const segment = vi.fn(() => audio.pauseInput());
	const audio = createAudioController(
		() => {},
		() => {},
		segment,
	);
	try {
		await audio.start();
		mic.feed(true, 10);
		audio.pauseInput();
		expect(segment).toHaveBeenCalledTimes(1);
		expect(mic.stop).toHaveBeenCalledTimes(1);
	} finally {
		await audio.stop();
	}
});

test("manual microphone pause retains the worklet's incomplete final frame", async () => {
	const mic = recorder(48000),
		segment = vi.fn();
	const audio = createAudioController(
		() => {},
		() => {},
		segment,
	);
	try {
		await audio.start();
		mic.feed(true, 10);
		mic.tail();
		audio.pauseInput();
		expect(segment).toHaveBeenCalledTimes(1);
		expect(
			new DataView((segment.mock.calls[0]![0] as Uint8Array).buffer).getUint32(
				40,
				true,
			),
		).toBe(Math.floor((48000 + 128) / 3) * 2);
	} finally {
		await audio.stop();
	}
});

test("the default silence interval keeps a one-second pause inside a single question", async () => {
	const mic = recorder(),
		segment = vi.fn();
	const audio = createAudioController(
		() => {},
		() => {},
		segment,
	);
	try {
		await audio.start();
		mic.feed(true, 10);
		mic.feed(false, 10);
		expect(segment).not.toHaveBeenCalled();
		mic.feed(true, 10);
		// Silence is decided per 32 ms window inside 2048-sample frames, so 1.5 s completes after
		// 1.5 s plus at most one frame.
		mic.feed(false, 15);
		expect(segment).not.toHaveBeenCalled();
		mic.feed(false, 1);
		expect(segment).toHaveBeenCalledTimes(1);
		expect(
			new DataView((segment.mock.calls[0]![0] as Uint8Array).buffer).getUint32(
				40,
				true,
			),
		).toBe(147456);
	} finally {
		await audio.stop();
	}
});

test("speech starts before the pre-roll, silence, resumed speech and tail form one exact PCM stream", async () => {
	const mic = recorder(48000),
		segment = vi.fn(),
		start = vi.fn();
	const blocks: Uint8Array[] = [];
	const audio = createAudioController(() => {}, start, segment, {
		silenceMs: 1400,
		onPcm(block) {
			expect(start).toHaveBeenCalledTimes(1);
			blocks.push(block);
		},
	});
	try {
		await audio.start();
		mic.feed(false, 6);
		expect(blocks).toHaveLength(0);
		mic.feed(true, 10);
		const n = blocks.length;
		expect(n).toBeGreaterThan(0);
		mic.feed(false, 10);
		expect(blocks.length).toBeGreaterThan(n);
		expect(segment).not.toHaveBeenCalled();
		mic.feed(true, 10);
		mic.feed(false, 16);
		expect(start).toHaveBeenCalledTimes(1);
		expect(segment).toHaveBeenCalledTimes(1);
		const pcm = Buffer.concat(blocks);
		expect(pcm.equals(segment.mock.calls[0]![0].subarray(44))).toBe(true);
		expect(pcm.subarray(0, 3200).every((v) => !v)).toBe(true);
		expect(pcm.subarray(-32000).every((v) => !v)).toBe(true);
		expect(pcm.some(Boolean)).toBe(true);
	} finally {
		await audio.stop();
	}
});

test("the capture limit sends the retained recording once, stops the microphone and reports the limit", async () => {
	const mic = recorder(),
		segment = vi.fn(),
		notice = vi.fn(),
		state = vi.fn();
	const audio = createAudioController(state, () => {}, segment, {
		onNotice: notice,
	});
	try {
		await audio.start();
		mic.feed(true, 650);
		expect(segment).toHaveBeenCalledTimes(1);
		expect(segment.mock.calls[0]![0]).toHaveLength(1_920_044);
		expect(notice).toHaveBeenCalledWith("recording_limit");
		expect(mic.stop).toHaveBeenCalledTimes(1);
		expect(state.mock.lastCall?.[0].phase).toBe("idle");
	} finally {
		await audio.stop();
	}
});

test("overlapping starts share one model load, and stop during the load releases it", async () => {
	recorder();
	const created = vi.mocked(createSpeechClassifier);
	created.mockClear();
	let finish!: () => void;
	const close = vi.fn();
	created.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				finish = () => resolve({ classify: () => 0, reset() {}, close });
			}),
	);
	const audio = createAudioController(
		() => {},
		() => {},
		() => {},
	);
	const first = audio.start();
	await vi.waitFor(() => expect(created).toHaveBeenCalledTimes(1));
	audio.pauseInput();
	const second = audio.start();
	await audio.stop();
	finish();
	await Promise.allSettled([first, second]);
	expect(created).toHaveBeenCalledTimes(1);
	expect(close).toHaveBeenCalled();
});

test("a model that fails while listening is reported and loaded again on the next start", async () => {
	const mic = recorder();
	const created = vi.mocked(createSpeechClassifier);
	created.mockClear();
	const close = vi.fn();
	const failure = new VoiceDetectorError({
		reason: "inference_timeout",
		elapsedMs: 3_001,
	});
	created.mockImplementationOnce(async () => ({
		classify: () => Promise.reject(failure),
		reset() {},
		close,
	}));
	const lost = vi.fn();
	const segment = vi.fn();
	const audio = createAudioController(
		() => {},
		() => {},
		segment,
		{
			silenceMs: 700,
			onLost: lost,
		},
	);
	try {
		await audio.start();
		mic.feed(true, 2);
		await new Promise((resolve) => setTimeout(resolve, 0));
		mic.feed(true, 1);
		expect(lost).toHaveBeenCalledExactlyOnceWith(
			"voice_detector_unavailable",
			failure,
		);
		audio.pauseInput();
		await audio.start();
		expect(created).toHaveBeenCalledTimes(2);
		mic.feed(true, 10);
		mic.feed(false, 8);
		expect(segment).toHaveBeenCalledTimes(1);
	} finally {
		await audio.stop();
	}
});

test("speech is acknowledged immediately and each recording is handed off once", async () => {
	const mic = recorder();
	const speech = vi.fn();
	const segment = vi.fn();
	const audio = createAudioController(() => {}, speech, segment, {
		silenceMs: 1500,
	});
	try {
		await audio.start();
		// A short reply after a second of room tone (the pre-roll is not counted).
		mic.feed(false, 10);
		mic.feed(true, 3);
		mic.feed(false, 16);
		expect(segment).toHaveBeenCalledTimes(1);
		expect(speech).toHaveBeenCalledTimes(1);
		// Capture is acknowledged before recognition; no cumulative requests during speech.
		mic.feed(true, 24);
		expect(speech).toHaveBeenCalledTimes(2);
		expect(segment).toHaveBeenCalledTimes(1);
		mic.feed(false, 18);
		expect(segment).toHaveBeenCalledTimes(2);
	} finally {
		await audio.stop();
	}
});
