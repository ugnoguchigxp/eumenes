import { test, expect } from "bun:test";
import { chromium } from "@playwright/test";
import { Hono } from "hono";
import { createLiveLarm } from "../../../scripts/live-larm";
import {
	createSettingsVoiceFixture,
	until,
} from "../../../api/domains/voice-dialogue/test/settings-voice.fixture";
import { registerVoiceDialogue } from "../../../api/domains/voice-dialogue";
import { speechPcmAccept } from "../../../api/domains/voice-dialogue/contracts";

const { setup } = createSettingsVoiceFixture();
// Explicit opt-in only. No microphone, external conversation, persistent audio, or server process.
test.skipIf(process.env.EUMENES_LIVE_SPEECH !== "1")(
	"saved voice claim, muted Chromium and single-clause timings",
	async () => {
		const larm = createLiveLarm(process.env, { agentSessions: true });
		const signal = AbortSignal.timeout(60000);
		const now = () => performance.now();
		const browser = await chromium.launch({
			headless: true,
			args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"],
		});
		try {
			const voices = (await larm.voices!(signal)).voices;
			expect(voices.length).toBeGreaterThanOrEqual(2);
			const phrase = "明日の朝は、";
			const build = await Bun.build({
				entrypoints: [import.meta.dir + "/player.ts"],
				target: "browser",
				format: "iife",
				plugins: [
					{
						name: "no-microphone",
						setup(builder) {
							builder.onResolve({ filter: /\?worker/ }, ({ path }) => ({
								path,
								namespace: "no-microphone",
							}));
							builder.onLoad(
								{ filter: /.*/, namespace: "no-microphone" },
								() => ({
									loader: "js",
									contents:
										"export default class {constructor(){throw new Error('no_microphone')}}",
								}),
							);
						},
					},
				],
				define: { "process.env.NODE_ENV": '"production"' },
			});
			if (!build.success) throw new Error("player_build_failed");
			const script = await build.outputs[0]!.text();
			for (const [i, speaker] of voices.slice(0, 2).entries()) {
				const speechOverride = { voice: speaker.id };
				const page = await browser.newPage();
				let sent = 0,
					first = 0,
					done = 0,
					played = 0,
					start = 0;
				let push!: (text: string) => void;
				const answer = Promise.withResolvers<string>();
				const h = await setup(undefined, {
					judge: larm.judge?.bind(larm),
					answerStream: async (_messages, _signal, delta) => {
						push = delta;
						return answer.promise;
					},
					speak: async (text, signal, options) => {
						const pcm = options?.pcm;
						if (!pcm || pcm.transport !== "websocket")
							throw new Error("live_pcm_missing");
						const wav = await larm.speak(text, signal, {
							...options,
							speechOverride,
							pcm: {
								...pcm,
								sent() {
									sent = now();
									pcm.sent?.();
								},
								write(bytes) {
									first ||= now();
									pcm.write(bytes);
								},
							},
						});
						done = now();
						return wav;
					},
				});
				const screen = crypto.randomUUID();
				h.inference.screenPresence(screen, 1, true, Date.now(), {
					gestureAgeMs: 0,
				});
				const run = await h.dialogue.submit({
					requestId: crypto.randomUUID(),
					conversationId: "main",
					text: "確認",
				});
				await until(() => !!push);
				const app = new Hono();
				registerVoiceDialogue(app, h.voice);
				const response = await app.request(`/api/voice/runs/${run.id}/speech`, {
					method: "POST",
					body: JSON.stringify({ screenId: screen }),
					headers: {
						"Content-Type": "application/json",
						Accept: speechPcmAccept,
					},
				});
				expect(response.status).toBe(200);
				const reader = response.body!.getReader();
				const result = Promise.withResolvers<void>();
				await page.exposeFunction("probeMark", (event: string) => {
					if (event === "start") {
						start = now();
						answer.resolve(phrase);
					}
					if (event === "played") {
						played = now();
						result.resolve();
					}
					if (event === "failure") result.reject(new Error("playback_failed"));
				});
				await page.exposeFunction(
					"acknowledge",
					async (path: string, body: string) => {
						const response = await app.request(path, {
							method: "POST",
							headers: { "Content-Type": "application/json" },
							body,
						});
						if (!response.ok) throw new Error("ack_failed");
					},
				);
				await page.addScriptTag({ content: script });
				await page.evaluate(
					([id, screen]) => window.beginProbe(id!, screen!),
					[run.id, screen],
				);
				const relay = (async () => {
					const decoder = new TextDecoder();
					for (;;) {
						const { value, done } = await reader.read();
						if (done) return;
						const frame = decoder.decode(value, { stream: true });
						await page.evaluate((frame) => window.transfer(frame), frame);
					}
				})();
				try {
					const confirmed = now();
					push(phrase);
					await Promise.all([relay, result.promise]);
					expect(
						sent >= confirmed &&
							first > sent &&
							done > first &&
							start >= first &&
							start < done &&
							played > done,
					).toBe(true);
					console.info(
						"speech-probe",
						JSON.stringify({
							voice: i + 1,
							confirmed: 0,
							send: Math.round(sent - confirmed),
							first: Math.round(first - confirmed),
							start: Math.round(start - confirmed),
							done: Math.round(done - confirmed),
							played: Math.round(played - confirmed),
						}),
					);
				} finally {
					answer.resolve(phrase);
					await reader.cancel();
					await page.close();
				}
				const cancel = new AbortController();
				let count = 0;
				const interrupted = await larm
					.speak(phrase, AbortSignal.any([signal, cancel.signal]), {
						speechOverride,
						pcm: {
							transport: "websocket",
							write() {
								count++;
								cancel.abort();
							},
						},
					})
					.then(
						() => false,
						() => cancel.signal.aborted,
					);
				expect(interrupted && count === 1).toBe(true);
				for (const transport of ["websocket", "http"] as const) {
					let received = 0;
					await larm.speak(phrase, signal, {
						speechOverride,
						pcm: {
							transport,
							write: (bytes) => {
								received += bytes.length;
							},
						},
					});
					expect(received > 0 && received % 2 === 0).toBe(true);
				}
				const wav = await larm.speak(phrase, signal, { speechOverride });
				const header = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
				expect([
					header.getUint32(24, true),
					header.getUint16(22, true),
					header.getUint16(34, true),
				]).toEqual([24000, 1, 16]);
				console.info(
					"speech-recovery",
					JSON.stringify({
						voice: i + 1,
						cancel: true,
						restart: true,
						http: true,
						wav: true,
					}),
				);
			}
		} finally {
			await browser.close();
			await larm.close();
		}
	},
	65000,
);
