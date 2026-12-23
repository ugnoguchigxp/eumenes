/** What the shops' pictures are painted with: in metres, up being up (./rooms.ts). */
import { drawIdeograph } from "../marks";

export type C = CanvasRenderingContext2D;
export type Roll = () => number;
/** One back wall's picture. */
export type Wall = (g: C, r: Roll) => void;

export function rect(
	g: C,
	x: number,
	y: number,
	w: number,
	h: number,
	fill: string | CanvasGradient,
	radius = 0,
) {
	g.fillStyle = fill;
	g.beginPath();
	if (radius > 0) g.roundRect(x, y, w, h, radius);
	else g.rect(x, y, w, h);
	g.fill();
}
export function oval(
	g: C,
	x: number,
	y: number,
	rx: number,
	ry: number,
	fill: string | CanvasGradient,
) {
	g.fillStyle = fill;
	g.beginPath();
	g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
	g.fill();
}
export function path(
	g: C,
	stroke: string,
	width: number,
	points: readonly (readonly [number, number])[],
) {
	g.strokeStyle = stroke;
	g.lineWidth = width;
	g.lineCap = g.lineJoin = "round";
	g.beginPath();
	for (const [x, y] of points) g.lineTo(x, y);
	g.stroke();
}
/** A light's soft spread, over what is there only: a cut-out stays cut out. */
export function halo(
	g: C,
	x: number,
	y: number,
	r: number,
	colour: string,
	strength: number,
) {
	const fade = g.createRadialGradient(x, y, 0, x, y, r);
	fade.addColorStop(0, colour);
	fade.addColorStop(1, "rgba(0,0,0,0)");
	g.save();
	g.globalAlpha = strength;
	g.globalCompositeOperation = "source-atop";
	oval(g, x, y, r, r, fade);
	g.restore();
}
/** Marks what is there within as shining by itself: alpha three quarters. */
export function shines(g: C, x: number, y: number, w: number, h: number) {
	g.save();
	g.globalCompositeOperation = "destination-out";
	rect(g, x, y, w, h, "rgba(0,0,0,0.25)");
	g.restore();
}
/** n marks that cannot be read, 'size' metres each, from x with their feet at y. */
export function writing(
	g: C,
	x: number,
	y: number,
	size: number,
	n: number,
	colour: string,
	r: Roll,
) {
	// Drawn a hundred units high and scaled down: the marks' own least stroke is 1.6 units.
	for (let i = 0; i < n; i++) {
		g.save();
		g.translate(x + (i + 0.5) * size * 1.12, y + size / 2);
		// (The tile's metres run upwards, the marks downwards.)
		g.scale(size / 100, -size / 100);
		// Two parts side by side, so that no mark is a real character.
		const first = Math.floor(r() * 10);
		for (const [k, part] of [first, (first + 3) % 10].entries()) {
			g.save();
			g.translate(k === 0 ? -27 : 23, 0);
			g.scale(0.42 + k * 0.14, 1);
			drawIdeograph(g, 0, 0, 100, part, colour, 0.15);
			g.restore();
		}
		g.restore();
	}
}
/** Stains and grain over a tile, so no wall is one flat colour. */
export function weather(g: C, r: Roll, strength = 1) {
	g.save();
	g.globalCompositeOperation = "source-atop";
	for (let i = 0; i < 24; i++) {
		const x = r() * 3;
		const y = r() * 3.2;
		const size = 0.15 + r() * 0.55;
		const fade = g.createRadialGradient(x, y, 0, x, y, size);
		const tone = r() < 0.6 ? "20,14,16" : "255,240,220";
		fade.addColorStop(0, `rgba(${tone},${0.13 * strength})`);
		fade.addColorStop(1, `rgba(${tone},0)`);
		oval(g, x, y, size, size, fade);
	}
	for (let i = 0; i < 900; i++)
		rect(
			g,
			r() * 3,
			r() * 3.2,
			0.008 + r() * 0.012,
			0.008 + r() * 0.02,
			r() < 0.5 ? "rgba(0,0,0,0.16)" : "rgba(255,255,255,0.1)",
		);
	g.restore();
}
/** Dark under things and in the corners of the floor. */
export function shade(g: C) {
	const low = g.createLinearGradient(0, 0, 0, 1.2);
	low.addColorStop(0, "rgba(12,8,12,0.5)");
	low.addColorStop(1, "rgba(12,8,12,0)");
	g.save();
	g.globalCompositeOperation = "source-atop";
	rect(g, 0, 0, 3, 1.2, low);
	g.restore();
}

export const pick = <T>(r: Roll, of: readonly T[]) =>
	of[Math.floor(r() * of.length)]!;
/** A shelf with the shadow under it. */
export function board(g: C, x: number, y: number, w: number) {
	rect(g, x, y - 0.11, w, 0.11, "rgba(10,6,8,0.32)");
	rect(g, x, y, w, 0.045, "#6d4a30");
	rect(g, x, y + 0.035, w, 0.012, "#c2976a");
}
export function jar(g: C, x: number, y: number, r: Roll) {
	const w = 0.09 + r() * 0.08;
	const h = 0.14 + r() * 0.16;
	rect(
		g,
		x - w / 2,
		y,
		w,
		h,
		pick(r, ["#8a5a2e", "#a33b30", "#56704a", "#c8973c", "#6e6a72"]),
		0.03,
	);
	rect(g, x - w / 2 + 0.01, y + h, w - 0.02, 0.035, "#33282a");
	rect(g, x - w * 0.32, y + 0.03, w * 0.16, h * 0.7, "rgba(255,245,220,0.45)");
	rect(g, x - w / 2, y + h * 0.32, w, h * 0.28, "rgba(240,230,205,0.8)");
}

/** A screen of dark glass with a bright drawing on it. */
export function screen(
	g: C,
	x: number,
	y: number,
	w: number,
	h: number,
	draw: () => void,
) {
	rect(g, x - 0.04, y - 0.04, w + 0.08, h + 0.08, "#1a161c", 0.02);
	rect(g, x, y, w, h, "#173c48");
	halo(g, x + w / 2, y + h / 2, w * 0.7, "#2c7a86", 0.55);
	draw();
	shines(g, x, y, w, h);
}
