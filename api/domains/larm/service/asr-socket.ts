import type { AsrStream, LarmCallOptions } from "../contracts";
import { record } from "./guards";
import { LarmInferenceError } from "./inference-error";
import { endpoints, type Provider } from "./profiles";
import { openSocket } from "./speech-socket";
import { heard } from "./transcription";

const FRAME_BYTES = 320 * 2;
const SECTION_BYTES = 480_000 * 2;
// A 30s section took 6.44s to correct. Leave room before Web's 10s draft deadline.
const FINISH_TIMEOUT_MS = 8_000;
const format = { sample_rate: 16000, channels: 1, format: "s16le" };

function endpoint(provider: Provider) {
	const base = provider.baseUrl.replace(/\/+$/, "");
	const url = new URL(base.replace(/\/v1$/, "") + endpoints.asr);
	if (
		provider.name !== "asr" ||
		!["https:", "http:"].includes(url.protocol) ||
		(provider.endpoint && provider.endpoint !== url.href)
	)
		throw new Error("larm_endpoint_mismatch");
	url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
	url.pathname += "/stream";
	return url.href;
}

/** One utterance, one reader. Carry a block crossing 30 s into the next id only after done. */
export async function transcribePcm(
	provider: Provider,
	source: AsrStream,
	signal: AbortSignal,
	options?: LarmCallOptions,
	open = openSocket,
) {
	if (options?.asrLanguage && options.asrLanguage !== "ja")
		throw new Error("larm_asr_language_invalid");
	let buffered: Uint8Array<ArrayBuffer> = new Uint8Array(0);
	let total = 0;
	let prefix = "";
	function join(text: string) {
		const result = prefix + text;
		if (result.length > 4096) throw new Error("larm_invalid_contract");
		return result;
	}
	for (;;) {
		signal.throwIfAborted();
		const socket = open(endpoint(provider), {
			Authorization: `Bearer ${provider.token}`,
		});
		const text = await exchange(
			socket,
			provider,
			signal,
			options,
			(text, kind) => source.update(join(text), kind),
			async (reading, send) => {
				let bytes = 0;
				for (;;) {
					reading.throwIfAborted();
					if (buffered.length < FRAME_BYTES) {
						const next = await source.read(reading);
						reading.throwIfAborted();
						if (next === null) {
							if (buffered.length) send(buffered);
							if (!total) throw new Error("invalid_audio");
							buffered = new Uint8Array(0);
							return;
						}
						total += next.length;
						if (!next.length || next.length % 2 || total > SECTION_BYTES * 2)
							throw new Error("audio_size_invalid");
						if (buffered.length) {
							const both = new Uint8Array(buffered.length + next.length);
							both.set(buffered);
							both.set(next, buffered.length);
							buffered = both;
						} else {
							// WebSocket accepts ordinary ArrayBuffer views, including nonzero offsets.
							buffered =
								next.buffer instanceof ArrayBuffer
									? new Uint8Array(next.buffer, next.byteOffset, next.length)
									: new Uint8Array(next);
						}
					}
					if (bytes === SECTION_BYTES) return;
					while (buffered.length >= FRAME_BYTES && bytes < SECTION_BYTES) {
						reading.throwIfAborted();
						send(buffered.subarray(0, FRAME_BYTES));
						buffered = buffered.subarray(FRAME_BYTES);
						bytes += FRAME_BYTES;
					}
					if (bytes === SECTION_BYTES && buffered.length) return;
				}
			},
		);
		signal.throwIfAborted();
		prefix = join(text);
		if (!buffered.length) return prefix;
		source.update(prefix, "segment");
	}
}

function exchange(
	socket: WebSocket,
	provider: Provider,
	signal: AbortSignal,
	options: LarmCallOptions | undefined,
	update: (text: string, kind: "partial" | "correction") => void,
	pump: (
		signal: AbortSignal,
		send: (pcm: Uint8Array<ArrayBuffer>) => void,
	) => Promise<void>,
) {
	const id = crypto.randomUUID();
	const reading = new AbortController();
	return new Promise<string>((resolve, reject) => {
		let state:
			"opening" | "starting" | "reading" | "ending" | "cancelling" | "ended" =
			"opening";
		let revision = -1;
		let timer: ReturnType<typeof setTimeout>;
		let failure: unknown;
		function close(error?: unknown, text = "") {
			if (state === "ended") return;
			state = "ended";
			clearTimeout(timer);
			reading.abort();
			signal.removeEventListener("abort", cancel);
			socket.onopen = socket.onclose = socket.onmessage = socket.onerror = null;
			if (signal.aborted) reject(signal.reason);
			else if (failure || error) reject(failure ?? error);
			else resolve(text);
			socket.close();
		}
		const send = (type: string, fields?: object) =>
			socket.send(JSON.stringify({ type, id, ...fields }));
		function cancel() {
			if (state === "ended" || state === "cancelling") return;
			if (state === "opening") return close(new Error("cancelled"));
			state = "cancelling";
			reading.abort();
			clearTimeout(timer);
			timer = setTimeout(() => close(new Error("cancelled")), 500);
			try {
				send("cancel");
			} catch {
				close(new Error("cancelled"));
			}
		}
		function fail(error: unknown) {
			if (state === "ended" || state === "cancelling") return;
			failure = error;
			cancel();
		}
		const timeout = () => fail(new Error("larm_asr_timeout"));
		function start() {
			if (signal.aborted) return cancel();
			state = "starting";
			try {
				send("start", { model: provider.model, language: "ja", ...format });
			} catch {
				lost();
			}
		}
		function lost() {
			if (state === "opening" || state === "starting") provider.expiresAt = 0;
			close(new Error("larm_asr_disconnected"));
		}
		function receive(data: unknown) {
			if (typeof data !== "string" || data.length > 65536)
				throw new Error("larm_asr_event_invalid");
			const message = record(JSON.parse(data));
			const { type } = message;
			if (message.id !== id && !(type === "error" && message.id == null))
				throw new Error("larm_asr_event_mismatch");
			if (type === "error") {
				const code =
					message.code ??
					(message.error as { code?: unknown })?.code ??
					message.error;
				if (
					[
						"unauthorized",
						"credential_expired",
						"token_expired",
						"invalid_token",
						"authentication_error",
						"forbidden",
						401,
						403,
					].includes(code as string | number)
				) {
					provider.expiresAt = 0;
					return close(new LarmInferenceError(401));
				}
				return close(
					code === "busy" || code === 429
						? new LarmInferenceError(429)
						: new Error("larm_asr_stream_failed"),
				);
			}
			if (type === "cancelled") return close(new Error("cancelled"));
			if (state === "cancelling") {
				if (type === "done") close(new Error("cancelled"));
				return;
			}
			if (state === "starting" && type === "ready") {
				for (const [key, value] of Object.entries({
					model: provider.model,
					...format,
				}))
					if (message[key] !== undefined && message[key] !== value)
						throw new Error("larm_asr_ready_mismatch");
				state = "reading";
				timer.refresh();
				void pump(reading.signal, (pcm) => {
					timer.refresh();
					socket.send(pcm);
				})
					.then(() => {
						if (state !== "reading") return;
						state = "ending";
						clearTimeout(timer);
						timer = setTimeout(timeout, FINISH_TIMEOUT_MS);
						send("finish");
					})
					.catch(fail);
				return;
			}
			if (state !== "reading" && state !== "ending")
				throw new Error("larm_asr_event_invalid");
			const next = message.revision;
			if (typeof next !== "number" || !Number.isSafeInteger(next) || next < 0)
				throw new Error("larm_asr_event_invalid");
			if (type === "done" && state === "ending") {
				if (next < revision || typeof message.text !== "string")
					throw new Error("larm_asr_event_invalid");
				if (message.text.trim() && message.corrected !== true)
					return close(new Error("larm_asr_uncorrected"));
				return close(undefined, heard(message, options));
			}
			if (type !== "partial" && type !== "correction")
				throw new Error("larm_asr_event_invalid");
			if (next <= revision) return;
			revision = next;
			update(heard(message, options, true), type);
		}
		socket.onclose = ({ code }) => {
			if ([1008, 4001, 4401, 4403].includes(code)) provider.expiresAt = 0;
			lost();
		};
		socket.onerror = lost;
		socket.onmessage = ({ data }) => {
			try {
				receive(data);
			} catch (error) {
				fail(
					error instanceof SyntaxError
						? new Error("larm_asr_event_invalid")
						: error,
				);
			}
		};
		signal.addEventListener("abort", cancel, { once: true });
		timer = setTimeout(timeout, 15_000);
		if (signal.aborted) cancel();
		else if (socket.readyState === 1) start();
		else socket.onopen = start;
	});
}
