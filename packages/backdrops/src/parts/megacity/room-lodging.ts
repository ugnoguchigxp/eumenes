/** The lodging's two back walls: the rack of keys by a framed picture; rows of sleeping capsules. */
import {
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
} from "./room-brush";

export const lodging: readonly Wall[] = [
	(g, r) => {
		rect(g, 0, 0, 3, 3.2, "#7a4670");
		weather(g, r);
		for (let x = 0; x < 3; x += 0.25) rect(g, x, 0, 0.012, 3.2, "#3a1e38");
		// The rack of keys: cubbies with a mark over each row.
		rect(g, 0.14, 0.98, 1.74, 1.66, "#b8845a", 0.02);
		for (let col = 0; col < 6; col++)
			for (let row = 0; row < 4; row++) {
				const x = 0.19 + col * 0.28;
				const y = 1.02 + row * 0.4;
				rect(g, x, y, 0.24, 0.3, "#3a2228");
				writing(g, x + 0.07, y + 0.31, 0.075, 1, "#f4dcb4", r);
				if (r() < 0.7) {
					path(g, "#d8b060", 0.012, [
						[x + 0.08, y + 0.3],
						[x + 0.08, y + 0.18],
					]);
					rect(
						g,
						x + 0.045,
						y + 0.08,
						0.07,
						0.11,
						pick(r, ["#e0b04c", "#d8d0c4", "#c05a50"]),
						0.02,
					);
				}
				if (r() < 0.35)
					rect(g, x + 0.12, y + 0.02, 0.1, 0.17, "#e8e0d0", 0.005);
			}
		rect(g, 0.14, 2.7, 1.74, 0.035, "#ff7ad0");
		halo(g, 1, 2.72, 1.1, "#ff5ac0", 0.45);
		shines(g, 0.14, 2.7, 1.74, 0.035);
		// A framed picture: hills and a sun, in three colours.
		rect(g, 2.1, 1.66, 0.74, 0.96, "#d8b47c");
		rect(g, 2.15, 1.71, 0.64, 0.86, "#3c2a58");
		oval(g, 2.55, 2.24, 0.14, 0.14, "#f0a05a");
		for (const [y, tone] of [
			[2.04, "#8a3a70"],
			[1.9, "#4e2a5c"],
		] as const) {
			g.fillStyle = tone;
			g.beginPath();
			g.moveTo(2.15, y);
			g.quadraticCurveTo(2.35, y + 0.22, 2.5, y);
			g.quadraticCurveTo(2.66, y + 0.14, 2.79, y - 0.02);
			g.lineTo(2.79, 1.71);
			g.lineTo(2.15, 1.71);
			g.fill();
		}
		halo(g, 2.47, 1.2, 0.55, "#ffcf90", 0.75);
		g.fillStyle = "#f2cc8e";
		g.beginPath();
		g.moveTo(2.32, 1.22);
		g.lineTo(2.62, 1.22);
		g.lineTo(2.55, 1.46);
		g.lineTo(2.39, 1.46);
		g.fill();
		shines(g, 2.3, 1.22, 0.34, 0.25);
		rect(g, 2.455, 0.9, 0.03, 0.32, "#2a1a20");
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
