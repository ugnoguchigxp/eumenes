/**
 * The pictures on the modelled things (./load.ts, `Stuff.picture`): menus, labels, screens, plates and
 * stickers on one sheet, drawn once. Places are counted from the upper left, 255 to a side, as
 * scripts/megacity/art.py has them. Nothing on it can be read. What is left clear shows nothing.
 */
import { drawIdeograph } from "../marks";
import { oval, path, rect, type C, type Roll } from "./room-brush";
import { rolls } from "./sign-brush";

const SIZE = 1024;

/** `n` marks in a row, `size` high, from the upper left. */
function marks(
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
function fade(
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
function glow(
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
function lines(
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

const broths = [
	["#c98a4a", "#8e4f2a"],
	["#9aa05c", "#5f6d36"],
	["#b9583f", "#7b2f28"],
] as const;
/** A bowl seen from above, round (x, y). */
function bowl(g: C, x: number, y: number, r: number, kind: number, roll: Roll) {
	const [light, dark] = broths[kind]!;
	oval(g, x, y, r, r, "#e6ddcd");
	oval(g, x, y, r * 0.93, r * 0.93, "#a34a40");
	oval(g, x, y, r * 0.89, r * 0.89, "#efe7d8");
	const soup = g.createRadialGradient(x, y, 0, x, y, r * 0.82);
	soup.addColorStop(0, light);
	soup.addColorStop(0.8, light);
	soup.addColorStop(1, dark);
	oval(g, x, y, r * 0.8, r * 0.8, soup);
	g.save();
	g.beginPath();
	g.arc(x, y, r * 0.78, 0, Math.PI * 2);
	g.clip();
	// Noodles, in swirls.
	for (let i = 0; i < 46; i++) {
		const a = roll() * 6.3;
		const d = roll() * r * 0.42;
		g.strokeStyle = i % 3 ? "rgba(240,214,150,0.75)" : "rgba(190,140,80,0.7)";
		g.lineWidth = r * 0.034;
		g.beginPath();
		g.ellipse(
			x + Math.cos(a) * d - r * 0.12,
			y + Math.sin(a) * d + r * 0.1,
			r * (0.18 + roll() * 0.34),
			r * (0.1 + roll() * 0.2),
			roll() * 3,
			roll() * 2,
			3 + roll() * 3,
		);
		g.stroke();
	}
	// An egg cut in half, slices of meat, greens, a sheet of weed.
	for (const [dx, dy, turn] of [
		[-0.4, -0.3, 0.5],
		[-0.12, -0.46, 0.1],
	] as const) {
		g.save();
		g.translate(x + dx * r, y + dy * r);
		g.rotate(turn);
		oval(g, 0, 0, r * 0.27, r * 0.19, "#8d5140");
		oval(g, 0, 0, r * 0.22, r * 0.14, "#b9806a");
		path(g, "rgba(240,214,196,0.8)", r * 0.03, [
			[-r * 0.14, -r * 0.02],
			[0, r * 0.03],
			[r * 0.14, -r * 0.02],
		]);
		g.restore();
	}
	oval(g, x + r * 0.36, y - r * 0.2, r * 0.23, r * 0.19, "#f2ebdc");
	oval(g, x + r * 0.37, y - r * 0.19, r * 0.12, r * 0.11, "#d99437");
	oval(g, x + r * 0.34, y - r * 0.23, r * 0.04, r * 0.03, "#f3cd86");
	for (let i = 0; i < 26; i++)
		oval(
			g,
			x + r * (0.08 + roll() * 0.5),
			y + r * (0.14 + roll() * 0.44),
			r * 0.045,
			r * 0.03,
			i % 3 ? "#6f9250" : "#b6cc88",
		);
	rect(g, x - r * 0.74, y + r * 0.12, r * 0.36, r * 0.44, "#26352c", r * 0.04);
	for (let i = 0; i < 14; i++)
		oval(
			g,
			x + (roll() - 0.5) * r * 1.4,
			y + (roll() - 0.5) * r * 1.4,
			r * 0.03,
			r * 0.03,
			"rgba(255,232,180,0.55)",
		);
	g.restore();
	g.strokeStyle = "rgba(255,255,255,0.5)";
	g.lineWidth = r * 0.03;
	g.beginPath();
	g.arc(x, y, r * 0.945, 3.6, 4.9);
	g.stroke();
}

const menu =
	(kind: number) =>
	(g: C, w: number, h: number): void => {
		const r = rolls(kind + 61);
		rect(
			g,
			0,
			0,
			w,
			h,
			fade(
				g,
				[0, 0],
				[w, h],
				...(
					[
						["#4a3a6c", "#2c2546"],
						["#33505a", "#1f323c"],
						["#5c3340", "#33202c"],
					] as const
				)[kind]!,
			),
		);
		glow(g, w * 0.36, h * 0.48, 26, "#f0bc80", 0.5);
		for (const lean of [0, 1])
			path(g, "#c49a68", 0.9, [
				[w * 0.5 + lean * 2.4, h * 0.94],
				[w * 0.66 + lean * 1.4, h * 0.06],
			]);
		bowl(g, w * 0.34, h * 0.5, h * 0.4, kind, r);
		marks(g, w * 0.7, h * 0.1, 8, 2, "#f2dcc0", r);
		marks(g, w * 0.7, h * 0.3, 4.6, 3, "#cfb8d8", r);
		lines(g, w * 0.7, h * 0.46, w * 0.24, 4, 3, "rgba(230,214,236,0.6)", r);
		rect(g, w * 0.7, h * 0.76, w * 0.24, h * 0.15, "#c9924e", 1.4);
		marks(g, w * 0.72, h * 0.785, 5, 3, "#2c2030", r);
	};

const labels = [
	["#a5544c", "#7c3a38", "#eadfcd"],
	["#4c7f8e", "#325a6c", "#e6e2d6"],
	["#c09a52", "#936c36", "#3a2c2c"],
	["#6d8a62", "#476448", "#eee6d2"],
	["#85618c", "#5b4166", "#f0dfe6"],
	["#d2cabb", "#a89f92", "#4a5a78"],
] as const;
const label =
	(kind: number) =>
	(g: C, w: number, h: number): void => {
		const r = rolls(kind + 81);
		const [light, dark, on] = labels[kind]!;
		rect(g, 0, 0, w, h, fade(g, [0, 0], [0, h], light, light, dark));
		if (kind % 3 === 0) {
			oval(g, w / 2, h * 0.44, 7, 7, on);
			marks(g, w / 2 - 5.4, h * 0.44 - 4.6, 9.4, 1, dark, r);
		} else if (kind % 3 === 1) {
			g.fillStyle = on;
			g.beginPath();
			g.moveTo(0, h * 0.7);
			g.bezierCurveTo(w * 0.3, h * 0.34, w * 0.6, h * 0.86, w, h * 0.42);
			g.lineTo(w, h * 0.6);
			g.bezierCurveTo(w * 0.6, h, w * 0.3, h * 0.52, 0, h * 0.84);
			g.fill();
			marks(g, w / 2 - 6, h * 0.12, 5.6, 2, on, r);
		} else {
			rect(g, 0, h * 0.24, w, h * 0.46, on);
			marks(g, w / 2 - 6.4, h * 0.3, 6, 2, light, r);
			lines(g, w / 2 - 5, h * 0.55, 10, 2, 1.8, dark, r);
		}
		lines(g, w * 0.3, h * 0.84, w * 0.4, 2, 1.8, on, r);
		rect(g, 0, 0, w, 1.2, "rgba(255,255,255,0.3)");
	};

const later = [
	["#d9b84e", "#b98a34", "#f4ecd2"],
	["#7ea25e", "#4c7446", "#f0f0dc"],
	["#e4e4de", "#b8c6d2", "#3f6a94"],
	["#2c2a30", "#1c1a20", "#c8a45c"],
	["#cf8650", "#a85c38", "#f6e8d4"],
	["#a84a4c", "#7a3036", "#f2e4dc"],
] as const;
/** Newer ones: a fruit, two tones side by side, a sweep across. */
const laterLabel =
	(kind: number) =>
	(g: C, w: number, h: number): void => {
		const r = rolls(kind + 101);
		const [light, dark, on] = later[kind]!;
		rect(g, 0, 0, w, h, fade(g, [0, 0], [0, h], light, dark));
		if (kind % 3 === 0) {
			oval(g, w / 2, h * 0.68, 6.4, 6.4, on);
			oval(g, w / 2 - 1.6, h * 0.62, 2, 1.6, "rgba(255,255,255,0.7)");
			marks(g, w / 2 - 6.6, h * 0.14, 6, 2, on, r);
		} else if (kind % 3 === 1) {
			rect(g, w * 0.5, 0, w * 0.5, h, dark);
			marks(g, w * 0.28, h * 0.1, 8, 1, on, r);
			marks(g, w * 0.28, h * 0.42, 8, 1, on, r);
			lines(g, w * 0.3, h * 0.78, w * 0.4, 2, 2, on, r);
		} else {
			g.fillStyle = on;
			g.beginPath();
			g.moveTo(0, h * 0.86);
			g.lineTo(w, h * 0.36);
			g.lineTo(w, h * 0.62);
			g.lineTo(0, h);
			g.fill();
			marks(g, w / 2 - 6.6, h * 0.16, 6, 2, on, r);
		}
	};

/** An advertisement on a machine: hills under the sun, a drink before them. */
function campaign(g: C, w: number, h: number) {
	const r = rolls(111);
	rect(g, 0, 0, w, h, fade(g, [0, 0], [0, h], "#dfe6e2", "#e8cfb4"));
	oval(g, w * 0.3, h * 0.42, 8, 8, "#dd9a64");
	for (const [colour, base, high] of [
		["#9ab4a4", 0.66, 0.34],
		["#6d9486", 0.8, 0.3],
	] as const) {
		g.fillStyle = colour;
		g.beginPath();
		g.moveTo(0, h);
		g.lineTo(0, h * base);
		g.bezierCurveTo(
			w * 0.25,
			h * (base - high),
			w * 0.45,
			h * (base + 0.2),
			w * 0.62,
			h * (base - 0.06),
		);
		g.bezierCurveTo(w * 0.8, h * (base - high), w * 0.9, h * base, w, h * 0.6);
		g.lineTo(w, h);
		g.fill();
	}
	rect(g, w * 0.12, h * 0.36, 8, h * 0.5, "#4f7f92", 2);
	rect(g, w * 0.12, h * 0.5, 8, h * 0.18, "#f0ece0");
	rect(g, w * 0.12 + 1.6, h * 0.26, 4.8, h * 0.12, "#4f7f92", 1);
	rect(g, w * 0.5, h * 0.12, w * 0.46, h * 0.44, "rgba(248,246,240,0.92)", 2);
	marks(g, w * 0.53, h * 0.17, 7, 3, "#a5546c", r);
	lines(g, w * 0.53, h * 0.43, w * 0.38, 1, 3, "#6a7480", r);
	rect(g, 0, h * 0.84, w, h * 0.16, "#a5546c");
	marks(g, w * 0.36, h * 0.86, 3.6, 8, "#f6eae4", r);
}

/** A cube in outline. */
function cube(g: C, x: number, y: number, r: number, colour: string) {
	const at = (i: number): readonly [number, number] => [
		x + Math.cos((i * Math.PI) / 3 + 0.5236) * r,
		y + Math.sin((i * Math.PI) / 3 + 0.5236) * r,
	];
	path(g, colour, r * 0.2, [0, 1, 2, 3, 4, 5, 0].map(at));
	for (const i of [1, 3, 5]) path(g, colour, r * 0.2, [[x, y], at(i)]);
}
function stripes(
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
function rubbed(g: C, w: number, h: number, n: number, r: Roll) {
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

/** The lit room behind a built-out room's window: a small cell with its screen, bunk and lines of light. */
function room(g: C, w: number, h: number) {
	const r = rolls(97);
	rect(g, 0, 0, w, h, fade(g, [0, 0], [w, h], "#8f98a2", "#5b6470"));
	for (let x = 0; x < w; x += 18) {
		rect(g, x, 0, 0.5, h, "rgba(30,34,44,0.5)");
		rect(g, x + 0.5, 0, 0.35, h, "rgba(255,255,255,0.14)");
	}
	rect(g, 0, h * 0.8, w, h * 0.2, "#3a3f4a");
	// Light in the ceiling's edge and along the floor.
	rect(g, 0, 1, w, 1.6, "#ffe9c4");
	glow(g, w * 0.4, 0, 46, "#ffdca4", 0.85);
	rect(g, 0, h * 0.79, w, 0.8, "#8fd0de");
	glow(g, w * 0.5, h * 0.8, 30, "#8fd0de", 0.35);
	// A wide screen on the wall.
	rect(g, 5, h * 0.2, 33, 20, "#20242e", 1.6);
	rect(
		g,
		6.4,
		h * 0.2 + 1.4,
		30.2,
		17.2,
		fade(g, [6, 0], [36, 20], "#3f7f94", "#6a5a8c"),
		0.8,
	);
	oval(g, 28, h * 0.2 + 8, 4.4, 4.4, "#e6b68a");
	path(g, "#cfe8ec", 0.6, [
		[8, h * 0.2 + 15],
		[13, h * 0.2 + 10],
		[17, h * 0.2 + 13],
		[23, h * 0.2 + 7],
	]);
	lines(g, 8.4, h * 0.2 + 3.4, 11, 3, 2, "#cfe8ec", r);
	// A bunk in its niche, round at the corners.
	rect(g, w * 0.5, h * 0.3, 29, h * 0.46, "#2c303c", 5);
	rect(g, w * 0.5 + 1.2, h * 0.3 + 1.2, 26.6, h * 0.46 - 2.4, "#767f8c", 4);
	rect(g, w * 0.5 + 3, h * 0.3 + 2.6, 23, 0.9, "#ffe2b4", 0.4);
	glow(g, w * 0.5 + 14, h * 0.36, 14, "#ffd9a0", 0.6);
	rect(g, w * 0.5 + 1.2, h * 0.62, 26.6, 6.4, "#c9ccd0", 2);
	rect(g, w * 0.5 + 2.4, h * 0.56, 8, 4.6, "#eceeee", 1.8);
	rect(g, w * 0.5 + 11, h * 0.61, 16.6, 5, "#8a5f7a", 1.6);
	// A shelf of pale boxes, a plant under its own lamp.
	rect(g, 5, h * 0.6, 24, 1, "#2c303c");
	for (const [x, wide, tall, tone] of [
		[6, 5, 6, "#b8bcc2"],
		[12, 3.6, 8, "#7fa0a8"],
		[17, 6, 4.4, "#a87c94"],
	] as const)
		rect(g, x, h * 0.6 - tall, wide, tall, tone, 0.8);
	rect(g, 31, h * 0.66, 6, 7.4, "#e2e4e4", 1.4);
	for (let i = 0; i < 13; i++) {
		const a = -1.57 + (r() - 0.5) * 2.2;
		const long = 6 + r() * 7;
		path(g, i % 2 ? "#4f7a5c" : "#6f9c72", 1.2, [
			[34, h * 0.66],
			[34 + Math.cos(a) * long * 0.6, h * 0.66 + Math.sin(a) * long * 0.9],
			[34 + Math.cos(a) * long, h * 0.66 + Math.sin(a) * long + 1.6],
		]);
	}
}

/** The board along a stall's canopy: marks in light on dark glass. */
function fascia(g: C, w: number, h: number) {
	const r = rolls(113);
	rect(g, 0, 0, w, h, "#1c2029");
	rect(g, 0, 0, w, 0.7, "#e8b478");
	rect(g, 0, h - 0.7, w, 0.7, "#e8b478");
	cube(g, 7, h / 2, 3.2, "#f0c890");
	marks(g, 14, 2, 7, 4, "#f4d6a8", r);
	marks(g, 52, 3.2, 4.4, 5, "#93ccd6", r);
	lines(g, 80, 3, 14, 3, 2, "#6f8f9a", r);
	for (let i = 0; i < 5; i++) {
		g.fillStyle = i < 3 ? "#e8b478" : "#6a5444";
		g.beginPath();
		const x = 104 + i * 4;
		g.moveTo(x, 2.6);
		g.lineTo(x + 3, h / 2);
		g.lineTo(x, h - 2.6);
		g.lineTo(x - 1.4, h - 2.6);
		g.lineTo(x + 1.6, h / 2);
		g.lineTo(x - 1.4, 2.6);
		g.fill();
	}
}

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
