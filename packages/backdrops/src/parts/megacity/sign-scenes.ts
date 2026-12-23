/** Three of the advertisements' pictures: towers and a craft, a ringed planet, a full bowl. */
import {
	type C,
	disc,
	grey,
	ground,
	ring,
	type Roll,
	soft,
	stroke,
	TAU,
} from "./sign-brush";

/** Towers in three depths under a wide moon, and a craft flying over them. */
export function city(g: C, r: Roll) {
	ground(g, 0.1, 0.66);
	for (let i = 0; i < 70; i++)
		disc(g, (r() - 0.5) * 512, -170 + r() * 160, r() * 1.3, grey(1, 0.7));
	soft(g, 118, -74, 120, 0.9, 0.5);
	disc(g, 118, -74, 48, grey(0.82));
	ring(g, 118, -74, 68, 2, grey(0.9, 0.6), -0.4, 3.9);
	const row = (tone: number, high: number, wide: number, lit: number) => {
		for (let x = -262; x < 262;) {
			const w = wide * (0.5 + r());
			const h = high * (0.45 + r() * 0.75);
			const top = 171 - h;
			g.fillStyle = grey(tone);
			g.fillRect(x, top, w, h);
			if (r() < 0.6) g.fillRect(x + w * 0.2, top - 12 - r() * 18, w * 0.45, 34);
			g.fillRect(x + w * 0.45, top - 30 - r() * 26, 2, 48);
			g.fillStyle = grey(tone + 0.18, 0.7);
			g.fillRect(x, top, 2, h);
			for (let y = top + 7; y < 166; y += 9)
				for (let at = x + 5; at < x + w - 5; at += 8)
					if (r() < lit) {
						g.fillStyle = grey(0.62 + r() * 0.38, 0.9);
						g.fillRect(at, y, 4, 3.4);
					}
			x += w + 2 + r() * 7;
		}
	};
	row(0.42, 196, 34, 0.1);
	soft(g, -60, 120, 250, 0.8, 0.45);
	row(0.24, 150, 40, 0.16);
	row(0.04, 88, 54, 0.2);
	// The craft: a long hull, a glazed front, two lift rings and the light it leaves.
	g.save();
	g.translate(-66, -52);
	g.rotate(-0.09);
	const trail = g.createLinearGradient(-200, 0, -70, 0);
	trail.addColorStop(0, grey(1, 0));
	trail.addColorStop(1, grey(1, 0.85));
	g.fillStyle = trail;
	g.fillRect(-200, 2, 134, 4);
	g.fillRect(-170, 16, 106, 2.5);
	const hull = g.createLinearGradient(0, -34, 0, 30);
	hull.addColorStop(0, grey(0.95));
	hull.addColorStop(0.55, grey(0.6));
	hull.addColorStop(1, grey(0.18));
	g.fillStyle = hull;
	g.beginPath();
	g.moveTo(-78, -4);
	g.bezierCurveTo(-50, -34, 40, -38, 96, -2);
	g.bezierCurveTo(100, 12, 70, 22, 30, 22);
	g.lineTo(-56, 20);
	g.bezierCurveTo(-76, 18, -84, 8, -78, -4);
	g.fill();
	g.fillStyle = grey(0.08);
	g.beginPath();
	g.moveTo(14, -27);
	g.bezierCurveTo(44, -28, 72, -18, 84, -4);
	g.lineTo(20, -5);
	g.fill();
	stroke(g, grey(1), 2, () => {
		g.moveTo(30, -22);
		g.lineTo(58, -14);
	});
	for (const x of [-44, 46]) {
		g.fillStyle = grey(0.12);
		g.beginPath();
		g.ellipse(x, 22, 27, 9, 0, 0, TAU);
		g.fill();
		g.fillStyle = grey(1);
		g.beginPath();
		g.ellipse(x, 24, 19, 4, 0, 0, TAU);
		g.fill();
		soft(g, x, 34, 30, 1, 0.55);
	}
	disc(g, 92, 6, 3.5, grey(1));
	soft(g, 92, 6, 20, 1, 0.7);
	g.restore();
}

/** A banded planet with its ring, clouds of gas and stars. */
export function planet(g: C, r: Roll) {
	ground(g, 0.03, 0.12);
	for (let i = 0; i < 90; i++) {
		const t = r();
		soft(
			g,
			-240 + t * 470 + (r() - 0.5) * 90,
			120 - t * 230 + (r() - 0.5) * 120,
			24 + r() * 70,
			0.45 + r() * 0.45,
			0.1,
		);
	}
	for (let i = 0; i < 420; i++)
		disc(
			g,
			(r() - 0.5) * 512,
			(r() - 0.5) * 341,
			r() * r() * 2,
			grey(1, 0.4 + r() * 0.6),
		);
	for (let i = 0; i < 5; i++) {
		const x = (r() - 0.5) * 440;
		const y = (r() - 0.5) * 290;
		soft(g, x, y, 14, 1, 0.8);
		stroke(g, grey(1, 0.6), 1, () => {
			g.moveTo(x - 16, y);
			g.lineTo(x + 16, y);
			g.moveTo(x, y - 16);
			g.lineTo(x, y + 16);
		});
	}
	const band = (from: number, to: number) => {
		g.save();
		g.rotate(-0.3);
		for (let k = 0; k < 20; k++) {
			const size = 130 + k * 3.6;
			stroke(
				g,
				grey(0.35 + ((k * 7) % 11) * 0.06, k === 9 || k === 10 ? 0.1 : 0.8),
				3.2,
				() => g.ellipse(0, 0, size, size * 0.24, 0, from, to),
			);
		}
		g.restore();
	};
	band(Math.PI, TAU);
	g.save();
	g.beginPath();
	g.arc(0, 0, 96, 0, TAU);
	g.clip();
	disc(g, 0, 0, 96, grey(0.5));
	g.rotate(-0.3);
	for (let y = -96; y < 96; y += 7) {
		stroke(g, grey(0.3 + r() * 0.55, 0.75), 3 + r() * 7, () => {
			g.moveTo(-110, y);
			g.bezierCurveTo(-30, y + 14 + r() * 6, 40, y + 16 - r() * 8, 110, y);
		});
	}
	g.rotate(0.3);
	const night = g.createRadialGradient(-42, -44, 30, -20, -20, 160);
	night.addColorStop(0, grey(1, 0.28));
	night.addColorStop(0.42, grey(0, 0));
	night.addColorStop(0.9, grey(0, 0.9));
	g.fillStyle = night;
	g.fillRect(-100, -100, 200, 200);
	g.restore();
	ring(g, 0, 0, 97, 2.2, grey(0.95, 0.85), 2.4, 4.9);
	band(0, Math.PI);
	disc(g, 176, -102, 19, grey(0.6));
	disc(g, 184, -96, 18, grey(0.06, 0.8));
}

/** A full bowl: broth, noodles, half an egg and greens, two sticks and its steam. */
export function bowl(g: C, r: Roll) {
	ground(g, 0.1, 0.24);
	soft(g, 0, 20, 230, 0.6, 0.45);
	const body = g.createLinearGradient(-130, 0, 140, 0);
	body.addColorStop(0, grey(0.3));
	body.addColorStop(0.3, grey(0.78));
	body.addColorStop(1, grey(0.14));
	g.fillStyle = grey(0.02, 0.6);
	g.beginPath();
	g.ellipse(8, 150, 130, 16, 0, 0, TAU);
	g.fill();
	g.fillStyle = body;
	g.beginPath();
	g.moveTo(-150, 14);
	g.bezierCurveTo(-138, 112, -76, 146, -52, 148);
	g.lineTo(56, 148);
	g.bezierCurveTo(82, 146, 140, 112, 152, 14);
	g.fill();
	for (let i = 0; i < 9; i++)
		stroke(g, grey(0.95, 0.8), 3, () => {
			const x = -104 + i * 26;
			g.moveTo(x, 66);
			g.lineTo(x + 13, 84);
			g.lineTo(x + 26, 66);
		});
	stroke(g, grey(0.9), 3, () => g.ellipse(1, 46, 132, 38, 0, 0.35, 2.8));
	const oval = (x: number, y: number, a: number, b: number, v: number) => {
		g.fillStyle = grey(v);
		g.beginPath();
		g.ellipse(x, y, a, b, 0, 0, TAU);
		g.fill();
	};
	oval(1, 14, 151, 48, 0.86);
	oval(1, 16, 137, 40, 0.34);
	g.save();
	g.beginPath();
	g.ellipse(1, 16, 137, 40, 0, 0, TAU);
	g.clip();
	for (let i = 0; i < 34; i++) {
		const x = -100 + r() * 150;
		const y = -4 + r() * 46;
		stroke(g, grey(0.6 + r() * 0.34, 0.9), 2.6, () => {
			g.moveTo(x, y);
			g.bezierCurveTo(
				x + 22,
				y - 24 + r() * 14,
				x + 34,
				y + 24,
				x + 60 + r() * 24,
				y - 6,
			);
		});
	}
	for (let i = 0; i < 60; i++)
		ring(
			g,
			(r() - 0.5) * 260,
			16 + (r() - 0.5) * 70,
			1 + r() * 3,
			1,
			grey(1, 0.6),
		);
	g.restore();
	oval(62, 4, 36, 23, 0.95);
	oval(64, 6, 17, 11, 0.6);
	for (let i = 0; i < 40; i++) {
		const x = -88 + r() * 52;
		const y = -2 + r() * 24;
		ring(g, x, y, 4 + r() * 3, 2.4, grey(0.45 + r() * 0.45));
	}
	for (const y of [-6, 14]) {
		const stick = g.createLinearGradient(20, 0, 230, 0);
		stick.addColorStop(0, grey(0.5));
		stick.addColorStop(1, grey(0.92));
		g.strokeStyle = stick;
		g.lineWidth = 7;
		g.beginPath();
		g.moveTo(-8, y + 20);
		g.lineTo(214, y - 74);
		g.stroke();
	}
	for (let i = 0; i < 11; i++) {
		let x = -80 + r() * 150;
		let y = -14;
		for (let k = 0; k < 8; k++) {
			soft(g, x, y, 12 + k * 3.4, 1, 0.14 * (1 - k / 9));
			x += Math.sin(k * 1.1 + i) * 11;
			y -= 19;
		}
	}
	for (let i = 0; i < 3; i++)
		ring(g, -196, -96 + i * 62, 22, 3, grey(0.82, 0.8), 0.7, 5.6);
	for (let i = 0; i < 3; i++) {
		g.fillStyle = grey(0.95, 0.9);
		g.fillRect(-208, -96 + i * 62, 24, 4);
	}
}
