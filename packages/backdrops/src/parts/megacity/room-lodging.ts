/** The lodging's two back walls: lockers by a window that is a screen; rows of sleeping capsules. */
import {
	halo,
	oval,
	path,
	rect,
	shade,
	shines,
	weather,
	writing,
	type Wall,
} from "./room-brush";

export const lodging: readonly Wall[] = [
	(g, r) => {
		rect(g, 0, 0, 3, 3.2, "#7a4670");
		weather(g, r);
		for (let x = 0; x < 3; x += 0.25) rect(g, x, 0, 0.012, 3.2, "#3a1e38");
		// Lockers, each with its mark and a light that tells whether it is taken.
		rect(g, 0.12, 0.96, 1.78, 1.68, "#241f2e", 0.06);
		for (let col = 0; col < 6; col++)
			for (let row = 0; row < 4; row++) {
				const x = 0.17 + col * 0.28;
				const y = 1.01 + row * 0.4;
				const taken = r() < 0.6;
				rect(g, x, y, 0.255, 0.37, taken ? "#8d8494" : "#a79fae", 0.035);
				rect(
					g,
					x + 0.02,
					y + 0.02,
					0.215,
					0.33,
					"rgba(255,255,255,0.1)",
					0.025,
				);
				writing(g, x + 0.035, y + 0.22, 0.09, 1, "#2f2838", r);
				rect(g, x + 0.05, y + 0.06, 0.155, 0.016, "#4a4256", 0.006);
				rect(
					g,
					x + 0.16,
					y + 0.27,
					0.055,
					0.018,
					taken ? "#e8a070" : "#8fe0d0",
					0.006,
				);
				shines(g, x + 0.16, y + 0.27, 0.055, 0.018);
			}
		rect(g, 0.14, 2.7, 1.74, 0.035, "#ff7ad0");
		halo(g, 1, 2.72, 1.1, "#ff5ac0", 0.45);
		shines(g, 0.14, 2.7, 1.74, 0.035);
		// A window that is a screen: hills and a sun, in three colours.
		rect(g, 2.06, 1.6, 0.82, 1.06, "#241f2e", 0.07);
		rect(g, 2.1, 1.64, 0.74, 0.98, "#4a3a70", 0.05);
		oval(g, 2.55, 2.28, 0.15, 0.15, "#f0b07a");
		for (const [y, tone] of [
			[2.04, "#8a4a78"],
			[1.9, "#54386a"],
		] as const) {
			g.fillStyle = tone;
			g.beginPath();
			g.moveTo(2.1, y);
			g.quadraticCurveTo(2.33, y + 0.24, 2.5, y);
			g.quadraticCurveTo(2.68, y + 0.15, 2.84, y - 0.02);
			g.lineTo(2.84, 1.68);
			g.lineTo(2.1, 1.68);
			g.fill();
		}
		shines(g, 2.1, 1.64, 0.74, 0.98);
		// A slim lamp bent over the desk.
		halo(g, 2.47, 1.24, 0.5, "#ffcf90", 0.7);
		path(g, "#cfc8d4", 0.02, [
			[2.7, 0.92],
			[2.7, 1.4],
			[2.36, 1.42],
		]);
		rect(g, 2.26, 1.4, 0.24, 0.022, "#ffe6bc", 0.008);
		shines(g, 2.26, 1.395, 0.24, 0.03);
		rect(g, 2.05, 0.62, 0.86, 0.3, "#5c3a4c", 0.02);
		rect(g, 0.14, 0.08, 1.74, 0.76, "#52304a", 0.02);
		for (let x = 0.22; x < 1.8; x += 0.42)
			rect(g, x, 0.16, 0.35, 0.6, "#683c58", 0.01);
		shade(g);
	},
	(g, r) => {
		rect(g, 0, 0, 3, 3.2, "#5a4262");
		weather(g, r);
		// Sleeping capsules in two rows, some lit within.
		for (let col = 0; col < 3; col++)
			for (let row = 0; row < 2; row++) {
				const x = 0.12 + col * 0.95;
				const y = 0.42 + row * 1.16;
				rect(g, x, y, 0.84, 1.02, "#d4c8d0", 0.16);
				rect(g, x + 0.06, y + 0.06, 0.72, 0.9, "#938696", 0.14);
				const on = r() < 0.55;
				const within = g.createLinearGradient(0, y + 0.14, 0, y + 0.74);
				within.addColorStop(0, on ? "#c87a3c" : "#241a2c");
				within.addColorStop(1, on ? "#ffd896" : "#3a2c48");
				rect(g, x + 0.13, y + 0.14, 0.58, 0.6, within, 0.12);
				if (on) {
					rect(g, x + 0.13, y + 0.14, 0.58, 0.17, "#a85a70", 0.05);
					rect(g, x + 0.19, y + 0.29, 0.22, 0.09, "#f4e8dc", 0.04);
					shines(g, x + 0.13, y + 0.14, 0.58, 0.6);
				} else
					path(g, "rgba(210,190,230,0.35)", 0.04, [
						[x + 0.22, y + 0.22],
						[x + 0.46, y + 0.64],
					]);
				writing(g, x + 0.14, y + 0.78, 0.13, 2, "#2c1e30", r);
				oval(g, x + 0.66, y + 0.85, 0.035, 0.035, on ? "#ff6ab8" : "#6af0c0");
				shines(g, x + 0.62, y + 0.81, 0.08, 0.08);
			}
		for (const x of [1.01, 1.96]) {
			rect(g, x, 0.3, 0.025, 2.4, "#ff7ad0");
			halo(g, x, 1.5, 0.5, "#ff5ac0", 0.3);
			shines(g, x, 0.3, 0.025, 2.4);
		}
		path(g, "#d8ccd4", 0.028, [
			[0.3, 0.1],
			[0.3, 1.62],
		]);
		for (let y = 0.3; y < 1.6; y += 0.22)
			path(g, "#d8ccd4", 0.022, [
				[0.18, y],
				[0.3, y],
			]);
		rect(g, 0.1, 2.74, 2.8, 0.24, "#2c1c34");
		writing(g, 0.95, 2.77, 0.18, 6, "#ff9adc", r);
		shines(g, 0.9, 2.74, 1.3, 0.24);
		shade(g);
	},
];
