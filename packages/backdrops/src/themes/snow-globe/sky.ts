import {
	surface,
	bound,
	hash,
	noise,
	ice,
	gold,
	white,
	R,
	rgba,
} from "./paint";
const { cos, sin, floor, PI } = Math;
import type { Painter } from "./paint";
const skies = [
	["#0c1b36", "#22395a", "#58658b", "#c28791", "#ffbf9d", "#f9ced0"],
	["#030c20", "#051732", "#103562", "#365883", "#987889", "#ffc485"],
	["#12233f", "#253e60", "#525e7a", "#b97768", "#f9a463", "#ffc08a"],
	["#040f25", "#122949", "#284971", "#597396", "#9da8c1", "#ffddbf"],
];

export function atmosphere() {
	const w = 1176,
		h = 448,
		im = surface(w, h),
		cx = im.getContext("2d")!,
		p = cx.createImageData(w, h);
	const lut = new Float32Array(65536);
	for (let i = 0; i < lut.length; i++) lut[i] = hash(17 + i);
	function n(x: number, y: number) {
		const i = floor(x),
			j = floor(y),
			key = (j * 257 + i) & 65535;
		let a = x - i,
			b = y - j;
		a *= a * (3 - 2 * a);
		b *= b * (3 - 2 * b);
		return (
			(lut[key]! * (1 - a) + lut[(key + 1) & 65535]! * a) * (1 - b) +
			(lut[(key + 257) & 65535]! * (1 - a) + lut[(key + 258) & 65535]! * a) * b
		);
	}
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			const a = x / 206,
				b = y / 44 + n(x / 194, y / 260) * 0.8;
			let f = 0;
			for (let i = 1; i <= 64; i *= 2) f += n(a * i, b * i) / i ** 0.78;
			const j = (y * w + x) * 4;
			const q = bound(1.9 * (f - 1.03), 0, 1) * sin((PI * y) / h);
			p.data[j] = 236;
			p.data[j + 1] = 206;
			p.data[j + 2] = 189;
			p.data[j + 3] = q * 108;
		}
	cx.putImageData(p, 0, 0);
	return im;
}
export function backdrop(brush: Painter, clouds: HTMLCanvasElement) {
	brush.seed = 446;
	brush.rect(
		-R,
		0,
		2 * R,
		720,
		brush.gradient(0, 164, 0, 382, skies[brush.season]!),
	);
	brush.aura(55, 375, 168, "255,167,97", brush.season === 1 ? 0.25 : 0.51);

	brush.c.globalAlpha = brush.season === 1 ? 0.34 : 0.57;
	brush.c.drawImage(clouds, -336, 148, 672, 258);
	brush.c.globalAlpha = 1;
	for (let i = 0; i < 395; i++) {
		const x = brush.rnd(-336, 336),
			y = brush.rnd(15, 330);
		brush.dot(
			x,
			y,
			brush.rnd(0.1, 0.55),
			rgba(white, brush.rnd(0.1, 0.74) * (brush.season % 2 ? 0.8 : 0.36)),
		);
	}
	if (brush.season !== 0) {
		const x = 57,
			y = brush.season === 2 ? 332 : 284;
		brush.aura(x, y, 71, "255,219,184", 0.19);
		brush.aura(x, y, 25, "247,228,201", 0.31);
		brush.dot(
			x,
			y,
			brush.season === 2 ? 9 : 5,
			brush.season === 2 ? "#ffedc3" : "#fff3dc",
		);
	}
	for (let k = 0; k < 4; k++) {
		const p = [-336, 516];
		for (let x = -336; x <= 336; x++) {
			const v =
				355 +
				12 * k +
				8 * sin(x * 0.029 + 4 * k) +
				12 * noise(x / 65 + 31 * k) +
				4 * noise(x / 12) +
				1.9 * noise(x * 0.5);
			p.push(x, v);
		}
		brush.path([...p, 336, 515], rgba("36,59,90", 0.15 + 0.07 * k));
	}
	for (let row = 0; row < 4; row++) {
		let x = -338;
		while (x < 337) {
			const w = brush.rnd(2.6, 9.5),
				top = brush.rnd(354, 391) + row * 8 + 10 * cos(x * 0.042 + row);
			brush.c.globalAlpha = 0.24 + 0.115 * row;
			brush.rect(x, top, w, 462 - top, "#253855");
			brush.rect(x + 1, top - 2, w * 0.59, 2, "#3f5065");
			for (let j = 0; j < 26; j++)
				brush.rect(
					x + brush.rand() * w,
					top + brush.rand() * 53,
					0.51,
					0.46,
					brush.pick([gold, ice, "#425970"]),
				);
			x += w + brush.rnd(0.15, 1.2);
		}
	}
	brush.c.globalAlpha = 1;
}
