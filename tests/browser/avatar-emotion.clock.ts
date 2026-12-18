// The figure's pose depends on elapsed time, so the fixture hands the page a clock that only moves
// when the test advances it. Every pose is then judged at an exact time, whatever the machine's speed.
const queue = new Map<number, FrameRequestCallback>();
let lastId = 0;
let now = 0;

declare global {
	interface Window {
		/** Runs the animation frames of the next `milliseconds` of the page's own time. */
		advanceFrames: (milliseconds: number) => void;
	}
}

performance.now = () => now;
window.requestAnimationFrame = (callback) => {
	queue.set(++lastId, callback);
	return lastId;
};
window.cancelAnimationFrame = (id) => {
	queue.delete(id);
};
window.advanceFrames = (milliseconds) => {
	const end = now + milliseconds;
	while (now < end) {
		now += 100;
		const due = [...queue.values()];
		queue.clear();
		for (const callback of due) callback(now);
	}
};

export {};
