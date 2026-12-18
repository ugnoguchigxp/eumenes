import { createNoise } from "./noise";

export const RIBBON_COUNT = 10;
/** Points along one ribbon, newest first. The first is the head itself, still on its way. */
export const RIBBON_LENGTH = 400;
/** Numbers per point: its centre, half its width as a vector, and the way its face looks. */
export const SPINE_STRIDE = 9;
/** Ribbons of one bundle fly side by side. The order lets a few ribbons come from different bundles. */
export const bundles = [0, 1, 2, 3, 0, 1, 4, 0, 1, 0] as const;
export const BUNDLE_COUNT = 5;

const widths = [6, 9, 5, 15, 7, 4.5, 10, 8, 15, 5.5];
/** How far each ribbon leaves its bundle when the ribbons tangle. */
const strays = [0, 0, 0, 0, 0.05, 0.06, 0, -0.06, -0.05, 0.11];
/** Three arms joined end to end; noise turns each one, and the ribbon's head is the last tip. */
const arms = [510, 340, 170];
const turnPerPoint = (Math.PI * 2 * 1.15) / RIBBON_LENGTH;
/** How far the noise moves on between two points. */
const pointTime = 0.001;
const ring = { height: 95, radius: 70, lean: 0.25 };

/**
 * The paths the ribbons fly. Each ribbon is the trail of a head wandering through space; one more
 * point is laid at the head each time, and the oldest drops off the tail.
 */
export function createFlight(seed = 7) {
	const noise = createNoise(seed);
	const spine = new Float32Array(RIBBON_COUNT * RIBBON_LENGTH * SPINE_STRIDE);
	/** The slow turn of the whole flight, three columns of a rotation. */
	const tilt = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
	const last = new Float32Array(RIBBON_COUNT * 3);
	const sides = new Float32Array(RIBBON_COUNT * 3);
	const head = new Float32Array(3);
	let time = 40 + seed;
	let tiltTime = seed;
	let turn = 0;
	let revision = 0;
	let points = 0;

	function setTilt() {
		const x = (noise(tiltTime, 0, 0) * Math.PI) / 4;
		const y = noise(tiltTime, 100, 0) * Math.PI;
		const z = noise(tiltTime, 200, 0) * Math.PI;
		const a = Math.cos(x);
		const b = Math.sin(x);
		const c = Math.cos(y);
		const d = Math.sin(y);
		const e = Math.cos(z);
		const f = Math.sin(z);
		tilt[0] = c * e;
		tilt[1] = a * f + b * e * d;
		tilt[2] = b * f - a * e * d;
		tilt[3] = -c * f;
		tilt[4] = a * e - b * f * d;
		tilt[5] = b * e + a * f * d;
		tilt[6] = d;
		tilt[7] = -b * c;
		tilt[8] = a * c;
	}

	/**
	 * Where ribbon `i`'s head is, `ahead` of the last laid point (1 is where the next point goes).
	 * `circling` draws it onto the ring above the figure's head.
	 */
	function headAt(
		i: number,
		tangle: number,
		curl: number,
		circling: number,
		ahead: number,
	) {
		const when = time + pointTime * ahead;
		const id = (bundles[i]! * 100 + i) / 300 + tangle * strays[i]!;
		const angle = (offset: number) =>
			noise(when, id, offset) * Math.PI * 2 * curl;
		let a = angle(0);
		let b = angle(20);
		let x = arms[0]! * Math.cos(a) * Math.cos(b);
		let y = arms[0]! * Math.sin(a);
		let z = -arms[0]! * Math.cos(a) * Math.sin(b);
		a = angle(50);
		b = angle(70);
		x += arms[1]! * Math.cos(a);
		y += arms[1]! * Math.sin(a) * Math.cos(b);
		z += arms[1]! * Math.sin(a) * Math.sin(b);
		b = angle(150);
		x += arms[2]! * Math.cos(b);
		z -= arms[2]! * Math.sin(b);
		if (circling > 0.0001) {
			// The ring is set as the viewer sees it, so the flight's own turn is taken out again.
			const around = turn + turnPerPoint * ahead + i * 2.4;
			const radius = ring.radius + 9 * (i % 3);
			const vx = radius * Math.cos(around);
			const vz = radius * Math.sin(around);
			const vy = ring.height + ring.lean * vz + 6 * Math.sin(around * 2 + i);
			const rx = tilt[0]! * vx + tilt[1]! * vy + tilt[2]! * vz;
			const ry = tilt[3]! * vx + tilt[4]! * vy + tilt[5]! * vz;
			const rz = tilt[6]! * vx + tilt[7]! * vy + tilt[8]! * vz;
			x += (rx - x) * circling;
			y += (ry - y) * circling;
			z += (rz - z) * circling;
		}
		head[0] = x;
		head[1] = y;
		head[2] = z;
	}

	/**
	 * Writes the head (as `headAt` left it) into the ribbon's first place: its centre, half its
	 * width across the way it travels, and the way its face looks.
	 */
	function place(i: number, girth: number, keep: boolean) {
		const at = i * 3;
		const start = i * RIBBON_LENGTH * SPINE_STRIDE;
		const dx = head[0]! - last[at]!;
		const dy = head[1]! - last[at + 1]!;
		const dz = head[2]! - last[at + 2]!;
		// The ribbon lies flat against one fixed direction, so it twists as it turns.
		const length = Math.hypot(dz, dy);
		let sx = sides[at]!;
		let sy = sides[at + 1]!;
		let sz = sides[at + 2]!;
		if (length > 1e-6) {
			sx = 0;
			sy = dz / length;
			sz = -dy / length;
		}
		let nx = dy * sz - dz * sy;
		let ny = dz * sx - dx * sz;
		let nz = dx * sy - dy * sx;
		const facing = Math.hypot(nx, ny, nz);
		if (facing > 1e-9) {
			nx /= facing;
			ny /= facing;
			nz /= facing;
		} else {
			// The head has not left the last point yet: it faces the way that point does.
			nx = spine[start + SPINE_STRIDE + 6]!;
			ny = spine[start + SPINE_STRIDE + 7]!;
			nz = spine[start + SPINE_STRIDE + 8]!;
		}
		const half = widths[i]! * girth;
		spine[start] = head[0]!;
		spine[start + 1] = head[1]!;
		spine[start + 2] = head[2]!;
		spine[start + 3] = sx * half;
		spine[start + 4] = sy * half;
		spine[start + 5] = sz * half;
		spine[start + 6] = nx;
		spine[start + 7] = ny;
		spine[start + 8] = nz;
		if (!keep) return;
		sides[at] = sx;
		sides[at + 1] = sy;
		sides[at + 2] = sz;
		last.set(head, at);
	}

	/** Lays one more point behind every ribbon's head. `girth` scales the width of just this point. */
	function emit(tangle: number, curl: number, circling: number, girth: number) {
		time += pointTime;
		turn = (turn + turnPerPoint) % (Math.PI * 2);
		for (let i = 0; i < RIBBON_COUNT; i++) {
			headAt(i, tangle, curl, circling, 0);
			const start = i * RIBBON_LENGTH * SPINE_STRIDE;
			// The head becomes a laid point, exactly on the path, and everything behind moves down one.
			place(i, girth, true);
			spine.copyWithin(
				start + SPINE_STRIDE,
				start,
				start + (RIBBON_LENGTH - 1) * SPINE_STRIDE,
			);
		}
		revision++;
		points++;
	}

	/**
	 * Moves every head on between two points, so a slow flight glides instead of stepping. `ahead`:
	 * 0 at the last laid point, 1 where the next one will be.
	 */
	function lead(
		ahead: number,
		tangle: number,
		curl: number,
		circling: number,
		girth: number,
	) {
		for (let i = 0; i < RIBBON_COUNT; i++) {
			headAt(i, tangle, curl, circling, ahead);
			place(i, girth, false);
		}
		revision++;
	}

	setTilt();
	for (let i = 0; i < RIBBON_COUNT; i++) {
		headAt(i, 0, 1, 0, 0);
		last.set(head, i * 3);
		sides[i * 3 + 1] = 1;
		spine[i * RIBBON_LENGTH * SPINE_STRIDE + SPINE_STRIDE + 6] = 1;
	}
	// Whole ribbons from the first frame on.
	for (let i = 0; i <= RIBBON_LENGTH; i++) emit(0, 1, 0, 1);

	return {
		spine,
		tilt,
		/** Changes whenever the ribbons did. */
		get revision() {
			return revision;
		},
		/** Points laid so far. */
		get points() {
			return points;
		},
		emit,
		lead,
		/** Turns the whole flight a little further. */
		drift(seconds: number) {
			if (seconds <= 0) return;
			tiltTime += seconds * 0.012;
			setTilt();
		},
	};
}
