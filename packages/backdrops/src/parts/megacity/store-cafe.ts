/** What a coffee shop is furnished with. In metres, up being up (./room-brush.ts). */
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

function cup(g: C, x: number, y: number, size: number, tone: string) {
	g.fillStyle = tone;
	g.beginPath();
	g.moveTo(x - size * 0.5, y + size);
	g.lineTo(x + size * 0.5, y + size);
	g.lineTo(x + size * 0.36, y);
	g.lineTo(x - size * 0.36, y);
	g.fill();
	rect(
		g,
		x - size * 0.54,
		y + size * 0.93,
		size * 1.08,
		size * 0.14,
		"#f2eee4",
		size * 0.04,
	);
	rect(
		g,
		x - size * 0.43,
		y + size * 0.32,
		size * 0.86,
		size * 0.34,
		"rgba(60,36,24,0.55)",
	);
}

/** Behind the bar: boards of light with what there is, cups on shelves, the machines. */
export function menu(g: C, r: Roll) {
	rect(g, 0, 0, 3, 3.2, "#3c3a3e");
	for (let x = 0; x < 3; x += 0.075)
		rect(g, x, 0, 0.02, 3.2, "rgba(0,0,0,0.32)");
	for (let i = 0; i < 3; i++) {
		const x = 0.06 + i * 0.98;
		rect(g, x, 2.06, 0.92, 0.72, "#1d1c20", 0.03);
		rect(g, x + 0.02, 2.08, 0.88, 0.68, i === 1 ? "#5a4034" : "#2f2c30", 0.02);
		writing(g, x + 0.08, 2.58, 0.12, 4, "#f4dcb4", r);
		if (i === 1) {
			cup(g, x + 0.62, 2.18, 0.3, "#c99a68");
			halo(g, x + 0.62, 2.36, 0.34, "#ffd9a0", 0.5);
		}
		for (let k = 0; k < 5; k++) {
			writing(g, x + 0.08, 2.46 - k * 0.08, 0.05, 6, "#d9cfc0", r);
			if (i !== 1) writing(g, x + 0.68, 2.46 - k * 0.08, 0.05, 2, "#e0a868", r);
		}
		shines(g, x + 0.02, 2.08, 0.88, 0.68);
	}
	for (const y of [1.5, 1.78]) {
		rect(g, 0.05, y - 0.025, 2.9, 0.025, "#b88a5c");
		rect(g, 0.05, y - 0.034, 2.9, 0.01, "#ffdca8");
		shines(g, 0.05, y - 0.034, 2.9, 0.01);
		for (let x = 0.14; x < 2.9; x += 0.13)
			if (r() < 0.8)
				cup(
					g,
					x,
					y,
					0.1 + r() * 0.05,
					pick(r, ["#e6e0d4", "#4a6a5c", "#c08a5c", "#2f2c30"]),
				);
	}
	rect(g, 0, 0, 3, 0.96, "#4c4a4e");
	rect(g, 0, 0.92, 3, 0.05, "#d8d2c8");
	// Two machines, grinders between them.
	for (const x of [0.25, 1.75]) {
		rect(g, x, 0.98, 0.86, 0.4, "#b4b8ba", 0.04);
		rect(g, x + 0.04, 1.26, 0.78, 0.09, "#2a2a30", 0.02);
		for (let k = 0; k < 3; k++) {
			oval(g, x + 0.16 + k * 0.27, 1.3, 0.02, 0.02, "#ffb070");
			rect(g, x + 0.11 + k * 0.27, 1.14, 0.1, 0.05, "#38363c", 0.01);
			cup(g, x + 0.16 + k * 0.27, 1.0, 0.07, "#f0ece2");
		}
		rect(g, x + 0.05, 1.02, 0.03, 0.22, "rgba(255,255,255,0.5)");
	}
	for (const x of [1.24, 1.46]) {
		rect(g, x, 0.98, 0.16, 0.3, "#2a2a30", 0.02);
		rect(g, x + 0.02, 1.28, 0.12, 0.17, "#7a5238", 0.02);
	}
}
/** Along the side: a long seat with cushions, a ring of light over it, a shelf of plants. */
export function lounge(g: C, r: Roll) {
	rect(g, 0, 0, 3, 3.2, "#6d665e");
	for (let x = 0; x < 3; x += 0.1)
		rect(g, x, 1.0, 0.03, 2.2, "rgba(30,22,18,0.35)");
	rect(g, 0, 2.7, 3, 0.03, "#ffdca8");
	shines(g, 0, 2.7, 3, 0.03);
	halo(g, 0.8, 1.8, 0.95, "#ffd49a", 0.6);
	g.strokeStyle = "#ffe8c4";
	g.lineWidth = 0.05;
	g.beginPath();
	g.arc(0.8, 1.82, 0.4, 0, Math.PI * 2);
	g.stroke();
	shines(g, 0.36, 1.38, 0.88, 0.88);
	rect(g, 1.6, 1.55, 1.2, 0.04, "#b88a5c");
	for (let i = 0; i < 4; i++) {
		const x = 1.74 + i * 0.3;
		rect(g, x - 0.06, 1.59, 0.12, 0.12, "#d8d2c8", 0.02);
		for (let k = 0; k < 9; k++) {
			const a = 0.4 + r() * 2.3;
			path(g, k % 2 ? "#4f6a4c" : "#6f8c62", 0.02, [
				[x, 1.7],
				[x + Math.cos(a) * 0.14, 1.7 + Math.sin(a) * (0.12 + r() * 0.14)],
			]);
		}
	}
	rect(g, 0, 0.42, 3, 0.62, "#5a4a44", 0.05);
	for (let x = 0; x < 3; x += 0.6)
		rect(g, x + 0.015, 0.44, 0.57, 0.58, "#7c6658", 0.05);
	rect(g, 0, 0.22, 3, 0.26, "#8f7462", 0.04);
	rect(g, 0, 0.04, 3, 0.18, "#2c2624");
	for (const [x, tone] of [
		[0.42, "#c08a5c"],
		[1.5, "#4a6a5c"],
		[2.3, "#d2c4ac"],
	] as const)
		rect(g, x, 0.47, 0.34, 0.32, tone, 0.06);
}
/** Two tables, each with two chairs, cut out. */
export function seats(g: C) {
	for (const [x, tone] of [
		[0.75, "#a87850"],
		[2.25, "#5a6e64"],
	] as const) {
		for (const s of [-1, 1]) {
			const at = x + s * 0.52;
			path(g, "#2c2a2e", 0.024, [
				[at - 0.16, 0],
				[at - 0.12, 0.44],
			]);
			path(g, "#2c2a2e", 0.024, [
				[at + 0.16, 0],
				[at + 0.12, 0.44],
			]);
			rect(g, at - 0.2, 0.43, 0.4, 0.06, tone, 0.03);
			g.strokeStyle = tone;
			g.lineWidth = 0.05;
			g.lineCap = "round";
			g.beginPath();
			g.moveTo(at + s * 0.18, 0.46);
			g.quadraticCurveTo(at + s * 0.24, 0.66, at + s * 0.21, 0.84);
			g.stroke();
		}
		oval(g, x, 0.02, 0.2, 0.02, "#2c2a2e");
		rect(g, x - 0.016, 0.02, 0.032, 0.7, "#2c2a2e");
		rect(g, x - 0.34, 0.7, 0.68, 0.035, "#d8cbb4", 0.014);
		cup(g, x - 0.14, 0.735, 0.08, "#f0ece2");
		cup(g, x + 0.13, 0.735, 0.08, "#f0ece2");
	}
}
/** The bar's front: a fluted foot, cakes and bread under lit glass. */
export function cakes(g: C, r: Roll) {
	rect(g, 0, 0, 3, 1.15, "#4c4a4e");
	for (let x = 0; x < 3; x += 0.06)
		rect(g, x, 0.06, 0.018, 0.44, "rgba(0,0,0,0.35)");
	rect(g, 0, 0.5, 3, 0.03, "#ffdca8");
	shines(g, 0, 0.5, 3, 0.03);
	rect(g, 0.03, 0.55, 2.94, 0.54, "#f0dcb8", 0.02);
	for (const y of [0.58, 0.83]) {
		rect(g, 0.03, y - 0.02, 2.94, 0.018, "#b8b0a4");
		for (let x = 0.1; x < 2.9; x += 0.17 + r() * 0.05) {
			const tone = pick(r, ["#c98a4c", "#7a4a34", "#e6d2b0", "#b8606a"]);
			const w = 0.1 + r() * 0.05;
			rect(g, x, y, w, 0.06 + r() * 0.06, tone, 0.025);
			rect(g, x + w * 0.1, y + 0.055, w * 0.8, 0.025, "#f6ead2", 0.01);
		}
	}
	shines(g, 0.03, 0.55, 2.94, 0.54);
	rect(g, 0, 1.09, 3, 0.06, "#e2dcd0", 0.01);
}
/** What stands on the board along the window, cut out: cups, a screen on its keys, a plant. */
export function cups(g: C) {
	for (const x of [0.2, 0.62, 1.9, 2.75]) cup(g, x, 0, 0.11, "#f0ece2");
	for (const x of [1.15, 2.35]) {
		rect(g, x - 0.17, 0, 0.34, 0.014, "#8a8e94", 0.005);
		rect(g, x - 0.16, 0.014, 0.32, 0.21, "#2a2a30", 0.012);
		rect(g, x - 0.05, 0.1, 0.1, 0.03, "#b4b8bc", 0.01);
	}
	rect(g, 1.6, 0, 0.09, 0.09, "#c08a5c", 0.01);
	for (let k = 0; k < 9; k++) {
		const a = 0.3 + k * 0.32;
		path(g, k % 2 ? "#4f6a4c" : "#7a9a6a", 0.016, [
			[1.645, 0.09],
			[1.645 + Math.cos(a) * 0.1, 0.09 + Math.sin(a) * 0.2],
		]);
	}
}
