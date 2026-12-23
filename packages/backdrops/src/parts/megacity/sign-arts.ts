/**
 * The six large pictures of the advertisements, in grey (only red is read, the shader colours them):
 * a close-up eye, a jointed hand and a lens here, towers, a planet and a bowl in ./sign-scenes.ts.
 * Each stands in a 512×341 frame with its subject in the middle, so a board may crop its edges.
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
import { bowl, city, planet } from "./sign-scenes";

/** A very near eye: brow, lids, lashes, iris, the grain of skin and a sight over it. */
function eye(g: C, r: Roll) {
	ground(g, 0.22, 0.34);
	soft(g, -40, -20, 250, 0.55, 0.5);
	soft(g, 90, 110, 190, 0.66, 0.4);
	soft(g, 0, -64, 140, 0.08, 0.55);
	for (let i = 0; i < 2600; i++)
		disc(
			g,
			(r() - 0.5) * 512,
			(r() - 0.5) * 341,
			0.5 + r() * 1.1,
			grey(r() < 0.5 ? 0.14 : 0.62, 0.28),
		);
	// Brow: many short hairs along an arc.
	for (let i = 0; i < 420; i++) {
		const t = r();
		const x = -175 + t * 340;
		const y = -96 - Math.sin(t * 2.7 + 0.2) * 40 + (r() - 0.5) * 20;
		stroke(g, grey(0.03 + r() * 0.16, 0.75), 1.1 + r(), () => {
			g.moveTo(x, y);
			g.quadraticCurveTo(x + 9, y - 8, x + 19 + r() * 10, y - 8 + r() * 9);
		});
	}
	const shape = () => {
		g.moveTo(-128, 6);
		g.bezierCurveTo(-72, -62, 48, -74, 134, -6);
		g.bezierCurveTo(70, 46, -50, 56, -128, 6);
	};
	g.save();
	g.beginPath();
	shape();
	g.clip();
	const white = g.createRadialGradient(0, -8, 20, 0, 0, 140);
	white.addColorStop(0, grey(0.82));
	white.addColorStop(1, grey(0.4));
	g.fillStyle = white;
	g.fillRect(-140, -90, 290, 170);
	disc(g, 6, -6, 55, grey(0.34));
	for (let i = 0; i < 260; i++) {
		const a = r() * TAU;
		const from = 17 + r() * 12;
		const to = 34 + r() * 20;
		stroke(g, grey(0.3 + r() * 0.65, 0.7), 0.8 + r() * 1.4, () => {
			g.moveTo(6 + Math.cos(a) * from, -6 + Math.sin(a) * from);
			g.lineTo(6 + Math.cos(a + 0.08) * to, -6 + Math.sin(a + 0.08) * to);
		});
	}
	ring(g, 6, -6, 54, 6, grey(0.1, 0.9));
	ring(g, 6, -6, 39, 1.6, grey(0.95, 0.75), 0.4, 2.5);
	disc(g, 6, -6, 19, grey(0));
	disc(g, -12, -24, 11, grey(1));
	disc(g, 24, 10, 4.5, grey(1, 0.8));
	// The upper lid's shadow on the ball.
	stroke(g, grey(0.04, 0.45), 26, () => {
		g.moveTo(-128, 4);
		g.bezierCurveTo(-72, -62, 48, -74, 134, -8);
	});
	g.restore();
	stroke(g, grey(0.04), 7, () => {
		g.moveTo(-134, 9);
		g.bezierCurveTo(-72, -63, 48, -76, 144, -8);
	});
	stroke(g, grey(0.12, 0.85), 3, () => {
		g.moveTo(-126, 8);
		g.bezierCurveTo(-50, 58, 72, 48, 134, -4);
	});
	// The fold above the lid.
	stroke(g, grey(0.08, 0.5), 5, () => {
		g.moveTo(-128, -28);
		g.bezierCurveTo(-60, -90, 60, -102, 140, -42);
	});
	const lashes = (
		upper: boolean,
		count: number,
		long: number,
		p: readonly number[],
	) => {
		for (let i = 0; i < count; i++) {
			const t = (i + r() * 0.8) / count;
			const u = 1 - t;
			const at = (k: number) =>
				u * u * u * p[k]! +
				3 * u * u * t * p[k + 2]! +
				3 * u * t * t * p[k + 4]! +
				t * t * t * p[k + 6]!;
			const x = at(0);
			const y = at(1);
			const lean = (t - 0.42) * 1.5;
			const l = long * (0.55 + 0.45 * Math.sin(t * 3.1)) * (0.8 + r() * 0.4);
			const way = upper ? -1 : 1;
			stroke(g, grey(0.02, 0.92), upper ? 1.9 : 1.1, () => {
				g.moveTo(x, y);
				g.quadraticCurveTo(
					x + lean * l * 0.35,
					y + way * l * 0.8,
					x + lean * l * 1.1,
					y + way * l,
				);
			});
		}
	};
	lashes(true, 74, 40, [-132, 7, -72, -63, 48, -76, 142, -8]);
	lashes(false, 46, 17, [-116, 16, -50, 56, 70, 46, 130, -1]);
	// The sight laid over it: thin rings, ticks and small dots.
	ring(g, 6, -6, 92, 1.5, grey(1, 0.75), -0.5, 1.4);
	ring(g, 6, -6, 92, 1.5, grey(1, 0.75), 2.4, 4.2);
	ring(g, 6, -6, 106, 4, grey(0.9, 0.5), 2.9, 3.6);
	for (let i = 0; i < 30; i++) {
		const a = -0.5 + i * 0.062;
		stroke(g, grey(1, 0.6), 1.4, () => {
			g.moveTo(6 + Math.cos(a) * 96, -6 + Math.sin(a) * 96);
			g.lineTo(
				6 + Math.cos(a) * (i % 5 ? 101 : 106),
				-6 + Math.sin(a) * (i % 5 ? 101 : 106),
			);
		});
	}
	stroke(g, grey(1, 0.7), 1.2, () => {
		g.moveTo(98, -30);
		g.lineTo(150, -74);
		g.lineTo(232, -74);
	});
	for (let i = 0; i < 4; i++)
		g.fillRect(156 + i * 3, -96 + i * 6, 52 - ((i * 17) % 31), 2.5);
	for (let y = 0; y < 5; y++)
		for (let x = 0; x < 9 - y; x++)
			disc(g, 60 + x * 11 + y * 6, 70 + y * 11, 1.8, grey(1, 0.7));
}

/** A hand of a machine: fingers in three pieces over round joints, the wrist and the arm behind. */
function hand(g: C, r: Roll) {
	ground(g, 0.04, 0.16);
	soft(g, 40, 0, 220, 0.5, 0.45);
	for (let x = -256; x <= 256; x += 32)
		stroke(g, grey(0.5, 0.16), 1, () => {
			g.moveTo(x, -171);
			g.lineTo(x, 171);
		});
	for (let y = -160; y <= 171; y += 32)
		stroke(g, grey(0.5, 0.16), 1, () => {
			g.moveTo(-256, y);
			g.lineTo(256, y);
		});
	/** A shaded rounded bar from a to b with its seam and screws. */
	const piece = (
		ax: number,
		ay: number,
		bx: number,
		by: number,
		wide: number,
		tone: number,
	) => {
		const long = Math.hypot(bx - ax, by - ay);
		g.save();
		g.translate(ax, ay);
		g.rotate(Math.atan2(by - ay, bx - ax));
		const shade = g.createLinearGradient(0, -wide / 2, 0, wide / 2);
		shade.addColorStop(0, grey(tone * 0.5));
		shade.addColorStop(0.28, grey(Math.min(1, tone * 1.35)));
		shade.addColorStop(0.62, grey(tone * 0.75));
		shade.addColorStop(1, grey(tone * 0.25));
		g.fillStyle = shade;
		g.beginPath();
		g.roundRect(wide * 0.18, -wide / 2, long - wide * 0.36, wide, wide * 0.3);
		g.fill();
		g.fillStyle = grey(0.06, 0.8);
		g.fillRect(long * 0.24, wide * 0.06, long * 0.5, 2.2);
		g.fillRect(long * 0.68, -wide / 2, 2, wide);
		disc(g, long * 0.3, -wide * 0.18, 2.4, grey(0.08));
		g.restore();
	};
	const joint = (x: number, y: number, radius: number) => {
		disc(g, x, y, radius, grey(0.1));
		ring(g, x, y, radius * 0.72, radius * 0.2, grey(0.72), 0, TAU);
		disc(g, x, y, radius * 0.34, grey(0.95));
		ring(g, x, y, radius * 1.02, 1.5, grey(0.55));
	};
	// Arm: two rails with a cable between them.
	piece(-300, 118, -108, 52, 74, 0.5);
	for (const lift of [-28, 6, 30])
		stroke(g, grey(0.12), 7, () => {
			g.moveTo(-270, 110 + lift);
			g.bezierCurveTo(-200, 40 + lift, -160, 120 + lift, -96, 44 + lift * 0.5);
		});
	joint(-96, 48, 34);
	// Palm.
	g.fillStyle = grey(0.42);
	g.beginPath();
	g.moveTo(-86, 16);
	g.lineTo(0, -52);
	g.lineTo(52, -30);
	g.lineTo(46, 40);
	g.lineTo(-66, 76);
	g.fill();
	stroke(g, grey(0.85), 3, () => {
		g.moveTo(-84, 14);
		g.lineTo(0, -52);
		g.lineTo(50, -30);
	});
	for (const [x, y] of [
		[-34, -2],
		[8, -20],
		[2, 26],
	] as const) {
		ring(g, x, y, 13, 3, grey(0.14));
		disc(g, x, y, 5, grey(0.9));
	}
	const fingers: readonly (readonly number[])[] = [
		[4, -52, 58, -96, 112, -112, 158, -102],
		[42, -36, 106, -58, 162, -54, 204, -30],
		[52, -4, 112, -6, 164, 10, 196, 40],
		[48, 30, 98, 46, 136, 70, 154, 104],
		[-52, 70, -16, 112, 36, 130, 84, 122],
	];
	for (const [i, f] of fingers.entries()) {
		for (let k = 0; k < 3; k++) {
			const wide = 30 - k * 4 - (i === 4 ? -3 : 0);
			piece(
				f[k * 2]!,
				f[k * 2 + 1]!,
				f[k * 2 + 2]!,
				f[k * 2 + 3]!,
				wide,
				0.66 - i * 0.03,
			);
		}
		for (let k = 0; k < 3; k++) joint(f[k * 2]!, f[k * 2 + 1]!, 13 - k * 2.4);
		disc(g, f[6]!, f[7]!, 7, grey(0.95));
		soft(g, f[6]!, f[7]!, 26, 1, 0.5);
	}
	for (let i = 0; i < 7; i++) {
		g.fillStyle = grey(0.85, 0.8);
		g.fillRect(-236, -140 + i * 13, 40 + r() * 70, 3.5);
	}
	ring(g, -180, -4, 26, 3, grey(0.8), 0.5, 5.4);
}

/** The front of a machine's eye: turned metal rings, the aperture's leaves and the glass. */
function lens(g: C, r: Roll) {
	ground(g, 0.06, 0.2);
	soft(g, 0, 0, 240, 0.55, 0.4);
	for (let i = 0; i < 46; i++) {
		const y = (r() - 0.5) * 300;
		const x = -256 + r() * 120;
		stroke(g, grey(0.8, 0.14 + r() * 0.3), 1 + r() * 2, () => {
			g.moveTo(x, y);
			g.lineTo(x + 30 + r() * 90, y);
		});
	}
	const metal = g.createLinearGradient(-130, -150, 130, 150);
	for (const [at, v] of [
		[0, 0.95],
		[0.3, 0.28],
		[0.52, 0.72],
		[0.75, 0.14],
		[1, 0.55],
	] as const)
		metal.addColorStop(at, grey(v));
	disc(g, 0, 0, 150, metal);
	for (let i = 0; i < 120; i++) {
		const a = (i / 120) * TAU;
		stroke(g, grey(0.04, 0.75), 3, () => {
			g.moveTo(Math.cos(a) * 138, Math.sin(a) * 138);
			g.lineTo(Math.cos(a) * 150, Math.sin(a) * 150);
		});
	}
	ring(g, 0, 0, 134, 3, grey(0.05));
	disc(g, 0, 0, 122, grey(0.14));
	ring(g, 0, 0, 112, 12, metal);
	ring(g, 0, 0, 102, 3, grey(0.02));
	for (let i = 0; i < 44; i++) {
		const a = (i / 44) * TAU;
		disc(g, Math.cos(a) * 112, Math.sin(a) * 112, i % 4 ? 1.6 : 3, grey(0.05));
	}
	disc(g, 0, 0, 94, grey(0.07));
	for (let i = 0; i < 9; i++) {
		g.save();
		g.rotate((i / 9) * TAU);
		const leaf = g.createLinearGradient(0, -80, 66, -20);
		leaf.addColorStop(0, grey(0.46));
		leaf.addColorStop(1, grey(0.1));
		g.fillStyle = leaf;
		g.beginPath();
		g.moveTo(-6, -82);
		g.bezierCurveTo(40, -80, 68, -52, 74, -20);
		g.lineTo(30, -18);
		g.fill();
		stroke(g, grey(0.75, 0.8), 1.4, () => {
			g.moveTo(-6, -82);
			g.lineTo(30, -18);
		});
		g.restore();
	}
	disc(g, 0, 0, 36, grey(0.02));
	for (const [radius, v] of [
		[36, 0.9],
		[28, 0.45],
		[17, 0.7],
	] as const)
		ring(g, 0, 0, radius, 2.4, grey(v, 0.85));
	disc(g, 0, 0, 7, grey(1));
	soft(g, 0, 0, 34, 1, 0.55);
	g.fillStyle = grey(1, 0.3);
	g.beginPath();
	g.ellipse(-34, -48, 46, 22, -0.75, 0, TAU);
	g.fill();
	soft(g, 44, 52, 34, 1, 0.55);
	ring(g, 0, 0, 80, 3, grey(1, 0.65), 0.5, 1.4);
	ring(g, 0, 0, 170, 2, grey(0.85, 0.7), -0.7, 0.7);
	ring(g, 0, 0, 182, 6, grey(0.7, 0.5), 2.6, 3.7);
	for (let i = 0; i < 6; i++) {
		g.fillStyle = grey(0.9, 0.75);
		g.fillRect(186, -36 + i * 13, 24 + r() * 40, 3);
	}
}

/** Pictures 0–5 into the half of the sheet that begins at `left`, two across. */
export function drawArts(g: C, left: number) {
	for (const [k, art] of [eye, hand, city, planet, lens, bowl].entries()) {
		const x = left + (k % 2) * ART_WIDTH;
		const y = Math.floor(k / 2) * ART_HEIGHT;
		g.save();
		g.beginPath();
		g.rect(x, y, ART_WIDTH, ART_HEIGHT);
		g.clip();
		g.translate(x + ART_WIDTH / 2, y + ART_HEIGHT / 2);
		g.lineCap = g.lineJoin = "round";
		art(g, rolls(k + 3));
		g.restore();
	}
}
