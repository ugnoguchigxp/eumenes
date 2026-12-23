export type MipLevel = {
	data: Uint8Array<ArrayBuffer>;
	width: number;
	height: number;
};

/** What a tile comes to look like where it is small: the share of it covered, and its mean light. */
export type FarTile = { cover: number; light: number };
/** The last level with a tile's own cover and light, a pixel to some 2 cm of a spray; the next has the far one's. */
export const OWN_LEVEL = 2;

/** Two-pass color bleed inside a tile so bilinear sampling never pulls dark background RGB. */
export function dilateTile(data: Uint8Array, w: number, h: number) {
	const copy = new Uint8Array(data);
	for (let pass = 0; pass < 2; pass++) {
		const src = pass === 0 ? copy : data;
		const dst = pass === 0 ? data : copy;
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const i = (y * w + x) * 4;
				if (src[i + 3]! > 8) continue;
				let rSum = 0;
				let gSum = 0;
				let count = 0;
				for (let dy = -1; dy <= 1; dy++) {
					const ny = y + dy;
					if (ny < 0 || ny >= h) continue;
					for (let dx = -1; dx <= 1; dx++) {
						const nx = x + dx;
						if (nx < 0 || nx >= w) continue;
						const j = (ny * w + nx) * 4;
						if (src[j + 3]! > 16) {
							rSum += src[j]!;
							gSum += src[j + 1]!;
							count++;
						}
					}
				}
				if (count > 0) {
					dst[i] = Math.round(rSum / count);
					dst[i + 1] = Math.round(gSum / count);
				}
			}
		}
	}
	for (let i = 0; i < data.length; i += 4) {
		if (data[i + 3]! <= 8) {
			data[i] = copy[i]!;
			data[i + 1] = copy[i + 1]!;
		}
	}
}

/**
 * Generates manual mipmaps preserving a tile's alpha coverage (Castaño 2010), down to a single pixel.
 * With `far` it turns into what it is to look like far off: the card thickens as it goes away.
 */
export function buildAlphaMipmaps(
	level0: Uint8Array<ArrayBuffer>,
	side: number,
	far?: FarTile,
	alphaRef = 128,
): MipLevel[] {
	const mipmaps: MipLevel[] = [{ data: level0, width: side, height: side }];
	let covered = 0;
	for (let i = 3; i < level0.length; i += 4)
		if (level0[i]! >= alphaRef) covered++;
	const baseCoverage = covered / (side * side);
	let prev = level0;
	for (let level = 1; side >> level >= 1; level++) {
		const size = side >> level;
		const prevSize = size << 1;
		const data = new Uint8Array(size * size * 4);
		const twigBoost = Math.min(1.35, 1 + 0.05 * level);
		const prevBoost = Math.min(1.35, 1 + 0.05 * (level - 1));
		const rawAlpha = new Float32Array(size * size);
		for (let y = 0; y < size; y++)
			for (let x = 0; x < size; x++) {
				const i00 = (y * 2 * prevSize + x * 2) * 4;
				const i10 = i00 + 4;
				const i01 = i00 + prevSize * 4;
				const i11 = i01 + 4;
				const a00 = prev[i00 + 3]!;
				const a10 = prev[i10 + 3]!;
				const a01 = prev[i01 + 3]!;
				const a11 = prev[i11 + 3]!;
				const sumA = a00 + a10 + a01 + a11;
				const out = (y * size + x) * 4;
				for (const c of [0, 1])
					data[out + c] =
						sumA > 0
							? Math.round(
									(prev[i00 + c]! * a00 +
										prev[i10 + c]! * a10 +
										prev[i01 + c]! * a01 +
										prev[i11 + c]! * a11) /
										sumA,
								)
							: (prev[i00 + c]! +
									prev[i10 + c]! +
									prev[i01 + c]! +
									prev[i11 + c]!) >>
								2;
				const avgB =
					(prev[i00 + 2]! + prev[i10 + 2]! + prev[i01 + 2]! + prev[i11 + 2]!) *
					0.25;
				data[out + 2] = Math.min(
					255,
					Math.round(avgB * (twigBoost / prevBoost)),
				);
				rawAlpha[y * size + x] = sumA * 0.25;
			}
		const small = level > OWN_LEVEL ? far : undefined;
		const target = small?.cover ?? baseCoverage;
		const count = size * size;
		let scale = 1;
		if (size >= 2 && target > 0.005) {
			let lo = 0.25;
			let hi = small ? 32 : 4;
			for (let iter = 0; iter < (small ? 12 : 8); iter++) {
				const mid = (lo + hi) * 0.5;
				let hit = 0;
				for (let p = 0; p < count; p++)
					if (rawAlpha[p]! * mid >= alphaRef) hit++;
				if (hit / count < target) lo = mid;
				else hi = mid;
			}
			scale = (lo + hi) * 0.5;
		}
		let lighter = 1;
		if (small) {
			let sum = 0;
			let weight = 0;
			for (let p = 0; p < count; p++) {
				sum += data[p * 4]! * rawAlpha[p]!;
				weight += rawAlpha[p]!;
			}
			if (sum > 0) lighter = (small.light * 255 * weight) / sum;
		}
		for (let p = 0; p < count; p++) {
			data[p * 4] = Math.min(255, Math.round(data[p * 4]! * lighter));
			data[p * 4 + 3] = Math.min(255, Math.round(rawAlpha[p]! * scale));
		}
		mipmaps.push({ data, width: size, height: size });
		prev = data;
	}
	return mipmaps;
}
