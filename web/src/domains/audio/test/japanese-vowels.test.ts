import { expect, test } from "bun:test";
import { createJapaneseVowelReader } from "../japanese-vowels";

const voicedVowels = [
	[720, 1420],
	[290, 2230],
	[345, 1260],
	[460, 1830],
	[435, 880],
];

function tone(rate: number, pitch: number, first: number, second: number) {
	const samples = new Float32Array(4096);
	for (let harmonic = 1; harmonic * pitch < 3700; harmonic++) {
		const hz = harmonic * pitch;
		let gain = 1 / harmonic;
		for (const [center, width] of [
			[first, 65],
			[second, 100],
			[2640, 145],
		] as const) {
			gain *= 1 / Math.hypot((center - hz) / width, 1);
		}
		for (let i = 0; i < samples.length; i++)
			samples[i] = samples[i]! + gain * Math.cos((2 * Math.PI * hz * i) / rate);
	}
	const peak = samples.reduce(
		(max, value) => Math.max(max, Math.abs(value)),
		0,
	);
	return samples.map((value) => (0.55 * value) / peak);
}

test.each([
	[24000, 130],
	[44100, 174],
	[48000, 189],
])("tracks the voiced vowel independently of pitch at %i Hz", (rate, pitch) => {
	const read = createJapaneseVowelReader(rate);
	for (const [index, [first, second]] of voicedVowels.entries()) {
		const pose = read(tone(rate, pitch, first!, second!));
		expect(pose, `vowel ${index}`).toBeDefined();
		expect(pose?.indexOf(Math.max(...pose!))).toBe(index);
		expect(pose![index]).toBeGreaterThan(0.28);
	}
});

test("silence and aperiodic consonant noise do not nominate a vowel", () => {
	const read = createJapaneseVowelReader(48000);
	expect(read(new Float32Array(4096))).toBeUndefined();
	let seed = 17;
	const noise = Float32Array.from({ length: 4096 }, () => {
		seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
		return (seed / 2 ** 32 - 0.5) * 0.2;
	});
	expect(read(noise)).toBeUndefined();
});
