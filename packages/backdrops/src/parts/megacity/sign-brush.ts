/** The grey brush the boards' pictures are painted with. */
export type C = CanvasRenderingContext2D;
export type Roll = () => number;
export const ART_WIDTH = 512;
export const ART_HEIGHT = 1024 / 3;
export const TAU = Math.PI * 2;

export const grey = (v: number, a = 1) => {
	const n = Math.round(Math.max(0, Math.min(1, v)) * 255);
	return `rgba(${n},${n},${n},${a})`;
};
export function disc(
	g: C,
	x: number,
	y: number,
	r: number,
	style: string | CanvasGradient,
) {
	g.fillStyle = style;
	g.beginPath();
	g.arc(x, y, r, 0, TAU);
	g.fill();
}
export function soft(
	g: C,
	x: number,
	y: number,
	r: number,
	v: number,
	a: number,
) {
	const fade = g.createRadialGradient(x, y, 0, x, y, r);
	fade.addColorStop(0, grey(v, a));
	fade.addColorStop(1, grey(v, 0));
	disc(g, x, y, r, fade);
}
export function ring(
	g: C,
	x: number,
	y: number,
	r: number,
	width: number,
	style: string | CanvasGradient,
	from = 0,
	to = TAU,
) {
	g.strokeStyle = style;
	g.lineWidth = width;
	g.beginPath();
	g.arc(x, y, r, from, to);
	g.stroke();
}
export function stroke(g: C, style: string, width: number, path: () => void) {
	g.strokeStyle = style;
	g.lineWidth = width;
	g.beginPath();
	path();
	g.stroke();
}
/** Back and top to bottom. */
export function ground(g: C, top: number, bottom: number) {
	const fade = g.createLinearGradient(0, -ART_HEIGHT / 2, 0, ART_HEIGHT / 2);
	fade.addColorStop(0, grey(top));
	fade.addColorStop(1, grey(bottom));
	g.fillStyle = fade;
	g.fillRect(-ART_WIDTH / 2, -ART_HEIGHT / 2, ART_WIDTH, ART_HEIGHT);
}

/** A small seeded sequence, so every painting of a number looks alike. */
export function rolls(seed: number) {
	let a = seed * 2654435761;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
