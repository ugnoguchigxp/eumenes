import { voiceDialogueClient } from "../../../client/voice-dialogue";
import { createRunSpeechSource } from "../../../web/src/domains/voice-dialogue/hooks/run-speech-source";
import { playClause } from "../../../web/src/domains/voice-dialogue/hooks/play-clause";
import { createAudioPlayback } from "../../../web/src/domains/audio/controller/playback";
import { createOutputWatch } from "../../../web/src/domains/audio/controller/output-watch";

declare global {
	interface Window {
		beginProbe: (run: string, screen: string) => Promise<void>;
		transfer: (frame: string) => void;
		probeMark: (event: string) => Promise<void>;
		acknowledge: (path: string, body: string) => Promise<void>;
	}
}
window.beginProbe = async (run, screen) => {
	const audio = createAudioPlayback({
		state: { disposed: false, context: undefined },
		options: { keepAlive: false },
		emit: () => {},
		isCapturing: () => false,
		outputWatch: createOutputWatch({
			outputDevice: undefined,
			isCurrent: () => true,
			onLost: () => {},
		}),
	});
	await audio.startOutput();
	const client = voiceDialogueClient({
		identity: "muted",
		async call(path, init) {
			if (path.endsWith("/played")) {
				await window.acknowledge(path, String(init?.body));
				return Response.json({ ok: true });
			}
			return new Response(
				new ReadableStream({
					start(controller) {
						window.transfer = (frame) =>
							controller.enqueue(new TextEncoder().encode(frame));
					},
				}),
				{ headers: { "content-type": "text/event-stream" } },
			);
		},
	});
	const source = createRunSpeechSource(client, run, screen);
	void (async () => {
		const chunk = await source.next();
		if (!chunk?.pcm) throw new Error("pcm_missing");
		const result = await playClause(
			audio,
			chunk.wav,
			chunk.signal,
			{
				pcm: chunk.pcm,
				assistantSpeech: true,
				onStarted: () => void window.probeMark("start"),
			},
			() => {},
			() => true,
		);
		if (!result.started || result.interrupted) throw new Error("interrupted");
		await chunk.played(true);
		await window.probeMark("played");
		source.stop();
	})().catch(() => window.probeMark("failure"));
};
