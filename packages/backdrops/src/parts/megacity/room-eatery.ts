/** The eating house's two back walls: an arm at the stove under lit menus; bottles before fields of light. */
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
function bowls(g: C, x: number, y: number, n: number) {
	for (let i = 0; i < n; i++) {
		g.fillStyle = "#a4a8aa";
		g.beginPath();
		g.ellipse(x, y + 0.07 + i * 0.035, 0.1, 0.07, 0, Math.PI, Math.PI * 2);
		g.fill();
		rect(g, x - 0.1, y + 0.065 + i * 0.035, 0.2, 0.012, "#c9cac6");
	}
}
/** Broad fields of composite with dark joints, a line of light along each of `lines`. */
function panels(
	g: C,
	tone: string,
	joint: string,
	wide: number,
	lines: readonly (readonly [y: number, colour: string])[],
) {
	rect(g, 0, 0, 3, 3.2, tone);
	for (let x = 0; x <= 3; x += wide) {
		rect(g, x, 0, 0.014, 3.2, joint);
		rect(g, x + 0.014, 0, 0.01, 3.2, "rgba(255,255,255,0.12)");
	}
	for (const [y, colour] of lines) {
		halo(g, 1.5, y, 1.7, colour, 0.22);
		rect(g, 0, y, 3, 0.03, colour);
		shines(g, 0, y, 3, 0.03);
	}
}
/** A ring of light on a wire. */
function ring(g: C, x: number, y: number) {
	halo(g, x, y, 0.4, "#ffe0b0", 0.5);
	rect(g, x - 0.005, y, 0.01, 3.2 - y, "#23262e");
	oval(g, x, y + 0.012, 0.19, 0.045, "#2b2f39");
	oval(g, x, y - 0.006, 0.18, 0.036, "#ffeccb");
	oval(g, x, y - 0.002, 0.11, 0.018, "#6e6a68");
	shines(g, x - 0.19, y - 0.05, 0.38, 0.07);
}
export const eatery: readonly Wall[] = [
	(g, r) => {
		panels(g, "#4e535d", "#23262e", 0.75, [[2.2, "#ffdca4"]]);
		weather(g, r, 0.6);
		// Steel behind the stove.
		const steel = g.createLinearGradient(0, 0, 3, 0);
		for (const [at, tone] of [
			[0, "#474c55"],
			[0.3, "#6f757d"],
			[0.45, "#545a63"],
			[0.8, "#787e86"],
			[1, "#4c515a"],
		] as const)
			steel.addColorStop(at, tone);
		rect(g, 0, 0, 3, 1.5, steel);
		rect(g, 0, 1.49, 3, 0.02, "#33373f");
		for (const [i, x] of [0.1, 1.08, 2.06].entries())
			menu(g, x, 2.36 - (i % 2) * 0.02, 0.84, 0.56, r);
		// What goes into the bowls, in canisters on a rail.
		rect(g, 0.1, 2.02, 1.72, 0.05, "#2b2f39", 0.02);
		for (let i = 0; i < 10; i++) {
			const x = 0.14 + i * 0.17;
			rect(g, x, 1.72, 0.12, 0.32, "#aab4ba", 0.02);
			rect(
				g,
				x,
				1.72,
				0.12,
				0.14 + r() * 0.12,
				["#a08464", "#7d8f70", "#b4ada0"][i % 3]!,
				0.02,
			);
			rect(g, x + 0.015, 1.74, 0.018, 0.27, "rgba(255,255,255,0.4)");
			rect(g, x - 0.006, 2.02, 0.132, 0.05, "#d3d6d8", 0.012);
			rect(g, x + 0.035, 1.66, 0.05, 0.07, "#2b2f39", 0.012);
		}
		// An arm on its rail over the pot.
		rect(g, 1.96, 2.06, 0.98, 0.05, "#2b2f39", 0.01);
		rect(g, 2.12, 1.95, 0.24, 0.13, "#3a3f4a", 0.03);
		path(g, "#a9adb2", 0.09, [
			[2.24, 1.95],
			[2.66, 1.78],
		]);
		path(g, "#a9adb2", 0.065, [
			[2.66, 1.78],
			[2.5, 1.52],
		]);
		for (const [x, y, size] of [
			[2.66, 1.78, 0.07],
			[2.5, 1.52, 0.045],
		] as const) {
			oval(g, x, y, size, size, "#2b2f39");
			oval(g, x, y, size * 0.55, size * 0.55, "#8fd0de");
			oval(g, x, y, size * 0.38, size * 0.38, "#2b2f39");
		}
		path(g, "#c9cdd0", 0.02, [
			[2.5, 1.5],
			[2.47, 1.36],
		]);
		// The stove's glass, a pot, two steamers with round windows.
		rect(g, 0.1, 0.9, 2.8, 0.08, "#1f222a", 0.01);
		for (const x of [0.62, 2.44]) {
			rect(g, x - 0.24, 0.965, 0.48, 0.014, "#ffb27a");
			shines(g, x - 0.24, 0.965, 0.48, 0.014);
		}
		rect(g, 2.22, 0.99, 0.46, 0.38, "#a4aab0", 0.04);
		rect(g, 2.2, 1.35, 0.5, 0.04, "#dfe2e4", 0.015);
		rect(g, 2.29, 1.03, 0.06, 0.29, "rgba(255,255,255,0.5)");
		rect(g, 2.22, 1.05, 0.46, 0.012, "#ffcf98");
		bowls(g, 0.34, 0.985, 5);
		bowls(g, 0.6, 0.985, 4);
		bowls(g, 0.86, 0.985, 5);
		for (const x of [1.12, 1.62]) {
			rect(g, x, 0.98, 0.46, 0.46, "#8b9097", 0.07);
			oval(g, x + 0.2, 1.21, 0.15, 0.15, "#2b2f39");
			oval(g, x + 0.2, 1.21, 0.125, 0.125, "#e0a468");
			halo(g, x + 0.2, 1.21, 0.24, "#ffd08a", 0.6);
			shines(g, x + 0.075, 1.085, 0.25, 0.25);
			rect(g, x + 0.375, 1.14, 0.05, 0.16, "#2b2f39", 0.015);
			rect(g, x + 0.385, 1.26, 0.03, 0.012, "#8fd0de");
		}
		shade(g);
	},
	(g, r) => {
		panels(g, "#373c46", "#1b1e25", 0.5, [
			[2.78, "#ffdca4"],
			[0.84, "#8fd0de"],
		]);
		weather(g, r, 0.6);
		// Bottles on glass before fields of light, round at their corners.
		for (const [i, y] of [0.98, 1.42, 1.86].entries()) {
			const glow = g.createLinearGradient(0, y, 0, y + 0.38);
			glow.addColorStop(0, i % 2 ? "#7fa0ae" : "#bfa98a");
			glow.addColorStop(1, i % 2 ? "#3f5866" : "#6f5f4e");
			rect(g, 0.1, y - 0.02, 1.88, 0.42, "#23262e", 0.05);
			rect(g, 0.13, y + 0.01, 1.82, 0.36, glow, 0.035);
			shines(g, 0.13, y + 0.01, 1.82, 0.36);
			for (let x = 0.24; x < 1.88; x += 0.13 + r() * 0.03) {
				const h = 0.2 + r() * 0.09;
				const tone = pick(r, [
					"#4c6a5c",
					"#6a4a58",
					"#47627c",
					"#8a7a58",
					"#30343e",
				]);
				rect(g, x - 0.042, y + 0.03, 0.084, h * 0.78, tone, 0.012);
				rect(
					g,
					x - 0.02,
					y + 0.03 + h * 0.78,
					0.04,
					h * 0.22,
					"#d5d8da",
					0.006,
				);
				rect(g, x - 0.042, y + 0.03 + h * 0.3, 0.084, h * 0.16, "#e6e4dc");
				rect(g, x - 0.03, y + 0.045, 0.01, h * 0.66, "rgba(255,255,255,0.5)");
			}
			rect(g, 0.13, y + 0.012, 1.82, 0.02, "#dfe8ec");
		}
		// What is to be had, on upright strips of light.
		for (let i = 0; i < 3; i++) {
			const x = 2.14 + i * 0.27;
			rect(g, x - 0.02, 1.06, 0.23, 1.2, "#1f222a", 0.04);
			rect(g, x, 1.08, 0.19, 1.16, ["#5a4a7a", "#3f6a78", "#7a4a62"][i]!, 0.03);
			for (let k = 0; k < 5; k++)
				writing(g, x + 0.02, 2.04 - k * 0.2, 0.135, 1, "#f2ead8", r);
			shines(g, x, 1.08, 0.19, 1.16);
		}
		// The board across the top.
		rect(g, 0.08, 2.4, 2.84, 0.32, "#1f222a", 0.04);
		writing(g, 0.2, 2.46, 0.2, 5, "#ffd9a0", r);
		writing(g, 1.52, 2.5, 0.11, 8, "#9ad4de", r);
		shines(g, 0.1, 2.42, 2.8, 0.28);
		ring(g, 0.6, 2.98);
		ring(g, 2.4, 2.98);
		// A cold box with a glass door.
		rect(g, 2.1, 0.12, 0.8, 0.66, "#8b9097", 0.05);
		rect(g, 2.16, 0.18, 0.68, 0.5, "#6f93a2", 0.03);
		for (let i = 0; i < 6; i++)
			rect(g, 2.2 + i * 0.105, 0.2, 0.07, 0.24 + r() * 0.12, "#e4e6e6", 0.015);
		shines(g, 2.16, 0.18, 0.68, 0.5);
		shade(g);
	},
];
