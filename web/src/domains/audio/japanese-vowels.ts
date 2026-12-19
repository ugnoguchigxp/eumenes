/** Confidence-weighted amounts of a, i, u, e, o, in that order. */
export type VowelMix = readonly [number, number, number, number, number];

const centres = [
	[690, 1400], // a
	[290, 2250], // i
	[350, 1260], // u
	[465, 1850], // e
	[425, 900], // o
] as const;
const order = 12;
const stepHz = 30;
const lowHz = 150;
const bins = 96;

function periodicity(samples: Float64Array, rate: number) {
	let best = 0;
	for (let lag = Math.ceil(rate / 480); lag <= rate / 72; lag += 2) {
		let product = 0;
		let left = 0;
		let right = 0;
		for (let i = lag; i < samples.length; i++) {
			const a = samples[i]!;
			const b = samples[i - lag]!;
			product += a * b;
			left += a * a;
			right += b * b;
		}
		best = Math.max(best, product / Math.sqrt(left * right + 1e-12));
	}
	return best;
}

/** Short-window linear prediction estimates formants independently of vocal pitch. */
export function createJapaneseVowelReader(sampleRate: number) {
	const stride = Math.max(1, Math.round(sampleRate / 12_000));
	const rate = sampleRate / stride;
	const samples = new Float64Array(Math.round(rate * 0.034));
	const window = samples.map(
		(_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (samples.length - 1)),
	);
	const correlations = new Float64Array(order + 1);
	const coefficients = new Float64Array(order + 1);
	const previous = new Float64Array(order + 1);
	const cosines = new Float64Array(bins * order);
	const sines = new Float64Array(bins * order);
	const spectrum = new Float64Array(bins);
	for (let i = 0; i < bins; i++) {
		const angle = (2 * Math.PI * (lowHz + i * stepHz)) / rate;
		for (let k = 0; k < order; k++) {
			cosines[i * order + k] = Math.cos(angle * (k + 1));
			sines[i * order + k] = Math.sin(angle * (k + 1));
		}
	}

	return (wave: Float32Array): VowelMix | undefined => {
		const start = wave.length - samples.length * stride;
		if (start < 0) return undefined;
		for (let i = 0; i < samples.length; i++) {
			let sum = 0;
			for (let j = 0; j < stride; j++) sum += wave[start + i * stride + j]!;
			samples[i] = sum / stride;
		}
		const voicing = periodicity(samples, rate);
		if (voicing < 0.35) return undefined;

		// Downweight the fundamental and taper the window before the predictor.
		for (let i = samples.length - 1; i >= 0; i--)
			samples[i] = (samples[i]! - 0.96 * (samples[i - 1] ?? 0)) * window[i]!;
		for (let lag = 0; lag <= order; lag++) {
			let sum = 0;
			for (let i = lag; i < samples.length; i++)
				sum += samples[i]! * samples[i - lag]!;
			correlations[lag] = sum;
		}
		let error = correlations[0]! * 1.0001;
		if (error < 1e-9) return undefined;
		coefficients.fill(0);
		// Levinson–Durbin recursion for the autocorrelation predictor.
		for (let k = 1; k <= order; k++) {
			let residual = correlations[k]!;
			for (let i = 1; i < k; i++)
				residual += coefficients[i]! * correlations[k - i]!;
			const reflection = -residual / error;
			if (Math.abs(reflection) >= 1) return undefined;
			previous.set(coefficients);
			for (let i = 1; i < k; i++)
				coefficients[i] = previous[i]! + reflection * previous[k - i]!;
			coefficients[k] = reflection;
			error *= 1 - reflection * reflection;
		}
		for (let i = 0; i < bins; i++) {
			let real = 1;
			let imaginary = 0;
			for (let k = 0; k < order; k++) {
				real += coefficients[k + 1]! * cosines[i * order + k]!;
				imaginary += coefficients[k + 1]! * sines[i * order + k]!;
			}
			spectrum[i] = -Math.log(real * real + imaginary * imaginary + 1e-10);
		}
		return vowelWeights(spectrum, voicing);
	};
}

function vowelWeights(
	spectrum: Float64Array,
	voicing: number,
): VowelMix | undefined {
	let first = 0;
	let second = 0;
	let strongestLow = -Infinity;
	for (let i = 0; lowHz + i * stepHz <= 1050; i++)
		strongestLow = Math.max(strongestLow, spectrum[i]!);
	for (let i = 1; i < spectrum.length - 1; i++) {
		const frequency = lowHz + i * stepHz;
		const value = spectrum[i]!;
		if (value < spectrum[i - 1]! || value <= spectrum[i + 1]!) continue;
		if (!first) {
			if (frequency > 1080) break;
			if (frequency >= 210 && value > strongestLow - 3.1) first = frequency;
		} else if (frequency > first + 195) {
			second = frequency;
			break;
		}
	}
	if (!first) return undefined;
	if (!second || second > 2490) {
		// Close back-vowel resonances can merge into one low peak.
		if (first < 330 && second > 0 && second < 2800) second = 2250;
		else if (first < 615) second = first + 410;
		else second = Math.max(1240, first * 1.55);
	}
	const distances = centres.map(
		([a, b]) =>
			(Math.log(first / a) / 0.245) ** 2 + (Math.log(second / b) / 0.205) ** 2,
	);
	const nearest = Math.min(...distances);
	if (nearest > 5.5) return undefined;
	const scores = distances.map((distance) =>
		Math.exp(-1.08 * (distance - nearest)),
	);
	const confidence =
		Math.min(1, 0.52 + (voicing - 0.35) * 2.1) *
		Math.max(0.45, 1 - nearest * 0.105);
	const scale = confidence / scores.reduce((sum, value) => sum + value, 0);
	return [
		scores[0]! * scale,
		scores[1]! * scale,
		scores[2]! * scale,
		scores[3]! * scale,
		scores[4]! * scale,
	];
}
