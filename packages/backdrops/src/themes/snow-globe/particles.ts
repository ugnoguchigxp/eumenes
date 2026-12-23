import { bound, white, pitch, B, TAU, surface, tower } from "./paint";
const { cos, sin, abs, exp, sqrt, min, max, floor, hypot, PI } = Math;
import type { Painter } from "./paint";
import { type Block, lakeDist, surfaceAt } from "./plan";

type Particle = {
	x: number;
	z: number;
	h: number;
	v: number;
	u: number;
	r: number;
	phase: number;
	age: number;
	life: number;
	landed: boolean;
	landedAge: number;
	onLake: boolean;
	ground: number;
	ink: string;
	kind: number;
	glintPhase: number;
};

type SnowSprites = {
	softCold: HTMLCanvasElement;
	softWarm: HTMLCanvasElement;
	crystal: HTMLCanvasElement;
	bokeh: HTMLCanvasElement;
	glint: HTMLCanvasElement;
};

function makeSprite(
	size: number,
	draw: (ctx: CanvasRenderingContext2D, half: number) => void,
) {
	const canvas = surface(size, size);
	const ctx = canvas.getContext("2d")!;
	draw(ctx, size / 2);
	return canvas;
}

function buildSnowSprites(): SnowSprites {
	const S = 48;
	const softCold = makeSprite(S, (ctx, c) => {
		const g = ctx.createRadialGradient(c, c, 0, c, c, c);
		g.addColorStop(0, "rgba(246,251,255,0.95)");
		g.addColorStop(0.28, "rgba(232,243,255,0.72)");
		g.addColorStop(0.62, "rgba(202,224,248,0.22)");
		g.addColorStop(1, "rgba(186,214,244,0)");
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, S, S);
	});
	const softWarm = makeSprite(S, (ctx, c) => {
		const g = ctx.createRadialGradient(c, c, 0, c, c, c);
		g.addColorStop(0, "rgba(255,238,208,0.92)");
		g.addColorStop(0.3, "rgba(255,204,148,0.62)");
		g.addColorStop(0.64, "rgba(255,176,104,0.18)");
		g.addColorStop(1, "rgba(255,160,88,0)");
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, S, S);
	});
	const crystal = makeSprite(S, (ctx, c) => {
		const g = ctx.createRadialGradient(c, c, 0, c, c, c * 0.9);
		g.addColorStop(0, "rgba(252,254,255,0.92)");
		g.addColorStop(0.35, "rgba(224,240,255,0.42)");
		g.addColorStop(1, "rgba(200,226,252,0)");
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, S, S);
		ctx.save();
		ctx.translate(c, c);
		ctx.strokeStyle = "rgba(244,250,255,0.72)";
		ctx.lineCap = "round";
		for (let i = 0; i < 6; i++) {
			ctx.save();
			ctx.rotate((i * PI) / 3);
			ctx.lineWidth = 1.6;
			ctx.beginPath();
			ctx.moveTo(0, 0);
			ctx.lineTo(0, -c * 0.72);
			ctx.stroke();
			ctx.lineWidth = 1.1;
			ctx.beginPath();
			ctx.moveTo(0, -c * 0.42);
			ctx.lineTo(-c * 0.16, -c * 0.56);
			ctx.moveTo(0, -c * 0.42);
			ctx.lineTo(c * 0.16, -c * 0.56);
			ctx.stroke();
			ctx.restore();
		}
		ctx.restore();
	});
	const bokeh = makeSprite(S, (ctx, c) => {
		const g = ctx.createRadialGradient(c, c, 0, c, c, c);
		g.addColorStop(0, "rgba(244,250,255,0.48)");
		g.addColorStop(0.55, "rgba(226,242,255,0.42)");
		g.addColorStop(0.78, "rgba(242,250,255,0.52)");
		g.addColorStop(0.92, "rgba(218,236,255,0.16)");
		g.addColorStop(1, "rgba(200,226,252,0)");
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, S, S);
	});
	const glint = makeSprite(S, (ctx, c) => {
		const g = ctx.createRadialGradient(c, c, 0, c, c, c * 0.65);
		g.addColorStop(0, "rgba(255,254,245,0.95)");
		g.addColorStop(0.28, "rgba(232,246,255,0.45)");
		g.addColorStop(1, "rgba(210,235,255,0)");
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, S, S);
		ctx.save();
		ctx.translate(c, c);
		ctx.fillStyle = "rgba(255,255,250,0.92)";
		for (let i = 0; i < 4; i++) {
			ctx.rotate(PI / 2);
			ctx.beginPath();
			ctx.moveTo(0, -c * 0.92);
			ctx.lineTo(c * 0.08, -c * 0.08);
			ctx.lineTo(0, 0);
			ctx.lineTo(-c * 0.08, -c * 0.08);
			ctx.closePath();
			ctx.fill();
		}
		ctx.restore();
	});
	return { softCold, softWarm, crystal, bokeh, glint };
}

export function particles(brush: Painter, blocks: Block[]) {
	const flakes: Particle[] = [];
	let sprites: SnowSprites | undefined;

	function ensureSprites() {
		if (!sprites && typeof document !== "undefined") {
			sprites = buildSnowSprites();
		}
		return sprites;
	}

	function replenish(launch: boolean, t: number) {
		brush.seed = 7357 + brush.season * 643 + floor(t * 100);
		const n = [550, 217, 322, 970][brush.season]!;
		flakes.length = 0;
		for (let i = 0; i < n; i++) {
			const a = brush.rand() * TAU,
				d = sqrt(brush.rand()) * 278,
				x = d * cos(a),
				z = d * sin(a);
			const floorY = surfaceAt(blocks, x, z),
				top = 119 + sqrt(311 * 311 - d * d);
			const life = brush.rnd(12, 36),
				firefly = brush.season === 1;
			const h = launch
				? floorY + brush.rnd(0, 12)
				: floorY + (top - floorY) * brush.rand() * (firefly ? 0.37 : 1);
			// Power-law size distribution keeps the winter globe delicate rather than polka-dotted.
			const sizeRoll = brush.rand();
			const r =
				brush.season === 3
					? 0.42 + sizeRoll * sizeRoll * 1.48
					: brush.rnd(0.53, 1.48);
			const kindRoll = brush.rand();
			flakes.push({
				x,
				z,
				h,
				v: launch ? brush.rnd(120, 342) : 0,
				u: brush.rnd(-1, 1),
				r,
				phase: brush.rand() * TAU,
				age: 0,
				life,
				landed: false,
				landedAge: 0,
				onLake: lakeDist(x, z) < 1.02,
				ground: floorY,
				ink:
					brush.season === 2
						? brush.pick([
								"#ffb636",
								"#f67226",
								"#ec4520",
								"#e98718",
								"#ffdc66",
							])
						: brush.pick(["#ffbbd2", "#ffe5e1", "#f399b9"]),
				kind: kindRoll < 0.14 ? 2 : kindRoll < 0.34 ? 1 : 0,
				glintPhase: brush.rand() * TAU,
			});
		}
	}

	function drift(dt: number, t: number, force: number, swirl = 0) {
		for (const s of flakes) {
			if (s.landed) {
				s.landedAge += dt;
				continue;
			}
			s.age += dt;
			const p = s.phase,
				air = brush.season === 1;
			const settling = air
				? bound((s.age - s.life * 0.19) / (0.76 * s.life), 0, 1)
				: 0;
			const d0 = hypot(s.x, s.z);
			const normD = bound(d0 / 282, 0, 1);

			// Spatially correlated fluid swirl inside the glass globe: slower near the center, dragged by the wall.
			const ambientCurlX =
				sin(t * 0.42 + s.h * 0.018 + s.z * 0.012) * (air ? 5 : 4.2);
			const ambientCurlZ =
				cos(t * 0.37 + s.x * 0.012 - s.h * 0.015) * (air ? 4.2 : 3.6);
			const wallDrag = 0.35 + 0.65 * normD * normD;
			const vortex = swirl * wallDrag * 1.15;
			// Tangential velocity for rotating the liquid in the opposite sense to the dragged globe shell.
			const swirlX = -s.z * vortex;
			const swirlZ = s.x * vortex;

			const breeze = [10, 18, 14, 5][brush.season]!,
				sway = sin(t * 1.73 + p) * breeze;
			s.x +=
				dt *
				(sway +
					cos(t * 0.63 + p) * 5.5 +
					ambientCurlX +
					swirlX +
					force * (s.u * 94 + s.z * 0.26));
			s.z +=
				dt *
				(cos(t * 0.97 + p) * breeze * 0.71 +
					ambientCurlZ +
					swirlZ -
					force * 0.28 * s.x);

			const d = hypot(s.x, s.z);
			if (d > 282) {
				s.x *= 282 / d;
				s.z *= 282 / d;
			}
			const cap = 119 + sqrt(311 * 311 - min(d, 282) ** 2);
			// Gentle shake-driven convection (up in middle, down at wall) fades rapidly with force.
			const convection = force * (0.45 - normD) * 42;
			const fall = air
				? cos(t * 1.6 + p) * 12 - 2 - settling * 48
				: -([13, 0, 18, 11.4][brush.season]! + 4.5 * s.r) *
						(1 + 0.14 * sin(t * 1.82 + p)) +
					convection;
			s.v += (fall - s.v) * (1 - exp(-dt * (s.v > 35 ? 1.17 : 3)));
			s.h += dt * s.v;
			if (s.h > cap) {
				s.h = cap;
				s.v = min(0, s.v);
			}
			if (s.h < 235) s.ground = surfaceAt(blocks, s.x, s.z);
			if (s.h <= s.ground && s.v <= 0) {
				if (air && settling === 0) {
					s.h = s.ground + 1;
					s.v = 19;
				} else {
					s.h = s.ground + 0.6;
					s.landed = true;
					s.landedAge = 0;
					s.onLake = s.ground === 0 && lakeDist(s.x, s.z) < 1.02;
				}
			}
		}
	}

	function motes(front: boolean, t: number) {
		const co = cos(brush.angle),
			si = sin(brush.angle);
		const ctx = brush.c;
		const sheet = brush.season === 3 ? ensureSprites() : undefined;
		const [tx, tz] =
			brush.season === 3
				? [tower.x * co + tower.z * si, tower.z * co - tower.x * si]
				: [0, 0];

		for (const s of flakes) {
			const z = s.z * co - s.x * si;
			if (z > 0 !== front) continue;

			// Fade landed particles cleanly: quickly on water so they dissolve, gently on snow roofs.
			let landFade = 1;
			if (s.landed) {
				const fadeSpan = s.onLake ? 0.35 : 1.8;
				landFade = 1 - bound(s.landedAge / fadeSpan, 0, 1);
				if (landFade <= 0.01) continue;
			}

			const x = s.x * co + s.z * si,
				y = B + pitch * z - s.h;
			const depth = bound((z + 282) / 564, 0, 1);
			const persp = 0.62 + 0.64 * depth;
			const v = s.r * persp * 0.72,
				p = s.phase,
				r = s.landed ? 0.48 : 1;
			const depthAlpha = 0.28 + 0.72 * (depth * depth * (3 - 2 * depth));
			ctx.globalAlpha = depthAlpha * landFade;

			if (brush.season === 3) {
				if (sheet) {
					// Choose sprite smoothly by depth and particle type (bokeh up close, crystal mid, soft all over).
					const nearBokeh = !s.landed && depth > 0.78 && v > 1.05;
					const sprite = nearBokeh
						? sheet.bokeh
						: s.kind === 1 && v > 0.62 && !s.landed
							? sheet.crystal
							: sheet.softCold;
					const drawR = nearBokeh
						? v * 3.1
						: v * (s.kind === 1 ? 2.8 : 2.55) * r;
					ctx.globalAlpha *= nearBokeh ? 0.46 : 0.9;
					ctx.drawImage(sprite, x - drawR, y - drawR, drawR * 2, drawR * 2);

					// Subtle warm light catch from the illuminated tower or waterside lamps.
					if (!s.landed) {
						const dTower = hypot(x - tx, (y - (B + pitch * tz - 95)) * 0.52);
						const towerWarm = exp(-((dTower / 92) ** 2)) * 0.52;
						const shoreWarm =
							z > 0 ? exp(-(((y - (B + pitch * 145)) / 24) ** 2)) * 0.24 : 0;
						const warmMix = min(0.65, towerWarm + shoreWarm);
						if (warmMix > 0.08) {
							ctx.globalAlpha = depthAlpha * warmMix * 0.85;
							ctx.drawImage(
								sheet.softWarm,
								x - drawR * 1.1,
								y - drawR * 1.1,
								drawR * 2.2,
								drawR * 2.2,
							);
						}
						// Delicate ice-crystal glints inside the snow globe water.
						if (s.kind === 2) {
							const twinkle = max(0, sin(t * 2.4 + s.glintPhase)) ** 8;
							if (twinkle > 0.15) {
								const gr = v * 3.4 * (0.65 + 0.55 * twinkle);
								ctx.globalAlpha = depthAlpha * twinkle * 0.72;
								ctx.drawImage(sheet.glint, x - gr, y - gr, gr * 2, gr * 2);
							}
						}
					}
				} else {
					if (v > 0.9 && !s.landed) brush.aura(x, y, v * 3, white, 0.23);
					brush.dot(x, y, v * r, "#f5fbff");
				}
			} else if (brush.season === 1) {
				if (s.landed) continue;
				const intensity = 0.56 + 0.44 * sin(2.97 * t + p + sin(t * 1.3 + p));
				ctx.globalAlpha *= 0.2 + 0.8 * intensity;
				brush.aura(x, y, 9 * v, "208,253,92", 0.51);
				brush.aura(x, y, 3 * v, "195,255,72", 0.8);
				brush.dot(x, y, v * 1.07, "#feffae");
			} else {
				const flip = cos(t * 2 + p);
				// Subtle light catch on the facing side of tumbling petals and autumn leaves.
				const shade = 0.78 + 0.22 * abs(flip);
				ctx.globalAlpha *= shade;
				ctx.save();
				ctx.translate(x, y);
				ctx.rotate(s.landed ? 0.14 * sin(p) : t * 1.95 + p);
				ctx.scale(v * r, v * (s.landed ? 0.32 : 0.22 + abs(flip) * 0.78) * r);
				if (brush.season === 0) {
					ctx.beginPath();
					ctx.moveTo(2.7, 0);
					ctx.bezierCurveTo(1, 2.8, -3.9, 2.1, -2.8, 0.24);
					ctx.lineTo(-2.05, 0);
					ctx.bezierCurveTo(-4, -2.2, 0.6, -2.89, 2.7, 0);
					brush.fill(s.ink);
					if (!s.landed && flip > 0.35) {
						ctx.globalAlpha *= 0.35;
						brush.dot(0.6, 0, 1.1, "#fff5f7");
					}
				} else {
					brush.path(
						[
							0, -4.2, 0.9, -1.5, 2.7, -2.9, 2, -0.2, 3.7, -0.5, 1.4, 1, 2, 1.8,
							0, 1.25, -2, 1.8, -1.4, 1, -3.7, -0.5, -2, -0.2, -2.7, -2.9, -0.9,
							-1.5,
						],
						s.ink,
					);
					brush.line(0, 3, 0, -2, 0.29, "#983514");
				}
				ctx.restore();
			}
		}
		ctx.globalAlpha = 1;
	}

	return {
		replenish,
		drift,
		motes,
		get airborne() {
			return flakes.reduce((sum, s) => sum + Number(!s.landed), 0);
		},
		/** Snapshot of mean horizontal particle angles for swirl physics tests. */
		get positions(): readonly {
			x: number;
			z: number;
			h: number;
			landed: boolean;
		}[] {
			return flakes;
		},
	};
}
