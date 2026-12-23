import { expect, test } from "bun:test";
import { TILE } from "../src/parts/noise";
import { groundFragment, groundVertex } from "../src/themes/flight/shaders";
import { waterFragment } from "../src/themes/train/water";
import { FROTH_SIZE, foamGlsl, frothPattern } from "../src/parts/waters/foam";
import { REPEAT, waterKinds, type Water } from "../src/parts/waters/kinds";
import { waterGlsl } from "../src/parts/waters/light";
import { waterUniforms } from "../src/parts/waters/textures";
import {
	FFT_SIZE,
	butterfly,
	slopeBetween,
	spectrumOf,
} from "../src/parts/waters/waves";

const { sea, bay, pond, fjord } = waterKinds;
const foam = sea.foam;
const kinds = Object.entries<Water>(waterKinds);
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
function jacobians(
	{ chop, cascades }: Water,
	cascade: number,
	start: Float32Array,
	t: number,
) {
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
		(x, at) => (1 + chop * x) * (1 + chop * ai[at]!) - (chop * br[at]!) ** 2,
	);
}
const share = (values: Float64Array, holds: (x: number) => boolean) =>
	values.reduce((sum, x) => sum + (holds(x) ? 1 : 0), 0) / values.length;

test.each(Object.entries({ sea, bay }))(
	"the waves of the %s break here and there: not nowhere, and not all over",
	(_, water) => {
		water.cascades.forEach((cascade, i) => {
			const start = spectrumOf(water, cascade, 7919 * (i + 1));
			const breaking = share(
				jacobians(water, i, start, 5),
				(x) => x < cascade.breaks,
			);
			expect(breaking).toBeGreaterThan(0.04);
			expect(breaking).toBeLessThan(0.2);
		});
	},
);

test("the foam that gathers shows on a quiet sea too, and streaks a rough one without covering it", () => {
	const start = spectrumOf(sea, sea.cascades[0]!, 7919);
	const gathered = new Float64Array(n * n);
	const step = 0.25;
	const keep = Math.exp(-step / foam.lasts);
	for (let t = 0; t < foam.lasts * 2; t += step)
		jacobians(sea, 0, start, t).forEach((x, at) => {
			const past = Math.min(1, Math.max(0, sea.cascades[0]!.breaks! - x));
			gathered[at] = Math.min(
				4,
				gathered[at]! * keep + past * foam.gathers * step,
			);
		});
	const covered = (least: number) =>
		gathered.reduce(
			(sum, x) => sum + Math.min(1, Math.max(0, (x - least) / foam.whole)),
			0,
		) / gathered.length;
	expect(covered(foam.quiet)).toBeGreaterThan(0.03);
	expect(covered(foam.quiet)).toBeLessThan(0.15);
	expect(covered(foam.rough)).toBeGreaterThan(0.15);
	expect(covered(foam.rough)).toBeLessThan(0.4);
	// Some of it is thick enough to hide the water whole, even on the quiet sea.
	expect(share(gathered, (x) => x > foam.quiet + foam.whole)).toBeGreaterThan(
		0.001,
	);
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

test("the sea's inverse FFT, pass by pass as the shader runs it, is the plain sum of its waves", () => {
	const n = 16;
	const x = new Float64Array(2 * n).map(
		(_, i) => Math.sin(i * 1.7) + 0.3 * Math.cos(i * 0.4),
	);
	let y = x;
	for (let span = 1; span < n; span *= 2) {
		const next = new Float64Array(2 * n);
		for (let o = 0; o < n; o++) next.set(butterfly(y, o, span), 2 * o);
		y = next;
	}
	for (let o = 0; o < n; o++) {
		let re = 0;
		let im = 0;
		for (let k = 0; k < n; k++) {
			const a = (2 * Math.PI * k * o) / n;
			re += x[2 * k]! * Math.cos(a) - x[2 * k + 1]! * Math.sin(a);
			im += x[2 * k]! * Math.sin(a) + x[2 * k + 1]! * Math.cos(a);
		}
		expect(y[2 * o]).toBeCloseTo(re, 9);
		expect(y[2 * o + 1]).toBeCloseTo(im, 9);
	}
});

test.each(kinds)(
	"each patch of the %s holds only its own wavelengths, the same for the same seed, and repeats whole across a tile",
	(_, water) => {
		const { cascades } = water;
		expect(Number.isInteger(TILE / REPEAT)).toBe(true);
		for (const cascade of cascades) {
			const h0 = spectrumOf(water, cascade, 3);
			expect(spectrumOf(water, cascade, 3)).toEqual(h0);
			const dk = (2 * Math.PI) / cascade.size;
			let energy = 0;
			for (let j = 0; j < n; j++)
				for (let i = 0; i < n; i++) {
					const a = (j * n + i) * 4;
					const power = h0[a]! ** 2 + h0[a + 1]! ** 2;
					if (power === 0) continue;
					energy += power;
					const k = Math.hypot(
						(i < n / 2 ? i : i - n) * dk,
						(j < n / 2 ? j : j - n) * dk,
					);
					const length = (2 * Math.PI) / k;
					expect(length).toBeLessThanOrEqual(cascade.from);
					expect(length).toBeGreaterThan(cascade.to * 0.999);
				}
			expect(energy).toBeGreaterThan(0);
			const [a, b, c] = cascade.turn;
			expect(a * a + b * b).toBe(c * c);
			for (const v of [
				(REPEAT * a) / c / cascade.size,
				(REPEAT * b) / c / cascade.size,
			])
				expect(Math.abs(v - Math.round(v))).toBeLessThan(1e-9);
		}
		// The patches meet without a gap or an overlap.
		for (let i = 1; i < cascades.length; i++)
			expect(cascades[i]!.from).toBe(cascades[i - 1]!.to);
	},
);

/** The waves' height as sailors give it, metres: four times the spread of the water's height. */
const waveHeight = (water: Water) =>
	4 *
	Math.sqrt(
		water.cascades
			.map((cascade) => spectrumOf(water, cascade, 11))
			// h0(k) alone: each wave stands in the picture as h0(k) and the conjugate of h0(-k).
			.reduce(
				(sum, h0) =>
					sum + h0.reduce((s, x, i) => s + (i % 4 < 2 ? 2 * x * x : 0), 0),
				0,
			),
	);

test("a pond is the sea's water with little force: waves of centimetres, gentle slopes, no foam", () => {
	expect(waveHeight(sea)).toBeGreaterThan(2);
	expect(waveHeight(pond)).toBeGreaterThan(0.02);
	expect(waveHeight(pond)).toBeLessThan(0.15);
	expect(waveHeight(fjord)).toBeLessThan(0.15);
	expect(waveHeight(bay)).toBeGreaterThan(0.3);
	expect(waveHeight(bay)).toBeLessThan(waveHeight(sea) / 4);
	const steep = (water: Water) =>
		slopeBetween(water, 1e9, water.cascades.at(-1)!.to);
	expect(steep(pond)).toBeLessThan(steep(sea) / 2);
	// None of the foam's, the surf's or the high crests' drawing is in its program.
	for (const part of ["uFroth", "frothed(", "float surf", "float crest"]) {
		expect(waterGlsl(sea)).toContain(part);
		for (const calm of [pond, fjord])
			expect(waterGlsl(calm)).not.toContain(part);
	}
	for (const [, water] of kinds)
		expect(waterGlsl(water)).not.toMatch(/NaN|undefined|Infinity/);
});

test("every water of the flight and the train is the one water, and every picture it reads is given", () => {
	const flight = {
		ocean: sea,
		clouds: pond,
		desert: pond,
		glacier: fjord,
	} as const;
	const sources = [
		waterFragment("sea"),
		waterFragment("river"),
		...(["ocean", "clouds", "desert", "glacier"] as const).flatMap((land) => {
			expect(groundFragment(land)).toContain(waterGlsl(flight[land]));
			return [groundVertex(land), groundFragment(land)];
		}),
	];
	expect(waterFragment("sea")).toContain(waterGlsl(bay));
	expect(waterFragment("river")).toContain(waterGlsl(pond));
	for (const source of sources)
		for (const [, name] of source.matchAll(
			/uniform sampler2D (uShift\d|uSlope\d|uFroth);/g,
		))
			expect(waterUniforms).toContain<unknown>(name);
});
