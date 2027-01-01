import { LarmInferenceError } from "./inference-error";
import type { Provider } from "./profiles";
import { pcmWriter } from "./speech-pcm";

type Open = (url: string, headers: Record<string, string>) => WebSocket;
export const openSocket: Open = (url, headers) => {
	// Bun's backend WebSocket constructor accepts headers, unlike the browser implementation.
	const Socket = WebSocket as unknown as new (
		url: string,
		options: { headers: Record<string, string> },
	) => WebSocket;
	return new Socket(url, { headers });
};

type Utterance = {
	voice: string;
	text: string;
	signal: AbortSignal;
	write: (bytes: Uint8Array) => void;
	sent?: () => void;
};

function endpoint(provider: Provider) {
	if (!provider.endpoint || provider.name !== "tts")
		throw new Error("larm_endpoint_mismatch");
	const url = new URL(provider.endpoint);
	if (
		url.origin !== new URL(provider.baseUrl).origin ||
		!url.pathname.endsWith("/v1/audio/speech")
	)
		throw new Error("larm_endpoint_mismatch");
	url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
	url.pathname += "/stream";
	return url.href;
}

/** The shared speech lane is the sole caller. Only a terminal message makes a socket reusable. */
export function createSpeechSocket(open: Open = openSocket, cancelMs = 500) {
	let binding: { provider: Provider; socket: WebSocket } | undefined;
	let active = false;
	let retire = false;
	function close() {
		const previous = binding;
		binding = undefined;
		previous?.socket.close();
	}
	function refresh(provider?: Provider) {
		if (binding && binding.provider !== provider) {
			if (active) retire = true;
			else close();
		}
	}
	async function speak(provider: Provider, utterance: Utterance) {
		utterance.signal.throwIfAborted();
		if (active) throw new Error("larm_tts_busy");
		refresh(provider);
		if (binding && binding.socket.readyState !== 1) close();
		if (!binding) {
			const url = endpoint(provider);
			const socket = open(url, { Authorization: `Bearer ${provider.token}` });
			socket.binaryType = "arraybuffer";
			binding = { provider, socket };
		}
		const current = binding;
		const { socket } = current;
		retire = false;
		active = true;
		try {
			await exchange(socket, provider, utterance, cancelMs, (drop) => {
				if (binding !== current) return;
				if (drop) return close();
				// Switch handlers at the terminal frame, before yielding to the next event.
				socket.onclose = (event) => {
					if (binding !== current) return;
					binding = undefined;
					if (authClose(event.code)) provider.expiresAt = 0;
				};
			});
		} finally {
			active = false;
			if (retire) close();
		}
	}
	return { speak, close, refresh };
}

const authClose = (code: number) => [1008, 4001, 4401, 4403].includes(code);
function exchange(
	socket: WebSocket,
	provider: Provider,
	utterance: Utterance,
	cancelMs: number,
	release: (drop: boolean) => void,
) {
	const { signal, voice, text, write } = utterance;
	const id = crypto.randomUUID();
	let refusal: unknown;
	const pcm = pcmWriter((bytes) => {
		if (!signal.aborted) write(bytes);
	});
	return new Promise<void>((resolve, reject) => {
		let phase: "opening" | "starting" | "reading" | "cancelling" | "ended" =
			"opening";
		let timer: ReturnType<typeof setTimeout>;
		const send = (type: string, fields?: object) =>
			socket.send(JSON.stringify({ type, id, ...fields }));
		function finish(error?: unknown, drop = false) {
			if (phase === "ended") return;
			phase = "ended";
			clearTimeout(timer);
			signal.removeEventListener("abort", cancel);
			socket.onmessage = socket.onopen = socket.onclose = socket.onerror = null;
			if (signal.aborted) reject(signal.reason);
			else if (refusal) reject(refusal);
			else if (error) reject(error);
			else resolve();
			release(drop);
		}
		function lost() {
			// Bun does not always expose the HTTP upgrade status. Reclaim before the next use.
			if (phase === "opening" || phase === "starting") provider.expiresAt = 0;
			finish(new Error("larm_tts_disconnected"), true);
		}
		function cancel() {
			if (phase === "opening") return finish(signal.reason, true);
			if (phase === "ended" || phase === "cancelling") return;
			phase = "cancelling";
			clearTimeout(timer);
			timer = setTimeout(() => finish(signal.reason, true), cancelMs);
			try {
				send("cancel");
			} catch {
				lost();
			}
		}
		function start() {
			if (signal.aborted) return cancel();
			phase = "starting";
			try {
				send("start", { model: provider.model, voice, sample_rate: 24000 });
			} catch {
				lost();
			}
		}
		function receive(data: unknown) {
			if (phase === "ended") return;
			if (data instanceof ArrayBuffer) {
				if (phase === "cancelling") return;
				if (phase !== "reading" || data.byteLength % 2)
					throw new Error("tts_audio_invalid");
				try {
					timer.refresh();
					pcm.push(new Uint8Array(data));
				} catch (error) {
					// Ownership can be revoked by the delivery callback during synthesis.
					refusal = error;
					cancel();
				}
				return;
			}
			if (typeof data !== "string" || data.length > 16_384)
				throw new Error("larm_tts_event_invalid");
			const message = JSON.parse(data);
			if (!message || typeof message !== "object" || Array.isArray(message))
				throw new Error("larm_tts_event_invalid");
			if (
				message.id !== id &&
				!(message.type === "error" && message.id == null)
			)
				throw new Error("larm_tts_event_mismatch");
			if (message.type === "error") {
				const code = message.code ?? message.error?.code ?? message.error;
				const auth = [
					"unauthorized",
					"credential_expired",
					"token_expired",
					"authentication_error",
					"invalid_token",
					"forbidden",
					401,
					403,
				].includes(code);
				if (auth) provider.expiresAt = 0;
				return finish(
					auth
						? new LarmInferenceError(401)
						: code === "busy" || code === 429
							? new LarmInferenceError(429)
							: new Error("larm_tts_stream_failed"),
					auth,
				);
			}
			if (message.type === "cancelled") return finish(new Error("cancelled"));
			if (phase === "cancelling") {
				if (message.type === "done") finish(signal.reason);
				return;
			}
			if (phase === "starting" && message.type === "ready") {
				if (
					message.model !== provider.model ||
					message.voice !== voice ||
					message.sample_rate !== 24000 ||
					message.channels !== 1 ||
					message.format !== "s16le" ||
					message.speed !== 1.4
				)
					throw new Error("larm_tts_ready_mismatch");
				phase = "reading";
				timer.refresh();
				utterance.sent?.();
				if (signal.aborted) return;
				send("text", { text });
				// Send one complete clause per id without waiting for audio between tokens.
				if (!signal.aborted) send("finish");
				return;
			}
			if (
				phase === "reading" &&
				message.type === "done" &&
				Number.isSafeInteger(message.samples)
			) {
				pcm.finish(message.samples);
				return finish();
			}
			throw new Error("larm_tts_event_invalid");
		}
		timer = setTimeout(() => {
			refusal = new Error("larm_tts_timeout");
			cancel();
		}, 30_000);
		socket.onclose = (event) => {
			if (authClose(event.code)) provider.expiresAt = 0;
			lost();
		};
		socket.onerror = lost;
		socket.onmessage = (event) => {
			try {
				receive(event.data);
			} catch (error) {
				finish(
					error instanceof SyntaxError
						? new Error("larm_tts_event_invalid")
						: error,
					true,
				);
			}
		};
		signal.addEventListener("abort", cancel, { once: true });
		if (signal.aborted) cancel();
		else if (socket.readyState === 1) start();
		else socket.onopen = start;
	});
}
