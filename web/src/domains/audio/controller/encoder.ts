import { createResampler } from "./resample";
function wav(pcm: Uint8Array, rate: number): Uint8Array {
	const bytes = new Uint8Array(44 + pcm.length);
	const view = new DataView(bytes.buffer);
	const tag = (offset: number, text: string) => {
		for (let i = 0; i < text.length; i++)
			view.setUint8(offset + i, text.charCodeAt(i));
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
	view.setUint32(40, pcm.length, true);
	bytes.set(pcm, 44);
	return bytes;
}

function pcm16(samples: Float32Array) {
	const bytes = new Uint8Array(samples.length * 2);
	const view = new DataView(bytes.buffer);
	for (let i = 0; i < samples.length; i++)
		view.setInt16(
			i * 2,
			Math.max(-1, Math.min(1, samples[i] ?? 0)) * 32767,
			true,
		);
	return bytes;
}

/** The stream and WAV share the same filtered samples and rounding, including the final short tail. */
export function createIncrementalEncoder(
	rate: number,
	emit?: (pcm: Uint8Array) => void,
) {
	const resampler = createResampler(rate);
	const blocks: Uint8Array[] = [];
	let size = 0;
	return {
		push(frame: Float32Array) {
			const block = pcm16(resampler.push(frame));
			if (!block.length) return;
			blocks.push(block);
			size += block.length;
			emit?.(block);
		},
		wav(final = false): Uint8Array {
			const tail = pcm16(resampler.tail());
			if (final && tail.length) emit?.(tail);
			const bytes = new Uint8Array(size + tail.length);
			let offset = 0;
			for (const block of blocks) {
				bytes.set(block, offset);
				offset += block.length;
			}
			bytes.set(tail, offset);
			return wav(bytes, resampler.rate);
		},
	};
}
