import { createRandom } from "../backdrop-gl";
import { MASSIF } from "../mountains/erosion";
import { craterOf } from "./crater";

/**
 * Where lava runs on a volcano, worked out from its heights: from the lowest parts of the rim it
 * goes the steepest way down, and as real flows spread and wander the way is gone many times over,
 * each time a little disturbed (after DOWNFLOW, Favalli and others 2005).
 */

/** Cells a side of its picture. */
export const LAVA = 512;
/** How much of its heat a run has lost at its end: the picture's heat tells how far along a place is. */
export const LOST = 0.62;

/** Metres from the crater's middle to where the runs begin, just under the rim. */
const RISES = 268;

/** One way down, metres: how long, how wide at its start and its end; how much it wanders. */
type Run = {
	from: number;
	long: number;
	wide: readonly [number, number];
	wild: number;
	hot: boolean;
};

/**
 * Three bytes a cell: how far within a hot run it lies (half: on its edge, all: in its middle), how
 * hot the run is there, and how far within a run long cold.
 */
export function lavaOf(height: Float32Array, seed: number) {
	const n = Math.sqrt(height.length);
	if (n !== LAVA) throw new Error("Lava asks for heights as large as its own");
	const cell = MASSIF / n;
	const random = createRandom(seed * 7919 + 13);
	const crater = craterOf(height);
	const middle = {
		x: (crater.u + MASSIF / 2) / cell - 0.5,
		y: (crater.v + MASSIF / 2) / cell - 0.5,
	};
	const inside = (v: number) => Math.min(n - 1.001, Math.max(0, v));
	const at = (x: number, y: number) => {
		const cx = inside(x);
		const cy = inside(y);
		const i = cx | 0;
		const j = cy | 0;
		const a = cx - i;
		const b = cy - j;
		const k = j * n + i;
		return (
			(height[k]! * (1 - a) + height[k + 1]! * a) * (1 - b) +
			(height[k + n]! * (1 - a) + height[k + n + 1]! * a) * b
		);
	};
	const picture = new Uint8Array(n * n * 3);

	/** Marks a place on a run, `half` metres wide to either side. */
	function mark(
		x: number,
		y: number,
		half: number,
		hot: boolean,
		heat: number,
	) {
		const reach = Math.ceil((2 * half) / cell) + 1;
		const part = hot ? 0 : 2;
		for (let j = -reach; j <= reach; j++)
			for (let i = -reach; i <= reach; i++) {
				const px = Math.round(x) + i;
				const py = Math.round(y) + j;
				const off = Math.hypot(px - x, py - y) * cell;
				const within = Math.max(0, 1 - off / (2 * half)) * 255;
				const k = (py * n + px) * 3;
				if (within <= picture[k + part]!) continue;
				picture[k + part] = within;
				if (hot) picture[k + 1] = heat * 255;
			}
	}
	function run({ from, long, wide, wild, hot }: Run) {
		let x = middle.x + (Math.cos(from) * RISES) / cell;
		let y = middle.y + (Math.sin(from) * RISES) / cell;
		let vx = Math.cos(from);
		let vy = Math.sin(from);
		let astray = 0;
		for (let gone = 0; gone < long; gone += cell / 2) {
			const gx = at(x - 1.6, y) - at(x + 1.6, y);
			const gy = at(x, y - 1.6) - at(x, y + 1.6);
			const steep = Math.hypot(gx, gy) || 1;
			// It keeps some of the way it had, as what flows does.
			vx = vx * 0.72 + (gx / steep) * 0.28;
			vy = vy * 0.72 + (gy / steep) * 0.28;
			astray = astray * 0.96 + (random() - 0.5) * wild;
			const [c, s] = [Math.cos(astray), Math.sin(astray)];
			const speed = Math.hypot(vx, vy) || 1;
			x += (0.5 * (vx * c - vy * s)) / speed;
			y += (0.5 * (vx * s + vy * c)) / speed;
			// (As far off as the widest run is marked.)
			const edge = 25;
			if (Math.min(x, y) < edge || Math.max(x, y) > n - edge) break;
			// (The land at its foot is flat: there it stops.)
			if (at(x, y) < 6) break;
			const t = gone / long;
			// (Where it comes out of the ground it is a mere crack.)
			const half =
				(wide[0] + (wide[1] - wide[0]) * t ** 0.8) *
				(0.25 + 0.75 * Math.min(1, gone / 180));
			const end = 1 - 0.8 * Math.max(0, (t - 0.9) / 0.1);
			mark(x, y, half * end, hot, 1 - LOST * t);
		}
	}

	// The old ones, on every side.
	for (let k = 0; k < 15; k++)
		run({
			from: random() * Math.PI * 2,
			long: 2200 + random() * 2600,
			wide: [40, 60 + random() * 110],
			wild: 0.16,
			hot: false,
		});
	// The hot ones leave by the lowest gaps in the rim, narrow there and broad at their fronts.
	const rim = Array.from({ length: 72 }, (_, k) => {
		const a = (k / 72) * Math.PI * 2;
		const h = at(
			middle.x + (Math.cos(a) * 290) / cell,
			middle.y + (Math.sin(a) * 290) / cell,
		);
		return { a, h };
	}).sort((p, q) => p.h - q.h);
	const gaps: number[] = [];
	for (const { a } of rim)
		if (gaps.length < 3 && gaps.every((b) => Math.cos(a - b) < 0.3))
			gaps.push(a);
	gaps.forEach((a, i) => {
		for (let k = 0; k < (i ? 2 : 4); k++)
			run({
				from: a + (random() - 0.5) * 0.25,
				long: (i ? 1500 : 2600) + random() * 1500,
				wide: [18, 32 + random() * 24],
				wild: 0.12 + 0.1 * k,
				hot: true,
			});
	});
	return picture;
}
