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
 * Generates manual mipmaps preserving per-tile alpha coverage (Castaño 2010).
 * Levels 1..8 downsample strictly inside each tile so neighbors never bleed together.
 * The tiles in `far` turn into what they are to look like far off: the card thickens as it goes away.
 */
export function buildAlphaMipmaps(
	level0: Uint8Array<ArrayBuffer>,
	side: number,
	cols: number,
	rows: number,
	far?: ReadonlyMap<number, FarTile>,
	alphaRef = 128,
): MipLevel[] {
	const atlasW = side * cols;
	const atlasH = side * rows;
	const tiles = cols * rows;
	const mipmaps: MipLevel[] = [{ data: level0, width: atlasW, height: atlasH }];
	const baseCoverage = new Float32Array(tiles);
	for (let ty = 0; ty < rows; ty++) {
		for (let tx = 0; tx < cols; tx++) {
			let hit = 0;
			for (let y = 0; y < side; y++) {
				const row = (ty * side + y) * atlasW;
				for (let x = 0; x < side; x++) {
					if (level0[(row + tx * side + x) * 4 + 3]! >= alphaRef) hit++;
				}
			}
			baseCoverage[ty * cols + tx] = hit / (side * side);
		}
	}
	let prevW = atlasW;
	let prevH = atlasH;
	let prev = level0;
	for (let level = 1; prevW > 1 || prevH > 1; level++) {
		const w = Math.max(1, prevW >> 1);
		const h = Math.max(1, prevH >> 1);
		const data = new Uint8Array(w * h * 4);
		if (level <= 8) {
			const tileS = side >> level;
			const prevS = tileS << 1;
			const twigBoost = Math.min(1.35, 1 + 0.05 * level);
			const prevBoost = Math.min(1.35, 1 + 0.05 * (level - 1));
			const rawAlpha = new Float32Array(tileS * tileS);
			for (let ty = 0; ty < rows; ty++) {
				for (let tx = 0; tx < cols; tx++) {
					for (let y = 0; y < tileS; y++) {
						const py0 = ty * prevS + y * 2;
						const py1 = py0 + 1;
						for (let x = 0; x < tileS; x++) {
							const px0 = tx * prevS + x * 2;
							const px1 = px0 + 1;
							const i00 = (py0 * prevW + px0) * 4;
							const i10 = (py0 * prevW + px1) * 4;
							const i01 = (py1 * prevW + px0) * 4;
							const i11 = (py1 * prevW + px1) * 4;
							const a00 = prev[i00 + 3]!;
							const a10 = prev[i10 + 3]!;
							const a01 = prev[i01 + 3]!;
							const a11 = prev[i11 + 3]!;
							const sumA = a00 + a10 + a01 + a11;
							const out = ((ty * tileS + y) * w + (tx * tileS + x)) * 4;
							if (sumA > 0) {
								data[out] = Math.round(
									(prev[i00]! * a00 +
										prev[i10]! * a10 +
										prev[i01]! * a01 +
										prev[i11]! * a11) /
										sumA,
								);
								data[out + 1] = Math.round(
									(prev[i00 + 1]! * a00 +
										prev[i10 + 1]! * a10 +
										prev[i01 + 1]! * a01 +
										prev[i11 + 1]! * a11) /
										sumA,
								);
							} else {
								data[out] =
									(prev[i00]! + prev[i10]! + prev[i01]! + prev[i11]!) >> 2;
								data[out + 1] =
									(prev[i00 + 1]! +
										prev[i10 + 1]! +
										prev[i01 + 1]! +
										prev[i11 + 1]!) >>
									2;
							}
							const avgB =
								(prev[i00 + 2]! +
									prev[i10 + 2]! +
									prev[i01 + 2]! +
									prev[i11 + 2]!) *
								0.25;
							data[out + 2] = Math.min(
								255,
								Math.round(avgB * (twigBoost / prevBoost)),
							);
							rawAlpha[y * tileS + x] = sumA * 0.25;
						}
					}
					const tile = ty * cols + tx;
					const small = level > OWN_LEVEL ? far?.get(tile) : undefined;
					const target = small?.cover ?? baseCoverage[tile]!;
					let scale = 1;
					if (tileS >= 2 && target > 0.005) {
						let lo = 0.25;
						let hi = small ? 32 : 4;
						const count = tileS * tileS;
						for (let iter = 0; iter < (small ? 12 : 8); iter++) {
							const mid = (lo + hi) * 0.5;
							let hit = 0;
							for (let p = 0; p < count; p++) {
								if (rawAlpha[p]! * mid >= alphaRef) hit++;
							}
							if (hit / count < target) lo = mid;
							else hi = mid;
						}
						scale = (lo + hi) * 0.5;
					}
					let lighter = 1;
					if (small) {
						let sum = 0;
						let weight = 0;
						for (let p = 0; p < tileS * tileS; p++) {
							const y = Math.floor(p / tileS);
							const out = ((ty * tileS + y) * w + tx * tileS + (p % tileS)) * 4;
							sum += data[out]! * rawAlpha[p]!;
							weight += rawAlpha[p]!;
						}
						if (sum > 0) lighter = (small.light * 255 * weight) / sum;
					}
					for (let y = 0; y < tileS; y++) {
						for (let x = 0; x < tileS; x++) {
							const out = ((ty * tileS + y) * w + (tx * tileS + x)) * 4;
							data[out] = Math.min(255, Math.round(data[out]! * lighter));
							data[out + 3] = Math.min(
								255,
								Math.round(rawAlpha[y * tileS + x]! * scale),
							);
						}
					}
				}
			}
		} else {
			for (let y = 0; y < h; y++) {
				const py0 = Math.min(prevH - 1, y * 2);
				const py1 = Math.min(prevH - 1, py0 + 1);
				for (let x = 0; x < w; x++) {
					const px0 = Math.min(prevW - 1, x * 2);
					const px1 = Math.min(prevW - 1, px0 + 1);
					const out = (y * w + x) * 4;
					for (let c = 0; c < 4; c++) {
						data[out + c] =
							(prev[(py0 * prevW + px0) * 4 + c]! +
								prev[(py0 * prevW + px1) * 4 + c]! +
								prev[(py1 * prevW + px0) * 4 + c]! +
								prev[(py1 * prevW + px1) * 4 + c]!) >>
							2;
					}
				}
			}
		}
		mipmaps.push({ data, width: w, height: h });
		prev = data;
		prevW = w;
		prevH = h;
	}
	return mipmaps;
}
