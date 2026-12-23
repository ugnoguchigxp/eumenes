/**
 * What stands in the rooms: the counter, bench, seats and desk (3 m by 1.5 m, in the order of `Shop`),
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
	// A fluted face between two lines of light, a pale top with a round edge.
	rect(g, 0, 0, 3, 0.96, "#38424f");
	for (let x = 0; x < 3; x += 0.1) {
		rect(g, x, 0.12, 0.012, 0.72, "#262b35");
		rect(g, x + 0.03, 0.12, 0.03, 0.72, "rgba(210,226,240,0.1)");
	}
	rect(g, 0, 0, 3, 0.12, "#1f222a");
	rect(g, 0, 0.115, 3, 0.018, "#8fd0de");
	shines(g, 0, 0.115, 3, 0.018);
	rect(g, 0, 0.84, 3, 0.045, "#ffdcae");
	halo(g, 1.5, 0.82, 0.5, "#ffd098", 0.4);
	shines(g, 0, 0.84, 3, 0.045);
	rect(g, 0, 0.93, 3, 0.09, "#9da2a8", 0.03);
	for (const x of [0.3, 1.12, 2.5]) {
		g.fillStyle = "#c2c5c4";
		g.beginPath();
		g.ellipse(x, 1.12, 0.13, 0.1, 0, Math.PI, Math.PI * 2);
		g.fill();
		rect(g, x - 0.135, 1.112, 0.27, 0.014, "#5a6472");
		for (const [k, lean] of [-0.045, 0.035].entries()) {
			g.strokeStyle = "rgba(245,248,250,0.3)";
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
	// Sticks in a steel cup, two taps, a screen to order at.
	rect(g, 0.66, 1.02, 0.09, 0.14, "#9aa0a6", 0.012);
	for (let k = 0; k < 4; k++)
		path(g, "#2b2f39", 0.01, [
			[0.68 + k * 0.018, 1.15],
			[0.665 + k * 0.03, 1.29],
		]);
	for (const [x, tone] of [
		[1.66, "#8a4a40"],
		[1.78, "#3a3436"],
	] as const) {
		rect(g, x, 1.02, 0.08, 0.2, tone, 0.015);
		rect(g, x - 0.005, 1.21, 0.09, 0.045, "#d3d6d8", 0.012);
		rect(g, x + 0.012, 1.04, 0.014, 0.16, "rgba(255,255,255,0.4)");
	}
	rect(g, 2.12, 1.02, 0.12, 0.02, "#2b2f39", 0.008);
	rect(g, 2.17, 1.03, 0.02, 0.06, "#2b2f39");
	rect(g, 1.99, 1.07, 0.38, 0.27, "#1f222a", 0.02);
	rect(g, 2.01, 1.09, 0.34, 0.23, "#2f5a6a", 0.012);
	writing(g, 2.03, 1.24, 0.06, 3, "#f4e6cc", r);
	for (let i = 0; i < 3; i++)
		rect(g, 2.03, 1.11 + i * 0.038, 0.1 + r() * 0.16, 0.016, "#9ad4de");
	shines(g, 2.01, 1.09, 0.34, 0.23);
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

const clinic: Counter = (g) => {
	// Seats to wait on, seen from behind: three on one beam, a low table, one by itself.
	rect(g, 0.12, 0.33, 1.62, 0.05, "#8b9492");
	for (const x of [0.3, 1.5]) {
		rect(g, x, 0.03, 0.045, 0.32, "#8b9492");
		rect(g, x - 0.12, 0, 0.29, 0.035, "#6d7674", 0.015);
	}
	rect(g, 2.66, 0.03, 0.045, 0.34, "#8b9492");
	rect(g, 2.54, 0, 0.29, 0.035, "#6d7674", 0.015);
	for (const [x, tone, light] of [
		[0.1, "#6f9b97", "#8db5b0"],
		[0.65, "#6f9b97", "#8db5b0"],
		[1.2, "#b9a78c", "#d0bfa4"],
		[2.42, "#6f9b97", "#8db5b0"],
	] as const) {
		rect(g, x + 0.02, 0.37, 0.48, 0.09, "#59716f", 0.03);
		rect(g, x, 0.43, 0.52, 0.43, tone, 0.07);
		rect(g, x + 0.03, 0.8, 0.46, 0.035, light, 0.017);
		rect(g, x + 0.06, 0.5, 0.4, 0.012, "rgba(30,50,50,0.3)");
	}
	rect(g, 1.88, 0.36, 0.4, 0.035, "#c3ac8b", 0.012);
	rect(g, 2.06, 0.02, 0.035, 0.35, "#8b9492");
	rect(g, 1.95, 0, 0.26, 0.025, "#6d7674", 0.012);
	rect(g, 1.94, 0.395, 0.2, 0.02, "#e8e4d8");
	rect(g, 1.96, 0.415, 0.18, 0.018, "#a9bccb");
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
	rect(g, 0, 1.0, 3, 0.09, "#a39bab", 0.03);
	rect(g, 0.04, 0, 2.92, 0.09, "#22141c");
	writing(g, 1.17, 0.29, 0.2, 3, "#f0d0a0", r);
	// A terminal, a plate to lay one's hand on, and a vase.
	rect(g, 0.55, 1.09, 0.05, 0.07, "#26202a");
	rect(g, 0.36, 1.14, 0.44, 0.3, "#1c1822", 0.02);
	rect(g, 0.39, 1.17, 0.38, 0.24, "#3a2a68");
	for (let i = 0; i < 4; i++)
		rect(g, 0.42, 1.2 + i * 0.05, 0.1 + r() * 0.2, 0.018, "#f0b8ec");
	shines(g, 0.39, 1.17, 0.38, 0.24);
	rect(g, 1.38, 1.09, 0.24, 0.02, "#26202a", 0.008);
	rect(g, 1.42, 1.105, 0.16, 0.012, "#8fe0d0");
	shines(g, 1.42, 1.105, 0.16, 0.012);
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
	rect(g, 0.432, 0.02, 0.036, 0.66, "#8b9098");
	rect(g, 0.3, 0.235, 0.3, 0.022, "#4a4e58", 0.01);
	rect(g, 0.29, 0, 0.32, 0.03, "#33373f", 0.014);
	rect(g, 0.33, 0.655, 0.24, 0.04, "#33373f", 0.02);
	rect(g, 0.28, 0.69, 0.34, 0.014, "#ffdcae");
	rect(g, 0.27, 0.7, 0.36, 0.065, "#8b9097", 0.03);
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
