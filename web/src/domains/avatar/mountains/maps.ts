import { MASSIF, blurred, type Massif } from "./erosion";

/** At most this many cells a side has the grid the page reads a mountain's height from. */
export const HEIGHTS = 512;
/** Metres round a point its height is set against: above the mean there it is a ridge, below it a valley. */
const ROUND = 180;

/** What drawing and flying over one mountain need. */
export type MassifMaps = {
	/**
	 * The picture and its smaller levels, four half floats a cell: the height, its slope along the
	 * square's two sides, and how far it stands above the land round it (metres).
	 */
	levels: Uint16Array[];
	/** The height alone, as many cells a side as the picture, HEIGHTS at most. */
	height: Float32Array;
};

const asFloat = new Float32Array(1);
const asBits = new Uint32Array(asFloat.buffer);
/** A half float's bits: heights and slopes stay well within its range. */
export function half(value: number) {
	asFloat[0] = value;
	const bits = asBits[0]!;
	const sign = (bits >>> 16) & 0x8000;
	const power = ((bits >>> 23) & 0xff) - 112;
	if (power <= 0) return sign;
	if (power >= 31) return sign | 0x7bff;
	// Rounded to nearest; a carry runs on into the power, as it should.
	return (
		sign | (((power << 10) | ((bits >>> 13) & 0x3ff)) + ((bits >>> 12) & 1))
	);
}

/**
 * All of them as half floats. (Not by `Uint16Array.from`, which lists every number before it
 * turns the first: a second for a picture of four million.)
 */
export function halves(values: Float32Array) {
	const out = new Uint16Array(values.length);
	for (let i = 0; i < values.length; i++) out[i] = half(values[i]!);
	return out;
}

/** Each four cells' mean, `parts` numbers a cell: the next smaller level. */
export function halved(from: Float32Array, n: number, parts: number) {
	const m = n / 2;
	const out = new Float32Array(m * m * parts);
	for (let y = 0; y < m; y++)
		for (let x = 0; x < m; x++)
			for (let p = 0; p < parts; p++) {
				const a = (2 * y * n + 2 * x) * parts + p;
				out[(y * m + x) * parts + p] =
					(from[a]! +
						from[a + parts]! +
						from[a + n * parts]! +
						from[a + (n + 1) * parts]!) /
					4;
			}
	return out;
}

export function mapsOf({ size: n, height: h }: Massif): MassifMaps {
	const cell = MASSIF / n;
	const reach = Math.round(ROUND / cell);
	const round = blurred(blurred(h, n, reach), n, reach);
	let level = new Float32Array(n * n * 4);
	for (let y = 0; y < n; y++)
		for (let x = 0; x < n; x++) {
			const i = y * n + x;
			const inside = x > 0 && y > 0 && x < n - 1 && y < n - 1;
			level[i * 4] = h[i]!;
			level[i * 4 + 1] = inside ? (h[i + 1]! - h[i - 1]!) / (2 * cell) : 0;
			level[i * 4 + 2] = inside ? (h[i + n]! - h[i - n]!) / (2 * cell) : 0;
			level[i * 4 + 3] = inside ? h[i]! - round[i]! : 0;
		}
	const levels: Uint16Array[] = [];
	for (let m = n; ; m /= 2) {
		levels.push(halves(level));
		if (m === 1) break;
		level = halved(level, m, 4);
	}
	return { levels, height: n > HEIGHTS ? halved(h, n, 1) : h };
}
