import { expect, test } from "vitest";
import { FROTH_SIZE, foamGlsl, foamShows, frothPattern } from "../flight/foam";
import {
	FFT_SIZE,
	SEA_CHOP,
	cascades,
	seaFoam,
	spectrumOf,
} from "../flight/ocean";

const n = FFT_SIZE;

/** The inverse transform, unscaled, of n numbers from `from` on, `step` apart. */
function inverse(
	re: Float64Array,
	im: Float64Array,
	from: number,
	step: number,
) {
	for (let i = 1, j = 0; i < n; i++) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i >= j) continue;
		const a = from + i * step;
		const b = from + j * step;
		[re[a], re[b]] = [re[b]!, re[a]!];
		[im[a], im[b]] = [im[b]!, im[a]!];
	}
	for (let span = 1; span < n; span *= 2)
		for (let k = 0; k < span; k++) {
			const wr = Math.cos((Math.PI * k) / span);
			const wi = Math.sin((Math.PI * k) / span);
			for (let i = k; i < n; i += span * 2) {
				const a = from + i * step;
				const b = a + span * step;
				const x = re[b]! * wr - im[b]! * wi;
				const y = re[b]! * wi + im[b]! * wr;
				re[b] = re[a]! - x;
				im[b] = im[a]! - y;
				re[a]! += x;
				im[a]! += y;
			}
		}
}

/** How far the waves of a patch draw the surface together at time t, as the shaders work it out. */
function jacobians(cascade: number, start: Float32Array, t: number) {
	const dk = (2 * Math.PI) / cascades[cascade]!.size;
	// (dxx + i dzz) and dxz, as spectra.
	const [ar, ai, br, bi] = Array.from(
		{ length: 4 },
		() => new Float64Array(n * n),
	) as [Float64Array, Float64Array, Float64Array, Float64Array];
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++) {
			const kx = (i < n / 2 ? i : i - n) * dk;
			const kz = (j < n / 2 ? j : j - n) * dk;
			const k = Math.max(Math.hypot(kx, kz), 1e-6);
			const c = Math.cos(Math.sqrt(9.81 * k) * t);
			const s = Math.sin(Math.sqrt(9.81 * k) * t);
			const at = j * n + i;
			const [p, q, u, v] = start.subarray(at * 4, at * 4 + 4) as unknown as [
				number,
				number,
				number,
				number,
			];
			const re = p * c + q * s + u * c - v * s;
			const im = q * c - p * s + u * s + v * c;
			ar[at] = (-re * kx * kx + im * kz * kz) / k;
			ai[at] = (-im * kx * kx - re * kz * kz) / k;
			br[at] = (-re * kx * kz) / k;
			bi[at] = (-im * kx * kz) / k;
		}
	for (const [re, im] of [
		[ar, ai],
		[br, bi],
	] as const) {
		for (let j = 0; j < n; j++) inverse(re, im, j * n, 1);
		for (let i = 0; i < n; i++) inverse(re, im, i, n);
	}
	return ar.map(
		(x, at) =>
			(1 + SEA_CHOP * x) * (1 + SEA_CHOP * ai[at]!) - (SEA_CHOP * br[at]!) ** 2,
	);
}
const share = (values: Float64Array, holds: (x: number) => boolean) =>
	values.reduce((sum, x) => sum + (holds(x) ? 1 : 0), 0) / values.length;

test("the sea's waves break here and there: not nowhere, and not all over", () => {
	cascades.forEach((cascade, i) => {
		const now = jacobians(i, spectrumOf(cascade, 7919 * (i + 1)), 5);
		const breaking = share(now, (x) => x < cascade.breaks);
		expect(breaking).toBeGreaterThan(0.04);
		expect(breaking).toBeLessThan(0.2);
	});
});

test("the foam that gathers shows on a quiet sea too, and streaks a rough one without covering it", () => {
	const start = spectrumOf(cascades[0]!, 7919);
	const foam = new Float64Array(n * n);
	const step = 0.25;
	const keep = Math.exp(-step / seaFoam.lasts);
	for (let t = 0; t < seaFoam.lasts * 2; t += step)
		jacobians(0, start, t).forEach((x, at) => {
			const past = Math.min(1, Math.max(0, cascades[0]!.breaks - x));
			foam[at] = Math.min(4, foam[at]! * keep + past * seaFoam.gathers * step);
		});
	const covered = (least: number) =>
		foam.reduce(
			(sum, x) => sum + Math.min(1, Math.max(0, (x - least) / foamShows.whole)),
			0,
		) / foam.length;
	expect(covered(foamShows.quiet)).toBeGreaterThan(0.03);
	expect(covered(foamShows.quiet)).toBeLessThan(0.15);
	expect(covered(foamShows.rough)).toBeGreaterThan(0.15);
	expect(covered(foamShows.rough)).toBeLessThan(0.4);
	// Some of it is thick enough to hide the water whole, even on the quiet sea.
	expect(
		share(foam, (x) => x > foamShows.quiet + foamShows.whole),
	).toBeGreaterThan(0.001);
});

test("the foam's pattern covers as much of the water as there is foam for, and meets at its edges", () => {
	const pattern = frothPattern();
	expect(pattern.length).toBe(FROTH_SIZE ** 2 * 2);
	const needed = pattern.filter((_, i) => i % 2 === 0);
	for (const foam of [0.1, 0.35, 0.6, 0.9])
		expect(
			needed.filter((x) => x < foam * 255).length / needed.length,
		).toBeCloseTo(foam, 1);
	/** The mean step from one column (or row) of points to another. */
	const between = (a: number, b: number, across: boolean) => {
		let sum = 0;
		for (let i = 0; i < FROTH_SIZE; i++) {
			const at = (k: number) =>
				needed[across ? i * FROTH_SIZE + k : k * FROTH_SIZE + i]!;
			sum += Math.abs(at(a) - at(b));
		}
		return sum / FROTH_SIZE;
	};
	for (const across of [true, false]) {
		const inside =
			[40, 90, 150, 210].reduce((s, k) => s + between(k, k + 1, across), 0) / 4;
		expect(between(FROTH_SIZE - 1, 0, across)).toBeLessThan(inside * 1.6);
	}
});

test("the foam's pattern lies in whole turns across a tile, so it has no seam", () => {
	const turns = [
		...foamGlsl.matchAll(/dot\(q, vec2\(([-\d.]+), ([-\d.]+)\)\)/g),
	].flatMap(([, x, z]) => [Number(x), Number(z)]);
	expect(turns.length).toBe(12);
	for (const t of turns) expect(Number.isInteger(t)).toBe(true);
});
