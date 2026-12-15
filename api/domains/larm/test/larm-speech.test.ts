import { expect, test } from "bun:test";
import { createLarm } from "..";
import { result, fixture } from "./larm.fixture";
test("voice menu uses claimed provider auth and TTS sends selected voice and speed", async () => {
	const fake = fixture();
	let payload: unknown;
	const larm = createLarm({
		baseUrl: "http://127.0.0.1:9810",
		profile: "test-profile",
		token: "control",
		voice: "menu-voice",
		speed: 1.3,
		fetch: async (input, init) => {
			const url = new URL(String(input));
			if (url.pathname === "/v1/audio/voices") {
				expect(new Headers(init?.headers).get("Authorization")).toBe(
					"Bearer control",
				);
				expect(url.searchParams.get("model")).toBe("model-tts");
				return result({
					voices: [{ id: "menu-voice", credential: "must-not-leak" }],
				});
			}
			if (url.pathname === "/tts/v1/audio/speech") {
				payload = JSON.parse(String(init?.body));
				const wav = new Uint8Array(44);
				wav.set(new TextEncoder().encode("RIFF"));
				wav.set(new TextEncoder().encode("WAVE"), 8);
				return new Response(wav);
			}
			return fake.fetcher(input, init);
		},
	});
	const signal = new AbortController().signal;
	expect(await larm.voices?.(signal)).toEqual({
		model: "model-tts",
		voices: [
			{
				id: "menu-voice",
				display_name: "menu-voice",
				styles: [],
				capabilities: {},
			},
		],
	});
	expect(fake.calls.filter((c) => c.includes("/claim"))).toHaveLength(1);
	await larm.speak("hello", signal);
	expect(payload).toMatchObject({ voice: "menu-voice", speed: 1.3 });
	await larm.close();
});
test("catalog labels, style, inclusive numeric bounds and decoded credits reach phrase synthesis", async () => {
	for (const [speed, pitchScale, intonationScale] of [
		[0.5, -0.15, 0],
		[2, 0.15, 2],
	]) {
		const fake = fixture(false, "test-profile", 900000, "model-tts-rich");
		let body: Record<string, unknown> = {};
		let catalogRequests = 0;
		const larm = createLarm({
			baseUrl: "http://127.0.0.1:9810",
			profile: "test-profile",
			token: "control",
			voice: "Kasukabe_Tsumugi",
			style: "normal",
			speed,
			pitchScale,
			intonationScale,
			fetch: async (input, init) => {
				const url = new URL(String(input));
				if (url.pathname === "/v1/audio/voices") {
					catalogRequests++;
					expect(url.searchParams.get("model")).toBe("model-tts-rich");
					expect(new Headers(init?.headers).get("Authorization")).toBe(
						"Bearer control",
					);
					return result({
						default_voice: "Kasukabe_Tsumugi",
						voices: [
							{
								id: "Kasukabe_Tsumugi",
								display_name: "春日部つむぎ",
								default_style: "normal",
								styles: [
									{ id: "normal", display_name: "ノーマル", style_id: 8 },
								],
								capabilities: {
									speed: { minimum: 0.5, maximum: 2, default: 1 },
									pitch_scale: { minimum: -0.15, maximum: 0.15, default: 0 },
									intonation_scale: { minimum: 0, maximum: 2, default: 1 },
								},
								credit: "VOICEVOX:春日部つむぎ",
								credential: "strip-me",
							},
						],
					});
				}
				if (url.pathname === "/tts/v1/audio/speech") {
					body = JSON.parse(String(init?.body));
					const wav = new Uint8Array(44);
					wav.set(new TextEncoder().encode("RIFF"));
					wav.set(new TextEncoder().encode("WAVE"), 8);
					return new Response(wav, {
						headers: {
							"X-VOICEVOX-Credit": `UTF-8''${encodeURIComponent("VOICEVOX:春日部つむぎ")}`,
						},
					});
				}
				return fake.fetcher(input, init);
			},
		});
		const signal = new AbortController().signal;
		const catalog = await larm.voices?.(signal);
		expect(catalog?.voices[0]?.display_name).toBe("春日部つむぎ");
		expect(JSON.stringify(catalog)).not.toContain("strip-me");
		const exchanges: Array<import("../contracts").LarmExchange> = [];
		await larm.speak("こんにちは。", signal, {
			onExchange: async (exchange) => {
				exchanges.push(exchange);
			},
		});
		expect(body).toEqual({
			model: "model-tts-rich",
			input: "こんにちは。",
			voice: "Kasukabe_Tsumugi",
			style: "normal",
			speed,
			pitch_scale: pitchScale,
			intonation_scale: intonationScale,
			response_format: "wav",
		});
		expect(exchanges[0]).toMatchObject({
			speechVoice: "Kasukabe_Tsumugi",
			speechCredit: "VOICEVOX:春日部つむぎ",
		});
		expect(catalogRequests).toBe(1);
		await larm.close();
	}
});
test("a refused voice catalog does not block synthesis of a chosen voice", async () => {
	const fake = fixture(false, "test-profile", 900000, "model-tts-rich");
	let body: Record<string, unknown> = {};
	const larm = createLarm({
		baseUrl: "http://127.0.0.1:9810",
		profile: "test-profile",
		token: "control",
		voice: "Zundamon",
		fetch: async (input, init) => {
			const url = new URL(String(input));
			if (url.pathname === "/v1/audio/voices")
				return new Response(
					JSON.stringify({ error: { code: "unauthorized" } }),
					{
						status: 401,
					},
				);
			if (url.pathname === "/tts/v1/audio/speech") {
				body = JSON.parse(String(init?.body));
				const wav = new Uint8Array(44);
				wav.set(new TextEncoder().encode("RIFF"));
				wav.set(new TextEncoder().encode("WAVE"), 8);
				return new Response(wav);
			}
			return fake.fetcher(input, init);
		},
	});
	await larm.speak("こんにちは。", new AbortController().signal);
	expect(body).toMatchObject({ voice: "Zundamon" });
	await larm.close();
});
test("a provider without a described voice omits per-voice fields and busy responses never replay or replace the connection", async () => {
	for (const status of [200, 429, 422]) {
		const fake = fixture();
		let body: Record<string, unknown> = {},
			calls = 0;
		const larm = createLarm({
			baseUrl: "http://127.0.0.1:9810",
			profile: "test-profile",
			token: "control",
			style: "whisper",
			pitchScale: 0.03,
			intonationScale: 1.15,
			fetch: async (input, init) => {
				if (new URL(String(input)).pathname === "/tts/v1/audio/speech") {
					calls++;
					body = JSON.parse(String(init?.body));
					if (status !== 200)
						return Response.json(
							{ detail: "invalid style" },
							{ status, headers: { "Retry-After": "2" } },
						);
				}
				return fake.fetcher(input, init);
			},
		});
		const speech = larm.speak("確認", new AbortController().signal, {
			intonationScale: 1.8,
		});
		if (status === 200) await speech;
		else await expect(speech).rejects.toThrow(`larm_inference_${status}`);
		expect(body.style).toBeUndefined();
		expect(body.pitch_scale).toBeUndefined();
		expect(body.intonation_scale).toBeUndefined();
		expect(body.speed).toBeUndefined();
		expect(calls).toBe(1);
		expect(fake.calls.filter((c) => c.includes("/claim"))).toHaveLength(1);
		await larm.close();
	}
});
test("missing claim voice discovers and caches the advertised default with the control credential", async () => {
	const fake = fixture();
	let discoveries = 0;
	const larm = createLarm({
		baseUrl: "http://127.0.0.1:9810",
		profile: "test-profile",
		token: "control",
		voice: "",
		fetch: async (input, init) => {
			const url = new URL(String(input));
			if (url.pathname === "/v1/audio/voices") {
				discoveries++;
				expect(url.origin).toBe("http://127.0.0.1:9810");
				expect(url.searchParams.get("model")).toBe("model-tts");
				expect(new Headers(init?.headers).get("Authorization")).toBe(
					"Bearer control",
				);
				return result({
					default_voice: "fixture-voice",
					voices: [{ id: "fixture-voice" }],
				});
			}
			const response = await fake.fetcher(input, init);
			if (url.pathname.endsWith("/claim")) {
				const claim = await response.json();
				for (const provider of claim.providers)
					delete provider.configuration.fields.voice;
				return result(claim);
			}
			return response;
		},
	});
	try {
		const signal = new AbortController().signal;
		expect((await larm.speak("確認", signal)).length).toBe(44);
		expect((await larm.speak("再確認", signal)).length).toBe(44);
		expect(discoveries).toBe(1);
	} finally {
		await larm.close();
	}
});
test("an unadvertised default voice is rejected before speech inference", async () => {
	const fake = fixture();
	const larm = createLarm({
		baseUrl: "http://127.0.0.1:9810",
		profile: "test-profile",
		token: "control",
		fetch: async (input, init) => {
			const url = new URL(String(input));
			if (url.pathname === "/v1/audio/voices")
				return result({
					default_voice: "missing",
					voices: [{ id: "fixture-voice" }],
				});
			const response = await fake.fetcher(input, init);
			if (url.pathname.endsWith("/claim")) {
				const claim = await response.json();
				for (const provider of claim.providers)
					delete provider.configuration.fields.voice;
				return result(claim);
			}
			return response;
		},
	});
	try {
		await expect(
			larm.speak("確認", new AbortController().signal),
		).rejects.toThrow("larm_invalid_voice_catalog");
		expect(fake.calls.some((call) => call.includes("/audio/speech"))).toBe(
			false,
		);
	} finally {
		await larm.close();
	}
});

test("one selected voice and its renewed credential serve English, mixed and Japanese clauses", async () => {
	const fake = fixture(false, "test-profile", 60_000);
	const claims: string[][] = [];
	const menus: string[] = [];
	const headers: string[] = [];
	const sent: unknown[] = [];
	const exchanges: import("../contracts").LarmExchange[] = [];
	const larm = createLarm({
		baseUrl: "http://127.0.0.1:9810",
		profile: "test-profile",
		token: "control",
		voice: "fixture-voice",
		speed: 1.5,
		fetch: async (input, init) => {
			const url = new URL(String(input));
			if (url.pathname === "/v1/audio/voices") {
				menus.push(url.searchParams.get("model")!);
				return result({
					default_voice: "other",
					voices: [{ id: "other" }, { id: "fixture-voice" }],
				});
			}
			if (url.pathname.endsWith("/claim"))
				claims.push(JSON.parse(String(init?.body)).providers);
			if (url.pathname === "/tts/v1/audio/speech") {
				headers.push(new Headers(init?.headers).get("Authorization")!);
				sent.push(JSON.parse(String(init?.body)));
			}
			const response = await fake.fetcher(input, init);
			if (url.pathname === "/v3/agent-profiles") {
				const body = await response.json();
				const providers = body.profiles[0].providers;
				providers.push({
					...providers.find((p: { name: string }) => p.name === "tts"),
					name: "alternate",
					capability: "speech.tts.english",
					model: "other-model",
				});
				return result(body);
			}
			return response;
		},
	});
	const clauses = [
		"First clause.",
		"ここで Open the settings を押します。",
		"最後です。",
	];
	try {
		for (const text of clauses)
			expect(
				await larm.speak(text, AbortSignal.timeout(5000), {
					onExchange: async (exchange) => {
						exchanges.push(exchange);
					},
				}),
			).toHaveLength(44);
		expect(fake.requests.map((r) => r.providers)).toEqual([
			["llm", "asr", "tts"],
		]);
		expect(claims).toEqual([["tts"], ["tts"]]);
		expect(menus).toEqual(["model-tts", "model-tts"]);
		expect(headers).toEqual([
			"Bearer secret-tts-1",
			"Bearer secret-tts-2",
			"Bearer secret-tts-2",
		]);
		expect(fake.calls.some((x) => x.endsWith("/renew"))).toBe(true);
		expect(sent).toEqual(
			clauses.map((input) => ({
				model: "model-tts",
				input,
				voice: "fixture-voice",
				speed: 1.5,
				response_format: "wav",
			})),
		);
		expect(exchanges.map((x) => [x.operation, x.model, x.speechVoice])).toEqual(
			clauses.map(() => ["audio/speech", "model-tts", "fixture-voice"]),
		);
		expect(larm.inspect!().providers.map((p) => p.name)).toEqual(["tts"]);
	} finally {
		await larm.close();
	}
	expect(fake.calls.some((x) => x.startsWith("DELETE"))).toBe(true);
});

test("a dedicated voice cannot satisfy the ordinary TTS capability", async () => {
	const fake = fixture();
	const larm = createLarm({
		baseUrl: "http://127.0.0.1:9810",
		profile: "test-profile",
		token: "control",
		fetch: async (input, init) => {
			const response = await fake.fetcher(input, init);
			if (new URL(String(input)).pathname !== "/v3/agent-profiles")
				return response;
			const body = await response.json();
			body.profiles[0].providers.find(
				(p: { name: string }) => p.name === "tts",
			).capability = "speech.tts.english";
			return result(body);
		},
	});
	try {
		await expect(
			larm.speak("Hello.", AbortSignal.timeout(5000)),
		).rejects.toThrow("larm_catalog_provider_missing");
		expect(fake.requests).toEqual([]);
	} finally {
		await larm.close();
	}
});

test("cancellation during voice discovery prevents synthesis", async () => {
	const fake = fixture();
	const abort = new AbortController();
	const larm = createLarm({
		baseUrl: "http://127.0.0.1:9810",
		profile: "test-profile",
		token: "control",
		fetch: async (input, init) => {
			if (new URL(String(input)).pathname === "/v1/audio/voices") {
				abort.abort();
				return result({ voices: [{ id: "fixture-voice" }] });
			}
			return fake.fetcher(input, init);
		},
	});
	try {
		await expect(larm.speak("Hello.", abort.signal)).rejects.toThrow();
		expect(abort.signal.aborted).toBe(true);
		expect(fake.calls.some((x) => x.endsWith("/audio/speech"))).toBe(false);
	} finally {
		await larm.close();
	}
});
