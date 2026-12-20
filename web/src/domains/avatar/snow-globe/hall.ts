import { gold, warm, white, W, H, R, G, TAU, rgba } from "./paint";
const { cos, sin, PI } = Math;
import type { Painter } from "./paint";
function room(brush: Painter) {
	brush.seed = 667;
	brush.rect(
		0,
		0,
		W,
		H,
		brush.gradient(0, 0, 0, 740, ["#060e20", "#112741", "#25435b", "#111b2a"]),
	);
	for (let n = -5; n <= 5; n++) {
		const x = 600 + 132 * n;
		brush.c.save();
		brush.c.beginPath();
		brush.c.arc(x, 196, 57, PI, TAU);
		brush.c.lineTo(x + 57, 634);
		brush.c.lineTo(x - 57, 634);
		brush.c.closePath();
		brush.c.fillStyle = brush.gradient(0, 140, 0, 636, [
			"#466680",
			"#1b344a",
			"#122337",
			"#583734",
		]);
		brush.c.fill();
		brush.c.clip();
		for (let i = 0; i < 100; i++)
			brush.dot(
				x + brush.rnd(-55, 55),
				brush.rnd(143, 605),
				brush.rnd(0.2, 1.15),
				rgba(white, brush.rnd(0.1, 0.48)),
			);
		for (let i = 0; i < 9; i++)
			brush.rect(x - 63 + i * 16, brush.rnd(443, 573), 17, 180, "#101b2b");
		for (let i = 0; i < 28; i++) {
			let y = brush.rnd(495, 602),
				u = x + brush.rnd(-60, 60);
			brush.aura(u, y, 9, warm, 0.36);
			brush.dot(u, y, 1.35, gold);
		}
		for (let k = -1; k <= 1; k++)
			brush.rect(x + k * 28 - 1.6, 131, 3.2, 500, "#101828");
		for (let k = 0; k < 5; k++)
			brush.rect(x - 60, 196 + k * 83, 120, 3, "#101828");
		brush.c.restore();
		for (let k = 0; k < 4; k++) {
			brush.c.beginPath();
			brush.c.arc(x, 196, 58 + k * 4, PI, TAU);
			brush.c.lineWidth = k % 2 ? 1 : 2;
			brush.c.strokeStyle = k === 2 ? "#8c6b4b" : "#0a1420";
			brush.c.stroke();
		}
		brush.rect(
			x + 56,
			196,
			20,
			450,
			brush.gradient(x + 56, 0, x + 76, 0, [
				"#091120",
				"#5a4240",
				"#2b2a36",
				"#080e1e",
			]),
		);
		brush.rect(x + 52, 189, 28, 8, "#915e39");
		brush.rect(x + 51, 611, 30, 28, "#2a2430");
	}
	for (let j = 0; j < 4; j++) {
		brush.c.beginPath();
		brush.c.ellipse(600, 508, 710 + j * 12, 520 + j * 11, 0, PI, TAU);
		brush.c.strokeStyle = j % 2 ? "#6a4f39" : "#111520";
		brush.c.lineWidth = j % 2 ? 1.3 : 7;
		brush.c.stroke();
	}
	for (const x of [115, 239, 961, 1085]) {
		const y = x === 115 || x === 1085 ? 184 : 82;
		brush.line(x, 0, x, y, 2, "#886843");
		brush.aura(x, y, 95, warm, 0.38);
		for (let i = -2; i <= 2; i++) {
			let d = i * 12,
				v = y + i * i * 4;
			brush.line(x + d, 0, x + d, v, 0.85, "#886843");
			brush.ellipse(x + d, v, 2.3, 10, "#ffe3a8");
			brush.aura(x + d, v, 20, warm, 0.47);
		}
	}
	brush.rect(
		0,
		628,
		W,
		H - 628,
		brush.gradient(0, 628, 0, H, ["#11141f", "#303140", "#141d2a"]),
	);
	for (let i = -17; i <= 17; i++)
		brush.line(600 + i * 61, 628, 600 + i * 165, 760, 0.8, "#070f1b");
	for (const y of [637, 656, 694, 750]) brush.line(0, y, W, y, 1, "#111323");
	for (let i = 0; i < 1400; i++) {
		const x = brush.pick([115, 239, 961, 1085, 600]) + brush.rnd(-52, 52);
		brush.rect(
			x,
			brush.rnd(637, 760),
			brush.rnd(2, 17),
			0.64,
			rgba(warm, brush.rand() * 0.12),
		);
	}
	for (const x of [25, 166, 302, 898, 1034, 1175]) {
		brush.rect(x, 578, 3, 77, "#91693d");
		brush.dot(x + 1, 578, 4, "#b28955");
	}
	brush.line(0, 588, W, 588, 3, "#765739");
	brush.line(0, 590, W, 590, 1.1, "#251c26");
	function visitor(x: number, y: number, h: number, col: string, side: number) {
		brush.c.save();
		brush.c.translate(x, y);
		brush.c.scale((side * h) / 100, h / 100);
		brush.ellipse(0, 1, 18, 2, "#101523");
		brush.line(-5, -37, -7, 0, 6, "#0b101b");
		brush.line(6, -37, 8, 0, 6, "#0b101b");
		brush.path(
			[-10, -74, -5, -83, 6, -82, 12, -70, 16, -24, -14, -24],
			col,
			"#121421",
			1.6,
		);
		brush.line(8, -73, 16, -51, 6, col);
		brush.line(15, -51, 18, -69, 5, col);
		brush.dot(18, -70, 2.8, "#1a1920");
		brush.ellipse(1, -90, 8, 10, "#121725");
		brush.path([6, -94, 12, -90, 7, -87], "#bd8665");
		brush.line(-8, -80, 9, -83, 3.2, "#cf9057");
		brush.line(10, -73, 15, -27, 1.2, "#ad7e6c");
		brush.c.restore();
	}
	visitor(204, 678, 95, "#251e29", 1);
	visitor(235, 680, 67, "#9a4530", 1);
	visitor(1032, 662, 88, "#142238", -1);
	for (let i = 0; i < 75; i++) {
		const x = brush.rand() * W,
			y = brush.rand() * 590;
		brush.dot(x, y, brush.rnd(1, 4), rgba(warm, brush.rnd(0.04, 0.21)));
	}
}
function pedestal(brush: Painter, outline: Path2D) {
	brush.ellipse(0, 700, 375, 49, "#040916aa");
	brush.ellipse(0, 704, 300, 37, "#070918");
	function band(y: number, w: number, h: number, colors: string[]) {
		const grad = brush.gradient(-w, 0, w, 0, colors),
			d = w * 0.094;
		// Only the solid bands count as part of the globe. The shadow is on the floor.
		outline.rect(-w, y, w * 2, h);
		for (const edge of [y, y + h]) {
			outline.moveTo(w, edge);
			outline.ellipse(0, edge, w, d, 0, 0, TAU);
		}
		brush.rect(-w, y, w * 2, h, grad);
		brush.ellipse(0, y + h, w, d, grad);
		brush.ellipse(0, y, w, d, "#201725");
		brush.c.beginPath();
		brush.c.ellipse(0, y, w, d, 0, 0, PI);
		brush.c.strokeStyle = "rgba(255,220,142,.5)";
		brush.c.lineWidth = 1;
		brush.c.stroke();
	}
	const brass = [
		"#442317",
		"#b17c44",
		"#ffdfa0",
		"#ab6032",
		"#5d3728",
		"#c68b53",
		"#e9ba73",
		"#5e351f",
	];
	const wood = [
		"#1b1220",
		"#57302b",
		"#8a4730",
		"#47242a",
		"#2b1623",
		"#582c26",
		"#6a3629",
		"#1c131e",
	];
	band(679, 272, 22, wood);
	band(678, 275, 7, brass);
	band(668, 266, 10, wood);
	band(657, 252, 12, brass);
	band(600, 247, 62, wood);
	brush.seed = 33;
	for (let i = 0; i < 98; i++) {
		brush.c.beginPath();
		brush.c.ellipse(
			0,
			brush.rnd(605, 659),
			245,
			23,
			0,
			brush.rnd(0, 0.9),
			brush.rnd(1.8, PI),
		);
		brush.c.strokeStyle = rgba(
			i % 2 ? "248,171,105" : "31,13,19",
			brush.rand() * 0.17,
		);
		brush.c.lineWidth = brush.rnd(0.4, 1.7);
		brush.c.stroke();
	}
	for (let i = -10; i <= 10; i++) {
		const a = i * 0.141,
			x = 245 * sin(a),
			y = 633 + 22 * cos(a);
		if (!i) continue;
		brush.star(x, y, 5 * cos(a) + 1, "#daa062");
		brush.dot(x, y - 10, 0.85, gold);
		brush.dot(x, y + 10, 0.85, gold);
	}
	band(597, 256, 10, brass);
	band(590, 252, 8, wood);
	band(587, 245, 5, brass);
	brush.ellipse(0, 654, 27, 27, "#321f21", "#db9e55", 2);
	brush.ellipse(0, 654, 23, 23, "#151e30", "#9b6836", 1);
	for (let i = 0; i < 6; i++) {
		brush.c.save();
		brush.c.translate(0, 654);
		brush.c.rotate((i * TAU) / 6);
		brush.line(0, 0, 0, 18, 1.6, "#ffcf87");
		for (const s of [-1, 1]) brush.line(0, 10, s * 4, 14, 1.4, "#ffcf87");
		brush.c.restore();
	}
}
function lensRim(brush: Painter) {
	const fresnel = brush.c.createRadialGradient(0, G, 217, 0, G, R);
	for (const [pos, co] of [
		[0, "rgba(176,224,255,0)"],
		[0.59, "rgba(153,215,250,.055)"],
		[0.84, "rgba(170,224,252,.22)"],
		[0.936, "rgba(14,34,59,.43)"],
		[0.982, "rgba(185,220,250,.45)"],
		[1, "rgba(242,250,255,.72)"],
	] as const)
		fresnel.addColorStop(pos, co);
	brush.dot(0, G, R, fresnel);
}
function lensGleam(brush: Painter) {
	function gleam(a: number, z: number, r: number, w: number, k: number) {
		brush.c.beginPath();
		for (let i = 0; i <= 60; i++) {
			const t = i / 60,
				b = a + (z - a) * t,
				rad = r - w * sin(t * PI);
			brush.c.lineTo(rad * cos(b), G + rad * sin(b));
		}
		for (let i = 60; i >= 0; i--) {
			const b = a + ((z - a) * i) / 60;
			brush.c.lineTo(r * cos(b), G + r * sin(b));
		}
		brush.fill(rgba(white, k));
	}
	gleam(3.23, 4.65, 315, 21, 0.21);
	gleam(3.31, 4.13, 319, 4, 0.55);
	gleam(4.12, 5.32, 328, 3.6, 0.72);
	gleam(-1.1, 0.24, 318, 6, 0.33);
	gleam(-0.72, 0.36, 307, 19, 0.14);
	gleam(0.06, 0.86, 326, 2, 0.5);
	gleam(2.43, 3.02, 327, 3, 0.43);
	for (const [a, b, d, e, u] of [
		[-192, 134, 59, 12, -0.62],
		[-252, 200, 21, 6, -0.97],
		[180, 101, 33, 4, 0.61],
	] as const) {
		brush.ellipse(a, b, d, e, rgba(white, 0.23), null, 0, u);
	}
	brush.aura(-182, 84, 53, white, 0.28);
	brush.aura(257, 164, 34, "255,209,166", 0.18);
}
export function materials(brush: Painter) {
	const outline = new Path2D();
	outline.arc(0, G, R, 0, TAU);
	const hall = brush.paintLayer(W, H, 1.5, () => room(brush));
	const plinth = brush.paintLayer(800, 220, 2, () => {
		brush.c.translate(400, -540);
		pedestal(brush, outline);
	});
	const glass = brush.paintLayer(672, 672, 2, () => {
		brush.c.translate(336, -16);
		lensRim(brush);
	});
	const gleam = brush.paintLayer(672, 672, 2, () => {
		brush.c.translate(336, -16);
		lensGleam(brush);
	});
	const vignette = brush.paintLayer(W, H, 1, () => {
		const edge = brush.c.createRadialGradient(590, 355, 218, 590, 355, 735);
		edge.addColorStop(0, "#06132700");
		edge.addColorStop(1, "#010b2175");
		brush.rect(0, 0, W, H, edge);
	});
	const grit = brush.paintLayer(W, H, 1, () => {
		let v = brush.c.createImageData(W, H);
		for (let i = 0; i < v.data.length; i += 4) {
			const a = brush.rand() < 0.5 ? 0 : 255;
			v.data[i] = v.data[i + 1] = v.data[i + 2] = a;
			v.data[i + 3] = brush.rand() * 10;
		}
		brush.c.putImageData(v, 0, 0);
	});

	return { hall, plinth, glass, gleam, vignette, grit, outline };
}
