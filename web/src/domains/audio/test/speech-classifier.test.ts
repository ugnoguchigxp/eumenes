import { afterEach, expect, test, vi } from "bun:test";
import { createSpeechClassifier } from "../controller/speech-classifier";
import type { VadResponse } from "../worklet/vad.worker";

vi.unmock("../controller/speech-classifier");
vi.mock("../worklet/vad.worker.ts?worker", () => ({
	default: function VadWorker() {
		worker = { postMessage: vi.fn(), terminate: vi.fn() };
		return worker;
	},
}));

let worker: {
	onmessage?: (event: { data: VadResponse }) => void;
	onerror?: () => void;
	postMessage: ReturnType<typeof vi.fn>;
	terminate: ReturnType<typeof vi.fn>;
};

afterEach(() => vi.useRealTimers());

test("reports a worker script that could not start", async () => {
	const start = createSpeechClassifier();
	worker.onerror!();
	await expect(start).rejects.toMatchObject({
		message: "voice_detector_unavailable",
		failure: { reason: "worker_start_failed", elapsedMs: expect.any(Number) },
	});
	expect(worker.terminate).toHaveBeenCalledOnce();
});

test("reports the time spent waiting for detector initialization", async () => {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
	const failure = expect(createSpeechClassifier()).rejects.toMatchObject({
		message: "voice_detector_unavailable",
		failure: { reason: "initialization_timeout", elapsedMs: 15_000 },
	});
	await vi.advanceTimersByTimeAsync(15_000);
	await failure;
	expect(worker.terminate).toHaveBeenCalledOnce();
});

test("keeps the timeout reason for pending and subsequent inference requests", async () => {
	vi.useFakeTimers({ toFake: ["performance"] });
	const start = createSpeechClassifier();
	worker.onmessage!({ data: { type: "ready" } });
	const classifier = await start;
	const frame = new Float32Array(512);
	const pending = Promise.resolve(classifier.classify(frame)).catch(
		(error: unknown) => error,
	);
	await vi.advanceTimersByTimeAsync(3_001);
	const failure = await Promise.resolve(classifier.classify(frame)).catch(
		(error: unknown) => error,
	);
	expect(failure).toMatchObject({
		message: "voice_detector_unavailable",
		failure: { reason: "inference_timeout", elapsedMs: 3_001 },
	});
	await expect(pending).resolves.toBe(failure);
	await expect(classifier.classify(frame)).rejects.toBe(failure);
	expect(worker.terminate).toHaveBeenCalledOnce();
});
