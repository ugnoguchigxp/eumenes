import { hash, tower, pitch, B } from "./paint";
const { cos, sin, sqrt, floor, PI } = Math;
import type { Painter, Point } from "./paint";
/** Project the four faces of the truss from the base to the two observation decks. */
export function landmark(brush: Painter, x: number, z: number) {
	brush.c.save();
	brush.c.translate(x, B + pitch * z);
	brush.c.scale(tower.h / 333, tower.h / 333);
	const a = brush.angle + 0.29;
	const P = (u: number, d: number, h: number): Point => [
		u * cos(a) + d * sin(a),
		0.12 * (d * cos(a) - u * sin(a)) - h,
	];
	const beam = (p: Point, q: Point, w: number, k: string) =>
		brush.line(...p, ...q, w, k);
	const fire = "255,83,10",
		amber = "255,152,39",
		hot = "#ffda83";
	const width = (h: number) =>
		h < 145
			? 12.8 + 14 * (1 - h / 145) + 19 * (1 - h / 145) ** 2
			: 12.8 - (h - 145) * 0.08;
	const levels = [
		0, 14, 28, 42, 54, 68, 82, 95, 108, 120, 131, 142, 154, 166, 178, 190, 201,
		212, 222, 231, 240, 248,
	];
	const sides = [0, 1, 2, 3].map((i) => {
		const b = a + (i * PI) / 2;
		const at = (u: number, h: number): Point => [
			u * cos(b) + width(h) * sin(b),
			0.12 * (width(h) * cos(b) - u * sin(b)) - h,
		];
		return { near: cos(b) > 0, at };
	});
	brush.aura(0, -101, 106, fire, 0.19);
	brush.aura(0, -191, 65, amber, 0.12);
	for (let h = 15; h < 297; h += 18)
		brush.aura(0, -h, h < 145 ? 38 : h < 245 ? 28 : 17, fire, 0.26);
	function truss({ at, near }: (typeof sides)[number]) {
		const shade = near ? "#8b220d" : "#6e2115",
			sun = near ? "#ffb13c" : "#da4e0d";
		for (let j = 1; j < levels.length; j++) {
			const l = levels[j - 1]!,
				h = levels[j]!,
				w = width(l),
				v = width(h);
			if (l === 142) continue;
			const heft = 1.75 - l * 0.004;
			const lit = near ? (j % 2 ? "#ff801a" : "#ffae32") : "#c13b11";
			for (const s of [-1, 1]) {
				const A = at(w * s, l),
					C = at(v * s, h);
				const i0 = l >= 68 ? 0 : (w - 6.4 - l * 0.103) * s,
					i1 = h >= 68 ? 0 : (v - 6.4 - h * 0.103) * s;
				const D = at(i0, l),
					E = at(i1, h);
				beam(A, C, heft * 2, shade);
				beam(A, C, heft * 1.45, sun);
				beam(A, C, heft * 0.55, near ? "#ffe4a1" : "#ff8019");
				beam(A, D, heft * 0.75, shade);
				beam(A, D, heft * 0.43, lit);
				if (l < 68) {
					beam(D, E, 1.5, shade);
					beam(D, E, 0.94, lit);
				}
				if (h < 143) {
					beam(A, E, 1.1, shade);
					beam(D, C, 1.1, shade);
					beam(A, E, 0.68, lit);
					beam(D, C, 0.69, sun);
					const y = (h + l) / 2;
					beam(at(width(y) * s, y), at((i0 + i1) * 0.5, y), 0.39, sun);
				} else {
					beam(A, at(-v * s, h), 1.3, shade);
					beam(A, at(-v * s, h), 0.78, lit);
				}
				if (near) {
					brush.aura(A[0], A[1], l < 154 ? 10 : 6, fire, 0.43);
					brush.dot(A[0], A[1], 0.8, hot);
				}
			}
			if (h === 68 || h === 108 || h === 178 || h === 212 || h === 240) {
				beam(at(-v, h), at(v, h), 2.45, shade);
				beam(at(-v, h), at(v, h), 1.3, sun);
			}
		}
		for (const s of [-1, 1]) {
			let A = at(s * 29, 28);
			for (let j = 1; j <= 19; j++) {
				const t = j / 19,
					u = 29 * (1 - t),
					h = 28 + 31 * sqrt(1 - (1 - t) ** 2),
					C = at(s * u, h);
				beam(A, C, 1.85, shade);
				beam(A, C, 0.93, sun);
				A = C;
				if (j % 2 === 0 && h > 47)
					beam(C, at(u * s * 0.88, 68), 0.64, near ? "#ff9038" : "#9d3212");
			}
		}
	}
	for (const side of sides) if (!side.near) truss(side);
	brush.rect(
		-4,
		-242,
		8,
		241,
		brush.gradient(-4, 0, 4, 0, ["#89280c", "#bc4516", "#f76d14", "#652118"]),
	);
	for (let h = 8; h < 241; h += 4) brush.rect(-4, -h, 8, 0.61, "#65251a");
	for (const u of [-3.8, -0.3, 3.1]) brush.rect(u, -242, 0.7, 242, "#ffb437");
	for (const side of sides) if (side.near) truss(side);
	function deck(h: number, r: number, ht: number) {
		const y = -h;
		brush.aura(0, y, r * 2.3, amber, 0.42);
		brush.path(
			[
				-r,
				y - ht * 0.45,
				-r * 0.78,
				y - ht * 0.74,
				r * 0.77,
				y - ht * 0.74,
				r,
				y - ht * 0.45,
				r * 0.88,
				y + ht * 0.47,
				r * 0.54,
				y + ht * 0.71,
				-r * 0.54,
				y + ht * 0.71,
				-r * 0.9,
				y + ht * 0.47,
			],
			brush.gradient(-r, 0, r, 0, [
				"#bf4814",
				"#f48925",
				"#ffcf6b",
				"#a8360d",
				"#812516",
			]),
		);
		brush.rect(-r, y - ht * 0.37, r * 2, ht * 0.69, "#362126");
		for (let i = -r + 0.38; i < r - 1; i += 1.79) {
			const tint = hash(floor(i * 338)) > 0.18 ? "#fff8d7" : "#d9a46c";
			brush.rect(i, y - ht * 0.32, 1.37, ht * 0.22, tint);
			brush.rect(
				i,
				y + ht * 0.014,
				1.13,
				ht * 0.21,
				hash(floor(i * 137)) > 0.29 ? "#ffca72" : "#a65832",
			);
		}
		for (const d of [-0.52, -0.066, 0.38])
			brush.rect(-r, y + ht * d, r * 2, 0.61, "#ffcf6d");
		for (const s of [-1, 1]) {
			brush.line(
				r * s,
				y - ht * 0.49,
				r * 0.89 * s,
				y + ht * 0.43,
				1.32,
				"#ff751f",
			);
			brush.line(
				r * 0.62 * s,
				y - ht * 0.62,
				r * 0.58 * s,
				y + ht * 0.51,
				0.77,
				hot,
			);
			brush.aura(s * r, y - ht * 0.44, 4, fire, 0.97);
			brush.dot(s * r, y - ht * 0.44, 1, "#ff3821");
		}
	}
	deck(148, 23, 15.5);
	deck(248, 10.2, 8.1);
	for (let i = 0; i < 10; i++) {
		const lo = 253 + i * 8,
			hi = lo + 8,
			r = i < 3 ? 3.04 : i < 6 ? 2.24 : i < 8 ? 1.33 : 0.66;
		const col = i % 2 ? "#ff561b" : "#ffefd5";
		brush.rect(-r, -hi, 2 * r, 8, i % 2 ? "#b82a10" : "#dba886");
		brush.rect(-r, -hi, r * 1.5, 8, col);
		if (i < 6) {
			brush.line(-r, -hi, r, -lo, 0.54, "#974a35");
			brush.line(r, -hi, -r, -lo, 0.62, "#ffaa54");
			brush.rect(-r * 1.17, -hi, 2.34 * r, 0.76, col);
		}
	}
	for (const h of [263, 278, 295, 331]) {
		brush.aura(0, -h, 6, "255,48,12", 0.78);
		brush.dot(0, -h, 0.97, "#ff4822");
	}
	for (const s of [-1, 1])
		for (const d of [-1, 1]) {
			const [u, y] = P(43 * s, d * 43, 0);
			brush.rect(u - 5, y - 4, 10, 4, "#48434a");
			brush.aura(u, y - 6, 14, amber, 0.64);
		}
	for (let i = 0; i < 4; i++) {
		const w = 68 - 1.5 * i,
			y = -4.6 * i;
		brush.rect(-w / 2, y - 4.6, w, 4.6, "#583930");
		for (let u = -w / 2; u < w / 2 - 1; u += 2.5)
			brush.rect(
				u,
				y - 3.9,
				1.73,
				2.1,
				hash(floor(u * 151 + i)) > 0.22 ? "#ffd388" : "#624945",
			);
		brush.rect(-w / 2, y - 4.6, w, 0.59, "#ff9b43");
	}
	brush.aura(0, -17, 59, amber, 0.2);
	brush.c.restore();
}
