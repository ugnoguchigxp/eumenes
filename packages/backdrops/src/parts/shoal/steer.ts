import type { Craft, Flock } from "./flock";

/** How fast it can turn, radians a second; in fright this many times as fast. */
const TURN = 3.2;
const FRIGHT_TURN = 5;
/** In fright it swims this much faster, and calms in this many seconds. */
const DART = 8;
const CALM = 0.5;
/** Those beside it copy it two pictures later, this much as strongly, if they have not just darted. */
const COPIED = 2;
const PASSED = 0.93;
const RESTED = 36;
/** None swims higher than this, metres: the water's surface lies at 0. */
export const TOP = -0.5;
/** It takes fright of the craft and of a hunter this near. */
export const CRAFT_NEAR = 5.2;
const HUNTER_NEAR = 4;
/** None comes nearer to the eye than this, and they open this wide a way for it. */
export const CLEAR = 1.3;
const OPENING = 1.6;
/** Hovering: at most this many of its lengths a second back to its post, and this many off in fright. */
const HOLDS = 0.18;
const MAKES_OFF = 1.4;
/** It turns this fast, radians a second; in fright as the others do. */
const EASY = 0.7;
/** Seconds in which a hovering one calms. */
const SETTLES = 1.5;
/** However it moves, it stays between these heights over what it hangs over, metres. */
const BAND = [0.6, 2.3] as const;

/** Those that see the craft or a hunter come. (cx, cy, cz: the craft from the plan's middle.) */
export function fear(
	{ plan, n, p, own, alarm, since, flee }: Flock,
	cx: number,
	cy: number,
	cz: number,
	craft: Craft,
	hunters: ArrayLike<number>,
) {
	const { at } = plan;
	const pace = Math.hypot(craft.vx, craft.vy, craft.vz);
	const k = pace > 0.2 ? 1 / pace : 0;
	const [ux, uy, uz] = [craft.vx * k, craft.vy * k, craft.vz * k];
	for (let i = 0; i < n; i++) {
		const o = i * 3;
		const x = p[o]! - cx;
		const y = p[o + 1]! - cy;
		const z = p[o + 2]! - cz;
		const d2 = x * x + y * y + z * z;
		if (d2 < CRAFT_NEAR * CRAFT_NEAR) {
			// Out to the side of its way, and once it is level, back past it.
			const ahead = x * ux + y * uy + z * uz;
			let lx = x - ahead * ux;
			let ly = y - ahead * uy;
			let lz = z - ahead * uz;
			let l = Math.hypot(lx, ly, lz);
			if (l < 0.05) {
				const a = own[i]! * Math.PI * 2;
				lx = -Math.cos(a) * uz;
				ly = Math.sin(a);
				lz = Math.cos(a) * ux;
				l = Math.hypot(lx, ly, lz) || 1;
			}
			const on = ahead > 0.5 ? 0.3 : -0.6;
			flee[o] = lx / l + ux * on;
			flee[o + 1] = (ly / l) * 0.8 + uy * on;
			flee[o + 2] = lz / l + uz * on;
			const fright = Math.min(1, 1.5 * (1 - Math.sqrt(d2) / CRAFT_NEAR) + 0.35);
			if (fright > alarm[i]!) {
				alarm[i] = fright;
				since[i] = 0;
			}
			continue;
		}
		for (let k = 0; k + 2 < hunters.length; k += 3) {
			const hx = p[o]! + at[0] - hunters[k]!;
			const hy = p[o + 1]! + at[1] - hunters[k + 1]!;
			const hz = p[o + 2]! + at[2] - hunters[k + 2]!;
			const d = Math.hypot(hx, hy, hz);
			if (d >= HUNTER_NEAR || d < 1e-3) continue;
			flee[o] = hx / d;
			flee[o + 1] = hy / d;
			flee[o + 2] = hz / d;
			alarm[i] = 1;
			since[i] = 0;
			break;
		}
	}
}

/** What every fish would like: the sum of its rules. */
export function wish(flock: Flock, ax: number, az: number) {
	const { plan, mood, n, next, reach, near, p, h, want } = flock;
	const { alarm, copied, flee, since } = flock;
	const { head, link, cells, cell, under, ragged } = flock;
	const { half, axis, course } = plan;
	for (let i = 0; i < n; i++) head[cells[i]!] = 0;
	for (let i = 0; i < n; i++) {
		const o = i * 3;
		const c = cell(p[o]!, p[o + 1]!, p[o + 2]!);
		cells[i] = c;
		link[i] = head[c]!;
		head[c] = i + 1;
	}
	const least = Math.min(half[0], half[1], half[2]);
	for (let i = 0; i < n; i++) {
		const o = i * 3;
		const x = p[o]!;
		const y = p[o + 1]!;
		const z = p[o + 2]!;
		const hx = h[o]!;
		const hy = h[o + 1]!;
		const hz = h[o + 2]!;
		let [sx, sy, sz] = [0, 0, 0];
		let [ox, oy, oz] = [0, 0, 0];
		let [tx, ty, tz] = [0, 0, 0];
		let seen = 0;
		let from = -1;
		let fright = 0;
		for (let a = -1; a <= 1; a++)
			for (let b = -1; b <= 1; b++)
				for (let c = -1; c <= 1; c++) {
					let j = head[cell(x + a * reach, y + b * reach, z + c * reach)]! - 1;
					for (; j >= 0; j = link[j]! - 1) {
						if (j === i) continue;
						const q = j * 3;
						const ex = p[q]! - x;
						const ey = p[q + 1]! - y;
						const ez = p[q + 2]! - z;
						const d2 = ex * ex + ey * ey + ez * ez;
						if (d2 >= reach * reach || d2 < 1e-8) continue;
						const d = Math.sqrt(d2);
						const w = 1 + (ex * hx + ey * hy + ez * hz) / d;
						ox += w * h[q]!;
						oy += w * h[q + 1]!;
						oz += w * h[q + 2]!;
						if (d > near * 1.4) {
							tx += w * ex;
							ty += w * ey;
							tz += w * ez;
						}
						if (d < near) {
							const k = (near - d) / (near * d);
							sx -= ex * k;
							sy -= ey * k * 1.6;
							sz -= ez * k;
						}
						if (
							since[j]! >= COPIED &&
							since[j]! < COPIED + 3 &&
							alarm[j]! > fright
						) {
							fright = alarm[j]!;
							from = j;
						}
						seen++;
					}
				}
		const mean = seen ? 1 / seen : 0;
		const close = (mood.close * mean * 2) / reach;
		let wx = mood.align * ox * mean + close * tx + mood.part * sx;
		let wy = mood.align * oy * mean + close * ty + mood.part * sy;
		let wz = mood.align * oz * mean + close * tz + mood.part * sz;
		// Home, once out past the shoal's own bounds, which bulge and thin out here and there.
		const rx = x - ax;
		const rz = z - az;
		const m = Math.hypot(
			(rx * axis[0] + rz * axis[1]) / half[0],
			y / half[1],
			(rz * axis[0] - rx * axis[1]) / half[2],
		);
		const bounds = plan.mood === "ball" ? 1 : ragged(rx, y, rz);
		if (m > bounds) {
			const k =
				(mood.home * (m - bounds) * least) / (Math.hypot(rx, y, rz) || 1);
			wx -= rx * k;
			wy -= y * k * 1.5;
			wz -= rz * k;
		}
		wy -= hy * 2.5;
		if (mood.swirl) {
			const r = Math.hypot(rx, rz) + 1e-6;
			wx -= (rz / r) * mood.swirl;
			wz += (rx / r) * mood.swirl;
		}
		wx += mood.course * course[0] + (next() - 0.5) * mood.stray * 2;
		wy += (next() - 0.5) * mood.stray;
		wz += mood.course * course[1] + (next() - 0.5) * mood.stray * 2;
		copied[i] = 0;
		if (alarm[i]! > 0.05) {
			const k = 12 * alarm[i]!;
			wx += flee[o]! * k;
			wy += flee[o + 1]! * k;
			wz += flee[o + 2]! * k;
		} else if (from >= 0 && since[i]! > RESTED) {
			copied[i] = fright * PASSED;
			flee.copyWithin(o, from * 3, from * 3 + 3);
		}
		// Off the floor.
		const over = y - under(x, z);
		if (over < 1) wy += (1 - over) * 8;
		want[o] = wx;
		want[o + 1] = wy;
		want[o + 2] = wz;
	}
}

/** A way opens before the craft in time, however fast it comes; and none touches the eye. */
function makeWay(
	x: number,
	y: number,
	z: number,
	dt: number,
	cx: number,
	cy: number,
	cz: number,
	/** The craft's speed and its way. */
	pace: number,
	ux: number,
	uy: number,
	uz: number,
): [number, number, number] {
	const ex = x - cx;
	const ey = y - cy;
	const ez = z - cz;
	const ahead = ex * ux + ey * uy + ez * uz;
	if (pace > 0.2 && ahead > -1.5 && ahead < 9) {
		const lx = ex - ahead * ux;
		const ly = ey - ahead * uy;
		const lz = ez - ahead * uz;
		const out = Math.hypot(lx, ly, lz);
		if (out < OPENING && out > 1e-4) {
			const push =
				(Math.min(
					6,
					(OPENING - out) / Math.max(0.12, Math.max(0, ahead - 1) / pace),
				) *
					dt) /
				out;
			x += lx * push;
			y += ly * push;
			z += lz * push;
		}
	}
	const d = Math.hypot(x - cx, y - cy, z - cz);
	if (d < CLEAR && d > 1e-4) {
		x = cx + ((x - cx) / d) * CLEAR;
		y = cy + ((y - cy) / d) * CLEAR;
		z = cz + ((z - cz) / d) * CLEAR;
	}
	return [x, y, z];
}

/**
 * Those that hang over the floor, head to the current: each holds its post, swaying a little about
 * it, and in fright draws off slowly and then comes back.
 */
export function hold(
	flock: Flock,
	dt: number,
	time: number,
	cx: number,
	cy: number,
	cz: number,
	craft: Craft,
) {
	const { plan, n, p, h, post, ledge, under, length } = flock;
	const { alarm, since, flee, own, phase, bend } = flock;
	const { at, course } = plan;
	const pace = Math.hypot(craft.vx, craft.vy, craft.vz);
	const k = pace > 0.2 ? 1 / pace : 0;
	const [ux, uy, uz] = [craft.vx * k, craft.vy * k, craft.vz * k];
	const stream = Math.atan2(course[1], course[0]);
	const calm = Math.exp(-dt / SETTLES);
	const eased = Math.min(1, dt * 4);
	for (let i = 0; i < n; i++) {
		const o = i * 3;
		const long = length(i);
		const seed = own[i]! * 40;
		const a = alarm[i]!;
		since[i] = Math.min(1e6, since[i]! + 1);
		let x = p[o]!;
		let y = p[o + 1]!;
		let z = p[o + 2]!;
		// Back to its post, which wanders a little.
		const dx = post[o]! + 0.3 * long * Math.sin(time * 0.3 + seed) - x;
		const dz =
			post[o + 2]! + 0.3 * long * Math.cos(time * 0.23 + seed * 1.7) - z;
		const dy =
			Math.max(under(x, z), ledge) +
			post[o + 1]! +
			0.08 * Math.sin(time * 0.5 + seed * 3) -
			y;
		const d = Math.hypot(dx, dy, dz);
		const back =
			(Math.min(d * 0.5, HOLDS * long) / Math.max(d, 1e-6)) * (1 - a) * dt;
		const off = MAKES_OFF * long * a * dt;
		x += dx * back + flee[o]! * off;
		y += dy * back + flee[o + 1]! * off * 0.3;
		z += dz * back + flee[o + 2]! * off;
		[x, y, z] = makeWay(x, y, z, dt, cx, cy, cz, pace, ux, uy, uz);
		const ground = Math.max(under(x, z), ledge);
		p[o] = x;
		p[o + 1] = Math.min(
			TOP - at[1],
			Math.max(ground + BAND[0], Math.min(ground + BAND[1], y)),
		);
		p[o + 2] = z;
		// Head to the current, each a little its own way; in fright, the way it goes.
		const goal =
			a > 0.15
				? Math.atan2(flee[o + 2]!, flee[o]!)
				: stream + (own[i]! - 0.5) * 0.8 + 0.2 * Math.sin(time * 0.37 + seed);
		const old = Math.atan2(h[o + 2]!, h[o]!);
		let turn = goal - old;
		turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
		const most = (EASY + (TURN - EASY) * a) * dt;
		turn = Math.max(-most, Math.min(most, turn));
		// A little nose down, as one that seeks its food on the bottom.
		const dip = -0.06 - 0.12 * ((seed * 0.37) % 1) * (1 - a);
		const tilt = h[o + 1]! + (dip - h[o + 1]!) * eased;
		const flat = Math.sqrt(1 - tilt * tilt);
		h[o] = Math.cos(old + turn) * flat;
		h[o + 1] = tilt;
		h[o + 2] = Math.sin(old + turn) * flat;
		bend[i] = bend[i]! + (turn / dt - bend[i]!) * eased;
		// The tail goes on slowly though it stays where it is.
		phase[i] =
			(phase[i]! + 2 * Math.PI * (0.3 / long + 1.5 * a) * dt) % (2 * Math.PI);
		alarm[i] = a * calm;
	}
}

/** Turns each towards its wish, no faster than its body can, and swims it on. */
export function swim(
	flock: Flock,
	dt: number,
	cx: number,
	cy: number,
	cz: number,
	craft: Craft,
) {
	const { plan, speed, n, p, h, want, under } = flock;
	const { alarm, copied, since, own, phase, bend } = flock;
	const { at, size } = plan;
	const pace = Math.hypot(craft.vx, craft.vy, craft.vz);
	const k = pace > 0.2 ? 1 / pace : 0;
	const [ux, uy, uz] = [craft.vx * k, craft.vy * k, craft.vz * k];
	const calm = Math.exp(-dt / CALM);
	const eased = Math.min(1, dt * 9);
	for (let i = 0; i < n; i++) {
		const o = i * 3;
		if (copied[i]! > 0) {
			alarm[i] = copied[i]!;
			since[i] = 0;
		} else since[i] = Math.min(1e6, since[i]! + 1);
		const a = alarm[i]!;
		let hx = h[o]!;
		let hy = h[o + 1]!;
		let hz = h[o + 2]!;
		const old = Math.atan2(hz, hx);
		// The part of the wish across its heading turns it.
		const dot = want[o]! * hx + want[o + 1]! * hy + want[o + 2]! * hz;
		const wx = want[o]! - dot * hx;
		const wy = want[o + 1]! - dot * hy;
		const wz = want[o + 2]! - dot * hz;
		const m = Math.hypot(wx, wy, wz);
		if (m > 1e-6) {
			const turn = (Math.min(m, TURN * (1 + (FRIGHT_TURN - 1) * a)) * dt) / m;
			hx += wx * turn;
			hy += wy * turn;
			hz += wz * turn;
		}
		const steep = 0.4 + 0.4 * a;
		hy = Math.max(-steep, Math.min(steep, hy));
		const l = 1 / Math.hypot(hx, hy, hz);
		hx *= l;
		hy *= l;
		hz *= l;
		h[o] = hx;
		h[o + 1] = hy;
		h[o + 2] = hz;
		const fast = speed * (0.85 + 0.3 * own[i]!) * (1 + DART * a);
		let x = p[o]! + hx * fast * dt;
		let y = p[o + 1]! + hy * fast * dt;
		let z = p[o + 2]! + hz * fast * dt;
		[x, y, z] = makeWay(x, y, z, dt, cx, cy, cz, pace, ux, uy, uz);
		p[o] = x;
		p[o + 1] = Math.min(TOP - at[1], Math.max(y, under(x, z) + 0.15));
		p[o + 2] = z;
		let turned = Math.atan2(hz, hx) - old;
		turned -= Math.round(turned / (2 * Math.PI)) * 2 * Math.PI;
		bend[i] = bend[i]! + (turned / dt - bend[i]!) * eased;
		// Tail beats for that pace (Strouhal's number 0.29), no more than a picture can show.
		phase[i] =
			(phase[i]! +
				2 * Math.PI * Math.min(5, (0.29 * fast) / (0.2 * size)) * dt) %
			(2 * Math.PI);
		alarm[i] = a * calm;
	}
}
