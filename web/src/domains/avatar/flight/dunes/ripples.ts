import { half } from "../../mountains/maps";
import { levelsOf } from "./pictures";
import { along, blurred } from "./sand";

/** Metres a side of the square of ripples, and its cells. */
export const RIPPLES = 96;
export const RIPPLE_CELLS = 512;
/** Metres from one ripple to the next, about, and from its hollow to its crest. */
const LENGTH = 1.5;
const HIGH = 0.13;

/**
 * Sand ripples across a wind blowing along the square's first side. From noise, each pass keeps
 * the lengths near one ripple's and evens them out along the crests: stripes grow that join and
 * fork here and there, as ripples do. The square repeats without a seam. Each cell: the height
 * (metres), its slope along the two sides, and a grain of soft noise for streaks (-1 to 1).
 */
export function ripplePicture(seed: number): Uint16Array[] {
	const n = RIPPLE_CELLS;
	const cell = RIPPLES / n;
	let state = seed >>> 0 || 1;
	const random = () => {
		state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
		return state / 4294967296;
	};
	let h = Float32Array.from({ length: n * n }, () => random() - 0.5);
	const work = new Float32Array(n * n);
	const fine = new Float32Array(n * n);
	const wide = new Float32Array(n * n);
	const r = LENGTH / cell / 4;
	for (let pass = 0; pass < 26; pass++) {
		along(h, work, n, Math.round(r * 2.4));
		blurred(work, fine, h, n, Math.max(1, Math.round(r * 0.45)));
		blurred(fine, wide, h, n, Math.round(r * 1.5));
		for (let k = 0; k < n * n; k++) h[k] = Math.tanh(7 * (fine[k]! - wide[k]!));
	}
	blurred(h, fine, work, n, 1);
	blurred(fine, h, work, n, 1);
	// The side the wind comes from rises slowly, the other falls away: read from a little upwind,
	// the more so the higher.
	const lean = 0.13 * (LENGTH / cell);
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++) {
			const x = i - lean * h[j * n + i]!;
			const a = Math.floor(x);
			const f = x - a;
			fine[j * n + i] =
				h[j * n + ((a + n) % n)]! * (1 - f) + h[j * n + ((a + 1 + n) % n)]! * f;
		}
	const grain = Float32Array.from({ length: n * n }, () => random() - 0.5);
	blurred(grain, wide, work, n, 2);
	blurred(wide, grain, work, n, 2);
	const loud =
		1 / (2.5 * Math.sqrt(grain.reduce((a, b) => a + b * b, 0) / (n * n)));
	const level = new Float32Array(n * n * 4);
	const up = HIGH / 2;
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++) {
			const k = j * n + i;
			level[k * 4] = fine[k]! * up;
			level[k * 4 + 1] =
				((fine[j * n + ((i + 1) % n)]! - fine[j * n + ((i + n - 1) % n)]!) *
					up) /
				(2 * cell);
			level[k * 4 + 2] =
				((fine[((j + 1) % n) * n + i]! - fine[((j + n - 1) % n) * n + i]!) *
					up) /
				(2 * cell);
			level[k * 4 + 3] = Math.max(-1, Math.min(1, grain[k]! * loud));
		}
	return levelsOf(level, n).map((l) => Uint16Array.from(l, half));
}
