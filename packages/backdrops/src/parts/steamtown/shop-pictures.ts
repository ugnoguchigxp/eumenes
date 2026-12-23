/**
 * What the shops are full of, painted once (./room-glsl.ts shows it behind their windows): a baker's, a
 * clockmaker's, a bookseller's and a chemist's. Above lies a wall of each, below what lies in its window,
 * cut out. Painted as brightly as a lamp shows it; nothing written on it can be read.
 */
import {
	halo,
	oval,
	path,
	pick,
	rect,
	type C,
	type Roll,
} from "../megacity/room-brush";
import { createRandom } from "../backdrop-gl";

export const trades = ["baker", "clocks", "books", "chemist"] as const;
type Trade = (typeof trades)[number];
/** A wall, so many picture elements and metres a side. */
export const WALL = { wide: 512, pixels: 512, metres: 3 } as const;
/** A window's wares: twice as wide as high. */
export const DISPLAY = { wide: 512, pixels: 256, metres: 2 } as const;

/** Puts things in a row from x to `to`; each says how wide it is. */
function row(x: number, to: number, put: (x: number) => number) {
	for (let at = x; at < to;) at += put(at);
}
/** Something round and upright: dark at its sides, a light on it. */
function upright(
	g: C,
	x: number,
	y: number,
	w: number,
	h: number,
	tone: string,
	round = 0.01,
) {
	rect(g, x, y, w, h, tone, round);
	const shade = g.createLinearGradient(x, 0, x + w, 0);
	shade.addColorStop(0, "rgba(10,5,2,0.5)");
	shade.addColorStop(0.35, "rgba(255,240,210,0.22)");
	shade.addColorStop(0.55, "rgba(0,0,0,0)");
	shade.addColorStop(1, "rgba(10,5,2,0.6)");
	rect(g, x, y, w, h, shade, round);
}
/** A shelf, and the shade under it and on the wall behind what stands on it. */
function shelf(g: C, x: number, y: number, w: number) {
	const under = g.createLinearGradient(0, y - 0.2, 0, y);
	under.addColorStop(0, "rgba(8,4,2,0)");
	under.addColorStop(1, "rgba(8,4,2,0.7)");
	rect(g, x, y - 0.2, w, 0.2, under);
	rect(g, x, y, w, 0.035, "#6b4427");
	rect(g, x, y + 0.027, w, 0.009, "#b98a58");
}
function planks(g: C, tone: string, dark: string, r: Roll) {
	rect(g, 0, 0, 3, 3, tone);
	for (let x = 0; x < 3; x += 0.15) {
		rect(g, x, 0, 0.15, 3, `rgba(0,0,0,${(r() * 0.18).toFixed(2)})`);
		rect(g, x, 0, 0.008, 3, dark);
	}
}
/** A counter before the wall: panels, and a pale top. */
function counter(g: C, high: number, wood: string, top: string) {
	rect(g, 0, 0, 3, high, wood);
	for (let x = 0; x < 3; x += 0.5) {
		rect(g, x + 0.06, 0.12, 0.38, high - 0.28, "rgba(0,0,0,0.3)", 0.01);
		rect(g, x + 0.085, 0.145, 0.33, high - 0.33, wood, 0.01);
		rect(g, x + 0.085, 0.145, 0.33, 0.012, "rgba(255,220,170,0.35)");
	}
	rect(g, 0, high - 0.02, 3, 0.05, top);
	rect(g, 0, high - 0.05, 3, 0.03, "rgba(0,0,0,0.45)");
}
/** A loaf, scored across. */
function loaf(g: C, x: number, y: number, w: number, h: number, r: Roll) {
	const crust = g.createRadialGradient(
		x + w * 0.45,
		y + h * 0.75,
		h * 0.1,
		x + w / 2,
		y + h * 0.4,
		w * 0.62,
	);
	crust.addColorStop(0, "#e9b872");
	crust.addColorStop(0.5, pick(r, ["#c07f3e", "#b06f34", "#cc8f4c"]));
	crust.addColorStop(1, "#5e3316");
	g.save();
	g.beginPath();
	g.ellipse(x + w / 2, y + h * 0.38, w / 2, h * 0.62, 0, 0, Math.PI * 2);
	g.rect(x, y, 0, 0);
	g.clip();
	rect(g, x, y, w, h * 1.1, crust);
	for (let i = 1; i < 4; i++)
		path(g, "rgba(255,226,170,0.75)", h * 0.07, [
			[x + (w * (i - 0.25)) / 4, y + h * 0.45],
			[x + (w * (i + 0.3)) / 4, y + h * 0.92],
		]);
	g.restore();
}
function basket(g: C, x: number, y: number, w: number, h: number) {
	upright(g, x, y, w, h, "#9a6c39", 0.02);
	for (let i = 0; i * 0.035 < h; i++)
		for (let k = 0; k * 0.05 < w; k++)
			if ((i + k) % 2)
				rect(
					g,
					x + k * 0.05,
					y + i * 0.035,
					Math.min(0.045, w - k * 0.05),
					0.028,
					"rgba(60,32,10,0.5)",
					0.01,
				);
	rect(g, x - 0.015, y + h - 0.02, w + 0.03, 0.035, "#b98a50", 0.015);
}
/** A clock's face of radius `q` in its rim: strokes for hours, and two hands. */
function dial(g: C, x: number, y: number, q: number, r: Roll) {
	oval(g, x + q * 0.08, y - q * 0.12, q * 1.2, q * 1.2, "rgba(0,0,0,0.45)");
	oval(
		g,
		x,
		y,
		q * 1.16,
		q * 1.16,
		pick(r, ["#a37a3c", "#8a5f33", "#5b3a22", "#b98f52"]),
	);
	oval(g, x, y, q * 1.06, q * 1.06, "#4a2f18");
	oval(g, x, y, q, q, pick(r, ["#eadfc2", "#f0e8d2", "#d9cba6"]));
	for (let i = 0; i < 12; i++) {
		const a = (i * Math.PI) / 6;
		path(g, "#2c2018", q * 0.06, [
			[x + Math.cos(a) * q * 0.72, y + Math.sin(a) * q * 0.72],
			[x + Math.cos(a) * q * 0.9, y + Math.sin(a) * q * 0.9],
		]);
	}
	for (const long of [0.48, 0.68]) {
		const a = r() * Math.PI * 2;
		path(g, "#1c1410", q * (0.13 - long * 0.09), [
			[x, y],
			[x + Math.cos(a) * q * long, y + Math.sin(a) * q * long],
		]);
	}
	oval(
		g,
		x - q * 0.3,
		y + q * 0.42,
		q * 0.4,
		q * 0.2,
		"rgba(255,255,255,0.35)",
	);
}
const cloths = [
	"#6b2f24",
	"#7c4a26",
	"#3f4a34",
	"#2f3e47",
	"#8a6a3a",
	"#54332c",
	"#a08a5e",
	"#403030",
	"#5c5230",
	"#74402f",
];
function book(g: C, x: number, y: number, r: Roll, most = 0.34) {
	const w = 0.028 + r() * 0.045;
	const h = most * (0.62 + 0.36 * r());
	upright(g, x, y, w, h, pick(r, cloths), 0.004);
	const gold = "rgba(214,176,98,0.85)";
	rect(g, x, y + h * 0.82, w, 0.008, gold);
	rect(g, x, y + h * 0.16, w, 0.008, gold);
	if (r() < 0.6) rect(g, x + w * 0.22, y + h * 0.58, w * 0.56, h * 0.13, gold);
	return w + 0.002;
}
const glasses = [
	"#5d8f86",
	"#a86a2c",
	"#cfc7a4",
	"#7d8f56",
	"#8a4a34",
	"#4f7484",
	"#c2a25c",
];
function bottle(g: C, x: number, y: number, r: Roll, most = 0.36) {
	const w = 0.07 + r() * 0.07;
	const h = most * (0.55 + 0.3 * r());
	const tone = pick(r, glasses);
	upright(g, x, y, w, h, tone, 0.018);
	upright(g, x + w * 0.32, y + h, w * 0.36, h * 0.2, tone, 0.004);
	oval(
		g,
		x + w / 2,
		y + h * 1.24,
		w * 0.25,
		w * 0.22,
		r() < 0.5 ? "#e4d6ac" : "#5f3d22",
	);
	rect(g, x + w * 0.1, y + h * 0.24, w * 0.8, h * 0.38, "#ddd0a8", 0.004);
	rect(g, x + w * 0.22, y + h * 0.42, w * 0.56, 0.01, "#5d4326");
	rect(g, x + w * 0.22, y + h * 0.34, w * 0.4, 0.008, "#5d4326");
	rect(
		g,
		x + w * 0.16,
		y + h * 0.64,
		w * 0.1,
		h * 0.28,
		"rgba(255,255,255,0.6)",
		0.006,
	);
	return w + 0.02 + r() * 0.03;
}

const walls: Record<Trade, (g: C, r: Roll) => void> = {
	baker(g, r) {
		rect(g, 0, 0, 3, 3, "#c9b48a");
		for (let y = 0; y < 3; y += 0.12)
			for (let x = 0; x < 3; x += 0.12)
				rect(
					g,
					x,
					y,
					0.112,
					0.112,
					`rgba(${r() < 0.5 ? "255,244,214" : "120,84,44"},${(0.05 + r() * 0.14).toFixed(2)})`,
					0.006,
				);
		for (const y of [1.28, 1.72, 2.16]) {
			shelf(g, 0, y, 3);
			row(0.05, 2.8, (x) => {
				const w = 0.2 + r() * 0.24;
				if (r() < 0.2) {
					basket(g, x, y + 0.035, 0.34, 0.15);
					for (let i = 0; i < 6; i++)
						loaf(g, x + 0.01 + i * 0.05, y + 0.15, 0.1, 0.09, r);
					return 0.4;
				}
				loaf(g, x, y + 0.035, w, 0.11 + r() * 0.08, r);
				return w + 0.03;
			});
		}
		// Long loaves on end, and moulds of copper hung over all.
		for (const x of [0.3, 1.9]) {
			for (let i = 0; i < 9; i++) {
				const lean = (i - 4) * 0.03;
				path(g, pick(r, ["#b8742f", "#c98a45", "#a5652b"]), 0.055, [
					[x + 0.03 * i, 1.05],
					[x + 0.03 * i + lean, 1.62 + r() * 0.1],
				]);
				path(g, "rgba(255,226,170,0.5)", 0.012, [
					[x + 0.03 * i - 0.01, 1.2],
					[x + 0.03 * i + lean - 0.01, 1.58],
				]);
			}
			basket(g, x - 0.05, 0.98, 0.38, 0.26);
		}
		for (let x = 0.2; x < 3; x += 0.34) {
			path(g, "#2c1c10", 0.012, [
				[x, 2.86],
				[x, 2.72],
			]);
			oval(g, x, 2.62, 0.11, 0.11, "#7c3f1d");
			oval(g, x - 0.02, 2.64, 0.075, 0.07, "#c77a43");
		}
		counter(g, 0.98, "#6d4426", "#e6dcc4");
	},
	clocks(g, r) {
		planks(g, "#3d4433", "#1d2118", r);
		for (const [x, y, q] of [
			[0.42, 2.45, 0.26],
			[1.12, 2.6, 0.17],
			[1.62, 2.28, 0.33],
			[2.32, 2.62, 0.19],
			[2.68, 2.18, 0.24],
			[0.9, 2.1, 0.15],
			[2.2, 2.08, 0.12],
		] as const)
			dial(g, x, y, q, r);
		// Tall ones that stand, their pendulums behind glass.
		for (const x of [0.16, 2.5]) {
			upright(g, x, 0, 0.42, 1.42, "#59331c");
			rect(g, x + 0.1, 0.3, 0.22, 0.95, "#1b100a");
			path(g, "#b98f52", 0.012, [
				[x + 0.21, 1.22],
				[x + 0.24, 0.62],
			]);
			oval(g, x + 0.24, 0.58, 0.06, 0.06, "#d9ac5e");
			upright(g, x - 0.03, 1.42, 0.48, 0.46, "#6b3f22");
			dial(g, x + 0.21, 1.64, 0.15, r);
		}
		for (const y of [1.08, 1.5]) {
			shelf(g, 0.75, y, 1.6);
			row(0.8, 2.2, (x) => {
				const w = 0.14 + r() * 0.12;
				const h = w * (1.1 + r() * 0.4);
				upright(
					g,
					x,
					y + 0.035,
					w,
					h,
					pick(r, ["#6b3f22", "#8b6a34", "#2e2a26", "#56331f"]),
					0.015,
				);
				dial(g, x + w / 2, y + 0.035 + h * 0.58, w * 0.33, r);
				return w + 0.05;
			});
		}
		counter(g, 0.92, "#4b2c19", "#7c5433");
	},
	books(g, r) {
		rect(g, 0, 0, 3, 3, "#24150d");
		for (let y = 0.06; y < 2.7; y += 0.42) {
			row(0.06, 2.9, (x) => {
				// Here and there some lie flat, or there is a gap.
				if (r() < 0.05) {
					for (let i = 0; i < 4; i++)
						rect(
							g,
							x,
							y + 0.035 + i * 0.045,
							0.24 - i * 0.02,
							0.042,
							pick(r, cloths),
							0.004,
						);
					return 0.27;
				}
				return r() < 0.03 ? 0.07 : book(g, x, y + 0.035, r);
			});
			shelf(g, 0, y, 3);
		}
		for (const x of [0, 0.985, 1.97, 2.94])
			upright(g, x, 0, 0.06, 2.8, "#5d3a21");
		rect(g, 0, 2.62, 3, 0.16, "#6d4527");
		rect(g, 0, 2.6, 3, 0.025, "#b98a58");
		rect(g, 0, 2.78, 3, 0.22, "#4c4030");
		// The ladder.
		for (const x of [1.3, 1.62])
			path(g, "#a87a45", 0.035, [
				[x, 0],
				[x + 0.14, 2.5],
			]);
		for (let y = 0.25; y < 2.4; y += 0.28)
			path(g, "#8a6034", 0.028, [
				[1.3 + y * 0.056, y],
				[1.62 + y * 0.056, y],
			]);
	},
	chemist(g, r) {
		planks(g, "#54412c", "#21160c", r);
		// Drawers, each with its knob and its label.
		for (let y = 0.08; y < 1.1; y += 0.2)
			for (let x = 0.03; x < 2.95; x += 0.245) {
				upright(
					g,
					x,
					y,
					0.232,
					0.185,
					pick(r, ["#744a2a", "#7d5230", "#6a4224"]),
					0.006,
				);
				rect(g, x + 0.06, y + 0.1, 0.112, 0.045, "#d8caa2");
				rect(g, x + 0.075, y + 0.118, 0.08, 0.008, "#4b3622");
				oval(g, x + 0.116, y + 0.055, 0.016, 0.016, "#e2bd74");
			}
		for (const y of [1.16, 1.6, 2.04, 2.44]) {
			shelf(g, 0, y, 3);
			row(0.05, 2.86, (x) => bottle(g, x, y + 0.035, r, y > 2.4 ? 0.3 : 0.34));
		}
		for (const x of [0, 1.47, 2.93]) upright(g, x, 1.1, 0.07, 1.75, "#6d4527");
		rect(g, 0, 2.84, 3, 0.16, "#6d4527");
	},
};

const windows: Record<Trade, (g: C, r: Roll) => void> = {
	baker(g, r) {
		for (const [x, y, w] of [
			[0.12, 0.3, 0.44],
			[1.42, 0.24, 0.48],
		] as const) {
			path(g, "#b9925a", 0.03, [
				[x + w / 2, 0],
				[x + w / 2, y],
			]);
			oval(g, x + w / 2, 0.02, w * 0.28, 0.025, "#b9925a");
			rect(g, x, y, w, 0.02, "#e2d6ba", 0.01);
			row(x + 0.02, x + w - 0.08, (at) => {
				upright(
					g,
					at,
					y + 0.02,
					0.095,
					0.06,
					pick(r, ["#d8a765", "#a0522d", "#e6cfa0"]),
					0.02,
				);
				oval(
					g,
					at + 0.047,
					y + 0.09,
					0.045,
					0.03,
					pick(r, ["#f1e4c8", "#8c3a2c", "#6b3a1f"]),
				);
				return 0.11;
			});
		}
		basket(g, 0.68, 0, 0.6, 0.2);
		for (let i = 0; i < 7; i++)
			loaf(g, 0.7 + i * 0.075, 0.18 + (i % 2) * 0.05, 0.19, 0.14, r);
		loaf(g, 0.1, 0, 0.3, 0.15, r);
		loaf(g, 1.36, 0, 0.27, 0.14, r);
		loaf(g, 1.66, 0, 0.26, 0.16, r);
	},
	clocks(g, r) {
		for (const [x, w, h] of [
			[0.1, 0.3, 0.4],
			[0.66, 0.24, 0.28],
			[1.02, 0.34, 0.5],
			[1.52, 0.28, 0.34],
		] as const) {
			upright(g, x - 0.02, 0, w + 0.04, 0.05, "#3b2212");
			upright(
				g,
				x,
				0.05,
				w,
				h,
				pick(r, ["#6b3f22", "#8b6a34", "#54301b"]),
				0.02,
			);
			oval(g, x + w / 2, 0.05 + h, w * 0.36, w * 0.2, "#8b6a34");
			oval(g, x + w / 2, 0.05 + h + w * 0.2, 0.02, 0.03, "#e2bd74");
			dial(g, x + w / 2, 0.06 + h * 0.62, w * 0.34, r);
		}
		for (const x of [0.5, 0.96, 1.45, 1.88]) {
			path(g, "#b98f52", 0.012, [
				[x, 0],
				[x, 0.17],
				[x + 0.03, 0.19],
			]);
			dial(g, x, 0.1, 0.045, r);
		}
	},
	books(g, r) {
		for (const [x, n] of [
			[0.06, 5],
			[1.62, 6],
		] as const)
			for (let i = 0; i < n; i++) {
				const w = 0.3 - r() * 0.06;
				rect(g, x + r() * 0.03, i * 0.055, w, 0.05, pick(r, cloths), 0.006);
				rect(
					g,
					x + 0.02,
					i * 0.055 + 0.012,
					w - 0.05,
					0.02,
					"rgba(232,220,186,0.7)",
				);
			}
		// One lies open, one stands with its cover to the street.
		g.save();
		g.translate(0.8, 0.02);
		path(g, "#7a5530", 0.03, [
			[-0.2, 0],
			[0.2, 0.0],
		]);
		rect(g, -0.24, 0.03, 0.235, 0.3, "#eadfc0", 0.01);
		rect(g, 0.005, 0.03, 0.235, 0.3, "#e0d3b0", 0.01);
		for (let i = 0; i < 9; i++)
			for (const x of [-0.21, 0.035])
				rect(
					g,
					x,
					0.065 + i * 0.027,
					0.17 * (0.7 + 0.3 * r()),
					0.008,
					"#8a7a5c",
				);
		g.restore();
		for (const [x, tone] of [
			[0.42, "#6b2f24"],
			[1.16, "#2f3e47"],
			[1.4, "#3f4a34"],
		] as const) {
			upright(g, x, 0, 0.2, 0.3, tone, 0.008);
			rect(g, x + 0.025, 0.03, 0.15, 0.24, "rgba(214,176,98,0.8)", 0.006);
			rect(g, x + 0.035, 0.04, 0.13, 0.22, tone, 0.006);
			oval(g, x + 0.1, 0.17, 0.035, 0.035, "rgba(214,176,98,0.9)");
		}
		// The world, on a foot.
		path(g, "#b98f52", 0.018, [
			[1.76, 0.34],
			[1.76, 0.42],
		]);
		oval(g, 1.76, 0.56, 0.15, 0.15, "#3f5a5c");
		oval(g, 1.72, 0.6, 0.07, 0.05, "#a08a5e");
		oval(g, 1.82, 0.5, 0.045, 0.06, "#a08a5e");
		halo(g, 1.71, 0.63, 0.1, "#fff2d0", 0.6);
		path(g, "#b98f52", 0.012, [
			[1.9, 0.44],
			[1.93, 0.56],
			[1.88, 0.68],
		]);
	},
	chemist(g, r) {
		// Great globes of coloured water, as chemists have them.
		for (const [x, q, tone, light] of [
			[0.36, 0.17, "#2f6f66", "#8fd8c6"],
			[1.0, 0.21, "#9a5a1e", "#ffcf86"],
			[1.64, 0.17, "#7a3428", "#e89a80"],
		] as const) {
			upright(g, x - q * 0.55, 0, q * 1.1, 0.05, "#8b6a34");
			upright(g, x - q * 0.2, 0.05, q * 0.4, 0.08, "#b98f52");
			oval(g, x, 0.12 + q, q, q, tone);
			halo(g, x + q * 0.2, 0.12 + q * 0.7, q * 0.9, light, 0.8);
			oval(
				g,
				x - q * 0.35,
				0.12 + q * 1.4,
				q * 0.2,
				q * 0.13,
				"rgba(255,255,255,0.75)",
			);
			upright(g, x - q * 0.2, 0.12 + q * 1.9, q * 0.4, 0.1, tone);
			oval(g, x, 0.25 + q * 1.95, q * 0.22, q * 0.3, light);
		}
		for (const x of [0.02, 0.6, 1.28, 1.85]) bottle(g, x, 0, r, 0.26);
	},
};

/** All of them on one sheet: the walls above, the windows' wares below, a column to a trade. */
export function drawWares(): HTMLCanvasElement {
	const canvas = document.createElement("canvas");
	canvas.width = WALL.wide * trades.length;
	canvas.height = WALL.pixels + DISPLAY.pixels;
	const g = canvas.getContext("2d")!;
	for (const [i, trade] of trades.entries()) {
		const tile = (
			top: number,
			wide: number,
			high: number,
			metres: number,
			draw: (g: C, r: Roll) => void,
		) => {
			g.save();
			g.beginPath();
			g.rect(i * wide, top, wide, high);
			g.clip();
			// In metres from the lower left, up being up.
			g.setTransform(wide / metres, 0, 0, -wide / metres, i * wide, top + high);
			draw(g, createRandom(700 + i * 31 + top));
			g.restore();
		};
		tile(0, WALL.wide, WALL.pixels, WALL.metres, walls[trade]);
		tile(
			WALL.pixels,
			DISPLAY.wide,
			DISPLAY.pixels,
			DISPLAY.metres,
			windows[trade],
		);
	}
	return canvas;
}
