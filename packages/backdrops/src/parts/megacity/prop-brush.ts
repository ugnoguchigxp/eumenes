/** What the pictures on the modelled things are painted with (./prop-art.ts). Nothing written is a real character. */
import { drawIdeograph } from "../marks";
import { oval, path, rect, type C, type Roll } from "./room-brush";

/** `n` marks in a row, `size` high, from the upper left. */
export function marks(
	g: C,
	x: number,
	y: number,
	size: number,
	n: number,
	colour: string,
	r: Roll,
) {
	for (let i = 0; i < n; i++) {
		// Two parts side by side, so that no mark is a real character.
		const first = Math.floor(r() * 10);
		for (const [k, part] of [first, (first + 3) % 10].entries()) {
			g.save();
			g.translate(x + (i + 0.5) * size * 1.12, y + size / 2);
			g.scale(size / 100, size / 100);
			g.translate(k === 0 ? -27 : 23, 0);
			g.scale(0.42 + k * 0.14, 1);
			drawIdeograph(g, 0, 0, 100, part, colour, 0.15);
			g.restore();
		}
	}
}
export function fade(
	g: C,
	from: readonly [number, number],
	to: readonly [number, number],
	...colours: string[]
) {
	const run = g.createLinearGradient(...from, ...to);
	for (const [i, colour] of colours.entries())
		run.addColorStop(i / (colours.length - 1), colour);
	return run;
}
export function glow(
	g: C,
	x: number,
	y: number,
	r: number,
	colour: string,
	strength: number,
) {
	const run = g.createRadialGradient(x, y, 0, x, y, r);
	run.addColorStop(0, colour);
	run.addColorStop(1, "rgba(0,0,0,0)");
	g.save();
	g.globalAlpha = strength;
	g.globalCompositeOperation = "source-atop";
	oval(g, x, y, r, r, run);
	g.restore();
}
/** Lines too small to be writing. */
export function lines(
	g: C,
	x: number,
	y: number,
	w: number,
	n: number,
	step: number,
	colour: string,
	r: Roll,
) {
	for (let i = 0; i < n; i++)
		rect(g, x, y + i * step, w * (0.55 + 0.45 * r()), step * 0.42, colour, 0.2);
}
/** A cube in outline. */
export function cube(g: C, x: number, y: number, r: number, colour: string) {
	const at = (i: number): readonly [number, number] => [
		x + Math.cos((i * Math.PI) / 3 + 0.5236) * r,
		y + Math.sin((i * Math.PI) / 3 + 0.5236) * r,
	];
	path(g, colour, r * 0.2, [0, 1, 2, 3, 4, 5, 0].map(at));
	for (const i of [1, 3, 5]) path(g, colour, r * 0.2, [[x, y], at(i)]);
}
export function stripes(
	g: C,
	w: number,
	h: number,
	step: number,
	light: string,
	dark: string,
) {
	rect(g, 0, 0, w, h, light);
	g.fillStyle = dark;
	for (let x = -h; x < w + h; x += step * 2) {
		g.beginPath();
		g.moveTo(x, h);
		g.lineTo(x + step, h);
		g.lineTo(x + step + h, 0);
		g.lineTo(x + h, 0);
		g.fill();
	}
}
/** Paint rubbed away: holes in what is there. */
export function rubbed(g: C, w: number, h: number, n: number, r: Roll) {
	g.save();
	g.globalCompositeOperation = "destination-out";
	for (let i = 0; i < n; i++)
		oval(
			g,
			r() * w,
			r() * h,
			0.2 + r() ** 4 * 2.4,
			0.2 + r() ** 4 * 1.6,
			"#000",
		);
	g.restore();
}
