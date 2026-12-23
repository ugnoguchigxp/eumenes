/**
 * The pictures on the modelled things (./load.ts, `Stuff.picture`): menus, labels, screens, plates and
 * stickers on one sheet, drawn once. Places are counted from the upper left, 255 to a side, as
 * scripts/megacity/art.py has them. Nothing on it can be read. What is left clear shows nothing.
 */
import { cube, fade, glow, lines, marks, rubbed, stripes } from "./prop-brush";
import {
	bowl,
	campaign,
	fascia,
	label,
	labels,
	later,
	laterLabel,
	menu,
	room,
} from "./prop-pictures";
import { oval, path, rect, type C } from "./room-brush";
import { rolls } from "./sign-brush";

const SIZE = 1024;

type Cell = readonly [
	x: number,
	y: number,
	w: number,
	h: number,
	draw: (g: C, w: number, h: number) => void,
];
const cells: readonly Cell[] = [
	[0, 0, 64, 50, menu(0)],
	[64, 0, 64, 50, menu(1)],
	[128, 0, 64, 50, menu(2)],
	// A paying screen, a till, a small display.
	[
		192,
		0,
		28,
		40,
		(g, w, h) => {
			const r = rolls(71);
			rect(g, 0, 0, w, h, fade(g, [0, 0], [0, h], "#3f7484", "#234a5a"));
			cube(g, w / 2, h * 0.24, 6, "#d8f0ee");
			lines(g, 4, h * 0.48, 20, 3, 3, "#a8d8dc", r);
			rect(g, 4, h * 0.76, 20, 6, "#dba860", 1.4);
			marks(g, 7, h * 0.78, 4.4, 3, "#2a3440", r);
		},
	],
	[
		220,
		0,
		35,
		26,
		(g, w, h) => {
			const r = rolls(72);
			rect(g, 0, 0, w, h, "#24414e");
			for (let i = 0; i < 6; i++)
				rect(
					g,
					2 + (i % 3) * 7,
					2 + (i >> 1 > 1 ? 1 : i % 2) * 7.4,
					6.2,
					6.4,
					["#c98a5a", "#7a9a6a", "#6a8aa0"][i % 3]!,
					0.8,
				);
			lines(g, 24, 3, 9, 5, 3, "#9cc8cc", r);
			rect(g, 24, 19, 9, 4.6, "#d9a65c", 0.8);
			lines(g, 2, 18.6, 19, 2, 2.6, "#7fb0b8", r);
		},
	],
	[
		220,
		26,
		35,
		14,
		(g, w, h) => {
			rect(g, 0, 0, w, h, "#1f3a34");
			path(g, "#8fd0a4", 0.8, [
				[2, 8],
				[9, 8],
				[11, 3],
				[14, 12],
				[17, 6],
				[19, 8],
				[33, 8],
			]);
			for (let i = 0; i < 4; i++) rect(g, 22 + i * 3, 10, 2, 2, "#d9b06a");
		},
	],
	// The lit head of a vending machine.
	[
		0,
		50,
		128,
		22,
		(g, w, h) => {
			const r = rolls(73);
			rect(
				g,
				0,
				0,
				w,
				h,
				fade(g, [0, 0], [w, 0], "#cfe4e2", "#a9cfd6", "#93b2cc"),
			);
			g.fillStyle = "rgba(76,118,146,0.75)";
			g.beginPath();
			g.moveTo(0, h);
			g.bezierCurveTo(w * 0.2, h * 0.2, w * 0.45, h * 1.2, w, h * 0.42);
			g.lineTo(w, h);
			g.fill();
			g.fillStyle = "rgba(182,102,138,0.7)";
			g.beginPath();
			g.moveTo(0, h);
			g.bezierCurveTo(w * 0.3, h * 0.6, w * 0.55, h * 1.15, w, h * 0.74);
			g.lineTo(w, h);
			g.fill();
			oval(g, 13, 10, 7.4, 7.4, "#a65676");
			cube(g, 13, 10, 4.4, "#f4e6ea");
			marks(g, 25, 3.4, 11, 4, "#35506a", r);
			marks(g, 80, 4.4, 5, 6, "#4a6880", r);
		},
	],
	[128, 50, 90, 56, room],
	// What runs round a tube of light at a stall's corner.
	[
		218,
		40,
		37,
		46,
		(g, w, h) => {
			const r = rolls(74);
			rect(
				g,
				0,
				0,
				w,
				h,
				fade(g, [0, 0], [0, h], "#e0987a", "#b8566a", "#6c3f74"),
			);
			glow(g, w / 2, h * 0.4, 24, "#ffdcb4", 0.55);
			for (const y of [0.1, 0.5])
				marks(g, w / 2 - 9.4, h * y, 16.6, 1, "#fff2e2", r);
			rect(g, 0, h * 0.94, w, 0.8, "#fff2e2");
		},
	],
	...labels.map((_, i) => [i * 21, 72, 21, 28, label(i)] as const),
	...later.map((_, i) => [i * 21, 182, 21, 28, laterLabel(i)] as const),
	[0, 212, 64, 32, campaign],
	[0, 244, 126, 11, fascia],
	// Plates: a warning, a hazard band, a maker's plate, a round mark.
	[
		0,
		100,
		24,
		24,
		(g) => {
			g.fillStyle = "#c79a44";
			g.beginPath();
			g.moveTo(12, 1);
			g.lineTo(23.4, 22.4);
			g.lineTo(0.6, 22.4);
			g.fill();
			path(g, "#2a2428", 1.3, [
				[12, 3.4],
				[21.4, 21.2],
				[2.6, 21.2],
				[12, 3.4],
			]);
			g.fillStyle = "#2a2428";
			g.beginPath();
			for (const [x, y] of [
				[13.6, 7.4],
				[8.8, 14.6],
				[11.8, 14.6],
				[10.4, 19.4],
				[15.4, 12.6],
				[12.4, 12.6],
			] as const)
				g.lineTo(x, y);
			g.fill();
		},
	],
	[24, 100, 48, 12, (g, w, h) => stripes(g, w, h, 6, "#bd934a", "#2c282c")],
	[
		72,
		100,
		30,
		20,
		(g, w, h) => {
			const r = rolls(75);
			rect(g, 0, 0, w, h, "#a9a49c", 1);
			rect(g, 0.8, 0.8, w - 1.6, h - 1.6, "#c4bfb4", 0.6);
			marks(g, 2.4, 2.4, 4.4, 3, "#3c3a42", r);
			lines(g, 2.4, 9, 14, 4, 2.4, "#6c6870", r);
			for (let x = 18; x < 27; x += 1.1)
				rect(g, x, 9, 0.3 + r() * 0.5, 8, "#3c3a42");
		},
	],
	[
		102,
		100,
		24,
		24,
		(g) => {
			oval(g, 12, 12, 11.4, 11.4, "#c9c0b0");
			oval(g, 12, 12, 10.2, 10.2, "#52707a");
			cube(g, 12, 12, 6, "#e4dccc");
		},
	],
	// Stickers over one another, a scrawl, a number in worn paint.
	[
		128,
		106,
		56,
		44,
		(g) => {
			const r = rolls(76);
			for (const [x, y, w, h, turn, back, on] of [
				[4, 5, 22, 13, -0.1, "#b9b2a4", "#3a3640"],
				[24, 3, 17, 17, 0.14, "#8e5a78", "#eadce2"],
				[39, 14, 14, 20, -0.06, "#c09a56", "#33282a"],
				[7, 20, 18, 19, 0.08, "#4f7a80", "#dfe8e2"],
				[25, 23, 18, 11, -0.12, "#a3564a", "#f0dfcc"],
			] as const) {
				g.save();
				g.translate(x + w / 2, y + h / 2);
				g.rotate(turn);
				rect(
					g,
					-w / 2 - 0.4,
					-h / 2 + 0.4,
					w + 0.8,
					h,
					"rgba(20,16,22,1)",
					1.4,
				);
				rect(g, -w / 2, -h / 2, w, h, back, 1.2);
				const size = Math.min(w * 0.4, h * 0.44);
				marks(g, -size * 1.12, -h / 2 + h * 0.12, size, 2, on, r);
				lines(g, -w * 0.36, h * 0.16, w * 0.7, 2, h * 0.14, on, r);
				g.restore();
			}
			rubbed(g, 56, 44, 40, r);
		},
	],
	[
		184,
		106,
		71,
		44,
		(g, w, h) => {
			const r = rolls(77);
			for (const [colour, width] of [
				["#2c2630", 6.4],
				["#9a86a6", 3.6],
			] as const) {
				const own = rolls(78);
				g.strokeStyle = colour;
				g.lineWidth = width;
				g.lineCap = g.lineJoin = "round";
				g.beginPath();
				let x = 8;
				g.moveTo(x, h * 0.6);
				while (x < w - 14) {
					const next = x + 9 + own() * 6;
					g.bezierCurveTo(
						x + 12,
						5 + own() * 10,
						next - 9,
						h - 6 - own() * 6,
						next,
						h * (0.35 + own() * 0.3),
					);
					x = next;
				}
				g.stroke();
			}
			for (let i = 0; i < 5; i++) {
				const x = 10 + r() * 50;
				path(g, "#9a86a6", 0.9, [
					[x, h * 0.6],
					[x, h * (0.7 + r() * 0.25)],
				]);
			}
			rubbed(g, w, h, 60, r);
		},
	],
	[
		0,
		124,
		48,
		26,
		(g, w, h) => {
			const r = rolls(79);
			marks(g, 1, 2, 20, 2, "#cfc6b6", r);
			rect(g, 1, h - 2.6, w - 2, 1.4, "#cfc6b6");
			rubbed(g, w, h, 170, r);
		},
	],
	// The plate of a shipping case, soup from above.
	[
		48,
		124,
		40,
		36,
		(g, w, h) => {
			const r = rolls(80);
			rect(g, 0, 0, w, h, "#2a2e38", 2);
			rect(g, 1.2, 1.2, w - 2.4, h - 2.4, "#d4d6d4", 1.4);
			rect(g, 1.2, 1.2, w - 2.4, 9, "#c08a4c");
			cube(g, 7.4, 5.8, 2.8, "#2a2e38");
			marks(g, 13, 2.8, 5.6, 3, "#2a2e38", r);
			marks(g, 4, 13, 7, 2, "#3a4250", r);
			lines(g, 4, 23, 17, 4, 2.4, "#6a7280", r);
			for (let i = 0; i < 7; i++)
				for (let j = 0; j < 7; j++)
					if (r() < 0.55 || i % 6 === 0 || j % 6 === 0)
						rect(g, 23.4 + i * 1.8, 13.4 + j * 1.8, 1.8, 1.8, "#2a2e38");
			lines(g, 23.4, 28, 12.6, 2, 2.2, "#3a4250", r);
		},
	],
	[
		88,
		124,
		36,
		36,
		(g, w, h) => {
			rect(g, 0, 0, w, h, "#efe7d8");
			bowl(g, w / 2, h / 2, w * 0.62, 0, rolls(82));
		},
	],
	// A bin's front: a mark, arrows round it, lines.
	[
		0,
		150,
		48,
		30,
		(g, w, h) => {
			const r = rolls(83);
			rect(g, 0, 0, w, h, "#4c5c5c", 1.6);
			rect(g, 1, 1, w - 2, h - 2, "#5e7270", 1.2);
			for (let i = 0; i < 3; i++) {
				const a = i * 2.094;
				g.strokeStyle = "#dcd8c8";
				g.lineWidth = 2;
				g.beginPath();
				g.arc(14, 15, 8, a, a + 1.5);
				g.stroke();
				g.save();
				g.translate(14 + Math.cos(a + 1.62) * 8, 15 + Math.sin(a + 1.62) * 8);
				g.rotate(a + 1.62 + Math.PI / 2);
				g.fillStyle = "#dcd8c8";
				g.beginPath();
				g.moveTo(3, 0);
				g.lineTo(-1.2, 2.8);
				g.lineTo(-1.2, -2.8);
				g.fill();
				g.restore();
			}
			marks(g, 26, 5, 8, 2, "#dcd8c8", r);
			lines(g, 26, 17, 17, 3, 3, "#aebab0", r);
		},
	],
	// A vending machine's side.
	[
		128,
		150,
		50,
		100,
		(g, w, h) => {
			const r = rolls(84);
			for (const [colour, from, tall] of [
				["#c4bcae", 0.62, 0.2],
				["#a8607c", 0.5, 0.15],
				["#d3a45e", 0.4, 0.08],
			] as const) {
				g.fillStyle = colour;
				g.beginPath();
				g.moveTo(0, h * from);
				g.bezierCurveTo(
					w * 0.4,
					h * (from - 0.24),
					w * 0.6,
					h * (from + 0.16),
					w,
					h * (from - 0.14),
				);
				g.lineTo(w, h * (from - 0.14 + tall));
				g.bezierCurveTo(
					w * 0.6,
					h * (from + 0.16 + tall),
					w * 0.4,
					h * (from - 0.24 + tall),
					0,
					h * (from + tall),
				);
				g.fill();
			}
			marks(g, 6, 7, 17, 2, "#d6cebe", r);
			rubbed(g, w, h, 90, r);
		},
	],
	// Short curtains over a counter, and a torn bill.
	[
		178,
		150,
		77,
		40,
		(g, w, h) => {
			const r = rolls(85);
			for (let i = 0; i < 4; i++) {
				const x = i * (w / 4);
				rect(
					g,
					x + 0.4,
					0,
					w / 4 - 0.8,
					h - 1 - (i % 2),
					fade(g, [x, 0], [x + w / 4, 0], "#33405e", "#44527a", "#2e3a56"),
				);
				marks(g, x + 2.6, h * 0.22, 12.6, 1, "#d8d2c6", r);
			}
			rect(g, 0, h * 0.78, w, 1.2, "rgba(216,210,198,0.8)");
		},
	],
	[
		178,
		190,
		40,
		56,
		(g, w, h) => {
			const r = rolls(86);
			rect(g, 1, 1, w - 2, h - 2, "#a89c86");
			rect(g, 4, 5, w - 8, 24, "#6a4a5e");
			oval(g, w / 2, 17, 9, 9, "#d3a067");
			for (let i = 0; i < 5; i++)
				rect(g, 4, 19 + i * 2.2, w - 8, 0.8, "#6a4a5e");
			marks(g, 5, 32, 9, 3, "#3a2c36", r);
			lines(g, 5, 44, 29, 3, 3, "#6a5c56", r);
			g.save();
			g.globalCompositeOperation = "destination-out";
			for (let i = 0; i < 26; i++) {
				const a = r() * 6.3;
				oval(
					g,
					w / 2 + Math.cos(a) * w * 0.54,
					h / 2 + Math.sin(a) * h * 0.53,
					1 + r() * 3.4,
					1 + r() * 3,
					"#000",
				);
			}
			g.restore();
		},
	],
];

export function drawPropArt(): HTMLCanvasElement {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = SIZE;
	const g = canvas.getContext("2d")!;
	g.scale(SIZE / 255, SIZE / 255);
	for (const [x, y, w, h, draw] of cells) {
		g.save();
		g.beginPath();
		g.rect(x, y, w, h);
		g.clip();
		g.translate(x, y);
		draw(g, w, h);
		g.restore();
	}
	return canvas;
}
