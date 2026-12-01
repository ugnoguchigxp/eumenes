import { browserTiming } from "../../../performance";
import VadWorker from "../worklet/vad.worker.ts?worker";
import type { VadRequest, VadResponse } from "../worklet/vad.worker";
import {
	VoiceDetectorError,
	type VoiceDetectorFailure,
} from "./voice-detector-error";

/** Speech probability of 512-sample 16 kHz windows, classified in the order they are given. */
export type SpeechClassifier = {
	classify(window: Float32Array): number | Promise<number>;
	/** Starts a new stream: the model forgets what it heard. */
	reset(): void;
	close(): void;
};

const LOAD_LIMIT_MS = 15_000;
/** An answer this late means the worker has stalled: detection would silently stop. */
const ANSWER_LIMIT_MS = 3_000;
/** Answers slower than this are recorded (User Timing) to find a too-slow device. */
const SLOW_ANSWER_MS = 300;

function timedFailure(failure: VoiceDetectorFailure, started?: number) {
	return new VoiceDetectorError({
		...failure,
		elapsedMs:
			started === undefined
				? undefined
				: Math.round(performance.now() - started),
	});
}

/** Loads the model in a worker; rejects with `voice_detector_unavailable` when it cannot. */
export function createSpeechClassifier(): Promise<SpeechClassifier> {
	const started = performance.now();
	let worker: Worker;
	try {
		worker = new VadWorker();
	} catch {
		throw timedFailure({ reason: "worker_start_failed" }, started);
	}
	const send = (request: VadRequest, transfer: Transferable[] = []) =>
		worker.postMessage(request, transfer);
	const pending = new Map<
		number,
		{
			resolve: (p: number) => void;
			reject: (e: Error) => void;
			sent: number;
		}
	>();
	let nextId = 0;
	let terminal: VoiceDetectorError | undefined;
	const close = (
		error = new VoiceDetectorError({ reason: "inference_failed" }),
	) => {
		if (terminal) return;
		terminal = error;
		worker.terminate();
		for (const { reject } of pending.values()) reject(error);
		pending.clear();
	};
	const classifier: SpeechClassifier = {
		classify(window) {
			if (terminal) return Promise.reject(terminal);
			const oldest = pending.values().next().value;
			if (oldest && performance.now() - oldest.sent > ANSWER_LIMIT_MS) {
				const error = timedFailure(
					{ reason: "inference_timeout" },
					oldest.sent,
				);
				close(error);
				return Promise.reject(error);
			}
			const id = nextId++;
			const copy = window.slice();
			return new Promise<number>((resolve, reject) => {
				pending.set(id, { resolve, reject, sent: performance.now() });
				send({ type: "classify", id, window: copy }, [copy.buffer]);
			});
		},
		reset: () => {
			if (!terminal) send({ type: "reset" });
		},
		close,
	};
	return new Promise((resolve, reject) => {
		let ready = false;
		const fail = (
			failure: VoiceDetectorFailure = {
				reason: ready ? "inference_failed" : "initialization_failed",
			},
		) => {
			clearTimeout(timer);
			const since = ready ? pending.values().next().value?.sent : started;
			const error = timedFailure(failure, since);
			close(error);
			reject(error);
		};
		const timer = setTimeout(
			() => fail({ reason: "initialization_timeout" }),
			LOAD_LIMIT_MS,
		);
		worker.onerror = () =>
			fail({ reason: ready ? "inference_failed" : "worker_start_failed" });
		worker.onmessage = (event: MessageEvent<VadResponse>) => {
			if (terminal) return;
			const message = event.data;
			if (message.type === "ready") {
				ready = true;
				clearTimeout(timer);
				resolve(classifier);
			} else if (message.type === "failed") fail(message.failure);
			else {
				const request = pending.get(message.id);
				pending.delete(message.id);
				if (!request) return;
				if (performance.now() - request.sent > SLOW_ANSWER_MS)
					browserTiming("vad_answer", {}, request.sent);
				request.resolve(message.probability);
			}
		};
	});
}
