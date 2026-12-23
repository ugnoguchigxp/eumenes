import { pause } from "../../parts/compile-ahead";

/** Milliseconds of making pictures and shapes before the page gets its turn. */
const MAKING = 8;

/** Runs `work` to its end, the page getting its turn every few milliseconds. */
export async function inTurns<T>(work: Generator<unknown, T>) {
	// Its first step comes after a turn too, so that nothing before adds to it.
	await pause();
	let since = performance.now();
	let step = work.next();
	while (!step.done) {
		if (performance.now() - since > MAKING) {
			await pause();
			since = performance.now();
		}
		step = work.next();
	}
	return step.value;
}
