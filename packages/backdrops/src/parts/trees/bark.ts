import {
	DataArrayTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	NoColorSpace,
	RepeatWrapping,
	RGBAFormat,
	UnsignedByteType,
} from "three";

/** Procedural bark texture kinds baked once into a tileable DataArrayTexture. */
export const barkKinds = [
	"furrowed",
	"keyaki",
	"cherry",
	"birch",
	"pine",
	"cedar",
	"beech",
] as const;
export type BarkKind = (typeof barkKinds)[number];

export function barkLayerOf(kind: BarkKind): number {
	return barkKinds.indexOf(kind);
}

const SIZE = 256;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number) => {
	const t = clamp01((x - a) / (b - a));
	return t * t * (3 - 2 * t);
};

/** Tileable 2D hash returning 0..1 on integer period (px, py). */
function pHash(ix: number, iy: number, px: number, py: number, seed: number) {
	const x = ((ix % px) + px) % px;
	const y = ((iy % py) + py) % py;
	let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
	h = ((h ^ (h >> 13)) * 1274126177) | 0;
	return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

/** Tileable smooth value noise on [0, 1)^2 with integer cell frequencies (px, py). */
function pNoise(u: number, v: number, px: number, py: number, seed: number) {
	const fx = u * px;
	const fy = v * py;
	const ix = Math.floor(fx);
	const iy = Math.floor(fy);
	const tx = fx - ix;
	const ty = fy - iy;
	const sx = tx * tx * (3 - 2 * tx);
	const sy = ty * ty * (3 - 2 * ty);
	const a = pHash(ix, iy, px, py, seed);
	const b = pHash(ix + 1, iy, px, py, seed);
	const c = pHash(ix, iy + 1, px, py, seed);
	const d = pHash(ix + 1, iy + 1, px, py, seed);
	return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function pFbm(
	u: number,
	v: number,
	px: number,
	py: number,
	seed: number,
	octaves = 3,
) {
	let sum = 0;
	let amp = 0.5;
	let norm = 0;
	for (let i = 0; i < octaves; i++) {
		sum += amp * pNoise(u, v, px << i, py << i, seed + i * 31);
		norm += amp;
		amp *= 0.5;
	}
	return sum / norm;
}

/**
 * Periodic Worley-like plate distance (0 on plate cracks, 1 inside plate) for pine bark. `shift`: how much of a plate
 * every other row is set off by; `py` is even then.
 */
function pPlates(
	u: number,
	v: number,
	px: number,
	py: number,
	seed: number,
	shift = 0,
) {
	const fx = u * px;
	const fy = v * py;
	const ix = Math.floor(fx);
	const iy = Math.floor(fy);
	let d1 = 9;
	let d2 = 9;
	for (let dy = -1; dy <= 1; dy++)
		for (let dx = -1; dx <= 1; dx++) {
			const cx = ix + dx;
			const cy = iy + dy;
			const ox =
				cx + 0.18 + 0.64 * pHash(cx, cy, px, py, seed) - (cy & 1) * shift;
			const oy = cy + 0.18 + 0.64 * pHash(cx, cy, px, py, seed + 17);
			const d = Math.hypot((ox - fx) * 1.15, oy - fy);
			if (d < d1) {
				d2 = d1;
				d1 = d;
			} else if (d < d2) {
				d2 = d;
			}
		}
	return clamp01((d2 - d1) * 2.2);
}

type Sample = { shade: number; height: number; mask: number };

function sampleBark(kind: BarkKind, u: number, v: number): Sample {
	switch (kind) {
		case "furrowed": {
			const warp = (pNoise(u, v, 8, 2, 11) - 0.5) * 0.06;
			const ridge = pFbm(u + warp, v, 14, 3, 19, 3);
			const fine = pNoise(u, v, 40, 12, 43);
			const furrow = smooth(0.24, 0.72, ridge * 0.8 + fine * 0.2);
			return { shade: furrow, height: furrow * 0.85 + fine * 0.15, mask: 0 };
		}
		case "keyaki": {
			const warp = (pNoise(u, v, 4, 2, 23) - 0.5) * 0.06;
			const plate = pPlates(u + warp, v, 7, 3, 29);
			const grain = pFbm(u, v, 18, 6, 37, 3);
			const flake = smooth(0.14, 0.62, plate) * (0.62 + 0.38 * grain);
			const lenticel =
				smooth(0.74, 0.86, pNoise(u, v, 4, 18, 71)) *
				smooth(0.3, 0.7, pNoise(u, v, 10, 10, 73));
			return {
				shade: clamp01(flake * 0.88 + 0.12 - lenticel * 0.24),
				height: flake * 0.75 + grain * 0.25,
				mask: lenticel * 0.35,
			};
		}
		case "cherry": {
			const grain = pFbm(u, v, 10, 4, 53, 3);
			const fine = pNoise(u, v, 24, 10, 59);
			const lenticel =
				smooth(0.76, 0.88, pNoise(u, v, 6, 36, 61)) *
				smooth(0.45, 0.78, pNoise(u, v, 18, 12, 67));
			const ridge = smooth(0.24, 0.76, grain * 0.75 + fine * 0.25);
			return {
				shade: clamp01(0.32 + ridge * 0.46 - lenticel * 0.28),
				height: 0.45 + ridge * 0.32 + lenticel * 0.14,
				mask: lenticel * 0.75,
			};
		}
		case "birch": {
			const paper = pFbm(u, v, 8, 12, 73, 3);
			const lenticel =
				smooth(0.68, 0.8, pNoise(u, v, 4, 34, 79)) *
				smooth(0.3, 0.6, pNoise(u, v, 12, 34, 83));
			const knot = smooth(0.78, 0.92, pNoise(u, v, 6, 6, 97));
			const mark = clamp01(lenticel * 0.85 + knot * 0.75);
			return {
				shade: clamp01(0.78 + paper * 0.2 - mark * 0.72),
				height: 0.65 + paper * 0.18 - mark * 0.32,
				mask: mark,
			};
		}
		case "pine": {
			// Long plates, no two alike and none in a row with the next, split by finer cracks: even ones would look like
			// bricks.
			const x = u + (pFbm(u, v, 4, 3, 101, 3) - 0.5) * 0.3;
			const y = v + (pFbm(u, v, 6, 2, 103, 3) - 0.5) * 0.6;
			const plate = pPlates(x, y, 5, 4, 107, 0.5);
			const split = pPlates(x + 0.31, y + 0.17, 11, 6, 109, 0.5);
			const rough = pFbm(u, v, 24, 9, 113, 3);
			const deep = 0.35 + 0.65 * pNoise(u, v, 5, 3, 119);
			const crack = (1 - smooth(0.0, 0.26, plate + 0.2 * (rough - 0.5))) * deep;
			const fine = (1 - smooth(0.0, 0.3, split + 0.3 * (rough - 0.5))) * 0.4;
			const top = 1 - Math.max(crack, fine);
			return {
				shade: clamp01(top * (0.5 + 0.5 * rough) - crack * 0.12),
				height: top * 0.75 + rough * 0.25,
				mask: crack * 0.8,
			};
		}
		case "cedar": {
			const warp = (pNoise(u, v, 6, 2, 127) - 0.5) * 0.03;
			const strip = pFbm(u + warp, v, 28, 2, 131, 3);
			const fine = pNoise(u, v, 60, 4, 139);
			const crack = 1 - smooth(0.08, 0.34, strip);
			const fiber = smooth(0.16, 0.84, strip * 0.76 + fine * 0.24);
			return {
				shade: clamp01(fiber * 0.86 + 0.08 - crack * 0.22),
				height: fiber * 0.92 + fine * 0.08,
				mask: crack * 0.45,
			};
		}
		case "beech": {
			// Smooth pale-grey beech bark with soft mottled lichen patches.
			const smoothBase = pFbm(u, v, 6, 6, 163, 3);
			const mottle = pFbm(u, v, 10, 14, 173, 3);
			const patch = smooth(0.46, 0.74, mottle);
			const lenticel =
				smooth(0.76, 0.88, pNoise(u, v, 4, 24, 181)) *
				smooth(0.3, 0.65, pNoise(u, v, 10, 10, 191));
			return {
				shade: clamp01(
					0.56 + smoothBase * 0.28 + patch * 0.16 - lenticel * 0.35,
				),
				height: 0.5 + smoothBase * 0.14 + patch * 0.08 - lenticel * 0.16,
				mask: lenticel * 0.4,
			};
		}
	}
}

/** Paints all 7 tileable bark textures (256x256x7 RGBA8) once at startup. */
export function buildBarkData(): Uint8Array<ArrayBuffer> {
	const layerSize = SIZE * SIZE * 4;
	const data = new Uint8Array(layerSize * barkKinds.length);
	const height = new Float32Array(SIZE * SIZE);
	const shade = new Float32Array(SIZE * SIZE);
	const mask = new Float32Array(SIZE * SIZE);
	const strength = 3.2;

	barkKinds.forEach((kind, layer) => {
		for (let y = 0; y < SIZE; y++) {
			const v = y / SIZE;
			for (let x = 0; x < SIZE; x++) {
				const s = sampleBark(kind, x / SIZE, v);
				const idx = y * SIZE + x;
				height[idx] = s.height;
				shade[idx] = s.shade;
				mask[idx] = s.mask;
			}
		}
		const base = layer * layerSize;
		for (let y = 0; y < SIZE; y++) {
			const ym = (y - 1 + SIZE) % SIZE;
			const yp = (y + 1) % SIZE;
			for (let x = 0; x < SIZE; x++) {
				const xm = (x - 1 + SIZE) % SIZE;
				const xp = (x + 1) % SIZE;
				const idx = y * SIZE + x;
				const dx = (height[y * SIZE + xp]! - height[y * SIZE + xm]!) * strength;
				const dy = (height[yp * SIZE + x]! - height[ym * SIZE + x]!) * strength;
				const inv = 1 / Math.hypot(dx, dy, 1);
				const nx = -dx * inv;
				const ny = -dy * inv;
				const out = base + idx * 4;
				data[out] = Math.round(clamp01(shade[idx]!) * 255);
				data[out + 1] = Math.round(clamp01(nx * 0.5 + 0.5) * 255);
				data[out + 2] = Math.round(clamp01(ny * 0.5 + 0.5) * 255);
				data[out + 3] = Math.round(clamp01(mask[idx]!) * 255);
			}
		}
	});
	return data;
}

/** Uploads the pre-baked bark array texture to WebGL. */
export function barkTexture(data: Uint8Array<ArrayBuffer>): DataArrayTexture {
	const texture = new DataArrayTexture(data, SIZE, SIZE, barkKinds.length);
	texture.format = RGBAFormat;
	texture.type = UnsignedByteType;
	texture.colorSpace = NoColorSpace;
	texture.wrapS = texture.wrapT = RepeatWrapping;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.magFilter = LinearFilter;
	texture.generateMipmaps = true;
	texture.anisotropy = 4;
	texture.needsUpdate = true;
	return texture;
}
