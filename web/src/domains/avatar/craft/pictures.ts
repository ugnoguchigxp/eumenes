import {
	DataTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	RepeatWrapping,
	SRGBColorSpace,
} from "three";
import { dice, type Dice } from "./dice";

/** A small picture made from numbers, so that no image file is needed and tests run without a page. */
function picture(
	size: number,
	paint: (x: number, y: number) => readonly [number, number, number],
	colour: boolean,
) {
	const data = new Uint8Array(size * size * 4);
	for (let y = 0; y < size; y++)
		for (let x = 0; x < size; x++) {
			const [r, g, b] = paint(x, y);
			const at = (y * size + x) * 4;
			data[at] = Math.round(Math.min(1, Math.max(0, r)) * 255);
			data[at + 1] = Math.round(Math.min(1, Math.max(0, g)) * 255);
			data[at + 2] = Math.round(Math.min(1, Math.max(0, b)) * 255);
			data[at + 3] = 255;
		}
	const texture = new DataTexture(data, size, size);
	texture.wrapS = texture.wrapT = RepeatWrapping;
	texture.generateMipmaps = true;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.magFilter = LinearFilter;
	if (colour) texture.colorSpace = SRGBColorSpace;
	texture.needsUpdate = true;
	return texture;
}

/**
 * Hull plating: panels of uneven size, each a little lighter or darker, with dark seams and vents.
 * Three pictures of the same panels: their colour, how they catch the light at their edges, and
 * how dull each is.
 */
export function plates(roll: Dice) {
	const size = 128;
	const shade = new Float32Array(size * size).fill(1);
	const lift = new Float32Array(size * size);
	const dull = new Float32Array(size * size).fill(0.5);
	function split(x: number, y: number, w: number, h: number, depth: number) {
		if (depth > 0 && (w > 10 || h > 10) && (depth > 2 || roll.chance(0.85))) {
			const across = w > h ? true : h > w ? false : roll.chance(0.5);
			const cut = Math.round((across ? w : h) * roll.between(0.3, 0.7));
			if (across) {
				split(x, y, cut, h, depth - 1);
				split(x + cut, y, w - cut, h, depth - 1);
			} else {
				split(x, y, w, cut, depth - 1);
				split(x, y + cut, w, h - cut, depth - 1);
			}
			return;
		}
		const tint = roll.between(0.8, 1);
		const raised = roll.between(0.4, 1);
		const matt = roll.between(0.15, 0.85);
		const vent = w > 6 && h > 6 && roll.chance(0.12);
		for (let j = 0; j < h; j++)
			for (let i = 0; i < w; i++) {
				const seam = i === 0 || j === 0;
				const grille =
					vent &&
					i > 1 &&
					j > 1 &&
					i < w - 2 &&
					j < h - 2 &&
					(j & 1) === 0 &&
					j < Math.min(h - 2, 8);
				const at = (y + j) * size + x + i;
				shade[at] = seam ? 0.55 : grille ? 0.5 : tint;
				lift[at] = seam ? 0 : grille ? raised - 0.35 : raised;
				dull[at] = seam || grille ? 1 : matt;
			}
	}
	split(0, 0, size, size, 7);
	const height = (x: number, y: number) =>
		lift[((y + size) % size) * size + ((x + size) % size)]!;
	return {
		colour: picture(
			size,
			(x, y) => {
				const v = shade[y * size + x]!;
				return [v, v, v];
			},
			true,
		),
		normal: picture(
			size,
			(x, y) => {
				const across = (height(x - 1, y) - height(x + 1, y)) * 0.7;
				const up = (height(x, y - 1) - height(x, y + 1)) * 0.7;
				const length = Math.hypot(across, up, 1);
				return [
					0.5 + (0.5 * across) / length,
					0.5 + (0.5 * up) / length,
					0.5 + 0.5 / length,
				];
			},
			false,
		),
		// How rough: the second channel, as the material reads it.
		rough: picture(
			size,
			(x, y) => [1, 0.7 + 0.3 * dull[y * size + x]!, 1],
			false,
		),
	};
}

/** Rows of windows, most of them lit, some dark, a few in a warmer or paler light. */
export function windows(roll: Dice) {
	const size = 64;
	const cell = 8;
	const lit = new Float32Array((size / cell) ** 2);
	const share = roll.between(0.45, 0.8);
	for (let i = 0; i < lit.length; i++)
		lit[i] = roll.chance(share) ? roll.between(0.6, 1) : 0.04;
	return picture(
		size,
		(x, y) => {
			const inside =
				x % cell >= 1 && x % cell < 7 && y % cell >= 2 && y % cell < 6;
			const v = inside
				? lit[Math.floor(y / cell) * (size / cell) + Math.floor(x / cell)]!
				: 0;
			return [v, v, v];
		},
		false,
	);
}

/** Solar cells: a grid of dark squares with pale lines between. */
export function cells() {
	const size = 32;
	return picture(
		size,
		(x, y) => {
			const line = x % 8 === 0 || y % 8 === 0;
			const v = line ? 1.6 : 0.85 + (0.15 * ((x * 7 + y * 3) % 5)) / 4;
			return [v * 0.6, v * 0.6, v * 0.6];
		},
		true,
	);
}

/** What shows through a colony's windows: fields and woods, a river, and a few towns. */
export function land(roll: Dice) {
	const size = 128;
	const random = dice(Math.floor(roll() * 1e9));
	const grid = 9;
	const knots = Array.from({ length: grid * grid }, () => random());
	const smooth = (x: number, y: number) => {
		const gx = (x / size) * (grid - 1);
		const gy = (y / size) * (grid - 1);
		const i = Math.floor(gx);
		const j = Math.floor(gy);
		const fx = gx - i;
		const fy = gy - j;
		const at = (a: number, b: number) =>
			knots[
				(Math.min(grid - 1, b) * grid + Math.min(grid - 1, a)) % knots.length
			]!;
		const top = at(i, j) * (1 - fx) + at(i + 1, j) * fx;
		const bottom = at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx;
		return top * (1 - fy) + bottom * fy;
	};
	const river = roll.between(0.3, 0.7);
	return picture(
		size,
		(x, y) => {
			const field = smooth(x, y);
			const patch = ((x >> 3) * 31 + (y >> 2) * 17) % 7;
			const wet =
				Math.abs(x / size - river - 0.08 * Math.sin((y / size) * 12)) < 0.025;
			if (wet) return [0.45, 0.6, 0.75];
			if (field > 0.72 && patch < 2) return [0.92, 0.86, 0.72];
			const green = 0.55 + 0.45 * field;
			return patch < 3
				? [0.55 * green, 0.8 * green, 0.45 * green]
				: [0.7 * green, 0.75 * green, 0.42 * green];
		},
		true,
	);
}
