import { createLarm } from "..";
import { fixture as catalogFixture } from "./larm.fixture";
import { expect, jest, test } from "bun:test";
import { createSpeechSocket } from "../service/speech-socket";
import { pcmWriter } from "../service/speech-pcm";
import { createSpeechSynthesizer } from "../service/speech";
import type { Provider } from "../service/profiles";
import { ttsVoicesSchema } from "../contracts";

function fixture() {
	const p: Provider = {
		name: "tts",
		protocol: "fixture",
		baseUrl: "https://speech.example/v1",
		endpoint: "https://speech.example/v1/audio/speech",
		token: crypto.randomUUID(),
		model: crypto.randomUUID(),
	};
	let attempts = 0,
		closes = 0;
	const sent: Array<{ id: string; type: string }> = [];
	let current: WebSocket;
	const transport = createSpeechSocket((url, headers) => {
		expect(url).toBe("wss://speech.example/v1/audio/speech/stream");
		expect(headers.Authorization === `Bearer ${p.token}`).toBe(true);
		attempts++;
		current = {
			readyState: 1,
			send(data: string) {
				sent.push(JSON.parse(data));
			},
			close() {
				closes++;
			},
		} as unknown as WebSocket;
		return current;
	}, 10);
	const receive = (body: object) =>
		current.onmessage?.({
			data:
				body instanceof ArrayBuffer
					? body
					: JSON.stringify({ id: sent.at(-1)?.id, ...body }),
		} as MessageEvent);
	const frames: number[] = [];
	function speak(
		controller = new AbortController(),
		provider = p,
		sent?: () => void,
	) {
		return transport.speak(provider, {
			voice: "v",
			text: "最初、",
			signal: controller.signal,
			sent,
			write: (bytes) => frames.push(...bytes),
		});
	}
	function ready(fields = {}) {
		receive({
			type: "ready",
			model: p.model,
			voice: "v",
			sample_rate: 24000,
			channels: 1,
			format: "s16le",
			speed: 1.4,
			...fields,
		});
	}
	return {
		speak,
		sent,
		frames,
		p,
		ready,
		receive,
		disconnect: (code: number) => current.onclose?.({ code } as CloseEvent),
		transport,
		counts: () => ({ attempts, closes }),
	};
}
test("revocation at send time cancels without exposing the clause or sending finish", async () => {
	const f = fixture();
	const abort = new AbortController();
	const speaking = f.speak(abort, f.p, () => abort.abort(new Error("revoked")));
	f.ready();
	f.receive({ type: "cancelled" });
	await expect(speaking).rejects.toThrow("revoked");
	expect(f.sent.map((s) => s.type)).toEqual(["start", "cancel"]);
});
test("an auth close in the same batch as done expires the idle binding", async () => {
	const f = fixture();
	const speaking = f.speak();
	f.ready();
	f.receive(new ArrayBuffer(2));
	f.receive({ type: "done", samples: 1 });
	f.disconnect(4401);
	await speaking;
	expect(f.p.expiresAt).toBe(0);
	expect(f.counts().attempts).toBe(1);
});
test("PCM refreshes the idle timeout but cannot postpone cancellation", async () => {
	jest.useFakeTimers();
	try {
		const f = fixture();
		const speaking = f.speak();
		f.ready();
		jest.advanceTimersByTime(29_000);
		f.receive(new ArrayBuffer(2));
		jest.advanceTimersByTime(29_999);
		expect(f.sent.at(-1)?.type).toBe("finish");
		jest.advanceTimersByTime(1);
		expect(f.sent.at(-1)?.type).toBe("cancel");
		f.receive(new ArrayBuffer(2));
		jest.advanceTimersByTime(10);
		await expect(speaking).rejects.toThrow("larm_tts_timeout");
		expect(f.frames).toHaveLength(2);
		expect(f.counts().closes).toBe(1);
	} finally {
		jest.useRealTimers();
	}
});
test("a single confirmed segment sends text and finish concurrently with PCM, cancellation fences the next id", async () => {
	const f = fixture();
	const abort = new AbortController();
	const speaking = f.speak(abort);
	f.ready();
	expect(f.sent.map((s) => s.type)).toEqual(["start", "text", "finish"]);
	f.receive(new Uint8Array([1, 2]).buffer);
	expect(f.frames).toEqual([1, 2]);
	abort.abort();
	expect(f.sent.at(-1)?.type).toBe("cancel");
	f.receive(new Uint8Array([3, 4]).buffer);
	await expect(f.speak()).rejects.toThrow("larm_tts_busy");
	f.receive({ type: "cancelled" });
	await expect(speaking).rejects.toThrow();
	const next = f.speak();
	expect(f.sent[0]?.id).not.toBe(f.sent.at(-1)?.id);
	f.ready();
	f.receive(new Uint8Array([5, 6]).buffer);
	f.receive({ type: "done", samples: 1 });
	await next;
	expect(f.frames).toEqual([1, 2, 5, 6]);
	expect(f.counts()).toEqual({ attempts: 1, closes: 0 });
	f.transport.refresh({ ...f.p });
	expect(f.counts().closes).toBe(1);
});
test("no terminal after cancellation retires the connection, busy and expired credentials never replay", async () => {
	const f = fixture();
	const abort = new AbortController();
	const speaking = f.speak(abort);
	abort.abort();
	await expect(speaking).rejects.toThrow();
	const next = f.speak();
	f.receive({ type: "error", code: "busy" });
	await expect(next).rejects.toThrow("429");
	expect(f.counts()).toEqual({ attempts: 2, closes: 1 });
	const expired = f.speak();
	f.receive({ type: "error", code: "token_expired" });
	await expect(expired).rejects.toThrow("401");
	expect(f.p.expiresAt).toBe(0);
	expect(f.counts()).toEqual({ attempts: 2, closes: 2 });
	expect(f.sent.map((x) => x.type)).toEqual([
		"start",
		"cancel",
		"start",
		"start",
	]);
});
test("rejects inconsistent identity, sample contract or totals", async () => {
	for (const bad of [
		{ id: "wrong" },
		{ voice: "wrong" },
		{ model: "wrong" },
		{ channels: 2 },
		{ speed: 1 },
		{ format: "wav" },
		{ sample_rate: 16000 },
	]) {
		const f = fixture();
		const pending = f.speak();
		f.ready(bad);
		await expect(pending).rejects.toThrow("mismatch");
		expect(f.sent.length).toBe(1);
		expect(f.counts().closes).toBe(1);
	}
	const f = fixture();
	const pending = f.speak();
	f.ready();
	f.receive(new ArrayBuffer(4));
	f.receive({ type: "done", samples: 1 });
	await expect(pending).rejects.toThrow("tts_audio_invalid");
});
test("HTTP PCM carries a split sample; fixed controls keep old settings out of both REST requests", async () => {
	const { p } = fixture();
	const calls: unknown[] = [];
	const config = {
		speed: 0.8,
		style: "old",
		pitchScale: 0.05,
		intonationScale: 1.2,
	};
	const fixed = { minimum: 1.4, maximum: 1.4, default: 1.4 };
	const catalog = ttsVoicesSchema.parse({
		model: p.model,
		default_voice: "v",
		voices: [
			{ id: "v", capabilities: { speed: fixed } },
			{ id: "other", capabilities: { speed: fixed } },
		],
	});
	const speak = createSpeechSynthesizer({
		config,
		voice: "retired",
		voiceCatalogs: new WeakMap(),
		readVoices: async () => catalog,
		withProvider: async (_n, _s, fn) => fn(p, "fixture"),
		infer: async (_p, _o, init) => {
			const body = JSON.parse(String(init.body));
			calls.push(body);
			if (body.stream)
				return new Response(
					new ReadableStream({
						start(c) {
							for (const b of [[1], [2, 3, 4, 5], [6]])
								c.enqueue(new Uint8Array(b));
							c.close();
						},
					}),
				);
			const wav = new Uint8Array(44);
			wav.set(new TextEncoder().encode("RIFF    WAVE"));
			return new Response(wav);
		},
	});
	const signal = new AbortController().signal;
	const frames: number[][] = [];
	await speak("短文", signal, {
		pcm: { transport: "http", write: (b) => frames.push([...b]) },
	});
	expect(frames).toEqual([
		[1, 2, 3, 4],
		[5, 6],
	]);
	await speak("短文", signal, { speechOverride: { voice: "other" } });
	expect(calls).toEqual([
		{
			model: p.model,
			voice: "v",
			input: "短文",
			response_format: "pcm",
			stream: true,
		},
		{ model: p.model, voice: "other", input: "短文", response_format: "wav" },
	]);
	expect(config.style).toBe("old");
	await expect(speak("あ".repeat(4097), signal)).rejects.toThrow(
		"input_invalid",
	);
	const odd = pcmWriter(() => {});
	odd.push(Uint8Array.of(1));
	expect(() => odd.finish()).toThrow("tts_audio_invalid");
});

test("a catalog capability binds its public provider name, renews the menu and credential together, and never retries a 401", async () => {
	const model = "fixture /臨時+1";
	const fake = catalogFixture(false, "test-profile", 900000, model);
	const alias = "public-speech";
	let claims = 0,
		menus = 0;
	const tokens = [crypto.randomUUID(), crypto.randomUUID()];
	const requests: string[] = [];
	const larm = createLarm({
		baseUrl: "http://127.0.0.1:9810",
		profile: "test-profile",
		token: "control",
		voice: "retired",
		fetch: async (input, init) => {
			const url = new URL(String(input));
			if (url.pathname === "/v1/audio/voices") {
				expect(url.searchParams.get("model")).toBe(model);
				const id = "speaker-" + ++menus;
				return Response.json({
					default_voice: id,
					voices: [
						{
							id,
							capabilities: {
								speed: { minimum: 1.4, maximum: 1.4, default: 1.4 },
							},
						},
					],
				});
			}
			if (url.pathname === "/tts/v1/audio/speech") {
				expect(
					new Headers(init?.headers).get("Authorization") ===
						`Bearer ${tokens[claims - 1]}`,
				).toBe(true);
				requests.push(JSON.parse(String(init?.body)).voice);
				return requests.length === 1
					? Response.json(
							{
								error: {
									code: "unauthorized",
									message: JSON.parse(String(init?.body)).input,
								},
							},
							{ status: 401 },
						)
					: new Response(Uint8Array.of(1, 2));
			}
			const response = await fake.fetcher(input, init);
			if (!response.body) return response;
			const value = await response.json();
			const binding = (value.profiles?.[0]?.providers ?? value.providers)?.find(
				(p: { name: string }) => p.name === "tts",
			);
			if (binding)
				Object.assign(binding, { name: alias, capability: "speech.tts" });
			if (url.pathname.endsWith("/claim")) {
				expect(JSON.parse(String(init?.body)).providers).toEqual([alias]);
				binding.credential.token = tokens[claims++];
				if (claims === 1)
					binding.baseUrl = binding.configuration.fields.baseURL =
						binding.baseUrl.replace(/\/v1$/, "");
			}
			return Response.json(value, { status: response.status });
		},
	});
	const errors: boolean[] = [];
	const speak = () =>
		larm.speak("一。", AbortSignal.timeout(5000), {
			onExchange: async (exchange) => {
				errors.push(exchange.errorMessage !== undefined);
			},
			pcm: { transport: "http", write: () => {} },
		});
	try {
		await expect(speak()).rejects.toThrow("larm_inference_401");
		expect(requests).toEqual(["speaker-1"]);
		await speak();
		expect([claims, menus]).toEqual([2, 2]);
		expect(errors).toEqual([false, false]);
		expect(requests).toEqual(["speaker-1", "speaker-2"]);
	} finally {
		await larm.close();
	}
});
