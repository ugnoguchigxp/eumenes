// Runs the voice detector's model off the main thread. Windows arrive in order and are
// answered in order; "reset" starts a new stream.
import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import modelUrl from "../models/silero_vad.onnx?url";
import {
	createSpeechModel,
	type SpeechModel,
} from "../controller/speech-model";
import {
	VoiceDetectorError,
	type VoiceDetectorFailure,
} from "../controller/voice-detector-error";

export type VadRequest =
	{ type: "classify"; id: number; window: Float32Array } | { type: "reset" };
export type VadResponse =
	| { type: "ready" }
	| { type: "failed"; failure: VoiceDetectorFailure }
	| { type: "probability"; id: number; probability: number };

declare const self: {
	postMessage(message: VadResponse): void;
	onmessage: ((event: MessageEvent<VadRequest>) => void) | null;
};

// One thread: no SharedArrayBuffer (cross-origin isolation) is needed.
ort.env.wasm.numThreads = 1;

async function loadAsset(
	url: string,
	reason: "model_fetch_failed" | "wasm_fetch_failed",
): Promise<ArrayBuffer> {
	let httpStatus: number | undefined;
	try {
		const response = await fetch(url);
		httpStatus = response.status || undefined;
		if (response.ok) return await response.arrayBuffer();
	} catch {
		// Network and response-body errors may have no HTTP status.
	}
	throw new VoiceDetectorError({ reason, httpStatus });
}

async function loadModel(): Promise<SpeechModel> {
	const [model, wasm] = await Promise.all([
		loadAsset(modelUrl, "model_fetch_failed"),
		loadAsset(wasmUrl, "wasm_fetch_failed"),
	]);
	// Supplying the bytes lets the worker identify a failed fetch and avoids a second download.
	ort.env.wasm.wasmBinary = wasm;
	try {
		return await createSpeechModel(ort, new Uint8Array(model));
	} finally {
		delete ort.env.wasm.wasmBinary;
	}
}

let queue = Promise.resolve();
const model = loadModel();
model.then(
	() => self.postMessage({ type: "ready" }),
	(error: unknown) =>
		self.postMessage({
			type: "failed",
			failure:
				error instanceof VoiceDetectorError
					? error.failure
					: { reason: "initialization_failed" },
		}),
);
self.onmessage = (event) => {
	const request = event.data;
	queue = queue.then(async () => {
		const loaded = await model;
		if (request.type === "reset") return loaded.reset();
		self.postMessage({
			type: "probability",
			id: request.id,
			probability: await loaded.classify(request.window),
		});
	});
	queue = queue.catch(() =>
		self.postMessage({
			type: "failed",
			failure: { reason: "inference_failed" },
		}),
	);
};
