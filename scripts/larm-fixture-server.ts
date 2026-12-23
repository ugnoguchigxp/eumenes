export {};

const port = Number(process.env.LARM_FIXTURE_PORT ?? 9822);
const claimed = new Map<
	string,
	{
		profile: string;
		providers: string[];
		contextTokens: number;
		request: string;
	}
>();
let holdNext = false;
const releaseStreams = new Set<() => void>();
const ttsInputs: string[] = [];
const ttsParameters: Array<Record<string, unknown>> = [];
const asrInputs: Array<{
	rate: number;
	bytes: number;
	transport?: "websocket";
	end?: string;
}> = [];
/** Scripted final-ASR results; `delayMs` holds the transcript, as a slow recognizer would. */
let voiceInputs: Array<{ text: string; preview?: string; delayMs?: number }> =
	[];
// Neutral fixture ids: the product takes profile and model names from saved settings and the catalog.
const profile = "test-profile";
const agentProfile = profile;
const imageProfile = "test-image-profile";
const musicProfile = "test-music-profile";
const profileBindings: Record<
	string,
	{ agentProfile: string; model: string; maxTokens: number }
> = {
	[profile]: { agentProfile, model: "fixture-llm", maxTokens: 262144 },
};
const binding = (selected: string) =>
	profileBindings[selected] ?? profileBindings[profile]!;
const services: Record<string, Record<string, unknown>> = {
	[imageProfile]: {
		name: "image",
		capability: "media.image.generate",
		protocol: "larm.image-generation.v1",
		endpoint: "/v1/images/generations",
		model: "fixture-image",
		startupPolicy: { minWarmInstances: 0, idleTtlSeconds: 0 },
	},
	[musicProfile]: {
		name: "music",
		capability: "media.music.generate",
		protocol: "larm.music-generation.v1",
		endpoint: "/v1/music/generations",
		model: "fixture-music",
		startupPolicy: { minWarmInstances: 0, idleTtlSeconds: 0 },
	},
};
const names = ["llm", "asr", "tts"] as const;
const protocol = {
	llm: "openai.chat-completions.v1",
	asr: "openai.audio-transcriptions.v1",
	tts: "openai.audio-speech.v1",
};
const endpoint = {
	llm: "/v1/chat/completions",
	asr: "/v1/audio/transcriptions",
	tts: "/v1/audio/speech",
};
const origin = `http://127.0.0.1:${port}`;
const model = (name: string, selected = profile) =>
	name === "llm"
		? binding(selected).model
		: name === "tts"
			? "model-tts-rich"
			: `model-${name}`;
const voiceCatalog = {
	default_voice: "fixture-voice",
	voices: ["fixture-voice", "fixture-voice-soft"].map((id, i) => ({
		id,
		display_name: i ? "テスト話者B" : "テスト話者A",
		default_style: i ? "sweet" : "normal",
		styles: i
			? [{ id: "sweet", display_name: "あまあま", style_id: 2 }]
			: [
					{ id: "normal", display_name: "ノーマル", style_id: 0 },
					{ id: "whisper", display_name: "ささやき", style_id: 1 },
				],
		capabilities: {
			speed: { minimum: 0.5, maximum: 2, default: 1 },
			pitch_scale: { minimum: -0.15, maximum: 0.15, default: 0 },
			intonation_scale: { minimum: 0, maximum: 2, default: 1 },
		},
		credit: `VOICEVOX:テスト話者${i ? "B" : "A"}`,
	})),
};
function wav(rate = 22050) {
	const count = rate * 2;
	const bytes = new Uint8Array(44 + count * 2);
	const view = new DataView(bytes.buffer);
	const tag = (n: number, s: string) => {
		for (let i = 0; i < s.length; i++) view.setUint8(n + i, s.charCodeAt(i));
	};
	tag(0, "RIFF");
	view.setUint32(4, bytes.length - 8, true);
	tag(8, "WAVE");
	tag(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, rate, true);
	view.setUint32(28, rate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	tag(36, "data");
	view.setUint32(40, count * 2, true);
	for (let i = 0; i < count; i++)
		view.setInt16(
			44 + i * 2,
			Math.sin((i * 2 * Math.PI * 440) / rate) * 5000,
			true,
		);
	return bytes;
}
type AsrState = {
	kind: "asr";
	id?: string;
	bytes: number;
	revision: number;
	text: string;
	preview?: string;
	delayMs: number;
	ending?: boolean;
};
type SpeechState = { kind: "tts"; id?: string; voice?: string; text?: string };
function speechMessage(
	ws: Bun.ServerWebSocket<SpeechState | AsrState>,
	s: SpeechState,
	data: string | Buffer,
) {
	const notify = (type: string, fields: object = {}) =>
		ws.send(JSON.stringify({ type, id: s.id, ...fields }));
	if (typeof data !== "string") return void notify("error");
	const event = JSON.parse(data);
	if (event.type === "start" && !s.id) {
		s.id = event.id;
		if (event.model !== model("tts") || event.sample_rate !== 24000)
			return void notify("error");
		s.voice = event.voice;
		notify("ready", {
			model: event.model,
			voice: s.voice,
			sample_rate: 24000,
			channels: 1,
			format: "s16le",
			speed: 1.4,
		});
		return;
	}
	if (!s.id || event.id !== s.id) return void notify("error");
	if (event.type === "text" && !s.text) {
		s.text = event.text;
		return;
	}
	if (event.type === "finish" && s.text) {
		ttsInputs.push(s.text);
		ttsParameters.push({
			input: s.text,
			voice: s.voice,
			transport: "websocket",
		});
		const pcm = wav(24000).subarray(44);
		for (let offset = 0; offset < pcm.length; offset += 4800)
			ws.send(pcm.subarray(offset, offset + 4800));
		notify("done", { samples: pcm.length / 2 });
	} else if (event.type === "cancel") notify("cancelled");
	else return void notify("error");
	s.id = undefined;
	s.text = undefined;
}
const server = Bun.serve({
	websocket: {
		data: {} as AsrState | SpeechState,
		async message(ws, data) {
			const s = ws.data;
			if (s.kind === "tts") return speechMessage(ws, s, data);
			const notify = (type: string, fields: object = {}) =>
				ws.send(JSON.stringify({ type, id: s.id, ...fields }));
			if (typeof data !== "string") {
				if (
					!s.id ||
					s.ending ||
					!data.length ||
					data.length > 640 ||
					data.length % 2 ||
					s.bytes + data.length > 960000
				)
					return void notify("error");
				s.bytes += data.length;
				if (s.revision === 0)
					notify("partial", {
						revision: ++s.revision,
						text: s.text.slice(0, 2),
					});
				if (s.revision === 1 && s.bytes >= 32000)
					notify("correction", {
						revision: ++s.revision,
						text: s.preview ?? s.text,
					});
				return;
			}
			const event = JSON.parse(data);
			if (event.type === "start" && !s.id) {
				s.id = event.id;
				if (
					event.model !== model("asr") ||
					event.sample_rate !== 16000 ||
					event.format !== "s16le" ||
					event.language !== "ja" ||
					event.channels !== 1
				)
					return void notify("error");
				const scripted = voiceInputs.shift();
				s.text = scripted?.text ?? "こんにちは";
				s.preview = scripted?.preview;
				s.delayMs = scripted?.delayMs ?? 0;
				notify("ready", {
					model: event.model,
					sample_rate: 16000,
					channels: 1,
					format: "s16le",
				});
				return;
			}
			if (event.id !== s.id) return void notify("error");
			if (event.type === "cancel") {
				s.ending = true;
				notify("cancelled");
				return;
			}
			if (s.ending || !["finish", "commit"].includes(event.type))
				return void notify("error");
			s.ending = true;
			asrInputs.push({
				rate: 16000,
				bytes: s.bytes,
				transport: "websocket",
				end: event.type,
			});
			const finish = event.type === "finish";
			if (finish && s.delayMs) await Bun.sleep(s.delayMs);
			if (finish && s.preview !== undefined && ws.readyState === 1)
				notify("correction", { revision: ++s.revision, text: s.text });
			if (ws.readyState === 1)
				notify("done", {
					revision: s.revision,
					text: finish ? s.text : (s.preview ?? s.text),
					corrected: finish,
					language: "Japanese",
				});
		},
	},
	hostname: "127.0.0.1",
	port,
	async fetch(request, listener) {
		// Production LARM accepts compressed JSON and multipart audio requests.
		if (request.headers.get("content-encoding") === "gzip") {
			const headers = new Headers(request.headers);
			headers.delete("content-encoding");
			headers.delete("content-length");
			request = new Request(request, {
				method: request.method,
				headers,
				body: new Uint8Array(Bun.gunzipSync(await request.arrayBuffer())),
			});
		}
		const url = new URL(request.url);
		const path = url.pathname;
		if (
			request.headers.get("authorization") !== "Bearer fixture-control" &&
			!path.startsWith("/llm/") &&
			!path.startsWith("/asr/") &&
			!path.startsWith("/tts/")
		)
			return Response.json({ error: "unauthorized" }, { status: 401 });
		if (path === "/health") return Response.json({ status: "ok" });
		if (path === "/fixture/voice-inputs") {
			voiceInputs = (await request.json()) as typeof voiceInputs;
			return Response.json({ ok: true });
		}
		const healthMatch = path.match(
			/^\/v1\/agent-connections\/([\w-]+)\/providers\/([\w-]+)\/health$/,
		);
		if (healthMatch)
			return Response.json({
				name: healthMatch[2],
				capability: healthMatch[2],
				ready: true,
				acceptingRequests: true,
			});
		if (path === "/v1/images/generations")
			return Response.json({
				status: "succeeded",
				artifact: {
					id: "fixture-image",
					model: "fixture-image",
					contentUrl: "/v1/image-artifacts/fixture-image/content",
					mimeType: "image/png",
				},
			});
		if (path === "/v1/image-artifacts/fixture-image/content")
			return new Response(
				Buffer.from(
					"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=",
					"base64",
				),
				{ headers: { "Content-Type": "image/png" } },
			);
		if (path === "/v1/music/generations")
			return Response.json(
				{ jobId: "fixture-music", status: "queued" },
				{ status: 202 },
			);
		if (path === "/v1/music/generations/fixture-music")
			return Response.json({
				jobId: "fixture-music",
				status: request.method === "DELETE" ? "cancelled" : "completed",
				result: {
					id: "fixture-music",
					model: "fixture-music",
					audioUrl: "/v1/music/generations/fixture-music/audio",
					metadataUrl: "/v1/music/generations/fixture-music/metadata",
					format: "wav",
				},
			});
		if (path === "/v1/music/generations/fixture-music/metadata")
			return Response.json({ id: "fixture-music" });
		if (path === "/v1/music/generations/fixture-music/audio")
			return new Response(wav(), { headers: { "Content-Type": "audio/wav" } });
		if (path === "/fixture/hold-next") {
			holdNext = true;
			ttsInputs.length = 0;
			ttsParameters.length = 0;
			asrInputs.length = 0;
			return Response.json({ ok: true });
		}
		if (path === "/fixture/release") {
			for (const release of releaseStreams) release();
			releaseStreams.clear();
			return Response.json({ ok: true });
		}
		if (path === "/fixture/observations")
			return Response.json({ ttsInputs, asrInputs, ttsParameters });
		if (path === "/v1/audio/voices") {
			if (request.headers.get("authorization") !== "Bearer fixture-control")
				return Response.json({ error: "unauthorized" }, { status: 401 });
			return Response.json(voiceCatalog);
		}
		if (path === "/v3/agent-profiles") {
			const requested = url.searchParams.get("profile");
			const selected = requested ?? profile;
			const conversation = {
				id: binding(selected).agentProfile,
				providers: names.map((name) => ({
					name,
					capability:
						name === "tts"
							? "speech.tts"
							: name === "asr"
								? "speech.stt"
								: name,
					protocol: protocol[name],
					endpoint: endpoint[name],
					model: model(name, selected),
					...(name === "llm"
						? {
								contextWindow: {
									maxTokens: binding(selected).maxTokens,
									outputReserveTokens: 4096,
									safetyMarginTokens: 1976,
								},
							}
						: {}),
				})),
				services: [],
			};
			// The unselected catalog lists every profile without services; a service profile carries its service when asked by id.
			const serviceOf = (id: string) => ({
				id,
				providers: [],
				services: [services[id]],
			});
			const profiles = !requested
				? [
						conversation,
						{ id: imageProfile, providers: [], services: [] },
						{ id: musicProfile, providers: [], services: [] },
					]
				: services[requested]
					? [serviceOf(requested)]
					: [conversation];
			return Response.json({
				contractVersion: "agent-connection.v3",
				catalogRevision: "fixture1",
				requestedProfile: requested ?? undefined,
				profiles,
			});
		}
		if (path === "/v1/agent-connections" && request.method === "POST") {
			const body = (await request.json()) as {
				profile: string;
				providers?: string[];
				contextTokens?: number;
			};
			const selected = body.profile;
			// Repeating an active profile request extends its lease, even with a fresh idempotency key.
			const key = JSON.stringify(body);
			const id =
				[...claimed].find(
					([, connection]) => connection.request === key,
				)?.[0] ?? crypto.randomUUID();
			const requested = body.providers ?? [...names];
			const contextTokens =
				body.contextTokens ?? Math.min(131072, binding(selected).maxTokens);
			claimed.set(id, {
				request: key,
				profile: selected,
				providers: requested,
				contextTokens,
			});
			return Response.json(
				{
					id,
					profile: selected,
					agentProfile: binding(selected).agentProfile,
					catalogRevision: "fixture1",
					status: "ready",
					providers: requested.map((name) => ({
						name,
						protocol: protocol[name as keyof typeof protocol],
						endpoint: endpoint[name as keyof typeof endpoint],
						model: model(name, selected),
						readiness: "ready",
						claimable: true,
						...(name === "llm"
							? {
									contextWindow: {
										maxTokens: contextTokens,
										outputReserveTokens: 4096,
										safetyMarginTokens: 1976,
									},
								}
							: {}),
					})),
					expiresAt: new Date(Date.now() + 900000).toISOString(),
				},
				{ status: 201 },
			);
		}
		const match = path.match(/^\/v1\/agent-connections\/([\w-]+)(?:\/claim)?$/);
		if (match) {
			const id = match[1];
			if (!id) return Response.json({ error: "invalid_id" }, { status: 400 });
			const connection = claimed.get(id);
			if (!connection)
				return Response.json({ error: "missing" }, { status: 404 });
			const {
				profile: selected,
				providers: requested,
				contextTokens,
			} = connection;
			if (request.method === "DELETE") {
				claimed.delete(id);
				return new Response(null, { status: 204 });
			}
			if (request.method === "GET")
				return Response.json({
					id,
					profile: selected,
					agentProfile: binding(selected).agentProfile,
					status: "ready",
					providers: requested.map((name) => ({
						name,
						protocol: protocol[name as keyof typeof protocol],
						endpoint: endpoint[name as keyof typeof endpoint],
						model: model(name, selected),
						readiness: "ready",
						claimable: true,
						...(name === "llm"
							? {
									contextWindow: {
										maxTokens: contextTokens,
										outputReserveTokens: 4096,
										safetyMarginTokens: 1976,
									},
								}
							: {}),
					})),
					expiresAt: new Date(Date.now() + 900000).toISOString(),
				});
			if (path.endsWith("/claim"))
				return Response.json({
					id,
					status: "ready",
					allocationId: "fixture-allocation",
					expiresAt: new Date(Date.now() + 900000).toISOString(),
					providers: requested.map((name) => ({
						name,
						protocol: protocol[name as keyof typeof protocol],
						baseUrl: `${origin}/${name}/v1`,
						model: model(name, selected),
						credential: {
							type: "bearer",
							token: `fixture-${name}`,
							expiresAt: new Date(Date.now() + 900000).toISOString(),
						},
						endpoint: `${origin}/${name}${endpoint[name as keyof typeof endpoint]}`,
						configuration: {
							fields: {
								baseURL: `${origin}/${name}/v1`,
								model: model(name, selected),
								...(name === "tts" ? { voice: "fixture-voice" } : {}),
							},
						},
						contextWindow:
							name === "llm"
								? {
										maxTokens: contextTokens,
										outputReserveTokens: 4096,
										safetyMarginTokens: 1976,
									}
								: undefined,
					})),
				});
		}

		if (path === "/tts/v1/audio/speech/stream") {
			if (request.headers.get("authorization") !== "Bearer fixture-tts")
				return new Response(null, { status: 401 });
			if (listener.upgrade(request, { data: { kind: "tts" } })) return;
			return new Response(null, { status: 400 });
		}
		if (path === "/asr/v1/audio/transcriptions/stream") {
			if (request.headers.get("authorization") !== "Bearer fixture-asr")
				return new Response(null, { status: 401 });
			if (
				listener.upgrade(request, {
					data: { kind: "asr", bytes: 0, revision: 0, text: "", delayMs: 0 },
				})
			)
				return;
			return new Response(null, { status: 400 });
		}
		if (path === "/asr/v1/audio/transcriptions") {
			const form = await request.formData();
			const file = form.get("file") as File;
			const bytes = await file.arrayBuffer();
			asrInputs.push({
				rate: new DataView(bytes).getUint32(24, true),
				bytes: bytes.byteLength,
			});
			const scripted = voiceInputs.shift();
			if (scripted?.delayMs) await Bun.sleep(scripted.delayMs);
			return Response.json({ text: scripted?.text ?? "こんにちは" });
		}
		if (path === "/llm/v1/chat/completions") {
			const body = (await request.json()) as {
				stream?: boolean;
				messages?: Array<{ role: string; content: string }>;
				response_format?: {
					json_schema?: {
						schema?: {
							properties?: Record<string, unknown>;
							anyOf?: Array<{ properties?: { choice?: { enum?: string[] } } }>;
						};
					};
				};
			};
			// Follow the advertised choice contract. Leave the held stream for the spoken reply.
			const schema = body.response_format?.json_schema?.schema;
			const consultation = "destination" in (schema?.properties ?? {});
			const intake = schema?.anyOf?.some((branch) =>
				branch.properties?.choice?.enum?.includes("reply"),
			);
			const routing = consultation || intake;
			const text = consultation
				? '{"destination":{"kind":"ordinary"}}'
				: intake
					? '{"choice":"reply"}'
					: "承知しました。先ほどの話を覚えています。";
			if (!body.stream)
				return Response.json({ choices: [{ message: { content: text } }] });
			let hold = holdNext && !routing;
			if (!routing) holdNext = false;
			const encoder = new TextEncoder();
			return new Response(
				new ReadableStream<Uint8Array>({
					async start(controller) {
						try {
							for (const char of text) {
								if (request.signal.aborted) break;
								controller.enqueue(
									encoder.encode(
										`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: char } }] })}\n\n`,
									),
								);
								if (hold && char === "。") {
									hold = false;
									await new Promise<void>((resolve) => {
										const release = () => {
											request.signal.removeEventListener("abort", release);
											releaseStreams.delete(release);
											resolve();
										};
										releaseStreams.add(release);
										request.signal.addEventListener("abort", release, {
											once: true,
										});
									});
								}
								await Bun.sleep(20);
							}
							if (!request.signal.aborted)
								controller.enqueue(encoder.encode("data: [DONE]\n\n"));
							controller.close();
						} catch {
							/* consumer canceled */
						}
					},
				}),
				{ headers: { "Content-Type": "text/event-stream" } },
			);
		}
		if (path === "/tts/v1/audio/speech") {
			const body = (await request.json()) as { input: string; voice: string };
			ttsInputs.push(body.input);
			ttsParameters.push(body);
			const credit = voiceCatalog.voices.find(
				(v) => v.id === body.voice,
			)?.credit;
			return new Response(wav(), {
				headers: {
					"Content-Type": "audio/wav",
					...(credit
						? { "X-VOICEVOX-Credit": `UTF-8''${encodeURIComponent(credit)}` }
						: {}),
				},
			});
		}

		return Response.json({ error: "not_found" }, { status: 404 });
	},
});
console.log(`fixture listening ${server.port}`);
