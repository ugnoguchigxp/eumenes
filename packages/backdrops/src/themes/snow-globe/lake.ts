import {
	surface,
	bound,
	noise,
	warm,
	white,
	tower,
	pitch,
	B,
	TAU,
	rgba,
	rotate,
} from "./paint";
const { cos, sin, abs, sqrt } = Math;
import type { Painter } from "./paint";
/** Cache a rippled mirror of the skyline. Only the water lines move between frames. */
export function createLake(brush: Painter) {
	const reflection = surface(1824, 1020),
		water = surface(1824, 360);
	function shoreline(amount: number) {
		const points = [];
		for (let i = 0; i < 180; i++) {
			const a = (i * TAU) / 180,
				f = 0.982 + 0.044 * noise(i / 18) + 0.005 * sin(a * 27);
			const [x, z] = rotate(
				cos(a) * 198 * f,
				170 + sin(a) * 126 * f,
				brush.angle,
			);
			const k = amount * bound((z - 67) / 174, 0, 1);
			points.push(x * (1 + 1.18 * k), B + pitch * z + 27 * k * k);
		}
		brush.path(points, null, null);
	}
	function pond(cityLayer: HTMLCanvasElement, distance: HTMLCanvasElement) {
		const [u, v] = rotate(0, 170, brush.angle),
			cy = B + v * pitch;

		const cc = reflection.getContext("2d")!;
		cc.drawImage(distance, 96, 600, 1824, 1020, 0, 0, 1824, 1020);
		const shade = cc.createLinearGradient(
			0,
			3 * (B - 200 - 99),
			0,
			3 * (B - 200 + 3),
		);
		shade.addColorStop(0, "#0a243700");
		shade.addColorStop(1, "#0a2437");
		cc.fillStyle = shade;
		cc.fillRect(0, 0, 1824, 1020);
		cc.drawImage(cityLayer, 96, 600, 1824, 1020, 0, 0, 1824, 1020);

		const scene = brush.c;
		brush.c = water.getContext("2d")!;
		brush.c.setTransform(3, 0, 0, 3, 912, 174 - 3 * cy);
		brush.rect(-306, cy - 59, 612, 122, "#213d59");
		brush.seed = 700;
		const [tx] = rotate(tower.x, tower.z, brush.angle),
			visible = bound((v - 44) / 116, 0, 1);
		for (let i = -58; i < 62; i += 0.31) {
			const depth = i + 31;
			const sy = bound(
				cy -
					200 -
					32 -
					depth * (1.33 + 1.02 * bound(depth / 41, 0, 1)) +
					brush.rnd(-1.4, 1.4),
				3,
				337,
			);
			const wave =
				(sin(i * 3.4) + 2.5 * (noise(i * 1.33) - 0.5) + brush.rnd(-1.6, 1.6)) *
				(1 + i * 0.012);
			brush.c.drawImage(
				reflection,
				0,
				sy * 3,
				1824,
				2.75,
				-304 + wave,
				cy + i,
				608,
				0.53,
			);
		}
		brush.rect(
			-308,
			cy - 58,
			616,
			120,
			brush.gradient(0, cy - 30, 0, cy + 49, [
				"#051e3277",
				"#1637566b",
				"#0a1c31bc",
			]),
		);
		const colors = ["255,180,134", "255,121,25", "255,180,67", "255,213,140"];
		for (let j = 0; j < 3700; j++) {
			const x = u + brush.rnd(-284, 284),
				y = cy + brush.rnd(-54, 58);
			const warmLine = sin(x * 0.138) > 0.65 && sin(x * 0.357) > 0;
			brush.rect(
				x,
				y,
				brush.rand() * 3.5 + 0.3,
				brush.rnd(0.075, 0.25),
				rgba(warmLine ? warm : white, brush.rand() * (warmLine ? 0.45 : 0.14)),
			);
		}
		for (let j = 0; j < 540; j++) {
			const r = brush.rnd(-1, 1),
				z = brush.rand(),
				x =
					tx +
					r * abs(r) * (10 + 18 * brush.rand()) -
					1.6 +
					sin(z * 213) * 1.46;
			brush.rect(
				x,
				cy - 31 + z * 86,
				brush.rnd(0.45, 5.2),
				brush.rnd(0.08, 0.58),
				rgba(
					brush.pick(colors),
					visible * (1 - z * 0.67) * brush.rand() * 0.71,
				),
			);
		}
		brush.aura(tx, cy - 14, 39, "255,120,29", visible * 0.09);
		const lamps: [number, number][] = [];
		if (cos(brush.angle) > 0.04) {
			for (let j = 0; j <= 49; j++) {
				const x = -171 + j * 7,
					y = 169 - 126 * sqrt(1 - (x / 198) ** 2) + 1.24 * sin(0.83 * j);
				const [xx, zz] = rotate(x, y, brush.angle),
					yy = B + zz * pitch;
				lamps.push([xx, yy]);
				for (let k = 0; k < 13; k++) {
					const d = brush.rnd(0.3, 9.5);
					brush.rect(
						xx + brush.rnd(-1.33, 0.58),
						yy + d,
						brush.rnd(0.31, 1.88),
						0.24,
						rgba(warm, brush.rand() * 0.42 * (1 - d / 10)),
					);
				}
			}
		}
		brush.c = scene;
		brush.c.save();
		shoreline(0);
		brush.c.clip();
		brush.c.drawImage(water, -304, cy - 58, 608, 120);
		brush.c.restore();
		for (const [xx, yy] of lamps) {
			brush.line(xx, yy, xx, yy - 3.3, 0.35, "#202432");
			brush.aura(xx, yy - 3.3, 5.25, warm, 0.63);
			brush.dot(xx, yy - 3.3, 0.63, "#ffdfad");
		}
	}
	function waterfront(cityLayer: HTMLCanvasElement, u: number, t: number) {
		brush.c.drawImage(cityLayer, -336, 0, 672, 720);
		const amount = (1 - u) * bound((cos(brush.angle) - 0.85) / 0.15, 0, 1) ** 2;
		if (amount < 0.003) return;
		const top = B + 170 * cos(brush.angle) * pitch - 58;
		brush.c.save();
		shoreline(amount);
		brush.c.clip();
		for (let i = 28; i < 120; i++) {
			const ripple =
				amount *
				bound((i - 29) * 0.07, 0, 1) *
				(0.59 * sin(1.74 * t - i * 0.89) + 0.49 * sin(i * 15.03 + t * 1.29));
			brush.c.drawImage(
				water,
				0,
				3 * i,
				1824,
				3.44,
				-304 + ripple,
				top + i - 0.14,
				608,
				1.32,
			);
		}
		// Subtle drifting particle/light shimmer glints on the lake interior when inside the globe.
		const glintAlpha = amount * 0.14;
		if (glintAlpha > 0.008) {
			for (let k = 0; k < 14; k++) {
				const ph = k * 2.39996;
				const gx = sin(ph + t * (0.28 + (k % 3) * 0.09)) * 155;
				const gy = top + 52 + (k % 5) * 11 + sin(t * 0.6 + ph) * 2.4;
				const pulse = 0.5 + 0.5 * sin(t * 1.4 + ph * 1.7);
				const col = k % 3 === 0 ? warm : white;
				brush.rect(
					gx,
					gy,
					1.8 + pulse * 2.8,
					0.72,
					rgba(col, glintAlpha * pulse),
				);
			}
		}
		brush.c.restore();
	}

	return { pond, waterfront };
}
