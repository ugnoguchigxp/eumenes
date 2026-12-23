/** Workers at once: what they make keeps a core each busy for most of a second or more. */
const hands = 4;

/**
 * Has every order carried out by workers, off the page's thread, first come first, handing each
 * over as it comes. `open` starts one worker, whose side of it is `serve`. The `memory` of an order
 * goes over with it, and is gone from here. Returns a way to call it off.
 */
export function makeAll<Order, Made>(
	open: () => Worker,
	orders: readonly Order[],
	made: (index: number, made: Made) => void,
	failed: () => void,
	memory: (order: Order) => ArrayBufferLike[] = () => [],
) {
	const workers: Worker[] = [];
	const stop = () => {
		for (const worker of workers) worker.terminate();
		workers.length = 0;
	};
	let next = 0;
	let left = orders.length;
	const give = (worker: Worker) => {
		if (next >= orders.length) return;
		const index = next++;
		const order = orders[index]!;
		worker.postMessage({ index, order }, memory(order) as ArrayBuffer[]);
	};
	const count = Math.min(
		hands,
		orders.length,
		Math.max(1, (navigator.hardwareConcurrency || 4) - 2),
	);
	const broken = () => {
		stop();
		failed();
	};
	try {
		for (let i = 0; i < count; i++) {
			const worker = open();
			worker.onmessage = ({
				data,
			}: MessageEvent<{ index: number; made: Made }>) => {
				if (!workers.includes(worker)) return;
				made(data.index, data.made);
				if (--left === 0) stop();
				else give(worker);
			};
			worker.onerror = () => {
				if (workers.includes(worker)) broken();
			};
			workers.push(worker);
			give(worker);
		}
	} catch {
		broken();
	}
	return stop;
}

type Answer<Made> = { made: Made; memory: ArrayBufferLike[] };

/** The worker's side: answers each order with what `work` makes of it, handing its memory over. */
export function serve<Order, Made>(
	work: (order: Order) => Answer<Made> | Promise<Answer<Made>>,
) {
	const here = globalThis as unknown as {
		onmessage:
			((event: MessageEvent<{ index: number; order: Order }>) => void) | null;
		postMessage(message: unknown, transfer: ArrayBufferLike[]): void;
	};
	here.onmessage = async ({ data }) => {
		try {
			const { made, memory } = await work(data.order);
			here.postMessage({ index: data.index, made }, memory);
		} catch (error) {
			// Outside the promise, where the page hears of it.
			setTimeout(() => {
				throw error;
			});
		}
	};
}
