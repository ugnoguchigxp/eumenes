/** The eating house's two back walls: the stove under its lit menus; bottles, a curtain and paper lamps. */
import {
	type C,
	halo,
	oval,
	path,
	rect,
	shade,
	shines,
	weather,
	writing,
	pick,
	board,
	jar,
	type Wall,
	type Roll,
} from "./room-brush";

/** A lit menu: a dish from above and its name. */
function menu(g: C, x: number, y: number, w: number, h: number, r: Roll) {
	rect(g, x - 0.03, y - 0.03, w + 0.06, h + 0.06, "#231a20", 0.02);
	const face = g.createLinearGradient(x, y, x, y + h);
	face.addColorStop(0, "#5b3a78");
	face.addColorStop(1, "#2e2650");
	rect(g, x, y, w, h, face);
	const cx = x + w / 2;
	const cy = y + h * 0.62;
	const radius = Math.min(w, h) * 0.3;
	oval(g, cx, cy, radius * 1.2, radius, "#e8e2d8");
	oval(
		g,
		cx,
		cy,
		radius,
		radius * 0.82,
		pick(r, ["#c98a3a", "#b85d34", "#d0a94e"]),
	);
	for (let i = 0; i < 9; i++)
		oval(
			g,
			cx + (r() - 0.5) * radius * 1.4,
			cy + (r() - 0.5) * radius,
			radius * (0.1 + r() * 0.16),
			radius * (0.08 + r() * 0.12),
			pick(r, ["#7c9a4a", "#a8402c", "#f0d890", "#efe6d0", "#5d3a22"]),
		);
	writing(
		g,
		x + 0.06,
		y + h * 0.14,
		h * 0.13,
		Math.floor(w / (h * 0.16)) - 1,
		"#f4ecf2",
		r,
	);
	rect(
		g,
		x + 0.06,
		y + h * 0.05,
		w * (0.35 + r() * 0.3),
		h * 0.04,
		"#e3a9d4",
		0.01,
	);
	shines(g, x, y, w, h);
}
function bowls(g: C, x: number, y: number, r: Roll) {
	const tone = pick(r, ["#e9e1d0", "#b8503a", "#4f7a80", "#d8c9a8"]);
	for (let i = 0; i < 2 + Math.floor(r() * 4); i++) {
		g.fillStyle = tone;
		g.beginPath();
		g.ellipse(x, y + 0.07 + i * 0.035, 0.1, 0.07, 0, Math.PI, Math.PI * 2);
		g.fill();
		rect(g, x - 0.1, y + 0.065 + i * 0.035, 0.2, 0.012, "#fff3df");
	}
}
export const eatery: readonly Wall[] = [
	(g, r) => {
		rect(g, 0, 0, 3, 3.2, "#9c6c46");
		weather(g, r);
		// White tiles behind the stove.
		rect(g, 0, 0, 3, 1.38, "#a89e8e");
		for (let x = 0; x <= 3; x += 0.15) rect(g, x, 0, 0.008, 1.38, "#8e8270");
		for (let y = 0.08; y < 1.38; y += 0.15) rect(g, 0, y, 3, 0.008, "#8e8270");
		rect(g, 0, 1.38, 3, 0.05, "#7a4c30");
		for (const [i, x] of [0.1, 1.08, 2.06].entries())
			menu(g, x, 2.3 - (i % 2) * 0.02, 0.84, 0.56, r);
		board(g, 0.08, 1.78, 1.6);
		for (let x = 0.24; x < 1.66; x += 0.24)
			if (r() < 0.55) bowls(g, x, 1.825, r);
			else jar(g, x, 1.825, r);
		path(g, "#4a3a36", 0.025, [
			[1.82, 2.14],
			[2.94, 2.14],
		]);
		for (let x = 1.92; x < 2.9; x += 0.19) {
			const long = 0.2 + r() * 0.2;
			path(g, "#d5d0ca", 0.022, [
				[x, 2.14],
				[x, 2.14 - long],
			]);
			if (r() < 0.6) oval(g, x, 2.1 - long, 0.065, 0.045, "#b9b4b0");
			else rect(g, x - 0.04, 1.98 - long, 0.08, 0.14, "#8c8682", 0.02);
		}
		// Steamers and a great pot on the stove, and a lit warmer.
		rect(g, 0.1, 0.78, 1.3, 0.22, "#4a4347");
		for (let i = 0; i < 4; i++) {
			rect(g, 0.2, 1 + i * 0.15, 0.46, 0.14, "#c79a5a", 0.02);
			rect(g, 0.2, 1.1 + i * 0.15, 0.46, 0.035, "#8c6434");
		}
		rect(g, 0.86, 1, 0.46, 0.4, "#9aa0a4", 0.05);
		rect(g, 0.83, 1.38, 0.52, 0.05, "#d8dcdc", 0.02);
		rect(g, 0.92, 1.03, 0.07, 0.32, "rgba(255,255,255,0.5)");
		rect(g, 1.85, 0.6, 1.0, 0.95, "#a9adaf", 0.03);
		rect(g, 1.92, 1.0, 0.86, 0.46, "#c8703a", 0.02);
		halo(g, 2.35, 1.2, 0.45, "#ffd08a", 0.9);
		for (let i = 0; i < 6; i++)
			oval(g, 2.05 + i * 0.12, 1.1 + (i % 2) * 0.04, 0.05, 0.035, "#f0c060");
		shines(g, 1.92, 1.0, 0.86, 0.46);
		shade(g);
	},
	(g, r) => {
		rect(g, 0, 0, 3, 3.2, "#8a5c38");
		for (let x = 0; x < 3; x += 0.19) {
			rect(g, x, 0, 0.016, 3.2, "#452a1c");
			rect(g, x + 0.03, 0, 0.05, 3.2, "rgba(255,214,160,0.12)");
		}
		weather(g, r);
		// Bottles before lit shelves.
		for (const y of [0.95, 1.38, 1.81]) {
			const glow = g.createLinearGradient(0, y, 0, y + 0.38);
			glow.addColorStop(0, "#f2bd6a");
			glow.addColorStop(1, "#8a5a34");
			rect(g, 0.16, y + 0.04, 1.78, 0.36, glow);
			shines(g, 0.16, y + 0.04, 1.78, 0.36);
			for (let x = 0.27; x < 1.9; x += 0.14 + r() * 0.04) {
				const h = 0.2 + r() * 0.12;
				const tone = pick(r, [
					"#35583c",
					"#6d2f28",
					"#2f4a62",
					"#8a6a2a",
					"#3a2a3c",
				]);
				rect(g, x - 0.045, y + 0.045, 0.09, h * 0.7, tone, 0.025);
				rect(g, x - 0.018, y + 0.045 + h * 0.66, 0.036, h * 0.34, tone, 0.01);
				rect(g, x - 0.035, y + 0.045 + h * 0.24, 0.07, h * 0.2, "#ecdcb8");
				rect(g, x - 0.03, y + 0.06, 0.012, h * 0.6, "rgba(255,255,255,0.45)");
			}
			board(g, 0.12, y, 1.86);
		}
		// Wooden tags with what is to be had.
		for (let i = 0; i < 5; i++) {
			const x = 2.08 + i * 0.17;
			rect(g, x, 1.18, 0.14, 0.8, "#d8b47c", 0.01);
			for (let k = 0; k < 4; k++)
				writing(g, x + 0.02, 1.8 - k * 0.15, 0.1, 1, "#3a2218", r);
		}
		// A short curtain across the top, and two paper lamps.
		for (let i = 0; i < 6; i++) {
			const x = 0.03 + i * 0.5;
			rect(g, x, 2.34 + (i % 2) * 0.015, 0.47, 0.54, "#9c3a30");
			writing(g, x + 0.09, 2.46, 0.27, 1, "#f2e2c4", r);
		}
		rect(g, 0, 2.86, 3, 0.06, "#3a2418");
		for (const x of [2.3, 2.72]) {
			halo(g, x, 2.16, 0.42, "#ffd08a", 0.7);
			oval(g, x, 2.16, 0.16, 0.21, "#f6cf8c");
			for (let k = -3; k <= 3; k++)
				rect(g, x - 0.155, 2.16 + k * 0.055, 0.31, 0.008, "#c48848");
			rect(g, x - 0.07, 2.35, 0.14, 0.04, "#33221c");
			rect(g, x - 0.07, 1.93, 0.14, 0.04, "#33221c");
			shines(g, x - 0.17, 1.95, 0.34, 0.42);
		}
		rect(g, 2.1, 0.4, 0.8, 0.62, "#c9c2b4", 0.03);
		rect(g, 2.16, 0.82, 0.68, 0.14, "#4a4044");
		shade(g);
	},
];
