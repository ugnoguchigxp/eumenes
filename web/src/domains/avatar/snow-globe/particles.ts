import { bound, white, pitch, B, TAU } from "./paint";
const { cos, sin, abs, exp, sqrt, min, floor, hypot } = Math;
import type { Painter } from "./paint";
import { type Block, surfaceAt } from "./plan";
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
	ground: number;
	ink: string;
};
export function particles(brush: Painter, blocks: Block[]) {
	const flakes: Particle[] = [];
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
			flakes.push({
				x,
				z,
				h,
				v: launch ? brush.rnd(120, 342) : 0,
				u: brush.rnd(-1, 1),
				r: brush.rnd(0.53, 1.48),
				phase: brush.rand() * TAU,
				age: 0,
				life,
				landed: false,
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
			});
		}
	}
	function drift(dt: number, t: number, force: number) {
		for (const s of flakes) {
			if (s.landed) continue;
			s.age += dt;
			const p = s.phase,
				air = brush.season === 1;
			const settling = air
				? bound((s.age - s.life * 0.19) / (0.76 * s.life), 0, 1)
				: 0;
			const breeze = [10, 18, 14, 5][brush.season]!,
				sway = sin(t * 1.73 + p) * breeze;
			s.x +=
				dt * (sway + cos(t * 0.63 + p) * 7 + force * (s.u * 94 + s.z * 0.22));
			s.z += dt * (cos(t * 0.97 + p) * breeze * 0.71 - force * 0.24 * s.x);
			const d = hypot(s.x, s.z);
			if (d > 282) {
				s.x *= 282 / d;
				s.z *= 282 / d;
			}
			const cap = 119 + sqrt(311 * 311 - min(d, 282) ** 2);
			const fall = air
				? cos(t * 1.6 + p) * 12 - 2 - settling * 48
				: -([13, 0, 18, 11][brush.season]! + 4.5 * s.r) *
					(1 + 0.15 * sin(t * 1.82 + p));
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
				}
			}
		}
	}
	function motes(front: boolean, t: number) {
		const co = cos(brush.angle),
			si = sin(brush.angle);
		for (const s of flakes) {
			const z = s.z * co - s.x * si;
			if (z > 0 !== front) continue;
			const x = s.x * co + s.z * si,
				y = B + pitch * z - s.h;
			const v = s.r * (1 + z * 0.00165) * 0.68,
				p = s.phase,
				r = s.landed ? 0.42 : 1;
			brush.c.globalAlpha = (front ? 0.99 : 0.66) * r;
			if (brush.season === 3) {
				if (v > 1.6 && !s.landed) brush.aura(x, y, v * 3, white, 0.23);
				brush.dot(x, y, v * r, "#f5fbff");
			} else if (brush.season === 1) {
				if (s.landed) continue;
				const intensity = 0.56 + 0.44 * sin(2.97 * t + p + sin(t * 1.3 + p));
				brush.c.globalAlpha *= 0.2 + 0.8 * intensity;
				brush.aura(x, y, 9 * v, "208,253,92", 0.51);
				brush.aura(x, y, 3 * v, "195,255,72", 0.8);
				brush.dot(x, y, v * 1.07, "#feffae");
			} else {
				brush.c.save();
				brush.c.translate(x, y);
				brush.c.rotate(s.landed ? 0.14 * sin(p) : t * 1.95 + p);
				brush.c.scale(
					v * r,
					v * (s.landed ? 0.32 : 0.22 + abs(cos(t * 2 + p)) * 0.78) * r,
				);
				if (brush.season === 0) {
					brush.c.beginPath();
					brush.c.moveTo(2.7, 0);
					brush.c.bezierCurveTo(1, 2.8, -3.9, 2.1, -2.8, 0.24);
					brush.c.lineTo(-2.05, 0);
					brush.c.bezierCurveTo(-4, -2.2, 0.6, -2.89, 2.7, 0);
					brush.fill(s.ink);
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
				brush.c.restore();
			}
		}
		brush.c.globalAlpha = 1;
	}

	return {
		replenish,
		drift,
		motes,
		get airborne() {
			return flakes.reduce((sum, s) => sum + Number(!s.landed), 0);
		},
	};
}
