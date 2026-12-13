/** PCM is retained only until scheduled. A clause can never exceed the API's audio limit. */
export function createPcmFeed() {
	const queue: Uint8Array[] = [];
	let offset = 0;
	let size = 0;
	let accepted = false;
	const controller = new AbortController();
	let notify: (() => void) | undefined;
	return {
		signal: controller.signal,
		push(bytes: Uint8Array) {
			if (controller.signal.aborted) return;
			if (
				accepted ||
				!bytes.length ||
				bytes.length % 2 ||
				(size += bytes.length) > 4_000_000
			)
				throw new Error("speech_pcm_invalid");
			queue.push(bytes);
			notify?.();
		},
		read() {
			const first = queue[0];
			if (!first) return;
			const bytes = first.subarray(offset, offset + 4800);
			offset += bytes.length;
			if (offset === first.length) {
				queue.shift();
				offset = 0;
			}
			return bytes;
		},
		get done() {
			return accepted && !queue.length;
		},
		accept() {
			accepted = true;
			notify?.();
		},
		discard() {
			queue.length = 0;
			controller.abort();
			notify = undefined;
		},
		listen(next?: () => void) {
			notify = next;
		},
	};
}
export type PcmFeed = ReturnType<typeof createPcmFeed>;

/** Share the controller's device, gain and analysis tap across a whole clause. */
export function pcmPlayback(
	context: AudioContext,
	source: PcmFeed,
	output: AudioNode,
	callbacks: {
		started: () => void;
		ended: () => void;
		interrupted: () => void;
		allowed: () => boolean;
	},
) {
	const nodes = new Set<AudioBufferSourceNode>();
	let nextAt = 0;
	let started = false;
	let stopped = false;
	let startTimer: ReturnType<typeof setTimeout> | undefined;
	function stop() {
		if (stopped) return;
		stopped = true;
		source.listen();
		source.signal.removeEventListener("abort", callbacks.interrupted);
		clearTimeout(startTimer);
		for (const node of nodes) {
			node.onended = null;
			node.stop();
			node.disconnect();
		}
		nodes.clear();
		if (!source.done) source.discard();
	}
	function startedAt(at: number) {
		if (stopped || started) return;
		if (!callbacks.allowed()) return callbacks.interrupted();
		if (context.currentTime < at) {
			startTimer = setTimeout(
				() => startedAt(at),
				Math.max(1, (at - context.currentTime) * 1000),
			);
			return;
		}
		started = true;
		callbacks.started();
	}
	function pump() {
		if (stopped) return;
		if (source.signal.aborted || !callbacks.allowed())
			return callbacks.interrupted();
		while (nextAt - context.currentTime < 0.4 && nodes.size < 64) {
			const bytes = source.read();
			if (!bytes) break;
			const samples = new DataView(
				bytes.buffer,
				bytes.byteOffset,
				bytes.byteLength,
			);
			const buffer = context.createBuffer(1, bytes.length / 2, 24000);
			const channel = buffer.getChannelData(0);
			for (let i = 0; i < channel.length; i++)
				channel[i] = samples.getInt16(2 * i, true) / 32768;
			const node = context.createBufferSource();
			node.buffer = buffer;
			node.playbackRate.value = 1;
			node.connect(output);
			nodes.add(node);
			const at =
				nextAt > context.currentTime ? nextAt : context.currentTime + 0.008;
			node.onended = () => {
				nodes.delete(node);
				node.disconnect();
				startedAt(at);
				pump();
			};
			node.start(at);
			if (!nextAt) startedAt(at);
			nextAt = at + buffer.duration;
		}
		if (!nodes.size && source.done) {
			stop();
			callbacks.ended();
		}
	}
	return {
		start() {
			source.signal.addEventListener("abort", callbacks.interrupted, {
				once: true,
			});
			source.listen(pump);
			pump();
		},
		stop,
	};
}
