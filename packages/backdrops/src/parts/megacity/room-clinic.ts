/**
 * The clinic's two back walls, as its waiting room has them: the desk one is received at under the
 * house's lit name, and the closed doors of the rooms beyond. What is done there no street sees.
 */
import {
	type C,
	halo,
	oval,
	path,
	pick,
	rect,
	type Roll,
	screen,
	shade,
	shines,
	type Wall,
	weather,
	writing,
} from "./room-brush";

const wood = "#b39c7e";
const teal = "#4f9a96";

/** Upright strips of pale wood. */
function slats(g: C, x: number, y: number, w: number, h: number) {
	rect(g, x, y, w, h, wood);
	for (let at = x; at < x + w - 0.02; at += 0.075) {
		rect(g, at, y, 0.02, h, "#8d785d");
		rect(g, at + 0.02, y, 0.01, h, "#c9b496");
	}
}
/** Whose turn it is: one large number that is none, and those that wait. */
function turns(g: C, r: Roll, x: number, y: number, w: number, h: number) {
	screen(g, x, y, w, h, () => {
		rect(g, x, y + h * 0.84, w, h * 0.16, "#5fb0aa");
		writing(g, x + w * 0.06, y + h * 0.3, h * 0.42, 1, "#f4fffb", r);
		for (let i = 0; i < 4; i++) {
			const up = y + h * (0.66 - i * 0.17);
			writing(g, x + w * 0.52, up, h * 0.11, 2, "#a8ded8", r);
			rect(g, x + w * 0.76, up + h * 0.03, w * 0.16, h * 0.04, "#6fb4b0");
		}
	});
}
/** A lit line where wall and ceiling meet. */
function cove(g: C) {
	rect(g, 0, 2.94, 3, 0.05, "#fff6e4");
	halo(g, 0.8, 2.94, 0.9, "#fff0d4", 0.35);
	halo(g, 2.2, 2.94, 0.9, "#fff0d4", 0.35);
	shines(g, 0, 2.94, 3, 0.05);
}

export const clinic: readonly Wall[] = [
	(g, r) => {
		rect(g, 0, 0, 3, 3.2, "#c6cbc5");
		weather(g, r, 0.35);
		slats(g, 0.12, 0.9, 1.96, 1.72);
		// The house's mark and name, lit from behind.
		halo(g, 0.52, 1.98, 0.5, "#e8fff8", 0.75);
		oval(g, 0.52, 1.98, 0.23, 0.23, "#f4faf6");
		rect(g, 0.475, 1.85, 0.09, 0.26, teal);
		rect(g, 0.39, 1.935, 0.26, 0.09, teal);
		writing(g, 0.86, 1.95, 0.2, 5, "#fbfffb", r);
		writing(g, 0.87, 1.78, 0.085, 9, "#5b4c3b", r);
		shines(g, 0.28, 1.74, 0.5, 0.48);
		shines(g, 0.86, 1.95, 1.14, 0.2);
		// The desk, its front in white and wood, a line of light along its foot.
		rect(g, 0.08, 0, 2.08, 0.1, "#565d5c");
		rect(g, 0.08, 0.1, 2.08, 0.9, "#e9ebe6", 0.02);
		slats(g, 1.36, 0.13, 0.76, 0.8);
		rect(g, 0.08, 0.1, 2.08, 0.022, "#c4fff2");
		shines(g, 0.08, 0.1, 2.08, 0.022);
		rect(g, 0.02, 0.97, 2.2, 0.07, "#f6f6f1", 0.02);
		// Two screens from behind, a dish for coins, a pump bottle, a small green thing.
		for (const x of [0.36, 1.36]) {
			rect(g, x + 0.17, 1.03, 0.06, 0.1, "#8b9290");
			rect(g, x, 1.1, 0.4, 0.26, "#dfe3e0", 0.02);
			rect(g, x + 0.17, 1.2, 0.06, 0.05, "#b4bbb8", 0.01);
		}
		rect(g, 0.94, 1.04, 0.22, 0.025, teal, 0.01);
		rect(g, 1.22, 1.04, 0.07, 0.13, "#f4f6f3", 0.015);
		path(g, "#7c8684", 0.014, [
			[1.255, 1.17],
			[1.255, 1.21],
			[1.21, 1.21],
		]);
		rect(g, 1.92, 1.04, 0.11, 0.09, "#efeee8", 0.015);
		for (let i = 0; i < 9; i++)
			oval(
				g,
				1.975 + (r() - 0.5) * 0.17,
				1.18 + r() * 0.12,
				0.04,
				0.026,
				i % 2 ? "#5d8258" : "#7ba06e",
			);
		turns(g, r, 2.32, 1.72, 0.56, 0.44);
		// Leaflets in their rack.
		rect(g, 2.34, 0.5, 0.52, 1.02, "#dfe1db", 0.015);
		for (let row = 0; row < 3; row++)
			for (let k = 0; k < 3; k++) {
				const [x, y] = [2.37 + k * 0.16, 0.55 + row * 0.32];
				rect(
					g,
					x,
					y,
					0.14,
					0.25,
					pick(r, ["#9ec4bd", "#e4d3ad", "#d5b3a6", "#f0efe9", "#a9bccb"]),
				);
				rect(g, x + 0.02, y + 0.17, 0.1, 0.03, "rgba(50,70,72,0.7)");
				rect(g, x - 0.005, y - 0.01, 0.15, 0.09, "#c5c9c3");
			}
		cove(g);
		shade(g);
	},
	(g, r) => {
		rect(g, 0, 0, 3, 3.2, "#c6cbc5");
		weather(g, r, 0.35);
		rect(g, 0, 0, 3, 0.09, "#8d9693");
		rect(g, 0, 0.8, 3, 0.07, wood);
		rect(g, 0, 0.865, 3, 0.012, "#d8c6a8");
		// Sliding doors on their rail, shut, each with its number and a lamp that says it is taken.
		for (const [i, x] of [0.14, 1.18].entries()) {
			rect(g, x - 0.05, 0, 1.0, 2.2, "#9aa19d");
			rect(g, x, 0, 0.9, 2.14, "#c0a98a");
			for (let k = 0; k < 14; k++)
				rect(
					g,
					x + r() * 0.88,
					0.02,
					0.006,
					2.1,
					k % 2 ? "rgba(90,66,40,0.16)" : "rgba(255,240,214,0.16)",
				);
			rect(g, x + 0.62, 0.95, 0.12, 0.98, "#e6f2ee", 0.02);
			shines(g, x + 0.62, 0.95, 0.12, 0.98);
			rect(g, x + 0.1, 0.72, 0.035, 0.72, "#dfe3e1", 0.015);
			oval(g, x + 0.36, 1.62, 0.13, 0.13, "#f3f5f0");
			writing(g, x + 0.27, 1.54, 0.16, 1, "#3e7b78", r);
			rect(g, x + 0.05, 2.26, 0.8, 0.17, i ? "#e2b77c" : "#8fd6c8", 0.02);
			writing(g, x + 0.22, 2.29, 0.11, 4, "#26423f", r);
			shines(g, x + 0.05, 2.26, 0.8, 0.17);
		}
		turns(g, r, 2.3, 1.62, 0.56, 0.44);
		// A stand with a pump bottle, and papers on the wall in even rows.
		rect(g, 2.52, 0, 0.12, 0.03, "#7c8684");
		rect(g, 2.565, 0.02, 0.03, 0.92, "#a5adaa");
		rect(g, 2.52, 0.94, 0.12, 0.16, "#f4f6f3", 0.02);
		for (const [x, tone] of [
			[2.3, "#eef0ea"],
			[2.62, "#dbe8e2"],
		] as const) {
			rect(g, x, 1.18, 0.25, 0.33, tone);
			writing(g, x + 0.03, 1.42, 0.055, 3, "#3e6b6a", r);
			for (let i = 0; i < 4; i++)
				rect(g, x + 0.03, 1.23 + i * 0.04, 0.1 + r() * 0.09, 0.012, "#8a9a97");
		}
		cove(g);
		shade(g);
	},
];
