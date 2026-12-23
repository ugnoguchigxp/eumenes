/** The larger pictures on the modelled things, each filling its place on the sheet (./prop-art.ts). */
import { cube, fade, glow, lines, marks } from "./prop-brush";
import { oval, path, rect, type C, type Roll } from "./room-brush";
import { rolls } from "./sign-brush";

const broths = [
	["#c98a4a", "#8e4f2a"],
	["#9aa05c", "#5f6d36"],
	["#b9583f", "#7b2f28"],
] as const;

/** A bowl seen from above, round (x, y). */
export function bowl(
	g: C,
	x: number,
	y: number,
	r: number,
	kind: number,
	roll: Roll,
) {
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

export const menu =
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

export const labels = [
	["#a5544c", "#7c3a38", "#eadfcd"],
	["#4c7f8e", "#325a6c", "#e6e2d6"],
	["#c09a52", "#936c36", "#3a2c2c"],
	["#6d8a62", "#476448", "#eee6d2"],
	["#85618c", "#5b4166", "#f0dfe6"],
	["#d2cabb", "#a89f92", "#4a5a78"],
] as const;

export const label =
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

export const later = [
	["#d9b84e", "#b98a34", "#f4ecd2"],
	["#7ea25e", "#4c7446", "#f0f0dc"],
	["#e4e4de", "#b8c6d2", "#3f6a94"],
	["#2c2a30", "#1c1a20", "#c8a45c"],
	["#cf8650", "#a85c38", "#f6e8d4"],
	["#a84a4c", "#7a3036", "#f2e4dc"],
] as const;

/** Newer ones: a fruit, two tones side by side, a sweep across. */
export const laterLabel =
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
export function campaign(g: C, w: number, h: number) {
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

/** The lit room behind a built-out room's window: a small cell with its screen, bunk and lines of light. */
export function room(g: C, w: number, h: number) {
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
export function fascia(g: C, w: number, h: number) {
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
