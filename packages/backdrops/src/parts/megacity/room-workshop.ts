/** The workshop's two back walls: the board of tools and bins of parts; limbs hung up by a screen of an arm. */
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
	screen,
	type Wall,
} from "./room-brush";

/** A limb of metal hung up, in pieces over round joints. */
function limb(g: C, points: readonly (readonly [number, number])[]) {
	for (let i = 1; i < points.length; i++) {
		const a = points[i - 1]!;
		const b = points[i]!;
		path(g, "#4a4e58", 0.12 - i * 0.018, [a, b]);
		path(g, "#b9c0c8", 0.04 - i * 0.006, [a, b]);
	}
	for (const [x, y] of points) {
		oval(g, x, y, 0.05, 0.05, "#2a2a32");
		oval(g, x, y, 0.022, 0.022, "#d6dce0");
	}
}

export const workshop: readonly Wall[] = [
	(g, r) => {
		rect(g, 0, 0, 3, 3.2, "#767b84");
		weather(g, r, 1.4);
		// The board of tools.
		rect(g, 0.1, 0.95, 1.72, 1.55, "#b0906a", 0.02);
		for (let x = 0.18; x < 1.8; x += 0.1)
			for (let y = 1.02; y < 2.46; y += 0.1)
				oval(g, x, y, 0.011, 0.011, "#5c442c");
		const iron = "#2c2a32";
		for (let i = 0; i < 4; i++) {
			const x = 0.26 + i * 0.16;
			const long = 0.56 - i * 0.07;
			path(g, iron, 0.045, [
				[x, 2.32],
				[x, 2.32 - long],
			]);
			g.strokeStyle = iron;
			g.lineWidth = 0.035;
			g.beginPath();
			g.arc(x, 2.34, 0.048, 2.2, 1.0);
			g.stroke();
		}
		path(g, iron, 0.05, [
			[1.05, 2.3],
			[1.05, 1.82],
		]);
		rect(g, 0.93, 2.27, 0.25, 0.1, iron, 0.02);
		g.fillStyle = "#c8ccd0";
		g.beginPath();
		g.moveTo(1.3, 2.34);
		g.lineTo(1.44, 2.34);
		g.lineTo(1.72, 1.92);
		g.lineTo(1.66, 1.86);
		g.fill();
		rect(g, 1.2, 2.3, 0.18, 0.11, "#b8452e", 0.03);
		for (let i = 0; i < 6; i++) {
			const x = 0.24 + i * 0.1;
			rect(
				g,
				x,
				1.52,
				0.05,
				0.14,
				pick(r, ["#c8952c", "#2f7a86", "#a83a34"]),
				0.015,
			);
			rect(g, x + 0.017, 1.26, 0.016, 0.28, "#d2d6da");
		}
		for (const [x, y] of [
			[1.05, 1.34],
			[1.55, 1.42],
		] as const)
			for (let k = 0; k < 4; k++) {
				g.strokeStyle = k % 2 ? "#3a2f36" : "#1e1c24";
				g.lineWidth = 0.022;
				g.beginPath();
				g.ellipse(x, y - k * 0.008, 0.2 - k * 0.025, 0.17 - k * 0.022, 0, 0, 7);
				g.stroke();
			}
		// Bins of parts.
		for (let row = 0; row < 4; row++) {
			board(g, 1.98, 0.86 + row * 0.33, 0.96);
			for (let x = 2; x < 2.86; x += 0.235) {
				const tone = pick(r, [
					"#b8862e",
					"#2e6e7a",
					"#94352f",
					"#77767e",
					"#b8862e",
				]);
				rect(g, x, 0.91 + row * 0.33, 0.21, 0.18, tone, 0.015);
				rect(g, x + 0.04, 0.95 + row * 0.33, 0.13, 0.07, "#eee6d4");
				writing(g, x + 0.06, 0.955 + row * 0.33, 0.055, 1, "#2a2430", r);
			}
		}
		screen(g, 2.04, 2.28, 0.84, 0.46, () => {
			for (let k = 0; k < 3; k++)
				path(
					g,
					"#8ff0f8",
					0.014,
					Array.from(
						{ length: 24 },
						(_, i) =>
							[
								2.08 + i * 0.033,
								2.38 + k * 0.13 + Math.sin(i * (0.6 + k * 0.4)) * 0.064 * r(),
							] as const,
					),
				);
		});
		rect(g, 0.2, 2.72, 1.5, 0.07, "#f4fbff", 0.02);
		halo(g, 0.95, 2.62, 1.0, "#dff2ff", 0.6);
		shines(g, 0.2, 2.72, 1.5, 0.07);
		rect(g, 0.1, 0.1, 1.72, 0.62, "#3c4450", 0.02);
		for (let x = 0.18; x < 1.7; x += 0.42)
			rect(g, x, 0.48, 0.34, 0.04, "#c8ccd0");
		shade(g);
	},
	(g, r) => {
		rect(g, 0, 0, 3, 3.2, "#666070");
		weather(g, r, 1.4);
		screen(g, 1.45, 1.35, 1.42, 1.15, () => {
			const line = "#9cf4fa";
			for (let y = 1.45; y < 2.5; y += 0.13)
				rect(g, 1.45, y, 1.42, 0.004, "rgba(140,234,240,0.3)");
			const arm: readonly (readonly [number, number])[] = [
				[1.64, 1.55],
				[1.98, 2.02],
				[2.42, 1.9],
				[2.66, 2.14],
			];
			path(g, line, 0.12, arm);
			path(g, "#173c48", 0.085, arm);
			for (const [x, y] of arm) {
				g.strokeStyle = line;
				g.lineWidth = 0.016;
				g.beginPath();
				g.arc(x, y, 0.085, 0, 7);
				g.stroke();
			}
			for (const d of [-0.06, 0, 0.06])
				path(g, line, 0.022, [
					[2.66, 2.14],
					[2.8, 2.24 + d],
				]);
			for (let i = 0; i < 5; i++)
				rect(g, 2.36, 1.45 + i * 0.07, 0.14 + r() * 0.3, 0.025, line);
			writing(g, 1.52, 2.32, 0.11, 4, "#e8fbff", r);
		});
		path(g, "#2a2830", 0.06, [
			[0.05, 2.72],
			[1.35, 2.72],
		]);
		limb(g, [
			[0.22, 2.7],
			[0.26, 2.14],
			[0.2, 1.66],
			[0.24, 1.42],
		]);
		limb(g, [
			[0.66, 2.7],
			[0.6, 2.2],
			[0.7, 1.78],
			[0.66, 1.52],
		]);
		limb(g, [
			[1.08, 2.7],
			[1.14, 2.28],
			[1.04, 1.96],
		]);
		for (const [x, y] of [
			[0.24, 1.42],
			[0.66, 1.52],
			[1.04, 1.96],
		] as const)
			for (const d of [-0.07, 0, 0.07])
				path(g, "#c0c6ce", 0.018, [
					[x, y],
					[x + d, y - 0.15],
				]);
		for (let row = 0; row < 3; row++)
			for (let col = 0; col < 6; col++) {
				rect(
					g,
					0.1 + col * 0.47,
					0.12 + row * 0.35,
					0.44,
					0.32,
					row === 2 && col % 2 ? "#b07c2c" : "#555c6a",
					0.015,
				);
				rect(g, 0.24 + col * 0.47, 0.34 + row * 0.35, 0.16, 0.03, "#d8dce0");
			}
		rect(g, 0.1, 1.17, 2.82, 0.06, "#8a8e96");
		for (let x = 0.2; x < 1.3; x += 0.2) jar(g, x, 1.23, r);
		rect(g, 1.6, 2.72, 1.1, 0.06, "#f4fbff", 0.02);
		halo(g, 2.15, 2.65, 0.85, "#e0f0ff", 0.55);
		shines(g, 1.6, 2.72, 1.1, 0.06);
		shade(g);
	},
];
