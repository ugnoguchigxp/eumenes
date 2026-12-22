import { random } from "../noise";

/**
 * A shoal, every fish minding only the ones round it: it keeps clear of those too close, swims the
 * way they swim and closes up to those farther off, the ones ahead of it counting for more (Calovi
 * and others 2014). A fish that takes fright darts off, and those beside it copy it a moment later,
 * a little more weakly (after Pertzelan and others 2023): the turn runs through the shoal as a wave.
 */

/** What the shoal does: goes its way; circles as one ball; or idles about its place on a reef. */
export type Mood = "travel" | "ball" | "reef";
/** What fish they are: silver ones of the open water, dark ones of the deep, bright ones of a reef. */
export const shoalFish = ["sardine", "lantern", "reef"] as const;
export type ShoalFish = (typeof shoalFish)[number];

export type ShoalPlan = {
	key: string;
	fish: ShoalFish;
	mood: Mood;
	count: number;
	seed: number;
	/** Its middle at the time `when`, and the way it goes (a unit vector over the ground). */
	at: [number, number, number];
	when: number;
	course: [number, number];
	/** Half its length, height and width, and the way its length lies. */
	half: [number, number, number];
	axis: [number, number];
	/** A fish's length, and how far apart they keep, against a tight shoal's. */
	size: number;
	apart: number;
};

/** The floor under it, as heights on a square grid from the corner `from`. */
export type ShoalFloor = {
	from: [number, number];
	step: number;
	cells: number;
	heights: Float32Array;
};

/** Where the craft is and how it goes, metres and metres a second. */
export type Craft = {
	x: number;
	y: number;
	z: number;
	vx: number;
	vy: number;
	vz: number;
};

/** Numbers to a fish as it is drawn: x, y, z, length; its way x, y, z, the beat's phase; bend, lean, beat, its own number. */
export const FISH_STRIDE = 12;

/** The rules' strengths by mood. Lengths are a tight shoal's, metres. */
const moods: Record<
	Mood,
	{
		align: number;
		close: number;
		part: number;
		near: number;
		home: number;
		stray: number;
		swirl: number;
		course: number;
		/** Body lengths a second. */
		pace: number;
	}
> = {
	travel: {
		align: 9,
		close: 1,
		part: 30,
		near: 0.32,
		home: 3,
		stray: 0.9,
		swirl: 0,
		course: 0.5,
		pace: 1.2,
	},
	ball: {
		align: 1.5,
		close: 1,
		part: 60,
		near: 0.4,
		home: 3,
		stray: 0.3,
		swirl: 0.5,
		course: 0,
		pace: 2.2,
	},
	reef: {
		align: 0.3,
		close: 0.5,
		part: 60,
		near: 0.4,
		home: 1.5,
		stray: 2.5,
		swirl: 0,
		course: 0,
		pace: 0.8,
	},
};
/** How far a fish minds the others, in a tight shoal. */
const REACH = 0.6;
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
/** It takes fright of the craft and of a hunter this near. */
export const CRAFT_NEAR = 6.5;
const HUNTER_NEAR = 4;
/** None comes nearer to the eye than this, and they open this wide a way for it. */
export const CLEAR = 1.3;
const OPENING = 1.9;
/** Of itself one at the edge starts every so many seconds. */
const STARTS = [6, 15] as const;
/** The cells of the grid the neighbours are found by, along a side. */
const G = 64;

export type Shoal = {
	plan: ShoalPlan;
	/** Moves it on by `dt` seconds to `time`. `hunters`: x, y, z of each. */
	step(dt: number, time: number, craft: Craft, hunters: ArrayLike<number>): void;
	/** Writes every fish, FISH_STRIDE numbers each; returns how many. */
	write(into: Float32Array, at: number): number;
	/** Frightens the fish within `radius` of a place, off along a way. */
	startle(
		x: number,
		y: number,
		z: number,
		radius: number,
		way: readonly [number, number, number],
	): number;
	/** How alike they swim (1: all one way), how much they circle, and the metres from the middle. */
	measure(): { order: number; swirl: number; spread: number };
	/** Their places, from the plan's middle, and how long since each took fright, in steps. */
	places: Float32Array;
	since: Int32Array;
};

export function createShoal(plan: ShoalPlan, floor?: ShoalFloor): Shoal {
	const { count: n, half, axis, course, at, apart, size } = plan;
	const mood = moods[plan.mood];
	const next = random(plan.seed);
	const reach = REACH * apart;
	const near = mood.near * apart;
	const speed = mood.pace * size;
	const p = new Float32Array(n * 3);
	const h = new Float32Array(n * 3);
	const want = new Float32Array(n * 3);
	const alarm = new Float32Array(n);
	const copied = new Float32Array(n);
	const flee = new Float32Array(n * 3);
	const since = new Int32Array(n).fill(1e6);
	const own = new Float32Array(n);
	const phase = new Float32Array(n);
	const bend = new Float32Array(n);
	const now = new Float32Array(n);
	const head = new Int32Array(G * G * G);
	const link = new Int32Array(n);
	const cells = new Int32Array(n);
	let starts = STARTS[0] + next() * (STARTS[1] - STARTS[0]);
	const cell = (x: number, y: number, z: number) =>
		((Math.floor(x / reach) & (G - 1)) * G +
			(Math.floor(y / reach) & (G - 1))) *
			G +
		(Math.floor(z / reach) & (G - 1));
	/** The floor's height under a place counted from the plan's middle, itself so counted. */
	const under = (x: number, z: number) => {
		if (!floor) return -Infinity;
		const { from, step, cells: wide, heights } = floor;
		const u = Math.min(
			wide - 1.001,
			Math.max(0, (x + at[0] - from[0]) / step),
		);
		const v = Math.min(
			wide - 1.001,
			Math.max(0, (z + at[2] - from[1]) / step),
		);
		const i = Math.floor(u);
		const j = Math.floor(v);
		const get = (a: number, b: number) => heights[b * wide + a]!;
		const s = u - i;
		const t = v - j;
		return (
			(get(i, j) * (1 - s) + get(i + 1, j) * s) * (1 - t) +
			(get(i, j + 1) * (1 - s) + get(i + 1, j + 1) * s) * t -
			at[1]
		);
	};
	const REST = 0.5;
	/** How far out its bounds lie toward a place, against the plain shape's. */
	const [r1, r2, r3] = [next() * 6.3, next() * 6.3, next() * 6.3];
	const ragged = (x: number, y: number, z: number) => {
		const a = (x * axis[0] + z * axis[1]) / half[2];
		const b = (z * axis[0] - x * axis[1]) / half[2];
		const c = y / half[1];
		return (
			0.88 +
			0.2 * Math.sin(a * 1.9 + r1 + b * 0.8) +
			0.16 * Math.sin(c * 2.6 + r2 - a * 1.3) +
			0.12 * Math.sin(b * 3.1 + r3 + c * 1.7 + a * 2.3)
		);
	};
	for (let i = 0; i < n; i++) {
		let x: number;
		let y: number;
		let z: number;
		do {
			x = next() * 2 - 1;
			y = next() * 2 - 1;
			z = next() * 2 - 1;
		} while (x * x + y * y + z * z > 1);
		const o = i * 3;
		p[o] = x * half[0] * axis[0] - z * half[2] * axis[1];
		p[o + 1] = y * half[1];
		p[o + 2] = x * half[0] * axis[1] + z * half[2] * axis[0];
		if (plan.mood !== "ball") {
			const out = ragged(p[o]!, p[o + 1]!, p[o + 2]!);
			for (let k = 0; k < 3; k++) p[o + k]! *= out;
		}
		p[o + 1] = Math.max(p[o + 1]!, under(p[o]!, p[o + 2]!) + REST);
		const swirl = plan.mood === "ball";
		const a = swirl
			? Math.atan2(p[o]!, -p[o + 2]!)
			: plan.mood === "reef"
				? next() * Math.PI * 2
				: Math.atan2(course[1], course[0]) + (next() - 0.5) * 0.5;
		h[o] = Math.cos(a);
		h[o + 2] = Math.sin(a);
		own[i] = next();
		phase[i] = next() * Math.PI * 2;
	}

	/** Fright at the edge, of itself. */
	function start() {
		let most = -1;
		let edge = 0;
		// (The outermost of a few taken at random.)
		for (let k = 0; k < 24; k++) {
			const i = Math.floor(next() * n);
			const o = i * 3;
			const d = Math.hypot(p[o]!, p[o + 1]!, p[o + 2]!);
			if (d > most) {
				most = d;
				edge = i;
			}
		}
		const o = edge * 3;
		const d = most || 1;
		startle(p[o]!, p[o + 1]!, p[o + 2]!, 0.5 * apart, [
			-p[o]! / d,
			0.15,
			-p[o + 2]! / d,
		]);
	}
	function startle(
		x: number,
		y: number,
		z: number,
		radius: number,
		way: readonly [number, number, number],
	) {
		let many = 0;
		for (let i = 0; i < n; i++) {
			const o = i * 3;
			if (Math.hypot(p[o]! - x, p[o + 1]! - y, p[o + 2]! - z) >= radius)
				continue;
			alarm[i] = 1;
			since[i] = 0;
			flee.set(way, o);
			many++;
		}
		return many;
	}

	/** Those that see the craft or a hunter come. (cx, cy, cz: the craft from the plan's middle.) */
	function fear(
		cx: number,
		cy: number,
		cz: number,
		craft: Craft,
		hunters: ArrayLike<number>,
	) {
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
	function wish(ax: number, az: number) {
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
						let j =
							head[cell(x + a * reach, y + b * reach, z + c * reach)]! - 1;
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
				const k = (mood.home * (m - bounds) * least) / (Math.hypot(rx, y, rz) || 1);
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

	/** Turns each towards its wish, no faster than its body can, and swims it on. */
	function swim(dt: number, cx: number, cy: number, cz: number, craft: Craft) {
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
			now[i] = fast;
			let x = p[o]! + hx * fast * dt;
			let y = p[o + 1]! + hy * fast * dt;
			let z = p[o + 2]! + hz * fast * dt;
			// A way opens before the craft in time, however fast it comes; and none touches the eye.
			const ex = x - cx;
			const ey = y - cy;
			const ez = z - cz;
			const ahead = ex * ux + ey * uy + ez * uz;
			if (k && ahead > -1.5 && ahead < 9) {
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
			p[o] = x;
			p[o + 1] = Math.min(-0.5 - at[1], Math.max(y, under(x, z) + 0.15));
			p[o + 2] = z;
			let turned = Math.atan2(hz, hx) - old;
			turned -= Math.round(turned / (2 * Math.PI)) * 2 * Math.PI;
			bend[i] = bend[i]! + (turned / dt - bend[i]!) * eased;
			// Tail beats for that pace (Strouhal's number 0.29), no more than a picture can show.
			phase[i] =
				(phase[i]! + 2 * Math.PI * Math.min(5, (0.29 * fast) / (0.2 * size)) * dt) %
				(2 * Math.PI);
			alarm[i] = a * calm;
		}
	}

	return {
		plan,
		places: p,
		since,
		startle,
		step(dt, time, craft, hunters) {
			if (dt <= 0) return;
			const cx = craft.x - at[0];
			const cy = craft.y - at[1];
			const cz = craft.z - at[2];
			starts -= dt;
			if (starts <= 0) {
				starts = STARTS[0] + next() * (STARTS[1] - STARTS[0]);
				start();
			}
			fear(cx, cy, cz, craft, hunters);
			const gone = plan.mood === "travel" ? speed * (time - plan.when) : 0;
			wish(course[0] * gone, course[1] * gone);
			swim(dt, cx, cy, cz, craft);
		},
		write(into, offset) {
			const many = Math.min(
				n,
				Math.floor((into.length - offset) / FISH_STRIDE),
			);
			for (let i = 0; i < many; i++) {
				const o = i * 3;
				const w = offset + i * FISH_STRIDE;
				into[w] = p[o]! + at[0];
				into[w + 1] = p[o + 1]! + at[1];
				into[w + 2] = p[o + 2]! + at[2];
				into[w + 3] = size * (0.85 + 0.3 * own[i]!);
				into[w + 4] = h[o]!;
				into[w + 5] = h[o + 1]!;
				into[w + 6] = h[o + 2]!;
				into[w + 7] = phase[i]!;
				// It curves into its turn, and leans.
				const turning = bend[i]!;
				into[w + 8] = Math.max(-1.1, Math.min(1.1, turning * 0.22));
				into[w + 9] = Math.max(-0.61, Math.min(0.61, turning * 0.25));
				into[w + 10] = 0.75 + 0.6 * alarm[i]!;
				into[w + 11] = own[i]!;
			}
			return many;
		},
		measure() {
			let [mx, my, mz] = [0, 0, 0];
			let [sx, sy, sz] = [0, 0, 0];
			for (let i = 0; i < n; i++) {
				const o = i * 3;
				mx += p[o]! / n;
				my += p[o + 1]! / n;
				mz += p[o + 2]! / n;
				sx += h[o]! / n;
				sy += h[o + 1]! / n;
				sz += h[o + 2]! / n;
			}
			let swirl = 0;
			let spread = 0;
			for (let i = 0; i < n; i++) {
				const o = i * 3;
				const x = p[o]! - mx;
				const z = p[o + 2]! - mz;
				const r = Math.hypot(x, z) || 1;
				swirl += (x * h[o + 2]! - z * h[o]!) / r / n;
				spread += Math.hypot(x, p[o + 1]! - my, z) / n;
			}
			return { order: Math.hypot(sx, sy, sz), swirl: Math.abs(swirl), spread };
		},
	};
}
