import { createRandom } from "../backdrop-gl";

/** Texels a side of the picture of dirt, and the metres it is laid over. */
export const GRIME = 512;

/** Value noise that comes round after `cells` cells each way, 0 to 1. */
function wrapped(random: () => number, across: number, up: number) {
	const values = Float32Array.from({ length: across * up }, random);
	const ease = (t: number) => t * t * (3 - 2 * t);
	/** `x`, `y`: 0 to 1 over the picture. */
	return (x: number, y: number) => {
		const px = x * across;
		const py = y * up;
		const i = Math.floor(px);
		const j = Math.floor(py);
		const fx = ease(px - i);
		const fy = ease(py - j);
		const at = (a: number, b: number) =>
			values[
				((((j + b) % up) + up) % up) * across +
					((((i + a) % across) + across) % across)
			]!;
		return (
			(at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) +
			(at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy
		);
	};
}

/** Several noises, each twice as fine and half as strong as the one before. */
function layered(random: () => number, across: number, up: number, n: number) {
	const layers = Array.from({ length: n }, (_, i) =>
		wrapped(random, across << i, up << i),
	);
	const whole = 2 - 2 ** (1 - n);
	return (x: number, y: number) =>
		layers.reduce((sum, layer, i) => sum + layer(x, y) / 2 ** i, 0) / whole;
}

/**
 * The dirt on everything, one picture laid over and over without a seam: r broad stains, g grit,
 * b streaks run down from above, a scratches and cracks. Each lies round a half.
 */
export function paintGrime() {
	const random = createRandom(4057);
	const stains = layered(random, 3, 3, 5);
	const grit = layered(random, 128, 128, 3);
	const streaks = layered(random, 40, 3, 3);
	const runs = layered(random, 9, 2, 3);
	const out = new Uint8Array(GRIME * GRIME * 4);
	const put = (k: number, value: number) => {
		out[k] = Math.round(255 * Math.min(1, Math.max(0, value)));
	};
	for (let j = 0; j < GRIME; j++)
		for (let i = 0; i < GRIME; i++) {
			const x = i / GRIME;
			const y = j / GRIME;
			const k = (j * GRIME + i) * 4;
			put(k, (stains(x, y) - 0.5) * 1.9 + 0.5);
			put(k + 1, (grit(x, y) - 0.5) * 1.7 + 0.5);
			put(k + 2, (streaks(x, y) * 0.65 + runs(x, y) * 0.35 - 0.5) * 2.1 + 0.5);
			out[k + 3] = 128;
		}
	// Scratches: short thin lines, some pale and some dark, wrapped round the edges.
	for (let n = 0; n < 420; n++) {
		const turn = random() * Math.PI * 2;
		const long = 6 + random() ** 3 * 90;
		const shade = random() < 0.5 ? -60 - random() * 60 : 40 + random() * 70;
		let x = random() * GRIME;
		let y = random() * GRIME;
		const bend = (random() - 0.5) * 0.04;
		for (let step = 0; step < long; step++) {
			const a = turn + bend * step;
			x += Math.cos(a);
			y += Math.sin(a);
			const at =
				((((Math.floor(y) % GRIME) + GRIME) % GRIME) * GRIME +
					(((Math.floor(x) % GRIME) + GRIME) % GRIME)) *
				4;
			const fade = Math.sin((Math.PI * step) / long);
			out[at + 3] = Math.min(255, Math.max(0, out[at + 3]! + shade * fade));
		}
	}
	return out;
}
