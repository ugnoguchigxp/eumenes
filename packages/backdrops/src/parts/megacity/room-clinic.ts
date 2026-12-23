/** The clinic's two back walls: white cabinets by a chart of a body; a curtain, monitors and vials. */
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
	screen,
	type Wall,
} from "./room-brush";

/** A standing figure drawn in one line: nobody, a chart of a body. */
function figure(g: C, x: number, y: number, h: number, colour: string) {
	const at = (points: readonly (readonly [number, number])[]) =>
		points.map(([px, py]) => [x + px * h, y + py * h] as const);
	for (const side of [-1, 1]) {
		path(
			g,
			colour,
			0.018,
			at([
				[side * 0.035, 0.83],
				[side * 0.11, 0.79],
				[side * 0.15, 0.6],
				[side * 0.17, 0.43],
				[side * 0.13, 0.43],
				[side * 0.085, 0.66],
				[side * 0.07, 0.5],
				[side * 0.085, 0.27],
				[side * 0.075, 0.02],
				[side * 0.03, 0.02],
				[side * 0.02, 0.27],
				[0, 0.46],
			]),
		);
		for (let k = 0; k < 4; k++)
			path(
				g,
				colour,
				0.009,
				at([
					[0, 0.75 - k * 0.035],
					[side * 0.07, 0.73 - k * 0.04],
				]),
			);
	}
	g.strokeStyle = colour;
	g.lineWidth = 0.018;
	g.beginPath();
	g.ellipse(x, y + h * 0.91, h * 0.05, h * 0.072, 0, 0, 7);
	g.stroke();
	path(
		g,
		colour,
		0.012,
		at([
			[0, 0.83],
			[0, 0.5],
		]),
	);
}

export const clinic: readonly Wall[] = [
	(g, r) => {
		rect(g, 0, 0, 3, 3.2, "#96a9aa");
		weather(g, r, 0.8);
		for (let x = 0.3; x < 3; x += 0.6) rect(g, x, 0.95, 0.008, 2.25, "#6e8486");
		for (let y = 1.55; y < 3; y += 0.6) rect(g, 0, y, 3, 0.008, "#6e8486");
		rect(g, 0, 0, 3, 0.9, "#566c70");
		rect(g, 0, 0.9, 3, 0.05, "#3e6466");
		// White cabinets with glass doors.
		rect(g, 0.06, 1.12, 1.04, 1.52, "#e8ecea", 0.02);
		for (const x of [0.11, 0.6]) {
			rect(g, x, 1.18, 0.45, 1.4, "#8fb0b4", 0.01);
			for (const y of [1.2, 1.66, 2.12]) {
				rect(g, x, y, 0.45, 0.03, "#eef4f4");
				for (let at = x + 0.07; at < x + 0.4; at += 0.11) {
					const h = 0.12 + r() * 0.18;
					rect(
						g,
						at - 0.035,
						y + 0.03,
						0.07,
						h,
						pick(r, ["#f4f6f4", "#5aa0a4", "#d8b0a0", "#e8e4d8"]),
						0.02,
					);
					rect(g, at - 0.025, y + 0.03 + h, 0.05, 0.025, "#3a4a50");
				}
			}
			path(g, "rgba(255,255,255,0.5)", 0.05, [
				[x + 0.08, 1.35],
				[x + 0.34, 2.45],
			]);
		}
		screen(g, 1.34, 0.98, 1.1, 1.78, () => {
			for (let x = 1.45; x < 2.4; x += 0.16)
				rect(g, x, 0.98, 0.004, 1.78, "rgba(120,220,215,0.28)");
			for (let y = 1.1; y < 2.7; y += 0.16)
				rect(g, 1.34, y, 1.1, 0.004, "rgba(120,220,215,0.28)");
			figure(g, 1.77, 1.08, 1.55, "#b4fcf2");
			for (const [x, y] of [
				[1.77, 2.23],
				[1.86, 1.83],
			] as const) {
				g.strokeStyle = "#f2b06a";
				g.lineWidth = 0.016;
				g.beginPath();
				g.arc(x, y, 0.07, 0, 7);
				g.stroke();
				path(g, "#f2b06a", 0.01, [
					[x + 0.06, y + 0.04],
					[2.12, y + 0.14],
					[2.4, y + 0.14],
				]);
				writing(g, 2.12, y + 0.16, 0.07, 3, "#ffe0bc", r);
			}
			for (let i = 0; i < 5; i++)
				rect(g, 2.12, 1.14 + i * 0.09, 0.08 + r() * 0.2, 0.035, "#7ae0d8");
		});
		// A lit cross and two small charts.
		rect(g, 2.6, 2.26, 0.3, 0.1, "#6af0d8");
		rect(g, 2.7, 2.16, 0.1, 0.3, "#6af0d8");
		halo(g, 2.75, 2.31, 0.45, "#8afce8", 0.55);
		shines(g, 2.55, 2.1, 0.4, 0.42);
		for (const y of [1.34, 1.74]) {
			rect(g, 2.56, y, 0.36, 0.3, "#eef2f0");
			writing(g, 2.6, y + 0.2, 0.06, 4, "#2e4a54", r);
			for (let i = 0; i < 3; i++)
				rect(g, 2.6, y + 0.04 + i * 0.05, 0.12 + r() * 0.14, 0.016, "#6a8a90");
		}
		rect(g, 0.06, 0.08, 1.04, 0.8, "#dfe6e4", 0.02);
		for (const x of [0.11, 0.6]) rect(g, x, 0.14, 0.45, 0.66, "#b4c4c4", 0.01);
		rect(g, 0.2, 3.0, 2.6, 0.07, "#f2fffc", 0.02);
		shines(g, 0.2, 3.0, 2.6, 0.07);
		shade(g);
	},
	(g, r) => {
		rect(g, 0, 0, 3, 3.2, "#7e9498");
		weather(g, r, 0.8);
		for (let y = 0.3; y < 3.2; y += 0.24)
			rect(g, 1.35, y, 1.65, 0.007, "#5c7478");
		for (let x = 1.5; x < 3; x += 0.34) rect(g, x, 0.3, 0.007, 2.7, "#5c7478");
		// A curtain drawn half across.
		path(g, "#e8eeee", 0.035, [
			[0, 2.7],
			[1.3, 2.7],
		]);
		for (let i = 0; i < 10; i++) {
			const x = 0.04 + i * 0.11;
			const fold = g.createLinearGradient(x, 0, x + 0.115, 0);
			fold.addColorStop(0, "#3e7478");
			fold.addColorStop(0.45, "#80b4b4");
			fold.addColorStop(1, "#3e7478");
			rect(g, x, 0.14 + (i % 2) * 0.05, 0.115, 2.54, fold, 0.05);
		}
		screen(g, 1.5, 1.72, 0.66, 0.5, () => {
			for (let k = 0; k < 2; k++) {
				const y = 1.86 + k * 0.22;
				path(g, k ? "#f2d06a" : "#7af09a", 0.016, [
					[1.54, y],
					[1.66, y],
					[1.7, y + 0.12],
					[1.75, y - 0.07],
					[1.8, y],
					[1.92, y + 0.03],
					[2.0, y],
					[2.12, y],
				]);
			}
		});
		screen(g, 2.3, 1.42, 0.6, 0.82, () => {
			// A head from the side, only its outline and what is inside.
			g.strokeStyle = "#b4fcf2";
			g.lineWidth = 0.018;
			g.beginPath();
			g.moveTo(2.46, 1.46);
			g.bezierCurveTo(2.48, 1.64, 2.36, 1.72, 2.38, 1.9);
			g.bezierCurveTo(2.4, 2.18, 2.82, 2.22, 2.82, 1.9);
			g.lineTo(2.86, 1.8);
			g.lineTo(2.8, 1.76);
			g.bezierCurveTo(2.82, 1.62, 2.76, 1.58, 2.66, 1.62);
			g.lineTo(2.64, 1.46);
			g.stroke();
			for (let i = 0; i < 22; i++) {
				const x = 2.48 + r() * 0.26;
				const y = 1.84 + r() * 0.22;
				path(g, "#f0a0c8", 0.012, [
					[x, y],
					[x + (r() - 0.5) * 0.14, y + (r() - 0.5) * 0.1],
				]);
				oval(g, x, y, 0.014, 0.014, "#ffd0e4");
			}
		});
		board(g, 1.42, 1.3, 1.52);
		for (let x = 1.56; x < 2.86; x += 0.15) {
			const h = 0.1 + r() * 0.16;
			rect(
				g,
				x - 0.04,
				1.35,
				0.08,
				h,
				pick(r, ["#f4f6f4", "#4a98a0", "#a8d0d0", "#c89890"]),
				0.025,
			);
			rect(g, x - 0.02, 1.35 + h, 0.04, 0.03, "#3a4a50");
		}
		rect(g, 1.45, 0.08, 1.45, 1.0, "#e4eae8", 0.02);
		for (const x of [1.5, 1.98, 2.46]) {
			rect(g, x, 0.14, 0.4, 0.86, "#c4d2d0", 0.01);
			rect(g, x + 0.3, 0.55, 0.04, 0.16, "#4a6a70");
		}
		rect(g, 1.5, 2.42, 1.4, 0.06, "#7af0e0", 0.02);
		halo(g, 2.2, 2.45, 0.75, "#8afce8", 0.4);
		shines(g, 1.5, 2.42, 1.4, 0.06);
		rect(g, 1.6, 2.6, 0.9, 0.22, "#eef2f0");
		writing(g, 1.66, 2.65, 0.13, 5, "#2e5a64", r);
		shade(g);
	},
];
