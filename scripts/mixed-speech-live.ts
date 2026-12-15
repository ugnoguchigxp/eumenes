import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { harness } from "../api/application/toolchain/toolchain.fixture";
import { lastAcceptedSchema } from "../api/domains/inference/contracts";
import { ttsVoicesSchema } from "../api/domains/larm/contracts";
import { replaySentencesSchema } from "../api/domains/voice-dialogue/contracts";
import { createLiveLarm, liveLarmSettings } from "./live-larm";

/** A mixed sentence must stay intact and use the same TTS as both monolingual sentences. */
const clauses = [
	"設定画面を開いたら、",
	"Open the settings を押してください。",
	"API キーは Docker の環境変数に入れます。",
	"Thank you for waiting.",
	"以上です。",
];

if (import.meta.main) {
	if (!process.argv.includes("--run"))
		throw new Error("mixed_speech_live_requires_run");
	const saved = liveLarmSettings();
	const output = resolve("verification-reports/mixed-speech-live");
	mkdirSync(output, { recursive: true });
	const live = createLiveLarm(process.env, { agentSessions: true });
	const h = await harness({ model: live, settingsEnv: {} });
	const segments: Array<{ index: number; bytes: number }> = [];
	const report: Record<string, unknown> = {
		date: new Date().toISOString(),
		segments,
	};
	try {
		const settings = h.settings.get();
		settings.larm = saved;
		settings.routes.tts.mode = "larm-only";
		const applied = await h.request("/api/settings/apply", {
			requestId: crypto.randomUUID(),
			expectedRevision: settings.revision,
			settings,
			keys: [],
		});
		if (!applied.ok) throw new Error("test_settings_not_saved");
		const voices = await h.request("/api/inference/voices");
		if (!voices.ok) throw new Error("speech_voice_catalog_failed");
		const catalog = ttsVoicesSchema.parse(await voices.json());
		const replay = await h.request("/api/voice/replay/sentences", {
			text: clauses.join(" "),
		});
		const { sentences } = replaySentencesSchema.parse(await replay.json());
		if (JSON.stringify(sentences) !== JSON.stringify(clauses))
			throw new Error("mixed_answer_clause_mismatch");
		for (const [index, text] of sentences.entries()) {
			const response = await h.request("/api/voice/replay/audio", { text });
			if (!response.ok) throw new Error("api_speech_failed");
			const bytes = new Uint8Array(await response.arrayBuffer());
			const header = new TextDecoder().decode(bytes.subarray(0, 12));
			if (
				bytes.length <= 44 ||
				!header.startsWith("RIFF") ||
				!header.endsWith("WAVE")
			)
				throw new Error("api_audio_invalid");
			const accepted = await h.request("/api/inference/last-accepted");
			const { tts } = lastAcceptedSchema.parse(await accepted.json());
			if (tts?.source !== "larm" || tts.model !== catalog.model)
				throw new Error("api_speech_route_invalid");
			writeFileSync(join(output, `${index}.wav`), bytes);
			segments.push({ index, bytes: bytes.length });
		}
		const attempts = h.inference.usage().filter((row) => row.purpose === "tts");
		const usedVoices = new Set(
			attempts.map((row) => {
				const calls = row.providerDetails?.filter(
					(e) => e.operation === "audio/speech",
				);
				if (!row.accepted || row.model !== catalog.model || calls?.length !== 1)
					throw new Error("mixed_speech_attempt_invalid");
				return calls[0]!.speechVoice;
			}),
		);
		if (
			attempts.length !== sentences.length ||
			usedVoices.size !== 1 ||
			!catalog.voices.some((v) => usedVoices.has(v.id))
		)
			throw new Error("mixed_speech_voice_mismatch");
		report.result = "mixed_speech_single_tts_passed";
	} catch (error) {
		report.result = "failed";
		report.error =
			error instanceof Error && /^[a-z][a-z0-9_]{0,100}$/.test(error.message)
				? error.message
				: "mixed_speech_live_failed";
		process.exitCode = 1;
	} finally {
		await h.close();
		writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2));
		console.log(JSON.stringify(report, null, 2));
	}
}
