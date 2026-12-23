/** What a boutique shows, little of it and well apart. In metres, up being up (./room-brush.ts). */
import {
	type C,
	halo,
	oval,
	path,
	pick,
	rect,
	type Roll,
	shines,
	writing,
} from "./room-brush";

const cloth = [
	"#8d6a58",
	"#4b5a6c",
	"#b8a890",
	"#6d6478",
	"#5c6e64",
	"#cfc8bc",
	"#33343e",
	"#97877a",
	"#7a4c58",
];
const brass = "#b8935c";
type Point = readonly [number, number];
function shape(g: C, fill: string | CanvasGradient, points: readonly Point[]) {
	g.fillStyle = fill;
	g.beginPath();
	for (const [x, y] of points) g.lineTo(x, y);
	g.fill();
}

/** One piece on its hanger, seen from its side. */
function garment(
	g: C,
	r: Roll,
	x: number,
	top: number,
	w: number,
	long: number,
) {
	const tone = pick(r, cloth);
	shape(g, tone, [
		[x - w * 0.12, top - 0.02],
		[x - w * 0.5, top - 0.12],
		[x - w * 0.55, top - long],
		[x + w * 0.55, top - long + 0.02],
		[x + w * 0.5, top - 0.12],
		[x + w * 0.12, top - 0.02],
	]);
	rect(
		g,
		x - w * 0.5,
		top - long + 0.02,
		w * 0.22,
		long - 0.16,
		"rgba(16,12,18,0.4)",
	);
	rect(
		g,
		x + w * 0.05,
		top - long + 0.03,
		w * 0.14,
		long - 0.2,
		"rgba(255,255,255,0.14)",
	);
}
/** A bag with a clasp, its foot at `y`; `kind`: how it is cut. */
function bag(
	g: C,
	x: number,
	y: number,
	size: number,
	tone: string,
	kind: number,
) {
	const w = size * [1, 1.15, 0.8][kind]!;
	const h = size * [0.72, 0.56, 0.86][kind]!;
	g.strokeStyle = tone;
	g.lineWidth = size * 0.07;
	g.beginPath();
	g.ellipse(x, y + h * 0.92, w * 0.27, size * 0.34, 0, 0, Math.PI);
	g.stroke();
	shape(g, tone, [
		[x - w * 0.5, y],
		[x + w * 0.5, y],
		[x + w * 0.42, y + h],
		[x - w * 0.42, y + h],
	]);
	const sheen = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
	sheen.addColorStop(0, "rgba(0,0,0,0.3)");
	sheen.addColorStop(0.3, "rgba(255,255,255,0.22)");
	sheen.addColorStop(1, "rgba(0,0,0,0.28)");
	shape(g, sheen, [
		[x - w * 0.5, y],
		[x + w * 0.5, y],
		[x + w * 0.42, y + h],
		[x - w * 0.42, y + h],
	]);
	rect(g, x - w * 0.44, y + h * 0.56, w * 0.88, size * 0.03, "rgba(0,0,0,0.3)");
	rect(
		g,
		x - size * 0.06,
		y + h * 0.48,
		size * 0.12,
		size * 0.1,
		"#d9b878",
		size * 0.02,
	);
}
const leathers = [
	"#7a4a38",
	"#2c2a30",
	"#b99a78",
	"#6a3440",
	"#d6cab6",
	"#4a5a58",
];

export function niches(g: C, r: Roll) {
	rect(g, 0, 0, 3, 3.2, "#a89c8c");
	for (let x = 0; x < 3; x += 0.06)
		rect(g, x, 0, 0.022, 3.2, "rgba(70,58,48,0.28)");
	for (let k = 0; k < 9; k++) {
		const [x, y] = [0.18 + (k % 3) * 0.95, 0.42 + Math.floor(k / 3) * 0.68];
		rect(g, x - 0.02, y - 0.02, 0.78, 0.56, brass, 0.02);
		const lit = g.createLinearGradient(0, y, 0, y + 0.52);
		lit.addColorStop(0, "#d9c4a0");
		lit.addColorStop(1, "#fff0d2");
		rect(g, x, y, 0.74, 0.52, lit, 0.01);
		shines(g, x, y, 0.74, 0.52);
		// One thing to a niche; now and then a pair of shoes.
		if (r() < 0.75)
			bag(g, x + 0.37, y + 0.02, 0.32, pick(r, leathers), Math.floor(r() * 3));
		else
			for (const at of [0.26, 0.48]) {
				const tone = pick(r, leathers);
				shape(g, tone, [
					[x + at - 0.09, y + 0.02],
					[x + at + 0.09, y + 0.02],
					[x + at + 0.08, y + 0.05],
					[x + at - 0.02, y + 0.08],
					[x + at - 0.05, y + 0.17],
					[x + at - 0.1, y + 0.17],
				]);
			}
	}
	rect(g, 0, 2.52, 3, 0.68, "#c9bda8");
	rect(g, 0, 2.5, 3, 0.025, brass);
	writing(g, 1.02, 2.68, 0.22, 4, "#fff2d8", r);
	halo(g, 1.5, 2.78, 0.9, "#ffe0ae", 0.5);
	shines(g, 0.95, 2.62, 1.15, 0.34);
}
export function mirrors(g: C, r: Roll) {
	rect(g, 0, 0, 3, 3.2, "#b4a998");
	for (let x = 0; x < 3; x += 1) rect(g, x, 0, 0.012, 3.2, "#7d7264");
	rect(g, 0, 2.62, 3, 0.03, "#ffe8c4");
	halo(g, 1.5, 2.6, 1.6, "#ffe0ae", 0.35);
	shines(g, 0, 2.62, 3, 0.03);
	// A rail with room between the pieces on it.
	rect(g, 0.1, 0.5, 1.7, 1.55, "#8f8474", 0.02);
	rect(g, 0.14, 1.94, 1.62, 0.028, brass);
	for (let x = 0.26; x < 1.7; x += 0.15 + r() * 0.05)
		garment(g, r, x, 1.93, 0.13, 0.9 + r() * 0.35);
	rect(g, 0.1, 0.42, 1.7, 0.06, "#e4dac8", 0.01);
	// A tall glass, round at its top, and a curtain.
	g.fillStyle = brass;
	g.beginPath();
	g.roundRect(1.98, 0.08, 0.46, 2.16, 0.23);
	g.fill();
	const glass = g.createLinearGradient(2, 0.1, 2.44, 2.2);
	glass.addColorStop(0, "#8a8f92");
	glass.addColorStop(0.5, "#cfd2ce");
	glass.addColorStop(1, "#9a9c98");
	g.fillStyle = glass;
	g.beginPath();
	g.roundRect(2.005, 0.105, 0.41, 2.11, 0.2);
	g.fill();
	for (let x = 2.58; x < 2.96; x += 0.055) {
		const fold = g.createLinearGradient(x, 0, x + 0.055, 0);
		fold.addColorStop(0, "#4a3a40");
		fold.addColorStop(0.5, "#86707a");
		fold.addColorStop(1, "#3e3036");
		rect(g, x, 0.05, 0.056, 2.4, fold);
	}
}
export function garments(g: C, r: Roll) {
	rect(g, 0, 1.16, 3, 0.022, "#d9bc88");
	for (const x of [0.04, 1.49, 2.94]) rect(g, x, 0, 0.022, 1.18, brass);
	rect(g, 0, 0, 3, 0.02, brass);
	for (let x = 0.12; x < 2.9; x += 0.115 + r() * 0.06)
		garment(g, r, x, 1.15, 0.12, 0.72 + r() * 0.32);
}
export function bags(g: C, r: Roll) {
	for (let i = 0; i < 6; i++)
		bag(g, 0.25 + i * 0.5, 0, 0.29, leathers[i]!, Math.floor(r() * 3));
}

/** A round body: dark towards both its sides. */
function rounded(g: C, x: number, half: number) {
	const run = g.createLinearGradient(x - half, 0, x + half, 0);
	run.addColorStop(0, "rgba(10,6,12,0.45)");
	run.addColorStop(0.32, "rgba(255,255,255,0.14)");
	run.addColorStop(0.62, "rgba(10,6,12,0)");
	run.addColorStop(1, "rgba(10,6,12,0.42)");
	return run;
}
export function figures(g: C) {
	const skin = "#d8d3ca";
	const stand = (x: number) => {
		oval(g, x, 0.018, 0.17, 0.018, brass);
		rect(g, x - 0.008, 0.02, 0.016, 0.5, brass);
	};
	const legs = (x: number, tone: string, wide: number) => {
		for (const s of [-1, 1]) {
			shape(g, tone, [
				[x + s * 0.004, 0.98],
				[x + s * 0.15, 0.98],
				[x + s * (0.1 + wide), 0.1],
				[x + s * 0.03, 0.1],
			]);
			shape(g, "#2a262a", [
				[x + s * 0.03, 0.03],
				[x + s * 0.13, 0.03],
				[x + s * 0.1, 0.11],
				[x + s * 0.035, 0.11],
			]);
		}
	};
	const arms = (x: number, tone: string, bent: boolean) => {
		for (const s of [-1, 1]) {
			const hand: Point =
				bent && s > 0 ? [x + 0.15, 1.08] : [x + s * 0.24, 0.86];
			path(g, tone, 0.092, [[x + s * 0.18, 1.45], [x + s * 0.255, 1.18], hand]);
			oval(g, hand[0], hand[1] - 0.04, 0.028, 0.045, skin);
		}
	};
	const neck = (x: number) => {
		rect(g, x - 0.035, 1.5, 0.07, 0.13, skin, 0.02);
		oval(g, x, 1.63, 0.037, 0.012, brass);
	};
	/** A body from the shoulders to `foot`, `flare` metres to either side there. */
	const body = (x: number, tone: string, foot: number, flare: number) => {
		const points: Point[] = [
			[x - 0.06, 1.54],
			[x - 0.16, 1.51],
			[x - 0.215, 1.43],
			[x - 0.15, 1.1],
			[x - flare, foot],
			[x + flare, foot],
			[x + 0.15, 1.1],
			[x + 0.215, 1.43],
			[x + 0.16, 1.51],
			[x + 0.06, 1.54],
		];
		shape(g, tone, points);
		shape(g, rounded(g, x, Math.max(0.21, flare)), points);
	};
	// A long pale coat over dark trousers, belted, a bag in its hand.
	let x = 0.5;
	stand(x);
	legs(x, "#33303a", 0.03);
	arms(x, "#c9b698", false);
	body(x, "#c9b698", 0.46, 0.25);
	path(g, "rgba(60,44,30,0.6)", 0.012, [
		[x + 0.03, 1.4],
		[x + 0.02, 0.48],
	]);
	path(g, "#a89272", 0.03, [
		[x - 0.08, 1.53],
		[x + 0.02, 1.26],
		[x + 0.09, 1.53],
	]);
	rect(g, x - 0.165, 1.08, 0.33, 0.045, "#8d7658");
	bag(g, x - 0.25, 0.54, 0.24, "#6a3440", 0);
	neck(x);
	// An evening gown that falls to the ground.
	x = 1.5;
	stand(x);
	arms(x, skin, false);
	body(x, "#5c2f45", 0.05, 0.34);
	for (const d of [-0.18, -0.07, 0.05, 0.17])
		path(g, "rgba(20,8,18,0.35)", 0.014, [
			[x + d * 0.5, 1.04],
			[x + d * 1.5, 0.07],
		]);
	shape(g, skin, [
		[x - 0.15, 1.52],
		[x + 0.15, 1.52],
		[x, 1.36],
	]);
	path(g, "#e2c88e", 0.012, [
		[x - 0.05, 1.53],
		[x, 1.43],
		[x + 0.05, 1.53],
	]);
	neck(x);
	// A dark suit over white.
	x = 2.5;
	stand(x);
	legs(x, "#34394a", 0.01);
	arms(x, "#3b4154", true);
	body(x, "#3b4154", 0.82, 0.19);
	shape(g, "#e9e6de", [
		[x - 0.06, 1.54],
		[x + 0.06, 1.54],
		[x, 1.2],
	]);
	path(g, "#6a3440", 0.022, [
		[x, 1.5],
		[x, 1.24],
	]);
	path(g, "rgba(255,255,255,0.22)", 0.016, [
		[x - 0.075, 1.53],
		[x, 1.18],
		[x + 0.075, 1.53],
	]);
	neck(x);
	// A short cape over a narrow skirt.
	x = 3.5;
	stand(x);
	for (const s of [-1, 1]) {
		path(g, skin, 0.055, [
			[x + s * 0.06, 0.5],
			[x + s * 0.055, 0.12],
		]);
		shape(g, "#2a262a", [
			[x + s * 0.02, 0.03],
			[x + s * 0.1, 0.03],
			[x + s * 0.085, 0.12],
			[x + s * 0.03, 0.12],
		]);
	}
	shape(g, "#2f3a3a", [
		[x - 0.14, 1.1],
		[x + 0.14, 1.1],
		[x + 0.125, 0.46],
		[x - 0.125, 0.46],
	]);
	body(x, "#8c9a90", 0.94, 0.31);
	path(g, "#d9b878", 0.016, [
		[x - 0.3, 0.955],
		[x + 0.3, 0.955],
	]);
	bag(g, x + 0.27, 0.56, 0.22, "#d6cab6", 1);
	neck(x);
}

/**
 * What such a house writes over its door: a few thin shapes far apart, which are no letters of anyone's.
 * Each within a square of one unit about its middle.
 */
const strokes: readonly ((g: C) => void)[] = [
	(g) => {
		g.arc(0, 0, 0.44, 0, Math.PI * 2);
		g.moveTo(0, -0.18);
		g.lineTo(0, 0.18);
	},
	(g) => {
		g.moveTo(-0.34, -0.45);
		g.lineTo(-0.34, 0.08);
		g.arc(0, 0.08, 0.34, Math.PI, 0, true);
		g.lineTo(0.34, -0.45);
		g.moveTo(0, -0.45);
		g.lineTo(0, 0);
	},
	(g) => {
		g.moveTo(-0.4, 0.45);
		g.lineTo(0.4, 0.45);
		g.moveTo(-0.32, 0.24);
		g.lineTo(0, -0.45);
		g.lineTo(0.32, 0.24);
	},
	(g) => {
		g.moveTo(-0.04, 0.45);
		g.arc(-0.04, 0, 0.45, Math.PI / 2, Math.PI * 1.5);
		g.moveTo(0.2, 0.45);
		g.lineTo(0.2, -0.45);
	},
	(g) => {
		g.moveTo(-0.32, 0.45);
		g.lineTo(-0.32, -0.45);
		g.moveTo(0.32, 0.45);
		g.lineTo(0.32, -0.45);
		g.moveTo(-0.14, 0.12);
		g.lineTo(0.14, -0.12);
	},
	(g) => {
		g.arc(0, 0.2, 0.25, 0, Math.PI * 2);
		g.moveTo(-0.36, -0.45);
		g.lineTo(0.36, -0.45);
		g.moveTo(0, -0.45);
		g.lineTo(0, -0.05);
	},
	(g) => {
		g.moveTo(-0.36, 0.45);
		g.quadraticCurveTo(0, 0.1, -0.36, -0.45);
		g.moveTo(0.36, 0.45);
		g.quadraticCurveTo(0, 0.1, 0.36, -0.45);
	},
];
export function names(g: C, r: Roll) {
	g.strokeStyle = "#ffffff";
	g.lineCap = "butt";
	for (let i = 0; i < 4; i++) {
		const count = 4 + (i % 3);
		const pitch = [0.5, 0.44, 0.42, 0.52][i]!;
		let last = -1;
		for (let k = 0; k < count; k++) {
			let which = Math.floor(r() * strokes.length);
			if (which === last) which = (which + 1) % strokes.length;
			last = which;
			g.save();
			g.translate(i * 3 + 1.5 + (k - (count - 1) / 2) * pitch, 0.1875);
			g.scale(0.29, 0.29);
			g.lineWidth = 0.085;
			g.beginPath();
			strokes[which]!(g);
			g.stroke();
			g.restore();
		}
	}
}
