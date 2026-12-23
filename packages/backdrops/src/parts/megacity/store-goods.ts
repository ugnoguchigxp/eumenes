/** What the shelves of a convenience store and of a drugstore are full of. In metres, up being up (./room-brush.ts). */
import {
	type C,
	oval,
	pick,
	rect,
	type Roll,
	shines,
	writing,
} from "./room-brush";

const packs = [
	"#a5544c",
	"#4c7f8e",
	"#c09a52",
	"#6d8a62",
	"#85618c",
	"#d2cabb",
	"#c98650",
	"#40566e",
	"#d9c27a",
	"#8fb0a0",
	"#b9c2c8",
	"#3a3a46",
];
const pastels = [
	"#d9a0a8",
	"#9cc0b4",
	"#e2cf8e",
	"#a9b8d4",
	"#e6e2d8",
	"#c48a8e",
	"#8fae9a",
	"#cfa2c2",
	"#6f93b0",
	"#ddb48a",
];

/** One board's length of packets and bottles, a few alike beside each other, their feet at `y`. */
function goods(
	g: C,
	r: Roll,
	[from, to]: readonly [number, number],
	y: number,
	high: number,
	colours = packs,
	wide = 0.07,
) {
	for (let x = from; x < to - 0.03;) {
		const tone = pick(r, colours);
		const on = pick(r, ["#f0ece0", "#f0ece0", "#2c2a34", "#e8c880"]);
		const w = wide * (0.7 + r());
		const h = high * (0.55 + r() * 0.4);
		const bottle = r() < 0.4;
		for (let i = 1 + Math.floor(r() * 4); i >= 0 && x + w < to; i--) {
			rect(g, x, y, w, h, tone, bottle ? w * 0.3 : 0.006);
			rect(g, x + w * 0.12, y + h * 0.35, w * 0.76, h * 0.3, on, 0.004);
			rect(
				g,
				x + w * 0.1,
				y + 0.01,
				w * 0.12,
				h * 0.85,
				"rgba(255,255,255,0.28)",
			);
			if (bottle)
				rect(g, x + w * 0.3, y + h, w * 0.4, h * 0.1, "#e6e4dc", 0.004);
			x += w + 0.008;
		}
		x += 0.012;
	}
}
/** A board's edge with its prices. */
function prices(
	g: C,
	r: Roll,
	wide: number,
	y: number,
	tags: readonly string[],
) {
	rect(g, 0, y - 0.05, wide, 0.05, "#e9ebea");
	for (let x = 0.03; x < wide - 0.08; x += 0.11 + r() * 0.05)
		rect(g, x, y - 0.043, 0.075, 0.034, pick(r, tags));
}
const quiet = ["#f6f2e4", "#f6f2e4", "#e7c65c", "#d3695a"];
const loud = ["#f0cf58", "#f0cf58", "#d9606a", "#f6f2e4"];

/** Shelves one over another, `boards` of them from `foot` up, `step` apart. */
function shelving(
	g: C,
	r: Roll,
	foot: number,
	boards: number,
	step: number,
	tags: readonly string[],
	colours?: string[],
	wide?: number,
) {
	for (let k = 0; k < boards; k++) {
		const y = foot + k * step;
		rect(g, 0, y, 3, step - 0.02, "#98a2a8");
		rect(g, 0, y + step * 0.7, 3, step * 0.27, "#6c767c");
		goods(g, r, [0.02, 2.99], y, step * 0.77, colours, wide);
		prices(g, r, 3, y, tags);
	}
}
/** The band over the shelves on a wall. */
function band(g: C, r: Roll, tone: string) {
	rect(g, 0, 2.3, 3, 0.9, "#d9dedf");
	rect(g, 0, 2.36, 3, 0.34, tone);
	writing(g, 0.2, 2.43, 0.2, 4, "#f4f2e6", r);
	writing(g, 1.5, 2.47, 0.12, 8, "#dfeaea", r);
	shines(g, 0, 2.36, 3, 0.34);
}

export function fridge(g: C, r: Roll) {
	rect(g, 0, 0, 3, 3.2, "#c9d2d6");
	band(g, r, "#3f7f94");
	for (let x = 0; x < 3; x += 0.75) {
		rect(g, x + 0.02, 0.1, 0.71, 2.16, "#4a5560", 0.02);
		rect(g, x + 0.05, 0.14, 0.65, 2.08, "#eef6f8", 0.015);
		for (let y = 0.2; y < 2; y += 0.335) {
			goods(g, r, [x + 0.06, x + 0.69], y, 0.26);
			rect(g, x + 0.05, y - 0.02, 0.65, 0.02, "#a8b4ba");
		}
		shines(g, x + 0.05, 0.14, 0.65, 2.08);
		rect(g, x + 0.1, 0.2, 0.05, 1.9, "rgba(255,255,255,0.2)");
		rect(g, x + 0.63, 0.9, 0.025, 0.55, "#c8d0d4", 0.01);
	}
}
export function shelves(g: C, r: Roll) {
	rect(g, 0, 0, 3, 3.2, "#b9c0c4");
	band(g, r, "#a5605a");
	shelving(g, r, 0.18, 6, 0.35, quiet);
}
export function gondola(g: C, r: Roll) {
	rect(g, 0, 0, 3, 1.4, "#4a5258");
	shelving(g, r, 0.15, 4, 0.31, quiet);
	rect(g, 0, 1.37, 3, 0.03, "#dfe4e4");
}
/** Closer packed and higher: small boxes, tubes and bottles in pale colours, prices in yellow. */
export function chemist(g: C, r: Roll) {
	rect(g, 0, 0, 3, 1.6, "#5a6268");
	shelving(g, r, 0.13, 6, 0.24, loud, pastels, 0.05);
	rect(g, 0, 1.57, 3, 0.03, "#eef0ee");
}
export function till(g: C, r: Roll) {
	rect(g, 0, 0, 4, 1, "#d5dadb");
	rect(g, 0, 0, 4, 0.1, "#3a4048");
	rect(g, 0, 0.9, 4, 0.1, "#f2f4f3", 0.02);
	rect(g, 0, 0.82, 4, 0.03, "#8fd0de");
	shines(g, 0, 0.82, 4, 0.03);
	for (let x = 0.08; x < 3.9; x += 0.98) {
		rect(g, x, 0.16, 0.86, 0.6, "#b9c2c6", 0.02);
		for (const y of [0.18, 0.46]) goods(g, r, [x + 0.04, x + 0.82], y, 0.2);
	}
}

/** Where medicine is handed out: a counter, small drawers and boxes behind it, a cross in light over them. */
export function medicine(g: C, r: Roll) {
	rect(g, 0, 0, 3, 3.2, "#dfe6e2");
	rect(g, 0, 2.2, 3, 0.75, "#f0f2ec");
	rect(g, 0, 2.2, 3, 0.04, "#6fae90");
	rect(g, 0, 2.91, 3, 0.04, "#6fae90");
	oval(g, 0.48, 2.57, 0.27, 0.27, "#5f9e80");
	rect(g, 0.42, 2.39, 0.12, 0.36, "#f4f6f0");
	rect(g, 0.3, 2.51, 0.36, 0.12, "#f4f6f0");
	writing(g, 0.92, 2.45, 0.26, 4, "#4c8a6e", r);
	writing(g, 2.16, 2.5, 0.12, 5, "#c0707a", r);
	shines(g, 0, 2.2, 3, 0.75);
	for (let y = 1.1; y < 2; y += 0.27) {
		rect(g, 0.03, y, 1.94, 0.25, "#b4c0bb");
		goods(g, r, [0.05, 1.95], y, 0.2, pastels, 0.05);
		rect(g, 0.03, y - 0.02, 1.94, 0.022, "#f2f4f0");
	}
	for (let k = 0; k < 24; k++) {
		const [x, y] = [2.04 + (k % 4) * 0.235, 1.1 + Math.floor(k / 4) * 0.17];
		rect(g, x, y, 0.22, 0.155, "#eceee8", 0.01);
		rect(g, x + 0.05, y + 0.08, 0.12, 0.03, pick(r, pastels));
	}
	rect(g, 0, 0, 3, 1.02, "#c4d2cb");
	rect(g, 0, 0.94, 3, 0.09, "#f6f8f4", 0.02);
	rect(g, 0, 0.86, 3, 0.03, "#8fd8b4");
	shines(g, 0, 0.86, 3, 0.03);
	for (let x = 0.1; x < 3; x += 0.75)
		rect(g, x, 0.14, 0.6, 0.64, "#e4eae6", 0.03);
	for (const x of [0.5, 1.9]) {
		rect(g, x, 1.02, 0.34, 0.26, "#2a3038", 0.02);
		rect(g, x + 0.02, 1.04, 0.3, 0.22, "#4f8f94");
		shines(g, x + 0.02, 1.04, 0.3, 0.22);
	}
}
/** Cards on threads that shout a price: a burst, a mark, a strip. */
export function cards(g: C, r: Roll) {
	for (const [i, [back, burst, ink]] of (
		[
			["#ecd06a", "#c95a64", "#fbf4e0"],
			["#f2eee4", "#5f9e80", "#fbf8ec"],
			["#d98a94", "#f4e7b8", "#8a3a48"],
			["#a9cfe0", "#f6f2e6", "#3f6f92"],
		] as const
	).entries()) {
		const x = i * 0.6;
		rect(g, x + 0.29, 0.86, 0.012, 0.14, "#d8dcdc");
		rect(g, x + 0.03, 0.03, 0.54, 0.84, back, 0.03);
		g.fillStyle = burst;
		g.beginPath();
		for (let k = 0; k < 28; k++) {
			const reach = k % 2 ? 0.17 : 0.225;
			g.lineTo(
				x + 0.3 + Math.cos(k * 0.2244) * reach,
				0.55 + Math.sin(k * 0.2244) * reach,
			);
		}
		g.fill();
		writing(g, x + 0.2, 0.46, 0.18, 1, ink, r);
		writing(g, x + 0.1, 0.15, 0.1, 3, burst, r);
	}
}
