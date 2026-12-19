import { createJapaneseVowelReader, type VowelMix } from "./japanese-vowels";

export type MouthArticulation = { vowels?: VowelMix };
type SpeechInput = MouthArticulation & { level: number };

// Pull-only inputs: the avatar owns the clock; no React updates, timers or network traffic.
const inputs = new Set<(articulate: boolean) => SpeechInput>();

export function readAssistantMouth(articulation?: MouthArticulation): number {
	let open = 0;
	if (articulation) articulation.vowels = undefined;
	for (const read of inputs) {
		const { level, vowels } = read(articulation !== undefined);
		if (level <= open) continue;
		open = level;
		if (articulation) articulation.vowels = vowels;
	}
	return open;
}

/** Tap an assistant-only output AFTER its volume gain, before any music/output mix. */
export function analyseAssistantSpeech(
	context: AudioContext,
	output: AudioNode,
	active: () => boolean,
	japanese = false,
) {
	const analyser = context.createAnalyser();
	analyser.fftSize = japanese ? 4096 : 1024;
	const samples = new Float32Array(analyser.fftSize);
	const analyseVowels = japanese
		? createJapaneseVowelReader(context.sampleRate)
		: undefined;
	const blend: [number, number, number, number, number] = [0, 0, 0, 0, 0];
	const result: SpeechInput = { level: 0 };
	// An unconnected analyser output is intentional: never add a second audible path.
	output.connect(analyser);
	let open = 0;
	let last = context.currentTime;
	const read = (articulate: boolean) => {
		const time = context.currentTime;
		if (context.state !== "running" || !active()) {
			last = time;
			open = result.level = 0;
			result.vowels = undefined;
			blend.fill(0);
			return result;
		}
		analyser.getFloatTimeDomainData(samples);
		let power = 0;
		for (let i = samples.length - 1024; i < samples.length; i++)
			power += samples[i]! * samples[i]!;
		const rms = Math.sqrt(power / 1024);
		const target = Math.min(0.7, Math.max(0, (rms - 0.008) * 5));
		const dt = Math.min(0.1, Math.max(0, time - last));
		last = time;
		open +=
			(target - open) * (1 - Math.exp(-dt / (target > open ? 0.035 : 0.08)));
		if (open < 0.001) open = 0;
		result.level = open;
		if (articulate && analyseVowels) {
			const pose = rms > 0.014 ? analyseVowels(samples) : undefined;
			const ease = 1 - Math.exp(-dt / (pose ? 0.023 : 0.041));
			for (let i = 0; i < blend.length; i++)
				blend[i] = blend[i]! + ((pose?.[i] ?? 0) - blend[i]!) * ease;
			result.vowels = blend;
		}
		return result;
	};
	inputs.add(read);
	let disposed = false;
	return () => {
		if (disposed) return;
		disposed = true;
		inputs.delete(read);
		output.disconnect(analyser);
		analyser.disconnect();
	};
}
