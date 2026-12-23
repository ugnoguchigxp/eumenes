/**
 * Everything the boards are painted with, baked once, white on black (only red is read): marks that
 * cannot be read, pictograms and scrawls in 128 px cells on the left, six large pictures on the right.
 * How they are laid out on a board is chosen by the shader (./sign-glsl.ts).
 */
import { drawIdeograph } from "../marks";
import { drawArts } from "./sign-arts";
import { rolls } from "./sign-brush";

type C = CanvasRenderingContext2D;
const CELL = 128;
const WHITE = "#fff";

/**
 * 0–39 marks, every one put together from two squeezed parts so that none is a real character:
 * side by side for the first twenty-four, stacked for the rest.
 */
function mark(g: C, i: number) {
	const squeezed = (
		index: number,
		x: number,
		y: number,
		w: number,
		h: number,
	) => {
		g.save();
		g.translate(x, y);
		g.scale(w, h);
		drawIdeograph(g, 0, 0, 104, index, WHITE, 0.15);
		g.restore();
	};
	const other = i * 7 + 1 + 3 * Math.floor(i / 10);
	if (i < 24) {
		squeezed(i * 3, -28, 0, 0.42, 1);
		squeezed(other, 24, 0, 0.56, 1);
	} else {
		squeezed(i * 3, 0, -27, 1, 0.45);
		squeezed(other + 1, 0, 27, 1, 0.45);
	}
}

function line(g: C, points: readonly (readonly [number, number])[]) {
	g.beginPath();
	for (const [x, y] of points) g.lineTo(x, y);
	g.stroke();
}
function disc(g: C, x: number, y: number, r: number) {
	g.beginPath();
	g.arc(x, y, r, 0, Math.PI * 2);
	g.fill();
}

/** 40–47 pictograms: cross, bowl, tools, cog, bed, cube, chevrons, pulse. */
const icons: readonly ((g: C) => void)[] = [
	(g) => {
		g.fillRect(-15, -48, 30, 96);
		g.fillRect(-48, -15, 96, 30);
	},
	(g) => {
		g.beginPath();
		g.arc(0, 4, 44, 0, Math.PI);
		g.fill();
		g.fillRect(-24, 46, 48, 7);
		g.lineWidth = 7;
		for (const x of [-20, 0, 20]) {
			g.beginPath();
			g.moveTo(x, -8);
			g.bezierCurveTo(x + 15, -20, x - 15, -30, x, -48);
			g.stroke();
		}
	},
	(g) => {
		for (const a of [0.78, -0.78]) {
			g.save();
			g.rotate(a);
			g.fillRect(-7, -38, 14, 82);
			g.beginPath();
			g.arc(0, -38, 17, -Math.PI / 2 + 0.55, Math.PI * 1.5 - 0.55);
			g.lineWidth = 10;
			g.stroke();
			g.restore();
		}
	},
	(g) => {
		for (let i = 0; i < 8; i++) {
			g.save();
			g.rotate((i * Math.PI) / 4);
			g.fillRect(-8, -50, 16, 20);
			g.restore();
		}
		g.lineWidth = 17;
		g.beginPath();
		g.arc(0, 0, 28, 0, Math.PI * 2);
		g.stroke();
	},
	(g) => {
		g.fillRect(-48, -30, 10, 72);
		g.fillRect(-38, 6, 86, 20);
		g.fillRect(38, 26, 10, 16);
		disc(g, -22, -8, 11);
		g.beginPath();
		g.roundRect(-6, -18, 54, 20, 9);
		g.fill();
	},
	(g) => {
		g.lineWidth = 9;
		const at = (i: number) =>
			[
				Math.cos((i * Math.PI) / 3 + 0.52) * 46,
				Math.sin((i * Math.PI) / 3 + 0.52) * 46,
			] as const;
		line(g, [0, 1, 2, 3, 4, 5, 0].map(at));
		for (const i of [1, 3, 5]) line(g, [[0, 0], at(i)]);
	},
	(g) => {
		g.lineWidth = 12;
		for (const x of [-28, 2, 32])
			line(g, [
				[x - 14, -30],
				[x + 12, 0],
				[x - 14, 30],
			]);
	},
	(g) => {
		g.lineWidth = 9;
		line(g, [
			[-52, 4],
			[-28, 4],
			[-16, -30],
			[2, 36],
			[16, -14],
			[24, 4],
			[52, 4],
		]);
	},
];

/** 48–53 scrawls, of three hands: looping, spiked, or big letters over one another; with drips. */
function scrawl(g: C, i: number) {
	const r = rolls(i + 11);
	const hand = i % 3;
	g.lineWidth = hand === 2 ? 11 : 6.5;
	g.beginPath();
	let x = -48;
	g.moveTo(x, (r() - 0.5) * 30);
	while (x < 40) {
		const next = x + (hand === 2 ? 22 : 9) + r() * 14;
		if (hand === 1) {
			g.lineTo(x + 6 + r() * 10, -34 + r() * 22);
			g.lineTo(next, 8 + r() * 26);
		} else
			g.bezierCurveTo(
				x + 26 - r() * 50,
				-50 + r() * 30,
				next - 24 + r() * 48,
				14 + r() * 34,
				next,
				(r() - 0.5) * 44,
			);
		x = next;
	}
	g.stroke();
	g.lineWidth = 3.5;
	if (hand === 0)
		line(g, [
			[-50, 34 + r() * 8],
			[48, 20 + r() * 8],
		]);
	for (let d = 0; d < 4; d++) {
		const at = -40 + r() * 80;
		line(g, [
			[at, 12 + r() * 14],
			[at, 34 + r() * 24],
		]);
		disc(g, at, 36 + r() * 20, 2.5);
	}
	if (hand === 1) {
		g.beginPath();
		g.ellipse(0, -4, 54, 38, -0.25, 0.4, 5.6);
		g.stroke();
	} else
		for (let d = 0; d < 26; d++)
			disc(g, -54 + r() * 108, -48 + r() * 96, 0.8 + r() * 2.2);
}

/** 54 a road arrow that forks three ways, 55 one straight on, 56 a code of bars, 57 a ringed target, 58 a cup, 59 a basket. */
const signals: readonly ((g: C) => void)[] = [
	(g) => {
		g.fillRect(-9, -34, 18, 96);
		const head = (x: number, y: number, a: number) => {
			g.save();
			g.translate(x, y);
			g.rotate(a);
			g.beginPath();
			g.moveTo(0, -22);
			g.lineTo(16, 6);
			g.lineTo(-16, 6);
			g.fill();
			g.restore();
		};
		head(0, -40, 0);
		g.lineWidth = 13;
		g.lineCap = "butt";
		for (const e of [-1, 1]) {
			g.beginPath();
			g.moveTo(0, 36);
			g.quadraticCurveTo(e * 4, 8, e * 27, -4);
			g.stroke();
			head(e * 31, -7, e * 1.05);
		}
	},
	(g) => {
		g.fillRect(-10, -14, 20, 74);
		g.beginPath();
		g.moveTo(0, -60);
		g.lineTo(34, -8);
		g.lineTo(-34, -8);
		g.fill();
	},
	(g) => {
		const r = rolls(56);
		for (let x = -56; x < 54;) {
			const w = 2 + Math.floor(r() * 3) * 2.5;
			g.fillRect(x, -36, w, 62);
			x += w + 3 + r() * 4;
		}
		for (let x = -56; x < 50; x += 13) g.fillRect(x, 34, 4 + r() * 7, 10);
	},
	(g) => {
		g.lineWidth = 4;
		for (const [radius, from, to] of [
			[52, 0, 4.4],
			[52, 4.8, 5.9],
			[40, 1, 6.6],
			[20, 0, 6.3],
		] as const) {
			g.beginPath();
			g.arc(0, 0, radius, from, to);
			g.stroke();
		}
		for (let i = 0; i < 4; i++) {
			g.save();
			g.rotate((i * Math.PI) / 2);
			g.fillRect(-2, -62, 4, 26);
			g.restore();
		}
		disc(g, 0, 0, 8);
	},
	(g) => {
		g.beginPath();
		g.moveTo(-34, -14);
		g.lineTo(26, -14);
		g.lineTo(18, 40);
		g.lineTo(-26, 40);
		g.fill();
		g.lineWidth = 8;
		g.beginPath();
		g.arc(27, 8, 13, -1.4, 1.7);
		g.stroke();
		g.fillRect(-40, 45, 74, 7);
		g.lineWidth = 6;
		for (const x of [-18, 6]) {
			g.beginPath();
			g.moveTo(x, -22);
			g.bezierCurveTo(x + 13, -32, x - 13, -40, x, -52);
			g.stroke();
		}
	},
	(g) => {
		g.beginPath();
		g.moveTo(-46, -8);
		g.lineTo(46, -8);
		g.lineTo(34, 44);
		g.lineTo(-34, 44);
		g.fill();
		g.lineWidth = 9;
		g.beginPath();
		g.arc(0, -8, 32, Math.PI, 0);
		g.stroke();
		g.fillStyle = "#000";
		for (const x of [-20, 0, 20]) g.fillRect(x - 4, 6, 8, 26);
	},
];

/**
 * 2048×1024. Cell i (0–63) stands at column i % 8, row i >> 3 of the left half; picture k (0–5) at
 * column k % 2, row k >> 1 of the right half, each 512×341.
 */
export function drawSigns(): HTMLCanvasElement {
	const canvas = document.createElement("canvas");
	canvas.width = 2048;
	canvas.height = 1024;
	const g = canvas.getContext("2d")!;
	g.fillStyle = "#000";
	g.fillRect(0, 0, canvas.width, canvas.height);
	for (let i = 0; i < 54 + signals.length; i++) {
		g.save();
		g.translate(((i % 8) + 0.5) * CELL, ((i >> 3) + 0.5) * CELL);
		g.fillStyle = g.strokeStyle = WHITE;
		g.lineCap = g.lineJoin = "round";
		if (i < 40) mark(g, i);
		else if (i < 48) icons[i - 40]!(g);
		else if (i < 54) scrawl(g, i);
		else signals[i - 54]!(g);
		g.restore();
	}
	drawArts(g, 1024);
	return canvas;
}
