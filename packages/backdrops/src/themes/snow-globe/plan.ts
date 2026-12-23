import { bound, noise, tower, TAU, rotate } from "./paint";
const { cos, sin, abs, exp, max, floor, hypot } = Math;
import type { Painter } from "./paint";
export type Block = {
	x: number;
	z: number;
	w: number;
	d: number;
	a: number;
	type: number;
	h: number;
	id: number;
	crown?: boolean;
};
type Tree = { x: number; z: number; h: number; id: number; tree: true };
type Plot = Block | Tree | typeof tower;
export function makeBlocks(brush: Painter) {
	const blocks: Block[] = [],
		trees: Tree[] = [];
	brush.seed = 1752;
	for (let j = 0; j < 11; j++) {
		const z = -240 + j * 32;
		for (let x = -259 + (j % 2) * 15; x < 275; x += 31) {
			const a = x + brush.rnd(-2, 2),
				b = z + brush.rnd(-2, 2),
				d = hypot(a, b);
			if (
				d > 262 ||
				(b > 15 && abs(a) < 154) ||
				(b > -22 && abs(a) < 91) ||
				(b > -56 && abs(a) < 53)
			)
				continue;
			const central = exp(-((a + 27) ** 2) / 5500);
			const cluster =
				0.85 * exp(-(((a + 165) / 52) ** 2 + ((b + 73) / 53) ** 2)) +
				exp(-(((a - 133) / 57) ** 2 + ((b + 79) / 67) ** 2));
			const tall = bound(
				(brush.rnd(30, 81) + cluster * 72) * (1 - central * 0.51),
				20,
				145,
			);
			const h = b > 10 ? brush.rnd(22, 68) : b > -30 ? brush.rnd(31, 80) : tall;
			const o: Block = {
				x: a,
				z: b,
				w: brush.rnd(16, 25),
				d: brush.rnd(15, 23),
				a: brush.rnd(0.05, 0.24) * (a > 0 ? -1 : 1),
				type: floor(brush.rand() * 5),
				h,
				id: blocks.length,
			};
			if (j === 5 && abs(a + 150) < 15) {
				o.h = 125;
				o.type = 3;
				o.crown = true;
			}
			if (j === 4 && abs(a - 145) < 16) {
				o.h = 147;
				o.type = 1;
				o.crown = true;
			}
			if (j === 6 && abs(a - 92) < 14) {
				o.h = 119;
				o.type = 4;
			}
			if (b < -120) o.h *= 0.78;
			if (abs(a + 34) < 61) o.h *= 0.75;
			blocks.push(o);
		}
	}
	for (let i = 0; i < 1000; i++) {
		const x = brush.rnd(-290, 290),
			z = brush.rnd(-251, 283);
		if (
			hypot(x, z) > 284 ||
			lakeDist(x, z) < 1.04 ||
			blocks.some(
				(o) => abs(x - o.x) < o.w / 2 + 1 && abs(z - o.z) < o.d / 2 + 1,
			)
		)
			continue;
		if (z > 166 && abs(x) < 199) continue;
		if (hypot(x - tower.x, z - tower.z) < 34) continue;
		let h = (0.47 + noise(x * 0.05 + z * 0.021)) * brush.rnd(12, 34);
		if (abs(x - tower.x) < 44 && z > -12) h *= 0.52;
		trees.push({ x, z, h, id: i, tree: true });
	}
	for (let i = 0; i < 105; i++) {
		const a = (TAU * i) / 105,
			x = 207 * cos(a),
			z = 169 + 132 * sin(a);
		if (z > 164) continue;
		trees.push({
			x,
			z,
			h: brush.rnd(9, 22) * (abs(x - tower.x) < 37 ? 0.53 : 1),
			id: i + 3,
			tree: true,
		});
	}
	for (let i = 0; i < 48; i++) {
		const z = brush.rnd(24, 39),
			x = tower.x + brush.rnd(-41, 40);
		const h = brush.rnd(5, 12) + (abs(x - tower.x) > 19 ? brush.rnd(2, 13) : 0);
		trees.push({ x, z, h, id: i + 16, tree: true });
	}
	for (let i = 0; i < 65; i++) {
		const a = (i * TAU) / 65;
		const x = 228 * cos(a),
			z = 164 + 158 * sin(a);
		if (hypot(x, z) < 275 && z < 160 && abs(x - tower.x) > 42)
			trees.push({ x, z, h: brush.rnd(23, 56), id: i + 9, tree: true });
	}
	const plots: Plot[] = [...blocks, tower, ...trees];
	return { blocks, plots };
}
export function lakeDist(x: number, z: number) {
	return hypot(x / 199, (z - 170) / 126);
}

export function surfaceAt(blocks: Block[], x: number, z: number) {
	let height = hypot(x - tower.x, z - tower.z) < 13 ? 101 : 0;
	for (const o of blocks) {
		const dx = x - o.x,
			dz = z - o.z;
		if (abs(dx) > 20 || abs(dz) > 20) continue;
		const [u, v] = rotate(dx, dz, -o.a);
		if (abs(u) < o.w * 0.48 && abs(v) < o.d * 0.48) height = max(height, o.h);
	}
	return height;
}
