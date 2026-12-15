/** One second of 16 kHz mono silence, used to probe ASR providers. */
export function probeWav() {
	return pcmWav(new Uint8Array(32000));
}

export function pcmWav(pcm: Uint8Array) {
	const bytes = new Uint8Array(44 + pcm.length);
	const view = new DataView(bytes.buffer);
	const tag = (offset: number, text: string) =>
		bytes.set(new TextEncoder().encode(text), offset);
	tag(0, "RIFF");
	view.setUint32(4, bytes.length - 8, true);
	tag(8, "WAVE");
	tag(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, 16000, true);
	view.setUint32(28, 32000, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	tag(36, "data");
	view.setUint32(40, pcm.length, true);
	bytes.set(pcm, 44);
	return bytes;
}
export const isWav = (bytes: Uint8Array) =>
	bytes.length >= 44 &&
	new TextDecoder().decode(bytes.subarray(0, 4)) === "RIFF" &&
	new TextDecoder().decode(bytes.subarray(8, 12)) === "WAVE";
