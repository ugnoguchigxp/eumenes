/**
 * What stands in the rooms: the counter, bench, bed and desk (3 m by 1.5 m, in the order of `Shop`),
 * and two flat shapes (0.9 m by 1.8 m): a stool, a plant.
 */
import {
	type C,
	halo,
	oval,
	path,
	rect,
	type Roll,
	shines,
	writing,
} from "./room-brush";

type Counter = (g: C, r: Roll) => void;

const eatery: Counter = (g, r) => {
	rect(g, 0, 0, 3, 0.96, "#8a5a36");
	for (let x = 0; x < 3; x += 0.2) {
		rect(g, x, 0, 0.018, 0.96, "#3c2418");
		rect(g, x + 0.04, 0.05, 0.05, 0.84, "rgba(255,212,150,0.18)");
	}
	rect(g, 0, 0, 3, 0.12, "#2a1c1c");
	rect(g, 0, 0.82, 3, 0.05, "#ffd9a0");
	halo(g, 1.5, 0.8, 0.5, "#ffc878", 0.4);
	shines(g, 0, 0.82, 3, 0.05);
	rect(g, 0, 0.95, 3, 0.07, "#e4c49a");
	for (const x of [0.3, 1.12, 2.5]) {
		g.fillStyle = "#e8e0d0";
		g.beginPath();
		g.ellipse(x, 1.12, 0.13, 0.1, 0, Math.PI, Math.PI * 2);
		g.fill();
		rect(g, x - 0.14, 1.11, 0.28, 0.018, "#c0503a");
		for (const [k, lean] of [-0.045, 0.035].entries()) {
			g.strokeStyle = "rgba(255,245,230,0.3)";
			g.lineWidth = 0.022;
			g.beginPath();
			g.moveTo(x + lean, 1.15);
			g.bezierCurveTo(
				x + lean + 0.07,
				1.22,
				x + lean - 0.07,
				1.3,
				x + lean * 0.4 + k * 0.02,
				1.42,
			);
			g.stroke();
		}
	}
	rect(g, 0.66, 1.02, 0.1, 0.17, "#5c3a28", 0.015);
	for (let k = 0; k < 4; k++)
		path(g, "#d8b070", 0.012, [
			[0.68 + k * 0.02, 1.18],
			[0.66 + k * 0.035, 1.32],
		]);
	rect(g, 1.62, 1.02, 0.36, 0.22, "#8a9094", 0.06);
	rect(g, 1.6, 1.22, 0.4, 0.04, "#d8dcde", 0.02);
	oval(g, 1.8, 1.28, 0.04, 0.025, "#2c2a30");
	rect(g, 2.04, 1.05, 0.26, 0.34, "#1c1a24", 0.02);
	rect(g, 2.06, 1.08, 0.22, 0.29, "#4a3a78");
	writing(g, 2.08, 1.24, 0.07, 2, "#ffe0f4", r);
	for (let i = 0; i < 3; i++)
		rect(g, 2.08, 1.11 + i * 0.038, 0.08 + r() * 0.1, 0.016, "#8ae8f0");
	shines(g, 2.06, 1.08, 0.22, 0.29);
};

const workshop: Counter = (g, r) => {
	for (const x of [0.08, 1.32, 2.86]) rect(g, x, 0, 0.07, 0.86, "#33363e");
	rect(g, 0.08, 0.18, 2.85, 0.045, "#44484f");
	for (const [x, w, tone] of [
		[0.22, 0.5, "#a8432e"],
		[0.82, 0.36, "#b8862e"],
		[1.55, 0.62, "#3c6a74"],
	] as const) {
		rect(g, x, 0.22, w, 0.3, tone, 0.03);
		rect(g, x, 0.4, w, 0.025, "#d8d4cc");
		rect(g, x + w * 0.35, 0.52, w * 0.3, 0.05, "#26262c", 0.015);
	}
	rect(g, 0, 0.84, 3, 0.08, "#9a9ea6", 0.01);
	rect(g, 0, 0.9, 3, 0.02, "#d6dade");
	// A vice, a lamp on its arm, parts and a small screen.
	rect(g, 0.2, 0.92, 0.22, 0.12, "#3a5a80", 0.02);
	rect(g, 0.18, 1.02, 0.07, 0.11, "#2c2e36");
	rect(g, 0.37, 1.02, 0.07, 0.11, "#2c2e36");
	path(g, "#c8a040", 0.028, [
		[0.66, 0.92],
		[0.6, 1.22],
		[0.84, 1.38],
	]);
	g.fillStyle = "#c8a040";
	g.beginPath();
	g.moveTo(0.78, 1.42);
	g.lineTo(0.9, 1.44);
	g.lineTo(1.0, 1.28);
	g.lineTo(0.82, 1.3);
	g.fill();
	oval(g, 0.91, 1.29, 0.085, 0.028, "#fff6dc");
	halo(g, 0.95, 1.0, 0.28, "#fff0c8", 0.85);
	shines(g, 0.82, 1.26, 0.18, 0.06);
	for (let i = 0; i < 11; i++) {
		const x = 1.1 + r() * 0.8;
		rect(
			g,
			x,
			0.92,
			0.04 + r() * 0.11,
			0.025 + r() * 0.06,
			i % 3 ? "#777c86" : "#c8ccd2",
			0.012,
		);
	}
	path(g, "#aab0ba", 0.05, [
		[1.38, 0.95],
		[1.62, 1.04],
		[1.84, 0.96],
	]);
	oval(g, 1.62, 1.04, 0.04, 0.04, "#2a2a32");
	rect(g, 2.18, 0.92, 0.05, 0.1, "#26262c");
	rect(g, 2.0, 1.0, 0.56, 0.38, "#1a1a22", 0.02);
	rect(g, 2.03, 1.03, 0.5, 0.32, "#1c4a56");
	for (let i = 0; i < 6; i++)
		rect(g, 2.06, 1.07 + i * 0.045, 0.12 + r() * 0.3, 0.018, "#8cf0f4");
	shines(g, 2.03, 1.03, 0.5, 0.32);
};

const clinic: Counter = (g, r) => {
	// An examination bed with its pillow and drawers under it.
	for (const x of [0.24, 2.0]) rect(g, x, 0, 0.07, 0.5, "#aab4b8");
	rect(g, 0.55, 0.12, 1.1, 0.32, "#dce4e4", 0.02);
	for (const x of [0.62, 1.16]) rect(g, x, 0.27, 0.42, 0.04, "#5a7a80");
	rect(g, 0.16, 0.46, 2.04, 0.12, "#8a989e", 0.02);
	rect(g, 0.18, 0.56, 2.0, 0.18, "#6eacac", 0.07);
	rect(g, 0.22, 0.68, 1.92, 0.04, "#b4e0dc", 0.02);
	rect(g, 0.24, 0.72, 0.42, 0.13, "#eef4f2", 0.06);
	rect(g, 1.3, 0.66, 0.62, 0.09, "#e0eaea", 0.02);
	// A stand with a monitor, and one with a hanging bag.
	rect(g, 2.58, 0, 0.05, 1.05, "#8a949a");
	rect(g, 2.42, 0, 0.36, 0.05, "#8a949a");
	rect(g, 2.36, 1.0, 0.5, 0.36, "#1c2028", 0.03);
	rect(g, 2.39, 1.03, 0.44, 0.3, "#123a40");
	path(g, "#7af0b0", 0.014, [
		[2.41, 1.17],
		[2.53, 1.17],
		[2.56, 1.27],
		[2.6, 1.09],
		[2.64, 1.17],
		[2.81, 1.17],
	]);
	writing(g, 2.42, 1.25, 0.055, 3, "#d8fff0", r);
	shines(g, 2.39, 1.03, 0.44, 0.3);
	path(g, "#c4ccd0", 0.022, [
		[0.08, 0],
		[0.08, 1.46],
		[0.18, 1.46],
	]);
	rect(g, 0.12, 1.2, 0.12, 0.22, "#bfe8ec", 0.04);
	path(g, "#d8e8e8", 0.008, [
		[0.18, 1.2],
		[0.16, 0.9],
		[0.4, 0.78],
	]);
};

const lodging: Counter = (g, r) => {
	rect(g, 0.06, 0, 2.88, 1.04, "#5a344a", 0.03);
	for (let x = 0.16; x < 2.8; x += 0.56) {
		rect(g, x, 0.14, 0.48, 0.54, "#6c4058", 0.02);
		rect(g, x + 0.02, 0.64, 0.44, 0.02, "#966678");
	}
	rect(g, 0.06, 0.78, 2.88, 0.035, "#ff7ad0");
	halo(g, 1.5, 0.79, 0.5, "#ff5ac0", 0.5);
	shines(g, 0.06, 0.78, 2.88, 0.035);
	rect(g, 0, 1.0, 3, 0.09, "#d0a878", 0.015);
	rect(g, 0.04, 0, 2.92, 0.09, "#22141c");
	writing(g, 1.17, 0.29, 0.2, 3, "#f0d0a0", r);
	// A terminal, a bell and a vase.
	rect(g, 0.55, 1.09, 0.05, 0.07, "#26202a");
	rect(g, 0.36, 1.14, 0.44, 0.3, "#1c1822", 0.02);
	rect(g, 0.39, 1.17, 0.38, 0.24, "#3a2a68");
	for (let i = 0; i < 4; i++)
		rect(g, 0.42, 1.2 + i * 0.05, 0.1 + r() * 0.2, 0.018, "#f0b8ec");
	shines(g, 0.39, 1.17, 0.38, 0.24);
	g.fillStyle = "#e0b860";
	g.beginPath();
	g.ellipse(1.5, 1.09, 0.09, 0.09, 0, 0, Math.PI);
	g.fill();
	oval(g, 1.5, 1.19, 0.018, 0.018, "#e0b860");
	rect(g, 2.35, 1.09, 0.13, 0.19, "#6aa0a8", 0.05);
	for (let k = 0; k < 7; k++) {
		const x = 2.3 + r() * 0.24;
		path(g, "#4a6a4a", 0.012, [
			[2.415, 1.27],
			[x, 1.36 + r() * 0.1],
		]);
		oval(g, x, 1.38 + r() * 0.08, 0.035, 0.03, k % 2 ? "#e06a9a" : "#7a9a5a");
	}
};

export const roomCounters: readonly Counter[] = [
	eatery,
	workshop,
	clinic,
	lodging,
];

function stool(g: C) {
	for (const [from, to] of [
		[0.34, 0.28],
		[0.56, 0.62],
	] as const)
		path(g, "#4a4650", 0.035, [
			[from, 0.72],
			[to, 0],
		]);
	path(g, "#6a6670", 0.022, [
		[0.3, 0.26],
		[0.6, 0.26],
	]);
	rect(g, 0.27, 0.7, 0.36, 0.085, "#6e4634", 0.035);
	rect(g, 0.29, 0.765, 0.32, 0.02, "#c89870", 0.01);
}

export const roomCutouts: readonly ((g: C) => void)[] = [
	stool,
	(g) => {
		g.fillStyle = "#5a4a48";
		g.beginPath();
		g.moveTo(0.3, 0.4);
		g.lineTo(0.6, 0.4);
		g.lineTo(0.55, 0);
		g.lineTo(0.35, 0);
		g.fill();
		rect(g, 0.28, 0.38, 0.34, 0.05, "#8a766c", 0.015);
		for (let i = 0; i < 26; i++) {
			const a = i * 2.4;
			const up = 0.5 + ((i * 7) % 11) * 0.07;
			const x = 0.45 + Math.cos(a) * (0.08 + ((i * 3) % 5) * 0.045);
			path(g, "#2e3a2c", 0.012, [
				[0.45, 0.4],
				[x, up],
			]);
			g.fillStyle = i % 3 ? "#44603c" : "#63824e";
			g.beginPath();
			g.ellipse(x, up, 0.085, 0.038, a, 0, Math.PI * 2);
			g.fill();
		}
	},
];
