/**
 * Six more of the advertisements' pictures, on a sheet of their own: a tall drink, a carp, a robot's
 * head, a jellyfish, a stacked bun and a flower.
 */
import {
	ART_HEIGHT,
	ART_WIDTH,
	type C,
	disc,
	grey,
	ground,
	ring,
	type Roll,
	rolls,
	soft,
	stroke,
	TAU,
} from "./sign-brush";

/** A closed shape filled with `style`. */
function shape(g: C, style: string | CanvasGradient, path: () => void) {
	g.fillStyle = style;
	g.beginPath();
	path();
	g.closePath();
	g.fill();
}
function across(g: C, from: number, to: number, stops: readonly number[]) {
	const fade = g.createLinearGradient(from, 0, to, 0);
	stops.forEach((v, i) => fade.addColorStop(i / (stops.length - 1), grey(v)));
	return fade;
}
function down(g: C, from: number, to: number, stops: readonly number[]) {
	const fade = g.createLinearGradient(0, from, 0, to);
	stops.forEach((v, i) => fade.addColorStop(i / (stops.length - 1), grey(v)));
	return fade;
}

/** A tall glass with ice, a slice on its rim, and bubbles. */
function drink(g: C, r: Roll) {
	ground(g, 0.08, 0.4);
	soft(g, 0, 10, 230, 0.8, 0.5);
	const wall = (y: number) => 62 + (y + 120) * -0.09;
	const side = (y: number, end: number) => [end * wall(y), y] as const;
	shape(g, across(g, -64, 64, [0.35, 0.72, 0.5, 0.42, 0.66, 0.3]), () => {
		g.moveTo(...side(-86, -1));
		g.lineTo(...side(-86, 1));
		g.lineTo(...side(142, 1));
		g.quadraticCurveTo(0, 156, ...side(142, -1));
	});
	shape(g, down(g, -20, 150, [0, 0.55]), () => {
		g.moveTo(...side(40, -1));
		g.lineTo(...side(40, 1));
		g.lineTo(...side(142, 1));
		g.quadraticCurveTo(0, 156, ...side(142, -1));
	});
	for (const [x, y, a, size] of [
		[-22, -62, 0.3, 40],
		[20, -44, -0.25, 42],
		[-14, -14, -0.5, 38],
		[22, 6, 0.4, 34],
	] as const) {
		g.save();
		g.translate(x, y);
		g.rotate(a);
		g.fillStyle = grey(0.92, 0.45);
		g.beginPath();
		g.roundRect(-size / 2, -size / 2, size, size, 7);
		g.fill();
		g.strokeStyle = grey(1, 0.85);
		g.lineWidth = 2.5;
		g.stroke();
		g.fillStyle = grey(1, 0.7);
		g.fillRect(-size * 0.32, -size * 0.34, size * 0.4, 4);
		g.restore();
	}
	for (let i = 0; i < 46; i++)
		disc(g, (r() - 0.5) * 92, 136 - r() * 200, 1 + r() * 2.6, grey(1, 0.75));
	// The glass itself: its rim, its edges and the long lights in it.
	for (const end of [-1, 1])
		stroke(g, grey(0.95, 0.9), 4, () => {
			g.moveTo(...side(-124, end));
			g.lineTo(...side(146, end));
		});
	g.strokeStyle = grey(1);
	g.lineWidth = 4;
	g.beginPath();
	g.ellipse(0, -124, 62, 9, 0, 0, TAU);
	g.stroke();
	g.fillStyle = grey(1, 0.65);
	g.fillRect(-46, -112, 7, 226);
	g.fillRect(-34, -100, 3, 150);
	// A slice of fruit and the straw.
	g.save();
	g.translate(64, -122);
	disc(g, 0, 0, 38, grey(0.96));
	disc(g, 0, 0, 33, grey(0.62));
	for (let i = 0; i < 9; i++) {
		g.rotate(TAU / 9);
		shape(g, grey(0.88), () => {
			g.moveTo(0, -4);
			g.lineTo(8, -28);
			g.quadraticCurveTo(0, -33, -8, -28);
		});
	}
	g.restore();
	stroke(g, grey(1), 9, () => {
		g.moveTo(-8, 60);
		g.lineTo(-44, -168);
	});
	stroke(g, grey(0.3), 9, () => {
		for (let y = -160; y < 40; y += 26) {
			g.moveTo(-43 + (y + 168) * 0.158, y);
			g.lineTo(-43 + (y + 178) * 0.158, y + 10);
		}
	});
	for (let i = 0; i < 26; i++) {
		const end = r() < 0.5 ? -1 : 1;
		disc(
			g,
			end * (74 + r() * 130),
			-150 + r() * 300,
			1 + r() * 4,
			grey(0.9, 0.35),
		);
	}
}

/** A carp seen from above, its scales and long fins, and rings on the water. */
function carp(g: C, r: Roll) {
	ground(g, 0.05, 0.2);
	for (const [x, y, size] of [
		[-150, -70, 90],
		[165, 80, 70],
		[70, -110, 50],
	] as const)
		for (let k = 1; k <= 3; k++)
			ring(g, x, y, (size * k) / 3, 2.4, grey(0.6, 0.55 - k * 0.12));
	/** Its backbone, from the nose to the tail's root. */
	const spine = (t: number) =>
		[150 - 270 * t, -46 + 118 * Math.sin(t * 2.7) - 40 * t] as const;
	const way = (t: number) => {
		const [a, b] = [spine(t - 0.01), spine(t + 0.01)];
		return Math.atan2(b[1] - a[1], b[0] - a[0]);
	};
	const thick = (t: number) =>
		47 * Math.sin(Math.PI * (0.05 + 0.9 * t) ** 0.62);
	const edge = (t: number, end: number) => {
		const [x, y] = spine(t);
		const a = way(t);
		return [
			x - Math.sin(a) * thick(t) * end,
			y + Math.cos(a) * thick(t) * end,
		] as const;
	};
	const fin = (t: number, end: number, long: number, lean: number) => {
		const [x, y] = edge(t, end * 0.8);
		const a = way(t) + end * lean;
		for (let k = 0; k < 9; k++) {
			const turn = a + end * k * 0.085;
			stroke(g, grey(0.78, 0.55), 6, () => {
				g.moveTo(x, y);
				g.quadraticCurveTo(
					x + Math.cos(turn) * long * 0.6,
					y + Math.sin(turn) * long * 0.6,
					x + Math.cos(turn + end * 0.25) * long,
					y + Math.sin(turn + end * 0.25) * long,
				);
			});
		}
	};
	for (const end of [-1, 1]) {
		fin(0.24, end, 84, 0.75);
		fin(0.62, end, 46, 0.6);
		fin(0.97, end, 100, 0.05);
	}
	shape(g, grey(0.9), () => {
		for (let t = 0; t <= 1; t += 0.04) g.lineTo(...edge(t, 1));
		for (let t = 1; t >= 0; t -= 0.04) g.lineTo(...edge(t, -1));
	});
	disc(g, ...spine(0), thick(0), grey(0.9));
	// Its scales, and the dark patches on them.
	for (let t = 0.24; t < 0.94; t += 0.032)
		for (let w = -0.8; w <= 0.8; w += 0.26) {
			const [x, y] = edge(t, w);
			ring(g, x, y, 7.5, 1.6, grey(0.45, 0.8), way(t) - 1.2, way(t) + 1.2);
		}
	for (const [t, w, size] of [
		[0.13, 0, 21],
		[0.36, 0.25, 30],
		[0.6, -0.2, 27],
		[0.8, 0.1, 17],
	] as const) {
		const [x, y] = edge(t, w);
		for (let i = 0; i < 7; i++)
			disc(
				g,
				x + (r() - 0.5) * size,
				y + (r() - 0.5) * size,
				size * (0.35 + r() * 0.35),
				grey(0.42, 0.9),
			);
	}
	for (const end of [-1, 1]) {
		disc(g, ...edge(0.075, end * 0.72), 6, grey(0.04));
		disc(g, ...edge(0.07, end * 0.7), 2, grey(1));
		const [x, y] = edge(0.0, end * 0.5);
		stroke(g, grey(0.85), 3, () => {
			g.moveTo(x, y);
			g.quadraticCurveTo(x + 22, y - end * 2, x + 26, y + end * 18);
		});
	}
	stroke(g, grey(1, 0.9), 5, () => {
		for (let t = 0.16; t < 0.9; t += 0.05) g.lineTo(...edge(t, -0.12));
	});
}

/** A robot's head, from the front: a dark visor with two round eyes, and earpieces. */
function robot(g: C, r: Roll) {
	ground(g, 0.42, 0.08);
	for (let i = 0; i < 14; i++) {
		g.fillStyle = grey(0.75, 0.16);
		g.fillRect(-256 + r() * 512, -171, 1 + r() * 9, 342);
	}
	soft(g, 0, -10, 210, 0.95, 0.4);
	// Its neck and shoulders.
	g.fillStyle = across(g, -60, 60, [0.12, 0.5, 0.2]);
	g.fillRect(-46, 88, 92, 60);
	for (let y = 98; y < 140; y += 11) {
		g.fillStyle = grey(0.05);
		g.fillRect(-46, y, 92, 4);
	}
	shape(g, down(g, 118, 171, [0.8, 0.35]), () => {
		g.moveTo(-190, 175);
		g.quadraticCurveTo(-160, 124, -62, 122);
		g.lineTo(62, 122);
		g.quadraticCurveTo(160, 124, 190, 175);
	});
	for (const end of [-1, 1]) {
		g.fillStyle = grey(0.3);
		g.beginPath();
		g.roundRect(end * 122 - 19, -52, 38, 78, 12);
		g.fill();
		disc(g, end * 126, -13, 15, grey(0.95));
		disc(g, end * 126, -13, 8, grey(0.25));
		stroke(g, grey(0.75), 5, () => {
			g.moveTo(end * 126, -50);
			g.lineTo(end * 138, -128);
		});
		disc(g, end * 138, -130, 8, grey(1));
	}
	g.fillStyle = down(g, -130, 100, [1, 0.82, 0.6, 0.4]);
	g.beginPath();
	g.roundRect(-112, -126, 224, 226, 76);
	g.fill();
	stroke(g, grey(0.35, 0.8), 3, () => {
		g.moveTo(0, -126);
		g.lineTo(0, -74);
		g.moveTo(-92, 66);
		g.quadraticCurveTo(0, 88, 92, 66);
	});
	g.fillStyle = down(g, -70, 40, [0.02, 0.16]);
	g.beginPath();
	g.roundRect(-90, -72, 180, 106, 46);
	g.fill();
	for (const x of [-42, 42]) {
		soft(g, x, -20, 40, 1, 0.6);
		disc(g, x, -20, 22, grey(1));
		disc(g, x, -20, 13, grey(0.12));
		disc(g, x + 5, -26, 5, grey(1));
	}
	for (let i = 0; i < 7; i++) {
		g.fillStyle = grey(0.12);
		g.fillRect(-33 + i * 10, 50, 5, 5 + 9 * Math.sin(((i + 1) / 8) * Math.PI));
	}
	g.fillStyle = grey(1, 0.75);
	g.beginPath();
	g.ellipse(-48, -98, 34, 9, -0.35, 0, TAU);
	g.fill();
}

/** A jellyfish, lit from within, and small ones far below it. */
function jellyfish(g: C, r: Roll) {
	ground(g, 0.22, 0.03);
	for (let i = 0; i < 60; i++)
		disc(
			g,
			(r() - 0.5) * 512,
			(r() - 0.5) * 342,
			0.6 + r() * 1.8,
			grey(1, 0.5),
		);
	const one = (x: number, y: number, size: number, bright: number) => {
		g.save();
		g.translate(x, y);
		g.scale(size, size);
		g.globalAlpha = bright;
		soft(g, 0, -20, 150, 0.9, 0.5);
		for (let i = 0; i < 13; i++) {
			const at = -72 + i * 12;
			const long = 120 + r() * 90;
			const sway = (r() - 0.5) * 70;
			stroke(g, grey(0.8, 0.6), 2.2, () => {
				g.moveTo(at, 4);
				g.bezierCurveTo(
					at + sway,
					long * 0.35,
					at - sway,
					long * 0.7,
					at + sway * 0.6,
					long,
				);
			});
		}
		for (let i = 0; i < 4; i++) {
			const at = -30 + i * 20;
			stroke(g, grey(0.97, 0.65), 11 - Math.abs(i - 1.5) * 2, () => {
				g.moveTo(at, 0);
				g.bezierCurveTo(at + 26, 40, at - 28, 74, at + 12, 122);
			});
		}
		const bell = g.createRadialGradient(-14, -48, 8, 0, -20, 104);
		bell.addColorStop(0, grey(1));
		bell.addColorStop(0.45, grey(0.75, 0.95));
		bell.addColorStop(1, grey(0.42, 0.9));
		shape(g, bell, () => {
			g.moveTo(-92, 6);
			g.bezierCurveTo(-96, -128, 96, -128, 92, 6);
			for (let i = 7; i > 0; i--)
				g.quadraticCurveTo(
					-92 + (i - 0.5) * 26.3,
					-13,
					-92 + (i - 1) * 26.3,
					6,
				);
		});
		for (const a of [-0.66, -0.33, 0, 0.33, 0.66])
			stroke(g, grey(1, 0.55), 2, () => {
				g.moveTo(a * 14, -90);
				g.quadraticCurveTo(a * 128, -72, a * 126, 0);
			});
		g.restore();
	};
	one(-170, -72, 0.34, 0.6);
	one(186, 64, 0.42, 0.55);
	one(148, -112, 0.24, 0.45);
	one(-8, -32, 1.12, 1);
}

/** A bun stacked high, and the steam over it. */
function bun(g: C, r: Roll) {
	ground(g, 0.06, 0.34);
	soft(g, 0, 20, 250, 0.85, 0.42);
	disc(g, 0, 196, 230, grey(0.5));
	g.fillStyle = grey(0.95);
	g.beginPath();
	g.ellipse(0, 138, 180, 20, 0, 0, TAU);
	g.fill();
	const layer = (
		y: number,
		wide: number,
		tall: number,
		tones: readonly number[],
	) => {
		g.fillStyle = down(g, y, y + tall, tones);
		g.beginPath();
		g.roundRect(-wide / 2, y, wide, tall, tall / 2);
		g.fill();
	};
	const wavy = (y: number, tone: number, deep: number) =>
		shape(g, grey(tone), () => {
			g.moveTo(-134, y);
			g.lineTo(134, y);
			for (let x = 134; x > -134; x -= 24)
				g.quadraticCurveTo(x - 12, y + deep * (1.2 + r()), x - 24, y + 4);
		});
	layer(98, 244, 40, [0.78, 0.5]);
	layer(68, 262, 34, [0.26, 0.1]);
	wavy(62, 0.95, 15);
	layer(36, 250, 26, [0.7, 0.45]);
	layer(12, 262, 32, [0.28, 0.1]);
	wavy(4, 0.62, 18);
	shape(g, down(g, -118, 8, [1, 0.8, 0.52]), () => {
		g.moveTo(-130, 6);
		g.bezierCurveTo(-138, -150, 138, -150, 130, 6);
	});
	for (let i = 0; i < 34; i++) {
		const x = (r() - 0.5) * 200;
		const top = -106 * Math.sqrt(Math.max(0, 1 - (x / 134) ** 2));
		g.save();
		g.translate(x, top + 14 + r() * 46);
		g.rotate(r() * 3);
		g.fillStyle = grey(0.98);
		g.beginPath();
		g.ellipse(0, 0, 6, 3, 0, 0, TAU);
		g.fill();
		g.restore();
	}
	for (const x of [-60, 6, 66])
		stroke(g, grey(0.9, 0.4), 9, () => {
			g.moveTo(x, -118);
			g.bezierCurveTo(x + 26, -132, x - 24, -148, x + 6, -172);
		});
}

/** A great flower from the front, petal upon petal. */
function flower(g: C, r: Roll) {
	ground(g, 0.05, 0.16);
	soft(g, 0, 0, 230, 0.7, 0.45);
	for (const [count, long, wide, light] of [
		[13, 168, 40, 0.46],
		[13, 138, 36, 0.62],
		[11, 106, 32, 0.78],
		[9, 74, 25, 0.92],
		[7, 45, 17, 1],
	] as const)
		for (let i = 0; i < count; i++) {
			g.save();
			g.rotate((i / count) * TAU + count * 0.7 + (r() - 0.5) * 0.08);
			const petal = g.createLinearGradient(0, 0, 0, -long);
			petal.addColorStop(0, grey(light * 0.25));
			petal.addColorStop(0.6, grey(light * 0.8));
			petal.addColorStop(1, grey(light));
			const path = () => {
				g.moveTo(0, -8);
				g.bezierCurveTo(
					-wide,
					-long * 0.45,
					-wide * 0.9,
					-long * 0.9,
					0,
					-long,
				);
				g.bezierCurveTo(wide * 0.9, -long * 0.9, wide, -long * 0.45, 0, -8);
			};
			shape(g, petal, path);
			stroke(g, grey(0.06, 0.75), 2, path);
			stroke(g, grey(light, 0.5), 1.4, () => {
				g.moveTo(0, -long * 0.3);
				g.lineTo(0, -long * 0.88);
			});
			g.restore();
		}
	disc(g, 0, 0, 17, grey(0.2));
	for (let i = 0; i < 40; i++) {
		const a = r() * TAU;
		const far = Math.sqrt(r()) * 20;
		disc(g, Math.cos(a) * far, Math.sin(a) * far, 2.3, grey(1, 0.9));
	}
}

/** 1024×1024: picture k (0–5) at column k % 2, row k >> 1, each 512×341. */
export function drawPictures(): HTMLCanvasElement {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 1024;
	const g = canvas.getContext("2d")!;
	g.lineCap = g.lineJoin = "round";
	for (const [k, art] of [
		drink,
		carp,
		robot,
		jellyfish,
		bun,
		flower,
	].entries()) {
		const x = (k % 2) * ART_WIDTH;
		const y = Math.floor(k / 2) * ART_HEIGHT;
		g.save();
		g.beginPath();
		g.rect(x, y, ART_WIDTH, ART_HEIGHT);
		g.clip();
		g.translate(x + ART_WIDTH / 2, y + ART_HEIGHT / 2);
		art(g, rolls(k + 21));
		g.restore();
	}
	return canvas;
}
