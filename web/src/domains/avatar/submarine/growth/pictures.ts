import { random } from "../noise";

/**
 * The pictures of the soft growth, painted without a canvas: each is a list of tapering ribbons
 * (blades, leaves, stems, arms) laid over one another. They are painted near white and near grey,
 * only light and dark; the colour of each plant is multiplied in by the shader. A picture's first
 * row is its foot, and its colour is not weighted by its cover.
 */

export const WIDTH = 128;
export const HEIGHT = 256;

type P = readonly [x: number, y: number];

/** One ribbon: its middle line, half its breadth along it (to either side), and its light. */
export type Stroke = {
	path: readonly P[];
	/** `t` 0 to 1 along it; `side` -1 or 1. */
	half: (t: number, side: number) => number;
	/** `across` -1 to 1 from edge to edge; 0 to 255. */
	light: (t: number, across: number) => number;
};

/** The part of the plant's own frame that the picture shows: from `left`, `wide` by `tall`. */
export type Card = { left: number; wide: number; tall: number };
export type Picture = { card: Card; strokes: Stroke[] };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** A curve from `a` to `c`, drawn toward `b`, as points. */
function bow(a: P, b: P, c: P, steps = 10): P[] {
	return Array.from({ length: steps + 1 }, (_, i) => {
		const t = i / steps;
		const u = 1 - t;
		return [
			u * u * a[0] + 2 * u * t * b[0] + t * t * c[0],
			u * u * a[1] + 2 * u * t * b[1] + t * t * c[1],
		] as const;
	});
}

/** A round or oval mark, `rx` along the way `turn` and `ry` across it. */
function oval(
	x: number,
	y: number,
	rx: number,
	ry: number,
	turn: number,
	light: Stroke["light"],
): Stroke {
	const c = Math.cos(turn);
	const s = Math.sin(turn);
	return {
		path: Array.from({ length: 9 }, (_, i) => {
			const d = (i / 4 - 1) * rx;
			return [x + c * d, y + s * d] as const;
		}),
		half: (t) => ry * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)),
		light,
	};
}

/** Sea grass: flat blades from one root, some upright, some bent over. */
function grass(seed: number, look: number): Picture {
	const next = random(seed);
	const [count, reach, lean, wide] = (
		[
			[9, 0.92, 0.12, 0.024],
			[8, 0.95, 0.24, 0.022],
			[9, 0.72, 0.18, 0.03],
			[7, 0.98, 0.2, 0.02],
		] as const
	)[look]!;
	const strokes = Array.from({ length: count }, (_, k): Stroke => {
		const foot = (next() - 0.5) * 0.2;
		const tall = reach * (0.55 + 0.45 * next()) * (k === 0 ? 1.04 : 1);
		const way = (next() - 0.5) * 2 * lean + foot + (look === 1 ? 0.1 : 0);
		const droop = next() < 0.35 ? 0.12 + 0.12 * next() : 0;
		const tip: P = [
			Math.max(-0.34, Math.min(0.34, foot + way * 1.4)),
			tall - droop,
		];
		const width = wide * (0.8 + 0.45 * next());
		// The blades behind are the darker.
		const shade = 0.72 + 0.28 * (k / count);
		return {
			path: bow([foot, 0], [foot + way * 0.3, tall * 0.85], tip, 12),
			half: (t) => width * (t < 0.82 ? 1 : 1 - ((t - 0.82) / 0.18) ** 2 * 0.8),
			light: (t, across) =>
				(150 + 95 * t ** 0.6) *
				shade *
				(1 - 0.16 * Math.abs(across) ** 3) *
				(Math.abs(across) < 0.14 ? 1.08 : 1),
		};
	});
	return { card: { left: -0.375, wide: 0.75, tall: 1 }, strokes };
}

/** Turf and hydroids: a low cushion of short forked strands. */
function turf(seed: number, look: number): Picture {
	const next = random(seed);
	const strokes: Stroke[] = [];
	const count = look ? 26 : 34;
	for (let k = 0; k < count; k++) {
		const x = ((k + next()) / count - 0.5) * 1.3;
		const dome = 1 - (x / 0.78) ** 2;
		const tall = dome * (0.45 + 0.55 * next());
		const tip: P = [x + x * 0.2 + (next() - 0.5) * 0.24, tall * 0.96];
		const bend: P = [x + (next() - 0.5) * 0.2, tall * 0.6];
		const shade = 0.7 + 0.3 * next();
		// Rooted unevenly, or they would end in one straight line along the floor.
		const path = bow([x * 0.85, 0.02 + 0.11 * next()], bend, tip, 8);
		const light = (t: number) => (135 + 115 * t) * shade;
		const thick = look ? 0.032 : 0.021;
		strokes.push({ path, half: (t) => thick * (1.15 - 0.45 * t), light });
		for (const [from, side] of [
			[3, -1],
			[5, 1],
		] as const) {
			const at = path[from]!;
			strokes.push({
				path: [
					at,
					[at[0] + side * (0.06 + 0.06 * next()), at[1] + 0.09 + 0.08 * next()],
				],
				half: () => thick * 0.7,
				light: (t) => (170 + 75 * t) * shade,
			});
		}
		// A hydroid's head at the tip of its stalk.
		if (look && next() < 0.6)
			strokes.push(oval(tip[0], tip[1], 0.055, 0.05, 1.57, () => 248));
	}
	return { card: { left: -0.8, wide: 1.6, tall: 1 }, strokes };
}

/** A broad seaweed: ruffled blades with a midrib, rising from a short stalk. */
function ribbon(seed: number, look: number): Picture {
	const next = random(seed);
	const leaves = [4, 3, 5][look]!;
	const strokes: Stroke[] = [];
	for (let k = 0; k < leaves; k++) {
		const side = k % 2 ? 1 : -1;
		const foot: P = [side * 0.015, 0.03 + (k / leaves) * 0.22];
		const tip: P = [
			side * (0.06 + 0.14 * next()) * (k === leaves - 1 ? 0.3 : 1),
			0.62 + 0.36 * ((k + next()) / leaves),
		];
		const mid: P = [side * (0.1 + 0.16 * next()), (foot[1] + tip[1]) * 0.45];
		const broad = [0.062, 0.085, 0.045][look]! * (0.8 + 0.4 * next());
		const phase = next() * 6;
		const shade = 0.76 + 0.24 * (k / leaves);
		strokes.push({
			path: bow(foot, mid, tip, 14),
			half: (t, s) =>
				broad *
				Math.sin(Math.PI * (0.06 + 0.9 * t)) ** 0.7 *
				(1 + 0.24 * Math.sin(t * 34 + phase + s * 1.7)),
			light: (t, across) => {
				const rib = Math.abs(across) < 0.12 ? 1.18 : 1;
				// The frill catches the light and throws shade by turns.
				const frill =
					1 + 0.14 * Math.sin(t * 34 + phase) * Math.abs(across) ** 2;
				return (168 + 52 * t) * shade * rib * frill;
			},
		});
	}
	strokes.push({
		path: [
			[0, 0],
			[0, 0.3],
		],
		half: () => 0.02,
		light: () => 140,
	});
	return { card: { left: -0.275, wide: 0.55, tall: 1 }, strokes };
}

/** Sea whips: a bundle of long wires, beaded with their polyps. */
function whips(seed: number, look: number): Picture {
	const next = random(seed);
	const count = look ? 9 : 13;
	const strokes = Array.from({ length: count }, (_, k): Stroke => {
		const spread = (k + next()) / count - 0.5;
		const tall = (0.62 + 0.36 * next()) * (1 - 0.3 * Math.abs(spread));
		const sweep = look ? 0.12 : 0;
		const tip: P = [spread * 0.5 + (next() - 0.5) * 0.08 + sweep, tall];
		const bend: P = [spread * 0.42 + (next() - 0.5) * 0.16, tall * 0.42];
		const shade = 0.72 + 0.28 * next();
		const beads = 17 + next() * 8;
		const thick = look ? 0.015 : 0.0115;
		return {
			path: bow([spread * 0.06, 0], bend, tip, 14),
			half: (t) =>
				thick * (1.25 - 0.4 * t) * (1 + 0.32 * Math.sin(t * beads * 6.28)),
			light: (t) => (165 + 60 * t + 25 * Math.sin(t * beads * 6.28)) * shade,
		};
	});
	return { card: { left: -0.325, wide: 0.65, tall: 1 }, strokes };
}

/** A sea pen: a fleshy stalk in the mud and two rows of leaflets up it, like a quill. */
function pen(seed: number, look: number): Picture {
	const next = random(seed);
	const curve = look ? 0.09 : 0.03;
	const spine = bow([0, 0], [-curve, 0.55], [curve * 0.6, 0.97], 40);
	const strokes: Stroke[] = [];
	const pairs = look ? 9 : 13;
	for (let k = 0; k < pairs; k++) {
		const t = k / (pairs - 1);
		const at = spine[13 + Math.round(t * 25)]!;
		const reach =
			(look ? 0.19 : 0.16) * Math.sin(Math.PI * (0.16 + 0.72 * t)) ** 0.7;
		for (const side of [-1, 1]) {
			const tip: P = [
				at[0] + side * reach * (0.9 + 0.2 * next()),
				at[1] + reach * (look ? 0.8 : 0.55),
			];
			const elbow: P = [at[0] + side * reach * 0.65, at[1] + reach * 0.1];
			strokes.push({
				path: bow(at, elbow, tip, 8),
				half: (s) =>
					(look ? 0.02 : 0.015) *
					(1 - 0.35 * s) *
					(1 + 0.25 * Math.sin(s * 30)),
				light: (s) => 175 + 70 * s,
			});
		}
	}
	strokes.push({
		path: spine,
		half: (t) =>
			t < 0.2
				? 0.02 + 0.014 * Math.sin((t / 0.2) * Math.PI)
				: 0.018 * (1.2 - t),
		light: (_t, across) => 228 - 40 * Math.abs(across),
	});
	return { card: { left: -0.225, wide: 0.45, tall: 1 }, strokes };
}

/** A brittle star seen from above: a small disc and five long banded arms, snaking. */
function brittle(seed: number, look: number): Picture {
	const next = random(seed);
	const strokes: Stroke[] = [];
	const turn = next() * 6.28;
	for (let k = 0; k < 5; k++) {
		const a = turn + (k / 5) * 6.283 + (next() - 0.5) * 0.4;
		const wave = (look ? 0.085 : 0.055) * (k % 2 ? 1 : -1);
		const curl = (next() - 0.5) * 1.1;
		const reach = 0.36 + 0.09 * next();
		const phase = next() * 2;
		const path = Array.from({ length: 17 }, (_, i): P => {
			const t = i / 16;
			const way = a + curl * t * t;
			const side = wave * Math.sin(t * 7 + phase) * t;
			const r = 0.05 + reach * t;
			return [
				Math.cos(way) * r - Math.sin(way) * side,
				0.5 + Math.sin(way) * r + Math.cos(way) * side,
			];
		});
		strokes.push({
			path,
			half: (t) => (0.033 - 0.022 * t) * (1 + 0.2 * Math.sin(t * 75)),
			light: (t, across) =>
				(Math.sin(t * 34) > 0.1 ? 242 : 150) * (1 - 0.14 * Math.abs(across)),
		});
	}
	strokes.push(
		oval(0, 0.5, 0.09, 0.09, 0, (t, across) =>
			Math.abs(across) < 0.3 && Math.abs(t - 0.5) < 0.18 ? 150 : 225,
		),
	);
	for (let k = 0; k < 5; k++) {
		const a = turn + ((k + 0.5) / 5) * 6.283;
		strokes.push(
			oval(
				Math.cos(a) * 0.045,
				0.5 + Math.sin(a) * 0.045,
				0.035,
				0.014,
				a,
				() => 170,
			),
		);
	}
	return { card: { left: -0.5, wide: 1, tall: 1 }, strokes };
}

/** A length of kelp, in metres: the stalk down the left edge, three blades and their floats. */
function kelp(seed: number): Picture {
	const next = random(seed);
	const strokes: Stroke[] = [];
	for (const [k, from] of [0.6, 0.33, 0.05].entries()) {
		const tip: P = [0.72 + 0.1 * next(), from + 0.22 + 0.2 * next()];
		const mid: P = [0.32, from + 0.42 + 0.08 * next()];
		const phase = next() * 6;
		const shade = 0.82 + 0.09 * k;
		strokes.push({
			path: bow([0.11, from + 0.08], mid, tip, 16),
			half: (t, s) =>
				0.098 *
				Math.sin(Math.PI * (0.05 + 0.9 * t)) ** 0.75 *
				(1 + 0.22 * Math.sin(t * 30 + phase + s * 1.9)),
			light: (t, across) =>
				(178 + 50 * t) *
				shade *
				(Math.abs(across) < 0.1 ? 1.14 : 1) *
				// Wrinkles running out from the midrib.
				(1 + 0.09 * Math.sin(t * 52 - Math.abs(across) * 5 + phase)),
		});
		strokes.push({
			path: [
				[0.03, from],
				[0.13, from + 0.09],
			],
			half: () => 0.012,
			light: () => 150,
		});
		strokes.push(
			oval(0.12, from + 0.09, 0.055, 0.035, 0.75, (_t, across) =>
				across > 0.15 ? 255 : 215 - 50 * Math.max(0, -across),
			),
		);
	}
	// The stalk: the cards' inner edge, and what the stem itself is painted from.
	strokes.push({
		path: [
			[0.03, -0.05],
			[0.03, 1.15],
		],
		half: () => 0.03,
		light: (t) => 148 + 22 * Math.sin(t * 40),
	});
	return { card: { left: 0, wide: 0.85, tall: 1.1 }, strokes };
}

/** Every picture, in the order of the layers. */
export const pictures: Record<
	"blades" | "turf" | "ribbon" | "whips" | "pen" | "brittle" | "kelp",
	readonly (() => Picture)[]
> = {
	blades: [0, 1, 2, 3].map((look) => () => grass(5100 + look, look)),
	turf: [0, 1].map((look) => () => turf(5200 + look, look)),
	ribbon: [0, 1, 2].map((look) => () => ribbon(5300 + look, look)),
	whips: [0, 1].map((look) => () => whips(5400 + look, look)),
	pen: [0, 1].map((look) => () => pen(5500 + look, look)),
	brittle: [0, 1].map((look) => () => brittle(5600 + look, look)),
	kelp: [() => kelp(5700)],
};

/** How finely a ribbon's breadth is read off along it. */
const STEPS = 256;

/** What one ribbon covers, gathered segment by segment before it is laid on the picture. */
export class Brush {
	/** How far inside the ribbon each pixel lies (the card's units), and where along and across. */
	private readonly inside = new Float32Array(WIDTH * HEIGHT).fill(-1);
	private readonly along = new Float32Array(WIDTH * HEIGHT);
	private readonly across = new Float32Array(WIDTH * HEIGHT);
	/** The ribbon's half breadth along it, to one side and to the other. */
	private readonly breadth = [
		new Float32Array(STEPS + 1),
		new Float32Array(STEPS + 1),
	] as const;

	/** Lays `stroke` over what `data` (RGBA, at `layer`) already holds. */
	paint(data: Uint8Array, layer: number, card: Card, stroke: Stroke) {
		const sx = card.wide / WIDTH;
		const sy = card.tall / HEIGHT;
		// How soft an edge is: about one pixel.
		const soft = Math.sqrt(sx * sy);
		const { path, half } = stroke;
		const [right, left] = this.breadth;
		// Worked out once, not at every pixel.
		for (let i = 0; i <= STEPS; i++) {
			right[i] = half(i / STEPS, 1);
			left[i] = half(i / STEPS, -1);
		}
		let [minX, minY, maxX, maxY] = [WIDTH, HEIGHT, -1, -1];
		const segments = path.length - 1;
		for (let i = 0; i < segments; i++) {
			const [ax, ay] = path[i]!;
			const [bx, by] = path[i + 1]!;
			const dx = bx - ax;
			const dy = by - ay;
			const long = dx * dx + dy * dy || 1e-12;
			let reach = 0;
			const last = Math.ceil(((i + 1) / segments) * STEPS);
			for (let n = Math.floor((i / segments) * STEPS); n <= last; n++)
				reach = Math.max(reach, right[n]!, left[n]!);
			reach += soft;
			const x0 = Math.max(
				0,
				Math.floor((Math.min(ax, bx) - reach - card.left) / sx),
			);
			const x1 = Math.min(
				WIDTH - 1,
				Math.ceil((Math.max(ax, bx) + reach - card.left) / sx),
			);
			const y0 = Math.max(0, Math.floor((Math.min(ay, by) - reach) / sy));
			const y1 = Math.min(
				HEIGHT - 1,
				Math.ceil((Math.max(ay, by) + reach) / sy),
			);
			for (let row = y0; row <= y1; row++)
				for (let col = x0; col <= x1; col++) {
					const px = card.left + (col + 0.5) * sx - ax;
					const py = (row + 0.5) * sy - ay;
					const u = clamp01((px * dx + py * dy) / long);
					const ox = px - dx * u;
					const oy = py - dy * u;
					const square = ox * ox + oy * oy;
					if (square > reach * reach) continue;
					const off = Math.sqrt(square);
					const t = (i + u) / segments;
					const side = dx * py - dy * px > 0 ? 1 : -1;
					const wide = (side > 0 ? right : left)[Math.round(t * STEPS)]!;
					const deep = wide - off;
					const k = row * WIDTH + col;
					if (deep <= this.inside[k]! || deep < -soft) continue;
					this.inside[k] = deep;
					this.along[k] = t;
					this.across[k] = wide > 0 ? (side * Math.min(off, wide)) / wide : 0;
					minX = Math.min(minX, col);
					maxX = Math.max(maxX, col);
					minY = Math.min(minY, row);
					maxY = Math.max(maxY, row);
				}
		}
		const base = layer * WIDTH * HEIGHT * 4;
		for (let row = minY; row <= maxY; row++)
			for (let col = minX; col <= maxX; col++) {
				const k = row * WIDTH + col;
				const cover = clamp01(this.inside[k]! / soft + 0.5);
				this.inside[k] = -1;
				if (cover <= 0) continue;
				const at = base + k * 4;
				const under = (data[at + 3]! / 255) * (1 - cover);
				const all = cover + under;
				const light = Math.min(
					255,
					stroke.light(this.along[k]!, this.across[k]!),
				);
				const value = (light * cover + data[at]! * under) / all;
				data[at] = data[at + 1] = data[at + 2] = value + 0.5;
				data[at + 3] = all * 255 + 0.5;
			}
	}
}
